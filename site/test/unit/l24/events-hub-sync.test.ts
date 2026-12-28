// Unit tests for scripts/events/sync-hub.mjs: verifies hub JSON merge,
// normalization ("" -> null, @-free IDs, dash cleaning), deduplication,
// cs_site_lint.py content gate filtering, --prebuild env gating, and fail-safe errors.
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import { HUB_EVENTS_URL, main, syncHub } from "../../../../scripts/events/sync-hub.mjs";

const ROOT = path.resolve(import.meta.dirname, "../../../..");
const made: string[] = [];
const tempDir = () => {
  const dir = mkdtempSync(path.join(tmpdir(), "cs-hub-"));
  made.push(dir);
  return dir;
};
afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const hasPython = spawnSync("python3", ["--version"]).status === 0;
const NOW = new Date("2026-10-18T18:00:00Z");

const baseSnapshot = () => ({
  source: "https://calendar.google.com/calendar/ical/example/public/basic.ics",
  fetchedAt: "2026-10-18T00:00:00.000Z",
  timeZone: "America/Denver",
  windowDays: 60,
  events: [
    {
      id: "gcal-1",
      title: "Founder Coffee, Denver",
      start: "2026-10-21T18:00:00-06:00",
      end: "2026-10-21T20:00:00-06:00",
      allDay: false,
      location: "Denver, CO",
      url: "https://lu.ma/founder-coffee",
      inPerson: true,
    },
  ],
});

const writeOut = (data = baseSnapshot()) => {
  const out = path.join(tempDir(), "upcoming.json");
  writeFileSync(out, JSON.stringify(data, null, 2));
  return out;
};

