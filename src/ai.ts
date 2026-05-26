import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

import { log } from 'apify';
import OpenAI from 'openai';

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

export async function filterWithAi(
  items: OutputEvent[],
  input: ActorInput,
): Promise<OutputEvent[]> {
  const apiKey = input.openrouterApiKey || process.env.OPENROUTER_API_KEY;
  if (!apiKey) {
    throw new Error(
      'OPENROUTER_API_KEY is required for AI filtering. Set it as an input field or environment variable.',
    );
  }

  const openai = new OpenAI({
    baseURL: 'https://openrouter.ai/api/v1',
    apiKey,
    defaultHeaders: {
      'HTTP-Referer': 'https://apify.com/kevinlewis/event-finder',
      'X-Title': 'Event Finder Actor',
    },
  });

  const model = findBestModel();
  const maxItemsPerBatch = 50;

  if (items.length > maxItemsPerBatch) {
    log.info(`Too many items (${items.length}) for single AI call, processing in batches of ${maxItemsPerBatch}...`);
    const allResults: OutputEvent[] = [];
    
    for (let i = 0; i < items.length; i += maxItemsPerBatch) {
      const batch = items.slice(i, i + maxItemsPerBatch);
      log.info(`Processing batch ${Math.floor(i / maxItemsPerBatch) + 1}/${Math.ceil(items.length / maxItemsPerBatch)} (${batch.length} items)...`);
      
      const batchResults = await filterBatch(openai, model, batch, input.query);
      allResults.push(...batchResults);
    }
    
    return allResults;
  }
  
  return filterBatch(openai, model, items, input.query);
}

async function filterBatch(
  openai: OpenAI,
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

  const startTime = Date.now();
  let response;

  try {
    response = await openai.chat.completions.create({
      model,
      max_tokens: 16384,
      temperature: 0.2,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: userContent },
      ],
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    log.error(`OpenRouter API call failed after ${Date.now() - startTime}ms: ${message}`);

    if (err instanceof OpenAI.APIError) {
      log.error(`  Status: ${err.status}, Type: ${err.type}, Code: ${err.code}`);
      if (err.status === 401) log.error('  -> Invalid API key. Check your OPENROUTER_API_KEY.');
      if (err.status === 402) log.error('  -> Insufficient credits. Top up at https://openrouter.ai.');
      if (err.status === 429) log.error('  -> Rate limited. Try a more expensive model with higher limits.');
    }

    throw err;
  }

  const elapsed = Date.now() - startTime;
  const choice = response.choices?.[0];
  const finishReason = choice?.finish_reason || 'unknown';
  const { usage } = response;

  if (usage) {
    log.info(`OpenRouter response in ${elapsed}ms — finish_reason: ${finishReason}, prompt_tokens: ${usage.prompt_tokens}, completion_tokens: ${usage.completion_tokens}, total: ${usage.total_tokens}`);
  } else {
    log.info(`OpenRouter response in ${elapsed}ms — finish_reason: ${finishReason} (no usage data returned)`);
  }

  if (finishReason === 'length') {
    log.warning('Response was truncated (finish_reason=length). Results may be incomplete. Consider reducing maxResults or the pre-filtered pool.');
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
          
          if (cleaned.endsWith('...') || cleaned.endsWith('"')) {
            log.info('Response appears truncated, attempting to close open strings and braces...');
            let repaired = cleaned;
            
            if (repaired.endsWith('"')) {
              repaired = `${repaired.slice(0, -1)}"]`;
            } else if (repaired.endsWith('...')) {
              repaired = `${repaired.slice(0, -3)}"]`;
            }
            
            const repairedStart = repaired.indexOf('{');
            const repairedEnd = repaired.lastIndexOf('}');
            if (repairedStart !== -1 && repairedEnd !== -1 && repairedEnd > repairedStart) {
              const repairedExtracted = repaired.substring(repairedStart, repairedEnd + 1);
              try {
                parsed = JSON.parse(repairedExtracted);
                log.info('Successfully repaired and parsed truncated JSON');
              } catch (repairErr) {
                log.error(`Repair parse failed: ${repairErr instanceof Error ? repairErr.message : String(repairErr)}`);
                const snippet = repairedExtracted.length > 500 ? `${repairedExtracted.slice(0, 500)}...` : repairedExtracted;
                log.error(`Repaired JSON snippet: ${snippet}`);
                throw new Error(`Failed to parse AI response as JSON: ${repairErr instanceof Error ? repairErr.message : String(repairErr)}`);
              }
            }
          }
          
          const snippet = extracted.length > 500 ? `${extracted.slice(0, 500)}...` : extracted;
          log.error(`Extraction parse failed`);
          log.error(`Extracted JSON snippet: ${snippet}`);
          log.error(`Raw response length: ${raw.length} chars, cleaned: ${cleaned.length} chars, extracted: ${extracted.length} chars`);
          throw new Error(`Failed to parse AI response as JSON`);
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
      max_tokens: 4096,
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
