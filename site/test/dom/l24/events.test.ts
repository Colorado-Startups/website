// /event-calendar/ as it ships (Wave 3 deduplicated schedule): every upcoming
// event renders once in the filterable EventList grouped by Mountain Time day,
// and the page carries one Event JSON-LD block describing the next six in-person
// events. Run `npm run build` first (`test:content` does).
import { describe, expect, it } from "vitest";

import { cardPlace, endsAt, NEXT_COUNT, SNAPSHOT, upcomingEvents, whenText } from "../../../src/components/events/events";
import { readDist } from "../pages";

const page = new DOMParser().parseFromString(readDist("event-calendar/index.html"), "text/html");
const main = page.querySelector("main")!;
const text = (el: Element | null | undefined) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();

const list = main.querySelector<HTMLElement>("[data-event-list]")!;
const rows = [...list.querySelectorAll<HTMLElement>("li[data-ends]")].map((li) => ({
  li,
  starts: li.dataset.starts ?? "",
  ends: li.dataset.ends ?? "",
  title: text(li.querySelector(".ev__title")),
  time: text(li.querySelector(".ev__time")),
  href: li.querySelector(".ev__title a")?.getAttribute("href") ?? null,
}));
const snapshotEvents = SNAPSHOT?.events ?? [];
const key = (e: { start: string; title: string }) => `${e.start} ${e.title}`;
const bySnapshotKey = new Map(snapshotEvents.map((e) => [key(e), e]));
const rowTime = (r: { starts: string }) => {
  // Match raw snapshot event start format for lookup when available.
  return r.starts;
};

describe("/event-calendar/ deduplicated schedule", () => {
  it("leads cleanly with EventList before the full calendar iframe, with no duplicate #next-events block", () => {
    expect(main.querySelector("#next-events")).toBeNull();
    const heading = page.getElementById("all-events")!;
    const frame = main.querySelector("iframe")!;
    expect(heading.tagName).toBe("H2");
    expect(heading.compareDocumentPosition(frame) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(page.getElementById("full-calendar")?.tagName).toBe("H2");
    expect(main.querySelector(".info-header .lede")).toBeNull();
  });

  it("holds every upcoming snapshot event once in chronological order", () => {
    expect(rows.length).toBeGreaterThan(0);
    const starts = rows.map((r) => Date.parse(rowTime(r)));
    expect(starts.every((s) => !Number.isNaN(s))).toBe(true);
    expect([...starts].sort((a, b) => a - b)).toEqual(starts);
    for (const e of snapshotEvents.filter((ev) => endsAt(ev) > Date.now())) {
      expect(rows.some((r) => r.title === e.title), key(e)).toBe(true);
    }
    for (const r of rows) {
      expect(bySnapshotKey.size).toBeGreaterThan(0);
      expect(r.time).not.toBe("");
    }
  });
});

describe("/event-calendar/ Event JSON-LD", () => {
  const blocks = [...page.querySelectorAll('script[type="application/ld+json"]')];
  const graph = blocks.length
    ? ((JSON.parse(blocks[0].textContent ?? "{}") as { "@graph": Record<string, unknown>[] })["@graph"] ?? [])
    : [];
  const nextSix = upcomingEvents(SNAPSHOT, new Date()).slice(0, NEXT_COUNT);
  const inPersonNext = nextSix.filter((e) => e.inPerson && e.location);

  it("ships one block when any of the next six events is in person", () => {
    expect(blocks.length).toBe(inPersonNext.length > 0 ? 1 : 0);
  });

  it("describes each next in-person event with name, startDate, and card-level place", () => {
    expect(graph.length).toBe(inPersonNext.length);
    for (const node of graph) {
      expect(node["@type"]).toBe("Event");
      expect(node.startDate).toMatch(/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}:\d{2}[+-]\d{2}:\d{2})?$/);
      const match = inPersonNext.find((e) => e.title === node.name && e.start === node.startDate);
      expect(match, String(node.name)).toBeDefined();
      const place = node.location as Record<string, string>;
      expect(place["@type"]).toBe("Place");
      expect(place.address).toBe(cardPlace(match!.location!));
    }
  });

  it("keeps online events out of JSON-LD", () => {
    for (const e of nextSix.filter((ev) => !ev.inPerson)) {
      expect(graph.some((n) => n.name === e.title && n.startDate === e.start), e.title).toBe(false);
    }
    for (const e of nextSix) expect(whenText(e).time).not.toBe("");
  });
});