const jsonAnswer = (body: unknown, init: ResponseInit = {}) =>
  vi.fn(async () => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" }, ...init }));

const quiet = () => {};

describe("sync-hub", () => {
  it.skipIf(!hasPython)("merges valid hub events, normalizes nulls/IDs, dedups, and gates disallowed text", async () => {
    const out = writeOut();
    const fetchImpl = jsonAnswer({
      generatedAt: NOW.toISOString(),
      events: [
        // Duplicate day + title of existing gcal-1: skipped
        {
          id: "dup@example.org",
          title: "Founder Coffee - Denver!",
          start: "2026-10-21T18:00:00-06:00",
          end: "2026-10-21T20:00:00-06:00",
          allDay: false,
          location: "Denver, CO",
          url: "https://meetup.com/founder-coffee",
          inPerson: true,
        },
        // Clean new timed event with em dash & empty URL
        {
          id: "boulder@example.org",
          title: "Colorado AI Demo Night \u2014 Boulder",
          start: "2026-10-25T17:30:00-06:00",
          end: "2026-10-25T19:30:00-06:00",
          allDay: false,
          location: "",
          url: "",
          inPerson: false,
        },
        // Internal local path should be dropped by cs_site_lint.py
        {
          id: "bad-term",
          title: "Notes from /Users/someone/notes summit",
          start: "2026-10-26T10:00:00-06:00",
          end: "2026-10-26T12:00:00-06:00",
          allDay: false,
          location: "Denver, CO",
          url: "https://example.org/events/notes",
          inPerson: true,
        },
      ],
    });

    const code = await syncHub({ fetchImpl, now: NOW, out, repoRoot: ROOT, log: quiet });
    expect(code).toBe(0);
    expect(fetchImpl).toHaveBeenCalledWith(HUB_EVENTS_URL, expect.anything());

    const merged = JSON.parse(readFileSync(out, "utf8"));
    expect(merged.events).toHaveLength(2);
    expect(merged.events.map((e: { title: string }) => e.title)).toEqual([
      "Founder Coffee, Denver",
      "Colorado AI Demo Night, Boulder",
    ]);
    const added = merged.events[1];
    expect(added.id).toMatch(/^eventus-[0-9a-f]{16}$/);
    expect(added.location).toBeNull();
    expect(added.url).toBeNull();
  });

  it("skips in --prebuild unless WORKERS_CI=1 or CS_EVENTS_FETCH=1", async () => {
    const fetchImpl = jsonAnswer({ events: [] });
    const out = writeOut();
    expect(await main(["--prebuild"], {}, { fetchImpl, out, log: quiet })).toBe(0);
    expect(fetchImpl).not.toHaveBeenCalled();

    const code = await main(["--prebuild"], { WORKERS_CI: "1" }, { fetchImpl, now: NOW, out, repoRoot: ROOT, log: quiet });
    expect(fetchImpl).toHaveBeenCalledOnce();
    expect(code).toBe(0);
  });

  it("exits 3 and preserves snapshot when hub feed fails", async () => {
    const out = writeOut();
    const before = readFileSync(out, "utf8");
    const bad = vi.fn(async () => new Response("nope", { status: 502 }));
    expect(await syncHub({ fetchImpl: bad, now: NOW, out, repoRoot: ROOT, log: quiet })).toBe(3);
    expect(readFileSync(out, "utf8")).toBe(before);
  });

  it("exits 2 on unknown options", async () => {
    expect(await main(["--url", "https://example.org/events.json"], {}, { log: quiet })).toBe(2);
  });

  it("runs CLI entry point when path contains spaces", () => {
    const dir = path.join(tempDir(), "Colorado Startups Space");
    const eventsDir = path.join(dir, "scripts", "events", "lib");
    const canvasDir = path.join(dir, "scripts", "canvas", "lib");
    mkdirSync(eventsDir, { recursive: true });
    mkdirSync(canvasDir, { recursive: true });
    cpSync(path.join(ROOT, "scripts/events/sync-hub.mjs"), path.join(dir, "scripts/events/sync-hub.mjs"));
    cpSync(path.join(ROOT, "scripts/events/fetch-ics.mjs"), path.join(dir, "scripts/events/fetch-ics.mjs"));
    cpSync(path.join(ROOT, "scripts/events/lib"), eventsDir, { recursive: true });
    cpSync(path.join(ROOT, "scripts/canvas/lib"), canvasDir, { recursive: true });
    symlinkSync(path.join(ROOT, "node_modules"), path.join(dir, "node_modules"), "dir");
    const run = spawnSync("node", [path.join(dir, "scripts/events/sync-hub.mjs"), "--help"], { encoding: "utf8" });
    expect(run.status).toBe(0);
    expect(run.stdout).toContain("usage: node scripts/events/sync-hub.mjs [--prebuild]");
  });

  it.skipIf(!hasPython)("enriches both existing and newly merged hub events from data/events/venue-geo.json", async () => {
    const out = writeOut({
      ...baseSnapshot(),
      events: [
        {
          id: "existing-taft",
          title: "Existing Denver Event",
          start: "2026-10-21T18:00:00-06:00",
          end: "2026-10-21T20:00:00-06:00",
          allDay: false,
          location: "Taft, 675 15th Street, Suite 2300, Denver, Colorado, 80202, United States",
          url: "https://example.org/taft",
          inPerson: true,
        },
      ],
    });
    const fetchImpl = jsonAnswer({
      generatedAt: NOW.toISOString(),
      events: [
        {
          id: "new-broadmoor",
          title: "Colorado Springs Forum",
          start: "2026-10-24T09:00:00-06:00",
          end: "2026-10-24T11:00:00-06:00",
          allDay: false,
          location: "The Broadmoor, 1 Lake Avenue, Colorado Springs, CO 80906, United States",
          url: "https://example.org/broadmoor",
          inPerson: true,
        },
      ],
    });

    const code = await syncHub({ fetchImpl, now: NOW, out, repoRoot: ROOT, log: quiet });
    expect(code).toBe(0);
    const merged = JSON.parse(readFileSync(out, "utf8"));
    expect(merged.events).toHaveLength(2);
    expect(merged.events[0]).toMatchObject({
      region: "photon-mountain",
      placement: "inside",
      lat: 39.744105,
      lon: -104.993114,
    });
    expect(merged.events[1]).toMatchObject({
      region: "fluxon-ridge",
      placement: "surrounding",
      lat: 38.791728,
      lon: -104.847028,
    });
  });
});
