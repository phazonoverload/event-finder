import { setTimeout } from 'node:timers/promises';

import { log } from 'apify';

import { getCountriesForRegion, isRegion, resolveCountryAlias } from './location.js';
import type { OutputEvent, RawCfp, RawEvent } from './types.js';

const EVENTS_URL = 'https://developers.events/all-events.json';
const CFPS_URL = 'https://developers.events/all-cfps.json';

function extractCountry(locationStr: string): string {
  const match = locationStr.match(/\((.+)\)$/);
  return match ? match[1] : '';
}

async function fetchWithRetry(url: string, retries = 1, backoffMs = 3000): Promise<Response> {
  log.debug(`Fetching ${url} (retries left: ${retries})`);
  const res = await fetch(url);
  if (!res.ok && retries > 0) {
    log.warning(`Fetch failed for ${url}: HTTP ${res.status} ${res.statusText}, retrying in ${backoffMs}ms...`);
    await setTimeout(backoffMs);
    return fetchWithRetry(url, retries - 1, backoffMs * 2);
  }
  if (!res.ok) {
    throw new Error(`Failed to fetch ${url}: ${res.status} ${res.statusText}`);
  }
  log.debug(`Fetch succeeded for ${url}: ${res.status}`);
  return res;
}

function timestampToIso(ts: number): string {
  return new Date(ts).toISOString().split('T')[0];
}

function parseDate(dateArr: number[]): { start: string; end: string } {
  if (!dateArr || dateArr.length === 0) {
    return { start: '', end: '' };
  }
  return {
    start: timestampToIso(dateArr[0]),
    end: dateArr.length > 1 ? timestampToIso(dateArr[1]) : timestampToIso(dateArr[0]),
  };
}

function parseLocation(locStr: string): { city: string; country: string } {
  const match = locStr.match(/\((.+)\)$/);
  if (match) {
    const city = locStr.replace(/\s*\(.+\)$/, '').trim();
    return { city, country: match[1] };
  }
  return { city: locStr, country: '' };
}

function isDateInRange(
  dateArr: number[],
  fromMs: number,
  toMs: number | null,
): boolean {
  for (const ts of dateArr) {
    if (ts >= fromMs && (toMs === null || ts <= toMs)) {
      return true;
    }
  }
  return false;
}

function isSingleDateInRange(
  ts: number,
  fromMs: number,
  toMs: number | null,
): boolean {
  return ts >= fromMs && (toMs === null || ts <= toMs);
}

function resolveLocationFilter(location: string | undefined): string[] | null {
  if (!location) return null;
  if (isRegion(location)) {
    return getCountriesForRegion(location) ?? null;
  }
  return [resolveCountryAlias(location)];
}

function matchesLocation(eventCountry: string, filter: string[]): boolean {
  return filter.some((c) => eventCountry.toLowerCase() === c.toLowerCase());
}

export async function fetchEvents(): Promise<RawEvent[]> {
  log.info('Fetching events from developers.events...');
  const res = await fetchWithRetry(EVENTS_URL);
  const data: RawEvent[] = await res.json();
  log.info(`Fetched ${data.length} events`);
  return data;
}

export async function fetchCfps(): Promise<RawCfp[]> {
  log.info('Fetching CFPs from developers.events...');
  const res = await fetchWithRetry(CFPS_URL);
  const data: RawCfp[] = await res.json();
  log.info(`Fetched ${data.length} CFPs`);
  return data;
}

export type FilterOptions = {
  dateFrom?: string;
  dateTo?: string;
  location?: string;
};

