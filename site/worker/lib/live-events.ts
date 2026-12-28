// Merges static /data/events.json with live auto-published community events
// stored in D1 (event_submissions where status = 'published').
// Zero node:* imports; submitter_email is never selected or exposed.

import { REGION_IDS, type OpenEvent, type PlaceRegion } from "@cs/shared";

import { denverMidnight } from "../../src/components/dispatches/feed";
import { IN_PERSON, VIRTUAL } from "../../src/components/events/format";
import {
  DEFAULT_EVENT_DURATION_MS,
  eventDedupKey,
  formatDenverIso,
} from "../../src/lib/events/auto-publish";
import { sha256Hex } from "./auth";
import { errText } from "./errors";
import { loadOpenData, type OpenData } from "../mcp/data";

const DATE_ONLY_RE = /^\d{4}-\d{2}-\d{2}$/;
const UNSAFE_URL_CHAR_RE = /[\s"'<>\u0000-\u001f\u007f]/;
const REGION_SET = new Set<string>(REGION_IDS);

function safeCanonicalHttpsUrl(raw: string | null): string | null {
  if (!raw || UNSAFE_URL_CHAR_RE.test(raw)) return null;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === "https:" && !parsed.username && !parsed.password ? parsed.href : null;
  } catch {
    return null;
  }
}

export interface PublishedSubmissionRow {
  id: number;
  created_at: string;
  title: string;
  start_iso: string;
  end_iso: string | null;
  location: string | null;
  url: string | null;
  organizer: string;
  region: string;
}

const nextDay = (day: string) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

function eventStartsAt(e: Pick<OpenEvent, "start" | "allDay">): number {
  return DATE_ONLY_RE.test(e.start) ? Date.parse(denverMidnight(e.start)) : Date.parse(e.start);
}

function eventEndsAt(e: Pick<OpenEvent, "end" | "allDay">): number {
  return DATE_ONLY_RE.test(e.end) ? Date.parse(denverMidnight(nextDay(e.end))) : Date.parse(e.end);
}

/** Async WebCrypto twin of src/components/events/ics.ts eventSlug(). */
export async function eventSlugAsync(e: Pick<OpenEvent, "id" | "start">): Promise<string> {
  const hash = (await sha256Hex(e.id)).slice(0, 12);
  return `${e.start.slice(0, 10)}-${hash}`;
}

/** Projects one published D1 event_submissions row into a public OpenEvent. */
export function projectSubmissionToOpenEvent(row: PublishedSubmissionRow): OpenEvent | null {
  const title = row.title?.trim();
  const organizer = row.organizer?.trim();
  if (!title || !organizer) return null;

  const startMs = Date.parse(row.start_iso);
  if (Number.isNaN(startMs)) return null;

  const parsedEnd = row.end_iso ? Date.parse(row.end_iso) : Number.NaN;
  const endMs = !Number.isNaN(parsedEnd) && parsedEnd > startMs ? parsedEnd : startMs + DEFAULT_EVENT_DURATION_MS;

  const location = row.location?.trim() || null;
  const inPerson = location !== null && (!VIRTUAL.test(location) || IN_PERSON.test(location));
  const rawRegion = row.region?.trim() ?? "";
  const isStatewide = rawRegion === "statewide";
  const region: PlaceRegion = REGION_SET.has(rawRegion) ? (rawRegion as PlaceRegion) : "elsewhere";
  const placement: OpenEvent["placement"] =
    !inPerson || isStatewide ? "statewide" : region === "elsewhere" ? "elsewhere" : "inside";
  const url = safeCanonicalHttpsUrl(row.url);

  return {
    id: `community:${row.id}`,
    title,
    start: formatDenverIso(startMs),
    end: formatDenverIso(endMs),
    allDay: false,
    location,
    url,
    inPerson,
    region,
    placement,
    organizer,
    source_name: "Community submission",
    category: "community",
  };
}

/** Reads auto-published community events from D1 (never selecting submitter_email). */
export async function loadPublishedSubmissionEvents(
  db: D1Database | undefined,
  now: Date = new Date(),
): Promise<OpenEvent[]> {
  if (!db) return [];
  try {
    // Filter on effective end instant in SQL before LIMIT 200 so ended rows never starve upcoming events.
    const defaultDurationModifier = `+${Math.round(DEFAULT_EVENT_DURATION_MS / 1000)} seconds`;
    const res = await db
      .prepare(
        `SELECT id, created_at, title, start_iso, end_iso, location, url, organizer, region
         FROM event_submissions
         WHERE status = 'published'
           AND COALESCE(datetime(end_iso), datetime(start_iso, ?)) >= datetime(?)
         ORDER BY datetime(start_iso) ASC, id ASC
         LIMIT 200`,
      )
      .bind(defaultDurationModifier, now.toISOString())
      .all<PublishedSubmissionRow>();
    const nowMs = now.getTime();
    const out: OpenEvent[] = [];
    for (const row of res.results ?? []) {
      const event = projectSubmissionToOpenEvent(row);
      if (event && eventEndsAt(event) > nowMs) out.push(event);
    }
    return out;
  } catch (err) {
    console.error("live-events: D1 read failed:", errText(err));
    return [];
  }
}

/**
 * Merges static snapshot events and live community D1 events, filtering to
 * upcoming events only, deduplicating by (start day, normalized title) with
 * static curated entries winning ties, and sorting chronologically.
 */
export function mergeLiveEvents(
  staticEvents: readonly OpenEvent[],
  communityEvents: readonly OpenEvent[],
  now: Date = new Date(),
): OpenEvent[] {
  const nowMs = now.getTime();
  const seen = new Set<string>();
  const merged: OpenEvent[] = [];

  for (const source of [staticEvents, communityEvents]) {
    for (const ev of source) {
      const endMs = eventEndsAt(ev);
      if (Number.isNaN(endMs) || endMs <= nowMs) continue;
      const key = eventDedupKey(ev.start, ev.title);
      if (seen.has(key)) continue;
      seen.add(key);
      merged.push(ev);
    }
  }

  return merged.sort(
    (a, b) => eventStartsAt(a) - eventStartsAt(b) || a.title.localeCompare(b.title),
  );
}

/** Loads static /data/events.json merged with live published D1 events. */
export async function loadMergedOpenEvents(
  env: Pick<Env, "ASSETS" | "DB">,
  now: Date = new Date(),
): Promise<OpenEvent[]> {
  const [data, community] = await Promise.all([
    loadOpenData(env.ASSETS),
    loadPublishedSubmissionEvents(env.DB, now),
  ]);
  return mergeLiveEvents(data.events, community, now);
}

/** Returns a copy of OpenData with live published D1 events merged in. */
export async function withLiveEvents(
  data: OpenData,
  db: D1Database | undefined,
  now: Date = new Date(),
): Promise<OpenData> {
  const community = await loadPublishedSubmissionEvents(db, now);
  if (community.length === 0) return data;
  return { ...data, events: mergeLiveEvents(data.events, community, now) };
}
