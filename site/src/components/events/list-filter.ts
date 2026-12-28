// The filters on /event-calendar/'s full events list (EventList.astro): region,
// "This week", "Next 7 days" (step R1: the window a region's events count
// covers, so the count's link lands on the same events) and in person or online. They run on the visitor's clock with no
// page load, and the choice lives in the URL (?region=fluxon-ridge&when=week
// &type=online) so a filtered list can be shared. Past events drop out first
// through prune.ts's showNext, as the next-events cards do. Owner: L2a.
import { eventDedupKey } from "../../lib/events/auto-publish";
import { denverMidnight } from "../dispatches/feed";
import { CALENDAR_TIMEZONE } from "../info/links";
import { formatLabel, formatOf, formatTokens } from "./format";
import { showNext } from "./prune";

/** "Next 7 days": seven days of milliseconds from now. The map's events count uses it too (zone-counts.ts). */
export const WEEK_MS = 7 * 86_400_000;

/** The `when` value for the next seven days, the window the map's events count covers. */
export const NEXT_7_DAYS = "next-7-days";

/**
 * Whether an event that has not ended counts as "in the next 7 days" at
 * `now`: it starts before now plus WEEK_MS. The one rule for the map's count
 * (at build time) and this list's filter (on the visitor's clock).
 */
export function startsWithinWeek(startMs: number, now: number): boolean {
  return startMs < now + WEEK_MS;
}

export interface ListFilter {
  /** A region id, "elsewhere", or "" for every place. */
  region: string;
  /**
   * "week" for this week (today through Sunday, Mountain Time), NEXT_7_DAYS
   * for events that start within seven days of now, or "".
   */
  when: string;
  /** "in-person", "online", or "". A row matches when its data-type lists it. */
  type: string;
}

export const NO_FILTER: ListFilter = { region: "", when: "", type: "" };
const KEYS = ["region", "when", "type"] as const;

/** The filter a query string asks for. Values the form does not offer are dropped later. */
export function readFilter(search: string): ListFilter {
  const params = new URLSearchParams(search);
  return { region: params.get("region") ?? "", when: params.get("when") ?? "", type: params.get("type") ?? "" };
}

/** The query string for a filter: "" when nothing is set, so the plain URL stays plain. */
export function filterQuery(filter: ListFilter): string {
  const params = new URLSearchParams();
  for (const key of KEYS) if (filter[key]) params.set(key, filter[key]);
  const text = params.toString();
  return text ? `?${text}` : "";
}

