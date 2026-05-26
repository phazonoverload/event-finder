import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

import { Actor, log } from 'apify';

import type { ActorInput, OutputEvent } from './types.js';

function buildSystemPrompt(): string {
  return `You are an event recommendation engine. Given a list of tech events/CFPs and a user query, you must score each item's relevance to the query on a scale of 1-10 and write a one-sentence reason for each score.

Return ALL items in the same order they were given, with scores. Do not exclude any items.

Return ONLY valid JSON. No markdown, no code fences, no commentary, no explanatory text.

The JSON must match this exact structure:
{
  "results": [
    {
      "name": "string",
      "type": "event",
      "date": { "start": "YYYY-MM-DD", "end": "YYYY-MM-DD" },
      "location": { "city": "string", "country": "string" },
      "tags": ["string"],
      "url": "string",
      "cfpDeadline": "YYYY-MM-DD or null",
      "cfpUrl": "string or null",
      "relevanceScore": 8,
      "reason": "One sentence explaining the score."
    }
  ]
}

IMPORTANT: Escape all special characters in strings. Do not use unescaped newlines, quotes, or backslashes in string values.`;
}

function buildUserPrompt(query: string, items: OutputEvent[]): string {
  const itemsJson = JSON.stringify(items, null, 2);
  return `User query: "${query}"

Here are the events and CFPs to evaluate. Score each one 1-10 and include every item in the response:

${itemsJson}

Return ALL items with scores as JSON.`;
}

function buildNoQueryPrompt(items: OutputEvent[]): string {
  const itemsJson = JSON.stringify(items, null, 2);
  return `Here are events and CFPs sorted by date. Return them as JSON in the same format, with relevanceScore set to 5 and reason set to "No specific query — all events shown.":

${itemsJson}

Return the JSON directly without modification to the items.`;
}

function findBestModel(): string {
  return process.env.OPENROUTER_MODEL || 'deepseek/deepseek-v4-flash';
}

function estimatePromptTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

function getApifyToken(): string {
  let token = process.env.APIFY_TOKEN;
  if (!token) {
    try {
      const auth = JSON.parse(readFileSync(join(homedir(), '.apify', 'auth.json'), 'utf-8')) as { token?: string };
      token = auth.token;
    } catch {
      // auth file not found - fall through
    }
  }
  if (!token) {
    throw new Error('No Apify token available. Set APIFY_TOKEN or run `apify login`.');
  }
  return token;
}

const MAX_ITEMS_PER_BATCH = 5;

export async function filterWithAi(
  items: OutputEvent[],
  input: ActorInput,
): Promise<OutputEvent[]> {
  const model = findBestModel();
  
  if (items.length <= MAX_ITEMS_PER_BATCH) {
    const results = await filterBatch(model, items, input.query);
    await Actor.pushData(results);
    return results;
  }
  
  log.info(`Splitting ${items.length} items into batches of ${MAX_ITEMS_PER_BATCH}...`);
  const batches: OutputEvent[][] = [];
  for (let i = 0; i < items.length; i += MAX_ITEMS_PER_BATCH) {
    batches.push(items.slice(i, i + MAX_ITEMS_PER_BATCH));
  }
  
  const allResults: OutputEvent[] = [];
  for (let i = 0; i < batches.length; i++) {
    log.info(`Processing batch ${i + 1}/${batches.length} (${batches[i].length} items)`);
    const batchResults = await filterBatch(model, batches[i], input.query);
    allResults.push(...batchResults);
    await Actor.pushData(batchResults);
    log.info(`Pushed ${batchResults.length} items from batch ${i + 1} to dataset`);
  }
  
  return allResults;
}

function repairTruncatedJson(text: string): { results: OutputEvent[] } | null {
  const startIdx = text.indexOf('{"results":');
  if (startIdx === -1) return null;

  const content = text.substring(startIdx);
  const itemBoundaries: number[] = [];

  let inString = false;
  let escaped = false;
  let depth = 0;

  for (let i = 0; i < content.length; i++) {
    const ch = content[i];

    if (escaped) {
      escaped = false;
      continue;
    }

    if (ch === '\\') {
      escaped = true;
      continue;
    }

    if (ch === '"') {
      inString = !inString;
      continue;
    }

    if (inString) continue;

    if (ch === '{') {
      depth++;
    } else if (ch === '}') {
      depth--;
      if (depth === 1) {
        itemBoundaries.push(i);
      }
    }
  }

  for (let i = itemBoundaries.length - 1; i >= 0; i--) {
    const candidate = content.substring(0, itemBoundaries[i] + 1) + ']}';
    try {
      return JSON.parse(candidate) as { results: OutputEvent[] };
    } catch {
      continue;
    }
  }

  return null;
}

