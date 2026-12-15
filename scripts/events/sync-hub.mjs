#!/usr/bin/env node
// Merges upcoming Colorado startup events from the public Colorado-Startups/events
// hub feed into data/events/upcoming.json after running every candidate through
// 04_tools/cs_site_lint.py.
//
//   node scripts/events/sync-hub.mjs              merge into data/events/upcoming.json
//   node scripts/events/sync-hub.mjs --prebuild   run only on Workers Builds
//                                                 (WORKERS_CI=1) or CS_EVENTS_FETCH=1
//
// Zero URL inputs from CLI/env: fetches only the fixed public Pages JSON URL.
import { createHash } from "node:crypto";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  EXIT,
  MAX_FEED_BYTES,
  ROOT,
  SNAPSHOT_PATH,
  WINDOW_DAYS,
  dateIn,
  enrichEventWithVenueGeo,
  loadVenueGeo,
  writeSnapshot,
} from "./fetch-ics.mjs";
import { cleanText, cleanUrl, isInPerson } from "./lib/events.mjs";
import { CouldNotLint, dropReason, lintSources, termRuleIds } from "./lib/lint.mjs";

export const HUB_EVENTS_URL = "https://colorado-startups.github.io/events/events.json";

const DAY_MS = 86_400_000;
const FETCH_TIMEOUT_MS = 30_000;
const TIME_ZONE = "America/Denver";
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const DATE_TIME_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}[+-]\d{2}:\d{2}$/;
const USAGE = "usage: node scripts/events/sync-hub.mjs [--prebuild]";

class CouldNotSync extends Error {}

const normKey = (day, title) =>
  `${day}::${String(title ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()}`;

const startMs = (event) => Date.parse(DATE_RE.test(event.start) ? `${event.start}T00:00:00Z` : event.start);
const endMs = (event) => Date.parse(DATE_RE.test(event.end) ? `${event.end}T23:59:59Z` : event.end);

function stableHubId(title, start, suffix) {
  const hash = createHash("sha256").update(`${title}|${start}|${suffix}`).digest("hex").slice(0, 16);
  return `eventus-${hash}`;
}

async function fetchHubJson(url, fetchImpl) {
  let res;
  try {
    res = await fetchImpl(url, {
      redirect: "follow",
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      headers: {
        accept: "application/json",
        "user-agent": "coloradostartups.org event sync (+https://coloradostartups.org/event-calendar/)",
      },
    });
  } catch (err) {
    throw new CouldNotSync(`hub fetch failed (${err.message})`);
  }
  if (!res.ok) throw new CouldNotSync(`hub feed answered HTTP ${res.status}`);
  const type = res.headers.get("content-type") ?? "";
  if (type && !/(application\/json|text\/plain)/i.test(type)) {
    throw new CouldNotSync(`hub feed answered ${type}, expected JSON`);
  }
  const declared = Number(res.headers.get("content-length") ?? 0);
  if (declared > MAX_FEED_BYTES) throw new CouldNotSync(`hub feed is ${declared} bytes, over cap`);
  const text = await res.text();
  if (text.length > MAX_FEED_BYTES) throw new CouldNotSync("hub feed exceeded byte cap");
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new CouldNotSync("hub feed is not valid JSON");
  }
  if (!data || typeof data !== "object" || !Array.isArray(data.events)) {
    throw new CouldNotSync("hub JSON does not hold an events array");
  }
  return data.events;
}

function normalizeHubEvent(raw, fromMs, toMs) {
  if (!raw || typeof raw !== "object") return null;
  const title = cleanText(raw.title);
  if (!title) return null;
  const allDay = Boolean(raw.allDay);
  const start = String(raw.start ?? "").trim();
  const end = String(raw.end ?? "").trim() || start;
  if (allDay ? !DATE_RE.test(start) || !DATE_RE.test(end) : !DATE_TIME_RE.test(start) || !DATE_TIME_RE.test(end)) {
    return null;
  }
  const sMs = startMs({ start });
  const eMs = endMs({ end });
  if (Number.isNaN(sMs) || Number.isNaN(eMs) || eMs <= fromMs || sMs > toMs) return null;

  const location = cleanText(raw.location) || null;
  const url = raw.url ? cleanUrl(raw.url) : null;
  const description = cleanText(raw.description).slice(0, 1500);
  const inPerson = typeof raw.inPerson === "boolean" ? raw.inPerson : isInPerson(location);
  return {
    record: {
      id: stableHubId(title, start, url ?? location ?? ""),
      title,
      start,
      end,
      allDay,
      location,
      url,
      inPerson,
    },
    lintSource: { title, location, url, description },
  };
}