export function preFilterEvents(
  events: RawEvent[],
  options: FilterOptions,
): OutputEvent[] {
  const now = new Date();
  const fromMs = options.dateFrom
    ? new Date(options.dateFrom).getTime()
    : now.getTime();
  const toMs = options.dateTo ? new Date(options.dateTo).getTime() : null;

  const fromStr = options.dateFrom || now.toISOString().split('T')[0];
  const toStr = options.dateTo || 'no upper limit';
  const locationFilter = resolveLocationFilter(options.location);

  log.info(`Filtering events: date range [${fromStr} to ${toStr}]${locationFilter ? `, location: ${locationFilter.join(', ')}` : ''}`);

  let dateFilteredOut = 0;
  let locationFilteredOut = 0;
  const filtered: OutputEvent[] = [];

  for (const e of events) {
    if (!isDateInRange(e.date, fromMs, toMs)) {
      dateFilteredOut++;
      continue;
    }
    if (locationFilter && !matchesLocation(e.country, locationFilter)) {
      locationFilteredOut++;
      continue;
    }

    const parsed = parseDate(e.date);
    const loc = parseLocation(e.location);

    let cfpDeadline: string | null = null;
    let cfpUrl: string | null = null;

    if (e.cfp && e.cfp.untilDate) {
      cfpDeadline = timestampToIso(e.cfp.untilDate);
    }
    if (e.cfp && e.cfp.link) {
      cfpUrl = e.cfp.link;
    }

    filtered.push({
      name: e.name,
      type: 'event',
      date: parsed,
      location: loc,
      tags: e.tags || [],
      url: e.hyperlink,
      cfpDeadline,
      cfpUrl,
      relevanceScore: 0,
      reason: '',
    });
  }

  const keptPct = events.length > 0 ? ((filtered.length / events.length) * 100).toFixed(1) : '0.0';
  log.info(`Events pre-filter: ${events.length} total -> ${filtered.length} kept (${keptPct}%). Date-filtered out: ${dateFilteredOut}, location-filtered out: ${locationFilteredOut}`);

  return filtered;
}

export function preFilterCfps(
  cfps: RawCfp[],
  options: FilterOptions,
): OutputEvent[] {
  const now = new Date();
  const fromMs = options.dateFrom
    ? new Date(options.dateFrom).getTime()
    : now.getTime();
  const toMs = options.dateTo ? new Date(options.dateTo).getTime() : null;

  const fromStr = options.dateFrom || now.toISOString().split('T')[0];
  const toStr = options.dateTo || 'no upper limit';
  const locationFilter = resolveLocationFilter(options.location);

  log.info(`Filtering CFPs: CFP deadline range [${fromStr} to ${toStr}]${locationFilter ? `, location: ${locationFilter.join(', ')}` : ''}`);

  let dateFilteredOut = 0;
  let noDeadline = 0;
  let locationFilteredOut = 0;
  const filtered: OutputEvent[] = [];

  for (const c of cfps) {
    const ev = c.conf;

    if (!c.untilDate) {
      noDeadline++;
      continue;
    }

    if (!isSingleDateInRange(c.untilDate, fromMs, toMs)) {
      dateFilteredOut++;
      continue;
    }

    const eventCountry = extractCountry(ev.location);
    if (locationFilter && !matchesLocation(eventCountry, locationFilter)) {
      locationFilteredOut++;
      continue;
    }

    const parsed = parseDate(ev.date);
    const loc = parseLocation(ev.location);
    const cfpDeadline = timestampToIso(c.untilDate);

    filtered.push({
      name: ev.name,
      type: 'cfp',
      date: parsed,
      location: loc,
      tags: [],
      url: ev.hyperlink,
      cfpDeadline,
      cfpUrl: c.link,
      relevanceScore: 0,
      reason: '',
    });
  }

  const keptPct = cfps.length > 0 ? ((filtered.length / cfps.length) * 100).toFixed(1) : '0.0';
  log.info(`CFPs pre-filter: ${cfps.length} total -> ${filtered.length} kept (${keptPct}%). Deadline-filtered out: ${dateFilteredOut}, no deadline: ${noDeadline}, location-filtered out: ${locationFilteredOut}`);

  return filtered;
}