async function filterBatch(
  model: string,
  items: OutputEvent[],
  query?: string,
): Promise<OutputEvent[]> {
  const system = buildSystemPrompt();
  const userContent = query
    ? buildUserPrompt(query, items)
    : buildNoQueryPrompt(items);

  const promptSize = system.length + userContent.length;
  const estimatedTokens = estimatePromptTokens(system) + estimatePromptTokens(userContent);

  log.info('Items sent to AI:');
  for (const item of items) {
    log.info(`  - ${item.name} (tags: ${item.tags.length > 0 ? item.tags.join(', ') : 'none'}) — ${item.date.start} — ${item.location.city}, ${item.location.country}`);
  }

  log.info(
    `Calling ${model} via OpenRouter with ${items.length} items, ~${estimatedTokens} estimated prompt tokens (${Math.round(promptSize / 1024)} KB)`,
  );

  const token = getApifyToken();

  const startTime = Date.now();
  let response;

  try {
    response = await fetch('https://openrouter.apify.actor/api/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`,
      },
      body: JSON.stringify({
        model,
        temperature: 0.2,
        max_tokens: 4096,
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: userContent },
        ],
      }),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    log.error(`OpenRouter API call failed after ${Date.now() - startTime}ms: ${message}`);
    throw err;
  }

  if (!response.ok) {
    const errorText = await response.text().catch(() => 'Unknown error');
    throw new Error(`OpenRouter API error: ${response.status} ${response.statusText} - ${errorText}`);
  }

  const elapsed = Date.now() - startTime;
  const result = await response.json() as Record<string, unknown>;
  const choices = result.choices as { message?: { content?: string }; finish_reason?: string }[] | undefined;
  const choice = choices?.[0];
  const finishReason = choice?.finish_reason || 'unknown';
  const usage = result.usage as { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number } | undefined;

  if (usage) {
    log.info(`OpenRouter response in ${elapsed}ms — finish_reason: ${finishReason}, prompt_tokens: ${usage.prompt_tokens}, completion_tokens: ${usage.completion_tokens}, total: ${usage.total_tokens}`);
  } else {
    log.info(`OpenRouter response in ${elapsed}ms — finish_reason: ${finishReason} (no usage data returned)`);
  }

  if (finishReason === 'length') {
    log.error(`Response truncated (finish_reason=length). Batch of ${items.length} items was too large.`);
    throw new Error(`OpenRouter response truncated. Reduce batch size from ${items.length} to ${Math.max(3, Math.floor(items.length / 2))} items.`);
  }

  const raw = choice?.message?.content?.trim();
  if (!raw) {
    if (finishReason === 'stop' || finishReason === 'length') {
      throw new Error(`OpenRouter returned empty message content (finish_reason: ${finishReason})`);
    }
    log.warning(`OpenRouter returned empty content (finish_reason: ${finishReason})`);
    return [];
  }

  log.info(`Raw response (${raw.length} chars):`);
  log.info(raw);

  let parsed: { results: OutputEvent[] };
  try {
    parsed = JSON.parse(raw);
  } catch (parseErr) {
    log.warning(`Failed to parse OpenRouter response as JSON. Parse error: ${parseErr instanceof Error ? parseErr.message : String(parseErr)}`);
    
    let cleaned = raw;
    
    if (cleaned.includes('```json')) {
      log.info('Response contains markdown code fences, extracting JSON...');
      const jsonMatch = cleaned.match(/```json\s*([\s\S]*?)```/);
      if (jsonMatch) {
        cleaned = jsonMatch[1];
      } else {
        const genericMatch = cleaned.match(/```\s*([\s\S]*?)```/);
        if (genericMatch) {
          cleaned = genericMatch[1];
        }
      }
    } else if (cleaned.includes('```')) {
      log.info('Response contains generic code fences, extracting JSON...');
      const genericMatch = cleaned.match(/```\s*([\s\S]*?)```/);
      if (genericMatch) {
        cleaned = genericMatch[1];
      }
    }
    
    cleaned = cleaned.trim();
    
    try {
      parsed = JSON.parse(cleaned);
      log.info('Successfully parsed JSON after cleaning');
    } catch {
      log.info('Attempting to extract JSON object from mixed content...');
      const jsonStart = cleaned.indexOf('{');
      const jsonEnd = cleaned.lastIndexOf('}');
      
      if (jsonStart !== -1 && jsonEnd !== -1 && jsonEnd > jsonStart) {
        const extracted = cleaned.substring(jsonStart, jsonEnd + 1);
        try {
          parsed = JSON.parse(extracted);
          log.info('Successfully extracted and parsed JSON object from mixed content');
        } catch {
          log.info('Extraction failed, attempting to repair truncated JSON...');
          
          const repaired = repairTruncatedJson(cleaned);
          if (repaired) {
            log.info('Successfully repaired and parsed truncated JSON');
            parsed = repaired;
          } else {
            const snippet = extracted.length > 500 ? `${extracted.slice(0, 500)}...` : extracted;
            log.error(`Extraction parse failed`);
            log.error(`Extracted JSON snippet: ${snippet}`);
            log.error(`Raw response length: ${raw.length} chars, cleaned: ${cleaned.length} chars, extracted: ${extracted.length} chars`);
            throw new Error(`Failed to parse AI response as JSON`);
          }
        }
      } else {
        log.error('Could not find JSON object boundaries in response');
        log.error(`Raw response length: ${raw.length} chars`);
        throw new Error(`Failed to parse AI response: no valid JSON object found`);
      }
    }
  }

  if (!Array.isArray(parsed.results)) {
    const keys = Object.keys(parsed);
    log.warning(`OpenRouter response missing results array. Top-level keys: [${keys.join(', ')}]`);
    log.warning(`Full parsed response: ${JSON.stringify(parsed, null, 2)}`);
    return [];
  }

  const withName = parsed.results.filter((r) => r.name);
  const withoutName = parsed.results.length - withName.length;
  if (withoutName > 0) {
    log.warning(`OpenRouter returned ${withoutName} item(s) missing a name field — excluded`);
  }

  log.info('AI scored items:');
  for (const r of withName) {
    log.info(`  [${r.relevanceScore || '?'}/10] ${r.name} — ${r.reason}`);
  }

  const aboveThreshold = withName.filter((r) => (r.relevanceScore || 0) >= 5);
  const belowThreshold = withName.length - aboveThreshold.length;
  log.info(`After score filter (>=5): ${aboveThreshold.length} kept, ${belowThreshold} excluded`);

  return aboveThreshold;
}

