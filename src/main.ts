import { setTimeout as setTimeoutPromise } from 'node:timers/promises';

import { Actor, log } from 'apify';

import { filterWithAi, generateSummary, renderMarkdownSummary } from './ai.js';
import { fetchCfps, fetchEvents, preFilterCfps, preFilterEvents } from './fetcher.js';
import type { ActorInput, OutputEvent } from './types.js';

Actor.on('aborting', async () => {
  log.info('Actor abort requested, shutting down...');
  await setTimeoutPromise(1000);
  await Actor.exit();
});

await Actor.init();

const input = await Actor.getInput<ActorInput>();

if (!input) {
  log.error('No input provided. Create storage/key_value_stores/default/INPUT.json with your parameters.');
  await Actor.exit();
  process.exit(1);
}

const type = input.type || 'events';
const maxResults = input.maxResults || 10;

log.info('=== Event Finder Actor ===');
log.info(`Input config: type=${type}, query=${input.query ? `"${input.query}"` : '(none, dump mode)'}, dateFrom=${input.dateFrom || 'today'}, dateTo=${input.dateTo || 'unbounded'}, location=${input.location || 'any'}, maxResults=${maxResults}`);
log.info(`OpenRouter model: ${process.env.OPENROUTER_MODEL || 'deepseek/deepseek-v4-flash (default)'}`);

try {
  log.info(`Fetching ${type}...`);
  let preFiltered: OutputEvent[];

  if (type === 'cfps') {
    const raw = await fetchCfps();
    log.info(`Pre-filtering ${raw.length} CFPs...`);
    preFiltered = preFilterCfps(raw, {
      dateFrom: input.dateFrom,
      dateTo: input.dateTo,
      location: input.location,
    });
  } else {
    const raw = await fetchEvents();
    log.info(`Pre-filtering ${raw.length} events...`);
    preFiltered = preFilterEvents(raw, {
      dateFrom: input.dateFrom,
      dateTo: input.dateTo,
      location: input.location,
    });
  }

  log.info(`Pre-filtered: ${preFiltered.length} ${type}`);

  if (preFiltered.length === 0) {
    log.info('No items matched — returning empty dataset.');
    log.info('Tip: Try broadening the date range or removing the country filter.');
    await Actor.pushData({
      message: 'No items matched your query. Try broadening the date range or location.',
    });
    await Actor.exit();
    process.exit(0);
  }

  let results: OutputEvent[];

  if (input.query) {
    log.info(`Sending ${preFiltered.length} items to AI for filtering and ranking...`);
    const aiStart = Date.now();
    results = await filterWithAi(preFiltered, input);
    const aiElapsed = Date.now() - aiStart;
    log.info(`AI filtering completed in ${aiElapsed}ms`);

    if (results.length === 0) {
      log.info('AI returned no matching results. Try a different query or broader filters.');
    }

    const beforeCut = results.length;
    results.sort((a, b) => b.relevanceScore - a.relevanceScore);
    results = results.slice(0, maxResults);
    if (results.length < beforeCut) {
      log.info(`Trimmed from ${beforeCut} to top ${results.length} by relevanceScore (maxResults=${maxResults})`);
    }

    if (results.length > 0) {
      const scoreRange = `${results[results.length - 1].relevanceScore}–${results[0].relevanceScore}`;
      log.info(`Score range: ${scoreRange}, count: ${results.length}`);
    }
  } else {
    log.info('No query provided — using dump mode (sorted by date, no AI)');

    const sortKey = type === 'cfps' ? 'cfpDeadline' : 'date.start';
    results = preFiltered
      .sort((a, b) => {
        const aVal = sortKey === 'cfpDeadline' ? (a.cfpDeadline || '') : a.date.start;
        const bVal = sortKey === 'cfpDeadline' ? (b.cfpDeadline || '') : b.date.start;
        return aVal.localeCompare(bVal);
      })
      .slice(0, maxResults);
    results = results.map((r) => ({
      ...r,
      relevanceScore: 5,
      reason: 'No query provided — showing all matching items.',
    }));
    const sortLabel = sortKey === 'cfpDeadline' ? 'CFP deadline' : 'event date';
    log.info(`Dump mode: returning ${results.length} items sorted by ${sortLabel}`);
  }

  log.info(`Pushing ${results.length} result(s) to dataset...`);
  for (let i = 0; i < results.length; i++) {
    const item = results[i];
    log.debug(`[${i + 1}/${results.length}] Pushing: ${item.name} (score: ${item.relevanceScore})`);
    await Actor.pushData(item);
  }

  log.info('Generating AI summary...');
  const summary = await generateSummary(results, input.query);
  log.info(`Summary: ${summary}`);

  const markdown = renderMarkdownSummary(results, input.query);
  await Actor.setValue('summary.md', markdown, { contentType: 'text/markdown' });
  log.info('Markdown summary saved to summary.md');

  log.info('=== Summary ===');
  if (results.length > 0) {
    for (const r of results) {
      const typeLabel = r.type === 'event' ? 'Event' : 'CFP';
      const dateInfo = r.type === 'cfp' && r.cfpDeadline
        ? `CFP deadline: ${r.cfpDeadline}`
        : `${r.date.start}${r.date.end && r.date.end !== r.date.start ? ` to ${r.date.end}` : ''}`;
      log.info(`  [${r.relevanceScore}/10] ${r.name} (${typeLabel}) — ${dateInfo} — ${r.location.city}, ${r.location.country}`);
      if (r.reason) log.info(`       ${r.reason}`);
    }
  }
  log.info(`Total results: ${results.length}`);

  await Actor.exit();
} catch (err) {
  const message = err instanceof Error ? err.message : String(err);
  log.error(`Actor failed: ${message}`);
  if (err instanceof Error && err.stack) {
    log.debug(`Stack trace: ${err.stack}`);
  }
  log.exception(err instanceof Error ? err : new Error(String(err)), 'Actor failed');
  await Actor.exit();
  process.exit(1);
}