const dayParts = new Intl.DateTimeFormat("en-US", {
  timeZone: CALENDAR_TIMEZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** The calendar day of an instant in Mountain Time, as YYYY-MM-DD. */
export function denverDay(ms: number): string {
  const parts = dayParts.formatToParts(new Date(ms));
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

/** The Sunday that ends the week holding `day` (weeks run Monday to Sunday). */
export function weekEnd(day: string): string {
  const noon = Date.parse(`${day}T12:00:00Z`);
  const weekday = new Date(noon).getUTCDay(); // 0 is Sunday
  return new Date(noon + ((7 - weekday) % 7) * 86_400_000).toISOString().slice(0, 10);
}

/**
 * Shows the events (li[data-ends]) that have not ended by `now` and match the
 * filter, hides the rest, hides each day ([data-day-group]) left empty, and
 * shows [data-list-none] when upcoming events exist but none match. Returns
 * how many show and how many have not ended.
 */
export function applyFilter(root: Element, filter: ListFilter, now: number): { shown: number; upcoming: number } {
  const upcoming = showNext(root, now, Number.POSITIVE_INFINITY);
  const lastDay = filter.when === "week" ? weekEnd(denverDay(now)) : "";
  const nextSeven = filter.when === NEXT_7_DAYS;
  let shown = 0;
  for (const li of root.querySelectorAll<HTMLElement>("li[data-ends]")) {
    if (li.hidden) continue;
    const match =
      (!filter.region || li.dataset.region === filter.region) &&
      // data-type lists every format a row has ("in-person online" for a hybrid event, L2b).
      (!filter.type || (li.dataset.type ?? "").split(" ").includes(filter.type)) &&
      (!lastDay || (li.dataset.day ?? "") <= lastDay) &&
      (!nextSeven || startsWithinWeek(Date.parse(li.dataset.starts ?? ""), now));
    li.hidden = !match;
    if (match) shown++;
  }
  for (const group of root.querySelectorAll<HTMLElement>("[data-day-group]")) {
    group.hidden = !group.querySelector("li[data-ends]:not([hidden])");
  }
  const none = root.querySelector<HTMLElement>("[data-list-none]");
  if (none) none.hidden = shown > 0 || upcoming === 0;
  return { shown, upcoming };
}

/** The status line under the chips. */
export function countText(shown: number, upcoming: number): string {
  if (shown === upcoming) return `Showing all ${upcoming} upcoming ${upcoming === 1 ? "event" : "events"}.`;
  return `Showing ${shown} of ${upcoming} upcoming events.`;
}

/** The filter the form shows. A group with no checked radio counts as unset. */
function formFilter(form: HTMLFormElement): ListFilter {
  const data = new FormData(form);
  return { region: String(data.get("region") ?? ""), when: String(data.get("when") ?? ""), type: String(data.get("type") ?? "") };
}

/** Checks the radio for each value in `filter`, or the group's "All" when the form has no such choice. */
function setForm(form: HTMLFormElement, filter: ListFilter): void {
  for (const key of KEYS) {
    const radios = [...form.querySelectorAll<HTMLInputElement>(`input[type="radio"][name="${key}"]`)];
    const pick = radios.find((r) => r.value === filter[key]) ?? radios.find((r) => r.value === "");
    if (pick) pick.checked = true;
  }
}

/**
 * Wires one list: reads the URL, filters, and filters again on every change,
 * writing the choice back to the URL with replaceState (the hash stays).
 * Returns a callback that re-applies the active filter without mutating the URL.
 */
export function initEventList(root: HTMLElement, now: () => number = Date.now): () => void {
  const form = root.querySelector<HTMLFormElement>("[data-list-filters]");
  const status = root.querySelector<HTMLElement>("[data-list-count]");
  const run = (writeUrl: boolean) => {
    const filter = form ? formFilter(form) : NO_FILTER;
    const { shown, upcoming } = applyFilter(root, filter, now());
    if (status) status.textContent = upcoming ? countText(shown, upcoming) : "";
    if (form) form.hidden = upcoming === 0;
    if (writeUrl) {
      const next = `${window.location.pathname}${filterQuery(filter)}${window.location.hash}`;
      const current = `${window.location.pathname}${window.location.search}${window.location.hash}`;
      if (next !== current) window.history.replaceState(window.history.state, "", next);
    }
  };
  if (form) {
    setForm(form, readFilter(window.location.search));
    form.addEventListener("change", () => run(true));
    form.addEventListener("submit", (event) => event.preventDefault());
    // The reset event fires before the radios change back; read them after.
    form.addEventListener("reset", () => setTimeout(() => run(true), 0));
  }
  root.querySelector("[data-list-clear]")?.addEventListener("click", () => {
    form?.reset();
  });
  run(false);
  return () => run(false);
}

const HTTPS_URL_RE = /^https:\/\/[^\s\u0000-\u001f\u007f]+$/;
export const ICS_PATH_RE = /^\/(?:api\/)?events\/\d{4}-\d{2}-\d{2}-[0-9a-f]{12}\.ics$/;
const STATE_ZIP_RE = /^[A-Z]{2}(?:\s+\d{5}(?:-\d{4})?)?$/;
const DATE_ONLY_RE = /^\d{4}-\d{2}-\d{2}$/;
const nextDayIso = (day: string) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
const SVG_NS = "http://www.w3.org/2000/svg";

const liveDayFormat = new Intl.DateTimeFormat("en-US", {
  timeZone: CALENDAR_TIMEZONE,
  weekday: "short",
  month: "short",
  day: "numeric",
});
const liveTimeFormat = new Intl.DateTimeFormat("en-US", {
  timeZone: CALENDAR_TIMEZONE,
  hour: "numeric",
  minute: "2-digit",
});

const plainSpaces = (s: string) => s.replace(/[\u202f\u00a0]/g, " ");

function liveAsDate(value: string): Date {
  return new Date(DATE_ONLY_RE.test(value) ? `${value}T12:00:00Z` : value);
}

function liveDateParts(start: string): { month: string; day: string; weekday: string } {
  const parts = liveDayFormat.formatToParts(liveAsDate(start));
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value ?? "";
  return { month: part("month"), day: part("day"), weekday: part("weekday") };
}

export function liveWhenText(start: string, end: string, allDay: boolean): { day: string; time: string } {
  const sDate = liveAsDate(start);
  const eDate = liveAsDate(end);
  const day = plainSpaces(liveDayFormat.format(sDate));
  const endDay = plainSpaces(liveDayFormat.format(eDate));
  if (allDay) return { day, time: start === end ? "All day" : `All day, through ${endDay}` };
  const sTime = plainSpaces(liveTimeFormat.format(sDate));
  const eTime = plainSpaces(liveTimeFormat.format(eDate));
  if (start === end) return { day, time: sTime };
  if (endDay === day) return { day, time: `${sTime} to ${eTime}` };
  return { day, time: `${sTime} to ${endDay}, ${eTime}` };
}

export function liveShortPlace(location: string): string {
  const parts = location
    .replace(/,\s*(?:USA|United States)$/i, "")
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);
  const state = parts.findIndex((p) => STATE_ZIP_RE.test(p));
  if (state < 1) return parts.join(", ");
  const city = parts[state - 1]!;
  const venue = parts[0]!;
  return state === 1 || /^\d/.test(venue) ? city : `${venue}, ${city}`;
}

export interface LiveEventRecord {
  id: string;
  title: string;
  start: string;
  end: string;
  allDay?: boolean;
  location?: string | null;
  url?: string | null;
  inPerson?: boolean;
  region?: string;
  placement?: string;
  ics_path?: string;
}

export interface HydrateLiveEventsOptions {
  endpoint?: string;
  now?: () => number;
  onUpdate?: () => void;
  fetchImpl?: typeof fetch;
}

export function liveEventTimestamps(raw: Pick<LiveEventRecord, "start" | "end" | "allDay">): {
  startMs: number;
  endMs: number;
  startDay: string;
  allDay: boolean;
} {
  const allDay = Boolean(raw.allDay);
  const startMs = DATE_ONLY_RE.test(raw.start) ? Date.parse(denverMidnight(raw.start)) : Date.parse(raw.start);
  const endMs = DATE_ONLY_RE.test(raw.end) ? Date.parse(denverMidnight(nextDayIso(raw.end))) : Date.parse(raw.end);
  const startDay = DATE_ONLY_RE.test(raw.start) ? raw.start : denverDay(startMs);
  return { startMs, endMs, startDay, allDay };
}

export function isLiveEventRecord(value: unknown): value is LiveEventRecord {
  if (!value || typeof value !== "object") return false;
  const r = value as Record<string, unknown>;
  return (
    typeof r.id === "string" &&
    r.id.length > 0 &&
    typeof r.title === "string" &&
    r.title.length > 0 &&
    typeof r.start === "string" &&
    typeof r.end === "string" &&
    !Number.isNaN(Date.parse(DATE_ONLY_RE.test(r.start) ? `${r.start}T12:00:00Z` : r.start)) &&
    !Number.isNaN(Date.parse(DATE_ONLY_RE.test(r.end) ? `${r.end}T12:00:00Z` : r.end))
  );
}

function readRegionMeta(root: HTMLElement): Map<string, { label: string; swatch: string }> {
  const map = new Map<string, { label: string; swatch: string }>();
  for (const input of root.querySelectorAll<HTMLInputElement>('input[type="radio"][name="region"]')) {
    const value = input.value;
    if (!value) continue;
    const labelEl = input.closest("label");
    const swatchEl = labelEl?.querySelector<HTMLElement>(".swatch");
    const swatch = swatchEl?.style.getPropertyValue("--swatch").trim() ?? "";
    const textSpan = labelEl?.querySelector<HTMLElement>("span:not(.swatch)");
    let label = value === "elsewhere" ? "Elsewhere in Colorado" : value.replaceAll("-", " ");
    if (textSpan) {
      const clone = textSpan.cloneNode(true) as HTMLElement;
      for (const hint of clone.querySelectorAll(".pick__hint")) hint.remove();
      const cleaned = clone.textContent?.trim();
      if (cleaned) label = cleaned;
    }
    map.set(value, { label, swatch });
  }
  return map;
}

function buildCalendarIcon(cidAttr: string | null): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 16 16");
  svg.setAttribute("width", "16");
  svg.setAttribute("height", "16");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  if (cidAttr) svg.setAttribute(cidAttr, "");
  const rect = document.createElementNS(SVG_NS, "rect");
  rect.setAttribute("x", "1.5");
  rect.setAttribute("y", "2.5");
  rect.setAttribute("width", "13");
  rect.setAttribute("height", "12");
  rect.setAttribute("rx", "1.5");
  rect.setAttribute("fill", "none");
  rect.setAttribute("stroke", "currentColor");
  if (cidAttr) rect.setAttribute(cidAttr, "");
  const path = document.createElementNS(SVG_NS, "path");
  path.setAttribute("d", "M1.5 6h13M5 1v3M11 1v3M8 8v5M5.5 10.5h5");
  path.setAttribute("fill", "none");
  path.setAttribute("stroke", "currentColor");
  if (cidAttr) path.setAttribute(cidAttr, "");
  svg.appendChild(rect);
  svg.appendChild(path);
  return svg;
}

function createEl<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  cidAttr: string | null,
  className?: string,
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (cidAttr) el.setAttribute(cidAttr, "");
  if (className) el.className = className;
  return el;
}