export async function callOpenRouter(
  model: string,
  systemPrompt: string,
  userPrompt: string,
): Promise<string> {
  let token = process.env.APIFY_TOKEN;
  if (!token) {
    try {
      const auth = JSON.parse(readFileSync(join(homedir(), '.apify', 'auth.json'), 'utf-8')) as { token?: string };
      token = auth.token;
    } catch {
      // auth file not found - fall through
    }
  }
  if (!token) {
    throw new Error('No Apify token available. Set APIFY_TOKEN or run `apify login`.');
  }

  log.info('Calling OpenRouter API', { model });

  const response = await fetch('https://openrouter.apify.actor/api/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${token}`,
    },
    body: JSON.stringify({
      model,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
      temperature: 0.3,
    }),
  });

  if (!response.ok) {
    const errorText = await response.text().catch(() => 'Unknown error');
    throw new Error(`OpenRouter API error: ${response.status} ${response.statusText} - ${errorText}`);
  }

  const result = await response.json() as Record<string, unknown>;
  const choices = result.choices as { message?: { content?: string } }[] | undefined;
  const content = choices?.[0]?.message?.content;
  if (content) return content;
  throw new Error(`OpenRouter returned no recognizable content: ${JSON.stringify(result).slice(0, 1000)}`);
}

export function renderMarkdownSummary(results: OutputEvent[], query?: string): string {
  const lines: string[] = [];
  
  lines.push('# Event Finder Results');
  lines.push('');
  
  if (query) {
    lines.push(`**Query:** ${query}`);
    lines.push('');
  }
  
  lines.push(`**Total Results:** ${results.length}`);
  lines.push('');
  
  const events = results.filter((r) => r.type === 'event');
  const cfps = results.filter((r) => r.type === 'cfp');
  
  if (events.length > 0) {
    lines.push('## Events');
    lines.push('');
    for (const event of events) {
      lines.push(`### ${event.name}`);
      lines.push(`**Date:** ${event.date.start}${event.date.end && event.date.end !== event.date.start ? ` to ${event.date.end}` : ''}`);
      lines.push(`**Location:** ${event.location.city}, ${event.location.country}`);
      if (event.tags.length > 0) {
        lines.push(`**Tags:** ${event.tags.join(', ')}`);
      }
      lines.push(`**Relevance:** ${event.relevanceScore}/10`);
      lines.push(`**Why:** ${event.reason}`);
      lines.push(`**Link:** ${event.url}`);
      lines.push('');
    }
  }
  
  if (cfps.length > 0) {
    lines.push('## Open CFPs');
    lines.push('');
    for (const cfp of cfps) {
      lines.push(`### ${cfp.name}`);
      lines.push(`**Event Date:** ${cfp.date.start}${cfp.date.end && cfp.date.end !== cfp.date.start ? ` to ${cfp.date.end}` : ''}`);
      if (cfp.cfpDeadline) {
        lines.push(`**CFP Deadline:** ${cfp.cfpDeadline}`);
      }
      lines.push(`**Location:** ${cfp.location.city}, ${cfp.location.country}`);
      if (cfp.tags.length > 0) {
        lines.push(`**Tags:** ${cfp.tags.join(', ')}`);
      }
      lines.push(`**Relevance:** ${cfp.relevanceScore}/10`);
      lines.push(`**Why:** ${cfp.reason}`);
      if (cfp.cfpUrl) {
        lines.push(`**Submit:** ${cfp.cfpUrl}`);
      }
      lines.push(`**Event Link:** ${cfp.url}`);
      lines.push('');
    }
  }
  
  return lines.join('\n');
}