/** Filters hub events via cs_site_lint.py and merges new items into existing snapshot. */
export function mergeHubEvents(existing, hubEvents, { now, timeZone = TIME_ZONE, repoRoot = ROOT, python = "python3" }) {
  if (!existing || typeof existing !== "object" || !Array.isArray(existing.events)) {
    throw new CouldNotSync("existing snapshot does not hold an events array");
  }
  const fromMs = now.getTime();
  const toMs = fromMs + WINDOW_DAYS * DAY_MS;
  const seen = new Set(existing.events.map((e) => normKey(String(e.start ?? "").slice(0, 10), e.title)));

  const candidates = [];
  for (const raw of hubEvents) {
    const item = normalizeHubEvent(raw, fromMs, toMs);
    if (!item) continue;
    const key = normKey(item.record.start.slice(0, 10), item.record.title);
    if (seen.has(key)) continue;
    seen.add(key);
    candidates.push(item);
  }

  const dropped = [];
  const accepted = [];
  if (candidates.length > 0) {
    const findings = lintSources(
      candidates.map((c) => c.lintSource),
      { repoRoot, python, today: dateIn(now, timeZone) },
    );
    const terms = termRuleIds(repoRoot);
    candidates.forEach((item, i) => {
      const reason = dropReason(findings.get(String(i)) ?? [], terms);
      if (reason) dropped.push({ title: item.record.title, reason });
      else accepted.push(item.record);
    });
  }

  const venues = loadVenueGeo(repoRoot);
  const events = [
    ...existing.events.map((e) => enrichEventWithVenueGeo(e, venues)),
    ...accepted.map((e) => enrichEventWithVenueGeo(e, venues)),
  ].sort((a, b) => startMs(a) - startMs(b) || a.title.localeCompare(b.title));
  return {
    snapshot: { ...existing, fetchedAt: now.toISOString(), events },
    added: accepted.length,
    dropped,
  };
}

/** Fetches the public hub feed, gates each event, and merges into upcoming.json. */
export async function syncHub({
  fetchImpl = globalThis.fetch,
  now = new Date(),
  out = SNAPSHOT_PATH,
  python = "python3",
  repoRoot = ROOT,
  url = HUB_EVENTS_URL,
  log = console.log,
} = {}) {
  const keepNote = `Kept ${path.relative(repoRoot, out)} as it was.`;
  try {
    if (!existsSync(out)) throw new CouldNotSync(`${path.relative(repoRoot, out)} does not exist`);
    let existing;
    try {
      existing = JSON.parse(readFileSync(out, "utf8"));
    } catch {
      throw new CouldNotSync("existing snapshot is not valid JSON");
    }
    const hubEvents = await fetchHubJson(url, fetchImpl);
    const { snapshot, added, dropped } = mergeHubEvents(existing, hubEvents, { now, repoRoot, python });
    for (const d of dropped) log(`events: hub item left off the page: "${d.title}": ${d.reason}`);
    writeSnapshot(snapshot, out);
    log(`events: merged ${added} hub events (${snapshot.events.length} total); ${dropped.length} dropped by gate.`);
    return EXIT.OK;
  } catch (err) {
    if (err instanceof CouldNotSync || err instanceof CouldNotLint) {
      log(`events: hub sync skipped: ${err.message}. ${keepNote}`);
    } else {
      log(`events: hub sync skipped: ${err?.stack ?? err}. ${keepNote}`);
    }
    return EXIT.COULD_NOT_CHECK;
  }
}

export async function main(argv = process.argv.slice(2), env = process.env, deps = {}) {
  const log = deps.log ?? console.log;
  for (const arg of argv) {
    if (arg === "--help") {
      log(USAGE);
      return EXIT.OK;
    }
    if (arg !== "--prebuild") {
      log(`events: unknown option ${arg}. ${USAGE}`);
      return EXIT.USAGE;
    }
  }
  if (argv.includes("--prebuild") && env.WORKERS_CI !== "1" && env.CS_EVENTS_FETCH !== "1") {
    log("events: not on Workers Builds, skipping hub merge. Set CS_EVENTS_FETCH=1 to refresh it.");
    return EXIT.OK;
  }
  return syncHub({ ...deps, log });
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  process.exitCode = await main();
}