const inFlightLiveEvents = new Map<string, Promise<LiveEventRecord[]>>();

/**
 * Fetches live auto-published event records from /api/events. Concurrent calls
 * without a custom fetchImpl share one in-flight request per endpoint so
 * CalendarHeaderVisual and EventList avoid duplicate network fetches.
 */
export async function fetchLiveEventRecords(
  opts: Pick<HydrateLiveEventsOptions, "endpoint" | "fetchImpl"> = {},
): Promise<LiveEventRecord[]> {
  const fetchFn = opts.fetchImpl ?? globalThis.fetch;
  if (typeof fetchFn !== "function") return [];

  const endpoint = opts.endpoint ?? "/api/events";
  const useSharedCache = opts.fetchImpl === undefined;
  if (useSharedCache) {
    const pending = inFlightLiveEvents.get(endpoint);
    if (pending) return pending;
  }

  const request = (async (): Promise<LiveEventRecord[]> => {
    try {
      const res = await fetchFn(endpoint, {
        headers: { Accept: "application/json" },
      });
      if (!res.ok) return [];
      const payload: unknown = await res.json();
      const eventsRaw =
        payload && typeof payload === "object" && Array.isArray((payload as { events?: unknown }).events)
          ? (payload as { events: unknown[] }).events
          : null;
      return eventsRaw ? eventsRaw.filter(isLiveEventRecord) : [];
    } catch {
      return [];
    }
  })();

  if (useSharedCache) {
    inFlightLiveEvents.set(endpoint, request);
    void request.finally(() => {
      if (inFlightLiveEvents.get(endpoint) === request) {
        inFlightLiveEvents.delete(endpoint);
      }
    });
  }
  return request;
}