export async function generateSummary(
  results: OutputEvent[],
  query?: string,
): Promise<string> {
  if (results.length === 0) {
    return 'No results found for your search.';
  }
  
  const model = process.env.OPENROUTER_MODEL || 'deepseek/deepseek-v4-flash';
  
  const itemsJson = JSON.stringify(results.slice(0, 20), null, 2);
  
  const systemPrompt = `You are a concise research assistant. Summarize search results in 2-3 sentences. Highlight patterns, notable events, or key insights. Be factual and direct.`;
  
  const queryContext = query || 'No specific query provided';
  const userPrompt = `Summarize these event/CFP search results for the query: "${queryContext}"\n\n${itemsJson}\n\nWrite a 2-3 sentence summary highlighting the most relevant findings and any notable patterns.`;
  
  const maxRetries = 2;
  let lastError: string | undefined;
  
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      log.info(`Generating summary (attempt ${attempt})`, { model });
      
      const text = await callOpenRouter(model, systemPrompt, userPrompt);
      const cleaned = text.replace(/^```(?:md|markdown)?\s*/, '').replace(/\s*```$/, '').trim();
      
      return cleaned;
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
      log.warning(`Summary generation attempt ${attempt} failed`, { error: lastError });
    }
  }
  
  log.warning(`Summary generation failed after ${maxRetries} attempts: ${lastError}. Using fallback.`);
  
  const eventCount = results.filter((r) => r.type === 'event').length;
  const cfpCount = results.filter((r) => r.type === 'cfp').length;
  const avgScore = (results.reduce((sum, r) => sum + (r.relevanceScore || 0), 0) / results.length).toFixed(1);
  
  return `Found ${results.length} results (${eventCount} events, ${cfpCount} CFPs) with an average relevance score of ${avgScore}/10. Results span from ${results[0].date.start} to ${results[results.length - 1].date?.end || results[results.length - 1].date.start}.`;
}