/**
 * Fetches live auto-published events from /api/events and merges any rows not
 * already rendered in the static HTML. Uses strict textContent DOM construction
 * and preserves Astro scoped CSS via the root element's data-astro-cid-* attr.
 */
export async function hydrateLiveEvents(
  root: HTMLElement,
  opts: HydrateLiveEventsOptions = {},
): Promise<number> {
  const eventsRaw = await fetchLiveEventRecords({ endpoint: opts.endpoint, fetchImpl: opts.fetchImpl });
  if (eventsRaw.length === 0) return 0;

  const cidAttr =
    [...root.attributes].find((a) => a.name.startsWith("data-astro-cid-"))?.name ?? null;
  const regionMeta = readRegionMeta(root);
  const nowMs = (opts.now ?? Date.now)();

  const seenIds = new Set<string>();
  const seenKeys = new Set<string>();
  for (const li of root.querySelectorAll<HTMLElement>("li[data-ends]")) {
    if (li.dataset.eventId) seenIds.add(li.dataset.eventId);
    const title = li.querySelector(".ev__title")?.textContent?.trim() ?? "";
    const existingStart = li.dataset.starts || li.dataset.day || "";
    if (existingStart && title) seenKeys.add(eventDedupKey(existingStart, title));
  }

  let added = 0;
  let daysList = root.querySelector<HTMLOListElement>("ol.evlist__days");

  for (const raw of eventsRaw) {
    const { startMs, endMs, startDay, allDay } = liveEventTimestamps(raw);
    if (endMs <= nowMs) continue;

    const key = eventDedupKey(raw.start, raw.title);
    if (seenIds.has(raw.id) || seenKeys.has(key)) continue;
    seenIds.add(raw.id);
    seenKeys.add(key);

    if (!daysList) {
      daysList = createEl("ol", cidAttr, "evlist__days");
      daysList.setAttribute("role", "list");
      const empty = root.querySelector("[data-events-empty]");
      if (empty?.parentNode) empty.parentNode.insertBefore(daysList, empty);
      else root.appendChild(daysList);
    }

    let dayGroup = [...daysList.querySelectorAll<HTMLElement>("[data-day-group]")].find(
      (g) => g.querySelector("h3 time")?.getAttribute("datetime") === startDay,
    );
    if (!dayGroup) {
      dayGroup = createEl("li", cidAttr, "day");
      dayGroup.setAttribute("data-day-group", "");
      const heading = createEl("h3", cidAttr, "day__date");
      const timeEl = createEl("time", cidAttr);
      timeEl.setAttribute("datetime", startDay);
      const parts = liveDateParts(raw.start);
      const wd = createEl("span", cidAttr, "day__weekday");
      wd.textContent = parts.weekday;
      const num = createEl("span", cidAttr, "day__num");
      num.textContent = parts.day;
      const mo = createEl("span", cidAttr, "day__month");
      mo.textContent = parts.month;
      timeEl.appendChild(wd);
      timeEl.appendChild(document.createTextNode(" "));
      timeEl.appendChild(num);
      timeEl.appendChild(document.createTextNode(" "));
      timeEl.appendChild(mo);
      heading.appendChild(timeEl);
      const dayEvents = createEl("ol", cidAttr, "day__events");
      dayEvents.setAttribute("role", "list");
      dayGroup.appendChild(heading);
      dayGroup.appendChild(dayEvents);

      const nextGroup = [...daysList.querySelectorAll<HTMLElement>("[data-day-group]")].find((g) => {
        const d = g.querySelector("h3 time")?.getAttribute("datetime") ?? "";
        return d > startDay;
      });
      if (nextGroup) daysList.insertBefore(dayGroup, nextGroup);
      else daysList.appendChild(dayGroup);
    }

    const dayEvents = dayGroup.querySelector<HTMLOListElement>("ol.day__events");
    if (!dayEvents) continue;

    const location = typeof raw.location === "string" && raw.location.trim() ? raw.location.trim() : null;
    const inPerson = Boolean(raw.inPerson);
    const format = formatOf({ location, inPerson });
    const formatTag = formatLabel(format);
    const typeTokens = formatTokens(format);
    const region =
      !inPerson || !raw.region || raw.placement === "statewide"
        ? ""
        : raw.region === "elsewhere"
          ? "elsewhere"
          : regionMeta.has(raw.region)
            ? raw.region
            : "elsewhere";
    const when = liveWhenText(raw.start, raw.end, allDay);
    const place = location ? liveShortPlace(location) : null;
    const shownPlace = place && (!formatTag || place.toLowerCase() !== formatTag.toLowerCase()) ? place : null;

    const li = createEl("li", cidAttr, "ev");
    li.setAttribute("data-event-id", raw.id);
    li.setAttribute("data-ends", new Date(endMs).toISOString());
    li.setAttribute("data-starts", new Date(startMs).toISOString());
    li.setAttribute("data-day", startDay);
    li.setAttribute("data-region", region);
    li.setAttribute("data-type", typeTokens);

    const timeP = createEl("p", cidAttr, "ev__time");
    const timeTag = createEl("time", cidAttr);
    timeTag.setAttribute("datetime", raw.start);
    timeTag.textContent = when.time;
    timeP.appendChild(timeTag);

    const body = createEl("div", cidAttr, "ev__body");
    const titleEl = createEl("h4", cidAttr, "ev__title");
    if (typeof raw.url === "string" && HTTPS_URL_RE.test(raw.url)) {
      const a = createEl("a", cidAttr);
      a.setAttribute("href", raw.url);
      a.setAttribute("rel", "nofollow noopener");
      a.textContent = raw.title;
      titleEl.appendChild(a);
    } else {
      titleEl.textContent = raw.title;
    }

    const whereP = createEl("p", cidAttr, "ev__where");
    if (shownPlace) {
      const placeSpan = createEl("span", cidAttr, "ev__place");
      placeSpan.textContent = shownPlace;
      whereP.appendChild(placeSpan);
    }
    if (region) {
      const rInfo = regionMeta.get(region) ?? {
        label: region === "elsewhere" ? "Elsewhere in Colorado" : region.replaceAll("-", " "),
        swatch: "",
      };
      const tag = createEl("span", cidAttr, "ev__tag");
      if (region !== "elsewhere" && rInfo.swatch) {
        const dot = createEl("span", cidAttr, "swatch");
        dot.style.setProperty("--swatch", rInfo.swatch);
        dot.setAttribute("aria-hidden", "true");
        tag.appendChild(dot);
      }
      const label = raw.placement === "surrounding" ? `${rInfo.label} (surrounding)` : rInfo.label;
      tag.appendChild(document.createTextNode(label));
      whereP.appendChild(tag);
    }
    if (formatTag) {
      const fTag = createEl("span", cidAttr, "ev__tag");
      fTag.setAttribute("data-format-tag", "");
      fTag.textContent = formatTag;
      whereP.appendChild(fTag);
    }

    body.appendChild(titleEl);
    body.appendChild(whereP);

    if (typeof raw.ics_path === "string" && ICS_PATH_RE.test(raw.ics_path)) {
      const addP = createEl("p", cidAttr, "ev__add");
      const addA = createEl("a", cidAttr);
      addA.setAttribute("href", raw.ics_path);
      addA.setAttribute("download", "");
      addA.setAttribute("data-add-ics", "");
      addA.appendChild(buildCalendarIcon(cidAttr));
      addA.appendChild(document.createTextNode("Add to calendar"));
      const sr = createEl("span", cidAttr, "visually-hidden");
      sr.textContent = `: ${raw.title}, ${when.day}`;
      addA.appendChild(sr);
      addP.appendChild(addA);
      body.appendChild(addP);
    }

    li.appendChild(timeP);
    li.appendChild(body);

    const nextRow = [...dayEvents.querySelectorAll<HTMLElement>("li[data-ends]")].find((row) => {
      const rowStart = Date.parse(row.dataset.starts ?? "");
      if (rowStart !== startMs) return rowStart > startMs;
      const rowTitle = row.querySelector(".ev__title")?.textContent?.trim() ?? "";
      return raw.title.localeCompare(rowTitle) < 0;
    });
    if (nextRow) dayEvents.insertBefore(li, nextRow);
    else dayEvents.appendChild(li);
    added++;
  }

  if (added > 0) opts.onUpdate?.();
  return added;
}
