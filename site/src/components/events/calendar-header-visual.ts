// Browser-safe logic and client controller for the full-width interactive
// month calendar right at the top of /event-calendar/ (CalendarHeaderVisual.astro).
// Zero Node-only imports; all dynamic event text is inserted via textContent.
import { eventDedupKey } from "../../lib/events/auto-publish";
import { fetchSessionMe, type MicrosoftAccountType } from "../../lib/auth/session-client";
import { resolveCalendarCtaHref } from "../forms/account-submit-gate.client";
import { hasLoggedInCookie } from "../ui/header/account-slot";
import {
  CALENDAR_GOOGLE_ICS_URL,
  CALENDAR_OUTLOOK_365_URL,
  CALENDAR_OUTLOOK_COM_URL,
  CALENDAR_WEBCAL_URL,
} from "../info/links";
import { formatLabel, formatOf } from "./format";
import {
  denverDay,
  fetchLiveEventRecords,
  ICS_PATH_RE,
  isLiveEventRecord,
  liveEventTimestamps,
  liveShortPlace,
  liveWhenText,
  type HydrateLiveEventsOptions,
  type LiveEventRecord,
} from "./list-filter";

export type CalendarProvider = "google" | "apple" | "outlook";
export type CalendarView = "month" | "agenda";

export interface VisualEvent {
  id: string;
  title: string;
  day: string;
  startMs: number;
  endMs: number;
  dayLabel: string;
  time: string;
  shortTime: string;
  place: string | null;
  region: string;
  regionLabel: string;
  formatTag: string | null;
  url: string | null;
  icsPath: string | null;
}

export interface MonthCell {
  day: string;
  dateNum: number;
  monthShort: string;
  isFirstOfMonth: boolean;
  inMonth: boolean;
  isToday: boolean;
  isPast: boolean;
  events: VisualEvent[];
}

export interface ProviderMeta {
  label: string;
  ctaLabel: string;
  ctaHref: string;
  trackSource: string;
  statusBadge: string;
  note: string;
}

export const PROVIDER_ORDER: readonly CalendarProvider[] = ["google", "apple", "outlook"];

export const PROVIDER_META: Record<CalendarProvider, ProviderMeta> = {
  google: {
    label: "Google Calendar",
    ctaLabel: "Add to Google Calendar",
    ctaHref: CALENDAR_GOOGLE_ICS_URL,
    trackSource: "google-calendar",
    statusBadge: "Google Calendar",
    note: "Auto-syncs upcoming Colorado startup events into Google Calendar.",
  },
  apple: {
    label: "Apple / iCal",
    ctaLabel: "Subscribe in Apple / iCal",
    ctaHref: CALENDAR_WEBCAL_URL,
    trackSource: "ical",
    statusBadge: "Apple / iCal",
    note: "Subscribes via webcal:// on Mac, iPhone, iPad, or any iCal app.",
  },
  outlook: {
    label: "Outlook",
    ctaLabel: "Add to Outlook 365",
    ctaHref: CALENDAR_OUTLOOK_365_URL,
    trackSource: "outlook-365",
    statusBadge: "Outlook Calendar",
    note: "Works with Outlook 365 (work or school) and Outlook.com (personal).",
  },
};

export const MAX_CELL_PILLS = 3;
export const CONTINUATION_PILL_LABEL = "Cont.";

const DEFAULT_REGION_LABELS: ReadonlyMap<string, string> = new Map([
  ["photon-mountain", "Photon Mountain"],
  ["fluxon-ridge", "Fluxon Ridge"],
  ["plasma-prairie", "Plasma Prairie"],
  ["neuron-basin", "Neuron Basin"],
  ["graviton-upland", "Graviton Upland"],
  ["therma-mesa", "Therma Mesa"],
  ["zeolite-plateau", "Zeolite Plateau"],
]);

const ALL_DAY_SHORT_RE = /^all day$/i;

const MONTH_FORMAT = new Intl.DateTimeFormat("en-US", {
  timeZone: "UTC",
  month: "long",
  year: "numeric",
});

const MONTH_SHORT_FORMAT = new Intl.DateTimeFormat("en-US", {
  timeZone: "UTC",
  month: "short",
});

const DAY_MS = 86_400_000;

/**
 * Compacts a Mountain Time label for tight calendar pills:
 * "8:00 AM to 9:00 AM" -> "8am", "8:30 AM to 10:30 AM" -> "8:30am",
 * "All day, through Fri, May 14" -> "All day".
 */
export function compactTimeLabel(timeText: string): string {
  const trimmed = timeText.trim();
  if (/^all day/i.test(trimmed)) return "All day";
  const match = /^(\d{1,2}):(\d{2})\s*(AM|PM)/i.exec(trimmed);
  if (!match) return trimmed;
  const hour = match[1]!;
  const mins = match[2]!;
  const meridiem = match[3]!.toLowerCase();
  return mins === "00" ? `${hour}${meridiem}` : `${hour}:${mins}${meridiem}`;
}

/**
 * Returns the compact label shown inside a month-grid pill on `cellDay`.
 * Timed multi-day events show `shortTime` on their start day and "Cont." on
 * continuation days; all-day events keep "All day".
 */
export function pillTimeLabel(
  event: Pick<VisualEvent, "day" | "shortTime">,
  cellDay: string,
): string {
  if (cellDay <= event.day || ALL_DAY_SHORT_RE.test(event.shortTime.trim())) {
    return event.shortTime;
  }
  return CONTINUATION_PILL_LABEL;
}

/** Extracts YYYY-MM from a YYYY-MM-DD day string. */
export function monthKey(day: string): string {
  return day.slice(0, 7);
}

/** Formats YYYY-MM as e.g. "December 2026". */
export function monthLabel(ym: string): string {
  return MONTH_FORMAT.format(new Date(`${ym}-15T12:00:00Z`));
}

/** Formats YYYY-MM as e.g. "Dec". */
export function shortMonthLabel(ym: string): string {
  return MONTH_SHORT_FORMAT.format(new Date(`${ym}-15T12:00:00Z`));
}

/** Shifts YYYY-MM by `delta` calendar months, handling year rollover. */
export function shiftMonth(ym: string, delta: number): string {
  const [yearText, monthText] = ym.split("-");
  const year = Number(yearText);
  const month = Number(monthText);
  const shifted = new Date(Date.UTC(year, month - 1 + delta, 1));
  return `${shifted.getUTCFullYear()}-${String(shifted.getUTCMonth() + 1).padStart(2, "0")}`;
}

/** Returns sorted unique YYYY-MM values covered by events, always including `todayDay`'s month. */
export function availableMonths(events: readonly VisualEvent[], todayDay: string): string[] {
  const set = new Set<string>([monthKey(todayDay)]);
  for (const event of events) {
    for (const day of eventDays(event)) set.add(monthKey(day));
  }
  return [...set].sort();
}

/** Picks `todayDay`'s month if it has events, otherwise the first upcoming event's month, else `todayDay`'s month. */
export function pickInitialMonth(events: readonly VisualEvent[], todayDay: string): string {
  const todayMonth = monthKey(todayDay);
  if (events.some((e) => eventDays(e).some((d) => monthKey(d) === todayMonth))) return todayMonth;
  const upcoming = events.find((e) => eventDays(e).some((d) => d >= todayDay));
  if (upcoming) return monthKey(eventDays(upcoming).find((d) => d >= todayDay) ?? upcoming.day);
  return events.length > 0 ? monthKey(events[0]!.day) : todayMonth;
}

/** Returns the soonest event that has not ended by `nowMs`, or null. */
export function nextUpcomingEvent(events: readonly VisualEvent[], nowMs: number): VisualEvent | null {
  return events.find((e) => e.endMs > nowMs) ?? null;
}

const DAY_HEAD_FORMAT = new Intl.DateTimeFormat("en-US", {
  timeZone: "UTC",
  weekday: "short",
  month: "short",
  day: "numeric",
});

/** Formats a YYYY-MM-DD day key as e.g. "Tue, Dec 29". */
export function formatDayHeading(day: string): string {
  return DAY_HEAD_FORMAT.format(new Date(`${day}T12:00:00Z`));
}

/**
 * Returns every Mountain Time YYYY-MM-DD day an event spans. Uses `endMs - 1`
 * so exclusive midnight ends (including all-day events) do not spill onto the
 * next day.
 */
export function eventDays(event: Pick<VisualEvent, "day" | "startMs" | "endMs">): string[] {
  const days = [event.day];
  if (event.endMs <= event.startMs) return days;
  const lastDay = denverDay(event.endMs - 1);
  if (lastDay <= event.day) return days;
  let cursor = Date.parse(`${event.day}T12:00:00Z`) + DAY_MS;
  for (let i = 0; i < 60; i++) {
    const next = new Date(cursor).toISOString().slice(0, 10);
    if (next > lastDay) break;
    days.push(next);
    cursor += DAY_MS;
  }
  return days;
}

/** Builds a Monday-to-Sunday month grid (35 or 42 cells) populated with sorted day events. */
export function buildMonthGrid(ym: string, events: readonly VisualEvent[], todayDay: string): MonthCell[] {
  const [yearText, monthText] = ym.split("-");
  const year = Number(yearText);
  const monthIdx = Number(monthText) - 1;
  const firstOfMonth = Date.UTC(year, monthIdx, 1);
  const firstDow = new Date(firstOfMonth).getUTCDay(); // 0=Sun..6=Sat
  const startOffset = (firstDow + 6) % 7; // Monday=0..Sunday=6
  const daysInMonth = new Date(Date.UTC(year, monthIdx + 1, 0)).getUTCDate();
  const totalCells = startOffset + daysInMonth > 35 ? 42 : 35;

  const byDay = new Map<string, VisualEvent[]>();
  for (const event of events) {
    for (const activeDay of eventDays(event)) {
      let bucket = byDay.get(activeDay);
      if (!bucket) {
        bucket = [];
        byDay.set(activeDay, bucket);
      }
      bucket.push(event);
    }
  }
  for (const bucket of byDay.values()) {
    bucket.sort((a, b) => a.startMs - b.startMs || a.title.localeCompare(b.title));
  }

  const gridStart = firstOfMonth - startOffset * DAY_MS;
  const cells: MonthCell[] = [];
  for (let i = 0; i < totalCells; i++) {
    const dayDate = new Date(gridStart + i * DAY_MS);
    const day = dayDate.toISOString().slice(0, 10);
    const dateNum = dayDate.getUTCDate();
    cells.push({
      day,
      dateNum,
      monthShort: MONTH_SHORT_FORMAT.format(dayDate),
      isFirstOfMonth: dateNum === 1,
      inMonth: monthKey(day) === ym,
      isToday: day === todayDay,
      isPast: day < todayDay,
      events: byDay.get(day) ?? [],
    });
  }
  return cells;
}

function isProvider(value: string | undefined): value is CalendarProvider {
  return value === "google" || value === "apple" || value === "outlook";
}

export function safeHttpUrl(url: string | null): string | null {
  if (typeof url !== "string" || !url.trim()) return null;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "http:" || parsed.protocol === "https:" ? parsed.href : null;
  } catch {
    return null;
  }
}

export function safeIcsPath(path: string | null): string | null {
  if (typeof path !== "string") return null;
  return ICS_PATH_RE.test(path) ? path : null;
}

function visualEventDedupKey(ev: Pick<VisualEvent, "day" | "startMs" | "shortTime" | "title">): string {
  const startInput = ALL_DAY_SHORT_RE.test(ev.shortTime.trim())
    ? ev.day
    : new Date(ev.startMs).toISOString();
  return eventDedupKey(startInput, ev.title);
}

function readRegionLabels(root: HTMLElement): ReadonlyMap<string, string> {
  const raw = root.dataset.calRegionLabels;
  if (!raw) return DEFAULT_REGION_LABELS;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return DEFAULT_REGION_LABELS;
    const map = new Map(DEFAULT_REGION_LABELS);
    for (const [key, value] of Object.entries(parsed)) {
      if (typeof value === "string" && value.trim()) map.set(key, value.trim());
    }
    return map;
  } catch {
    return DEFAULT_REGION_LABELS;
  }
}

function safeLiveHttpsUrl(url: string | null): string | null {
  if (typeof url !== "string" || !url.trim()) return null;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" && !parsed.username && !parsed.password ? parsed.href : null;
  } catch {
    return null;
  }
}

/** Converts a live /api/events record into a VisualEvent for CalendarHeaderVisual. */
export function liveRecordToVisualEvent(
  raw: LiveEventRecord,
  regionLabels: ReadonlyMap<string, string> = DEFAULT_REGION_LABELS,
): VisualEvent | null {
  const { startMs, endMs, startDay, allDay } = liveEventTimestamps(raw);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) return null;

  const when = liveWhenText(raw.start, raw.end, allDay);
  const location = typeof raw.location === "string" && raw.location.trim() ? raw.location.trim() : null;
  const inPerson = Boolean(raw.inPerson);
  const formatTag = formatLabel(formatOf({ location, inPerson }));
  const rawPlace = location ? liveShortPlace(location) : null;
  const place = rawPlace && (!formatTag || rawPlace.toLowerCase() !== formatTag.toLowerCase()) ? rawPlace : null;

  let region = "";
  let regionLabel = "";
  if (inPerson && raw.region && raw.region !== "statewide" && raw.placement !== "statewide") {
    if (raw.region === "elsewhere") {
      region = "elsewhere";
      regionLabel = "Elsewhere in Colorado";
    } else if (regionLabels.has(raw.region)) {
      region = raw.region;
      regionLabel = regionLabels.get(raw.region)!;
    } else {
      region = "elsewhere";
      regionLabel = "Elsewhere in Colorado";
    }
  }

  return {
    id: raw.id,
    title: raw.title,
    day: startDay,
    startMs,
    endMs,
    dayLabel: when.day,
    time: when.time,
    shortTime: compactTimeLabel(when.time),
    place,
    region,
    regionLabel,
    formatTag,
    url: safeLiveHttpsUrl(typeof raw.url === "string" ? raw.url : null),
    icsPath: safeIcsPath(typeof raw.ics_path === "string" ? raw.ics_path : null),
  };
}

function parseEvents(root: HTMLElement): VisualEvent[] {
  const node = root.querySelector<HTMLScriptElement>('script[type="application/json"][data-cal-visual-events]');
  if (!node?.textContent) return [];
  try {
    const parsed: unknown = JSON.parse(node.textContent);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is VisualEvent => {
      return (
        Boolean(item) &&
        typeof item === "object" &&
        typeof (item as VisualEvent).id === "string" &&
        typeof (item as VisualEvent).day === "string" &&
        typeof (item as VisualEvent).title === "string" &&
        typeof (item as VisualEvent).startMs === "number" &&
        typeof (item as VisualEvent).endMs === "number"
      );
    });
  } catch {
    return [];
  }
}

function regionDotClass(region: string): string {
  return region ? `cal-pill__dot cal-dot--${region}` : "cal-pill__dot";
}

function buildDayCell(
  cell: MonthCell,
  selectedEventId: string | null,
  selectedDay: string | null,
  nowMs: number,
): HTMLDivElement {
  const el = document.createElement("div");
  const cls = ["cal-cell"];
  if (!cell.inMonth) cls.push("cal-cell--outside");
  if (cell.isToday) cls.push("cal-cell--today");
  if (cell.isPast) cls.push("cal-cell--past");
  if (cell.events.length > 0) cls.push("cal-cell--has-events");
  if (selectedDay && cell.day === selectedDay) cls.push("cal-cell--selected");
  el.className = cls.join(" ");
  el.dataset.calCellDay = cell.day;

  const numText = cell.isFirstOfMonth ? `${cell.monthShort} ${cell.dateNum}` : String(cell.dateNum);

  if (cell.events.length > 0) {
    const headBtn = document.createElement("button");
    headBtn.type = "button";
    headBtn.className = "cal-cell__head cal-cell__head--btn";
    headBtn.dataset.calDay = cell.day;
    headBtn.setAttribute("aria-pressed", selectedDay === cell.day ? "true" : "false");

    const numSpan = document.createElement("span");
    numSpan.className = cell.isToday ? "cal-cell__num cal-cell__num--today" : "cal-cell__num";
    numSpan.textContent = numText;
    headBtn.appendChild(numSpan);

    const srSuffix = document.createElement("span");
    srSuffix.className = "visually-hidden";
    srSuffix.textContent = `, ${cell.day}, ${cell.events.length} ${cell.events.length === 1 ? "event" : "events"}`;
    headBtn.appendChild(srSuffix);

    const mobileDots = document.createElement("span");
    mobileDots.className = "cal-cell__dots";
    mobileDots.setAttribute("aria-hidden", "true");
    const uniqueRegions: string[] = [];
    for (const ev of cell.events) {
      if (uniqueRegions.length >= 3) break;
      const key = ev.region || "";
      if (!uniqueRegions.includes(key)) uniqueRegions.push(key);
    }
    for (const region of uniqueRegions) {
      const dot = document.createElement("span");
      dot.className = regionDotClass(region);
      mobileDots.appendChild(dot);
    }
    if (cell.events.length > 1) {
      const count = document.createElement("span");
      count.className = "cal-cell__mobile-count";
      count.textContent = String(cell.events.length);
      mobileDots.appendChild(count);
    }
    headBtn.appendChild(mobileDots);
    el.appendChild(headBtn);
  } else {
    const head = document.createElement("div");
    head.className = "cal-cell__head";
    const numSpan = document.createElement("span");
    numSpan.className = cell.isToday ? "cal-cell__num cal-cell__num--today" : "cal-cell__num";
    numSpan.textContent = numText;
    head.appendChild(numSpan);
    el.appendChild(head);
  }

  if (cell.events.length > 0) {
    const list = document.createElement("div");
    list.className = "cal-cell__events";

    const visible = cell.events.slice(0, MAX_CELL_PILLS);
    for (const ev of visible) {
      const pill = document.createElement("button");
      pill.type = "button";
      const isPastEv = ev.endMs <= nowMs;
      pill.className = isPastEv ? "cal-pill cal-pill--past" : "cal-pill";
      pill.dataset.calEventId = ev.id;
      if (ev.region) pill.dataset.region = ev.region;
      pill.setAttribute("aria-pressed", ev.id === selectedEventId ? "true" : "false");

      const dot = document.createElement("span");
      dot.className = regionDotClass(ev.region);
      dot.setAttribute("aria-hidden", "true");
      pill.appendChild(dot);

      const timeSpan = document.createElement("span");
      timeSpan.className = "cal-pill__time";
      timeSpan.textContent = pillTimeLabel(ev, cell.day);
      pill.appendChild(timeSpan);

      const titleSpan = document.createElement("span");
      titleSpan.className = "cal-pill__title";
      titleSpan.textContent = ev.title;
      pill.appendChild(titleSpan);

      list.appendChild(pill);
    }

    const overflow = cell.events.length - visible.length;
    if (overflow > 0) {
      const more = document.createElement("button");
      more.type = "button";
      more.className = "cal-more";
      more.dataset.calMoreDay = cell.day;
      more.setAttribute("aria-label", `${overflow} more, show all ${cell.events.length} events on ${cell.day}`);
      more.textContent = `${overflow} more`;
      list.appendChild(more);
    }

    el.appendChild(list);
  }

  return el;
}

function buildDetailCard(event: VisualEvent, isPast: boolean): HTMLLIElement {
  const li = document.createElement("li");
  li.className = isPast ? "cal-detail-card cal-detail-card--past" : "cal-detail-card";
  if (event.region) li.dataset.region = event.region;

  const meta = document.createElement("p");
  meta.className = "cal-detail-card__when";
  meta.textContent = `${event.dayLabel} · ${event.time}`;
  li.appendChild(meta);

  const title = document.createElement("p");
  title.className = "cal-detail-card__title";
  title.textContent = event.title;
  li.appendChild(title);

  const tags = document.createElement("p");
  tags.className = "cal-detail-card__meta";
  if (event.place) {
    const placeSpan = document.createElement("span");
    placeSpan.textContent = event.place;
    tags.appendChild(placeSpan);
  }
  if (event.regionLabel) {
    const badge = document.createElement("span");
    badge.className = "cal-detail-badge";
    const swatch = document.createElement("span");
    swatch.className = regionDotClass(event.region);
    swatch.setAttribute("aria-hidden", "true");
    badge.appendChild(swatch);
    badge.appendChild(document.createTextNode(event.regionLabel));
    tags.appendChild(badge);
  }
  if (event.formatTag) {
    const fmt = document.createElement("span");
    fmt.className = "cal-detail-badge";
    fmt.textContent = event.formatTag;
    tags.appendChild(fmt);
  }
  if (tags.childNodes.length > 0) li.appendChild(tags);

  const actions = document.createElement("div");
  actions.className = "cal-detail-card__actions";
  const rsvpUrl = safeHttpUrl(event.url);
  if (rsvpUrl) {
    const rsvp = document.createElement("a");
    rsvp.className = "cal-detail-btn cal-detail-btn--primary";
    rsvp.href = rsvpUrl;
    rsvp.rel = "nofollow noopener";
    rsvp.textContent = "Event details & RSVP";
    actions.appendChild(rsvp);
  }
  const icsHref = safeIcsPath(event.icsPath);
  if (icsHref) {
    const ics = document.createElement("a");
    ics.className = "cal-detail-btn";
    ics.href = icsHref;
    ics.setAttribute("download", "");
    ics.dataset.calEventIcs = "";
    ics.textContent = "Add event (.ics)";
    actions.appendChild(ics);
  }
  if (actions.childNodes.length > 0) li.appendChild(actions);

  return li;
}

function buildAgendaRow(event: VisualEvent, isPast: boolean): HTMLLIElement {
  const li = document.createElement("li");
  li.className = isPast ? "cal-agenda-row cal-agenda-row--past" : "cal-agenda-row";
  if (event.region) li.dataset.region = event.region;

  const when = document.createElement("div");
  when.className = "cal-agenda-row__when";
  const dayP = document.createElement("p");
  dayP.className = "cal-agenda-row__day";
  dayP.textContent = event.dayLabel;
  when.appendChild(dayP);
  const timeP = document.createElement("p");
  timeP.className = "cal-agenda-row__time";
  timeP.textContent = event.time;
  when.appendChild(timeP);
  li.appendChild(when);

  const body = document.createElement("div");
  body.className = "cal-agenda-row__body";
  const titleP = document.createElement("p");
  titleP.className = "cal-agenda-row__title";
  const rowUrl = safeHttpUrl(event.url);
  if (rowUrl) {
    const a = document.createElement("a");
    a.href = rowUrl;
    a.rel = "nofollow noopener";
    a.textContent = event.title;
    titleP.appendChild(a);
  } else {
    titleP.textContent = event.title;
  }
  body.appendChild(titleP);

  const subParts: string[] = [];
  if (event.place) subParts.push(event.place);
  if (event.regionLabel) subParts.push(event.regionLabel);
  if (event.formatTag) subParts.push(event.formatTag);
  if (subParts.length > 0) {
    const subP = document.createElement("p");
    subP.className = "cal-agenda-row__sub";
    subP.textContent = subParts.join(" · ");
    body.appendChild(subP);
  }
  li.appendChild(body);

  const actions = document.createElement("div");
  actions.className = "cal-agenda-row__actions";
  const rowIcs = safeIcsPath(event.icsPath);
  if (rowIcs) {
    const ics = document.createElement("a");
    ics.className = "cal-detail-btn";
    ics.href = rowIcs;
    ics.setAttribute("download", "");
    ics.dataset.calEventIcs = "";
    ics.textContent = "Add (.ics)";
    actions.appendChild(ics);
  }
  li.appendChild(actions);

  return li;
}

export interface CalendarHeaderVisualHandle {
  hydrateLiveEvents: (opts?: HydrateLiveEventsOptions) => Promise<number>;
  mergeLiveEvents: (records: readonly LiveEventRecord[]) => number;
}

/** Wires provider switching, month/agenda navigation, event/day selection, and live event hydration for CalendarHeaderVisual. */
export function initCalendarHeaderVisual(
  root: HTMLElement,
  now: () => number = Date.now,
): CalendarHeaderVisualHandle {
  let currentNow = now();
  const todayDay = denverDay(currentNow);
  const regionLabels = readRegionLabels(root);

  let events = parseEvents(root).sort((a, b) => a.startMs - b.startMs || a.title.localeCompare(b.title));
  let byId = new Map(events.map((e) => [e.id, e]));
  let upcomingCount = events.filter((e) => e.endMs > currentNow).length;
  let defaultEvent: VisualEvent | null = nextUpcomingEvent(events, currentNow) ?? events[0] ?? null;
  let months = availableMonths(events, todayDay);
  let minMonth = months[0] ?? monthKey(todayDay);
  let maxMonth = months.at(-1) ?? monthKey(todayDay);

  const seenIds = new Set<string>();
  const seenKeys = new Set<string>();
  for (const ev of events) {
    seenIds.add(ev.id);
    seenKeys.add(visualEventDedupKey(ev));
  }

  const recomputeDerived = (nowMs: number) => {
    currentNow = nowMs;
    byId = new Map(events.map((e) => [e.id, e]));
    upcomingCount = events.filter((e) => e.endMs > nowMs).length;
    defaultEvent = nextUpcomingEvent(events, nowMs) ?? events[0] ?? null;
    months = availableMonths(events, todayDay);
    minMonth = months[0] ?? monthKey(todayDay);
    maxMonth = months.at(-1) ?? monthKey(todayDay);
  };

  let activeProvider: CalendarProvider = isProvider(root.dataset.provider) ? root.dataset.provider : "google";
  let activeView: CalendarView = "month";
  let currentMonth = pickInitialMonth(events, todayDay);
  let selectedEventId: string | null = defaultEvent?.id ?? null;
  let selectedDay: string | null = null;
  let hasNavigatedMonth = false;
  let linkedProviders: readonly string[] = [];
  let configuredProviders: Readonly<Record<string, boolean>> = {};
  let microsoftAccountType: MicrosoftAccountType = null;

  const oauthProviderFor = (provider: CalendarProvider): string =>
    provider === "outlook" ? "microsoft" : provider;

  const providerButtons = [...root.querySelectorAll<HTMLButtonElement>("[data-cal-provider]")];
  const primaryCta = root.querySelector<HTMLAnchorElement>("[data-cal-primary-cta]");
  const secondaryCta = root.querySelector<HTMLAnchorElement>("[data-cal-secondary-cta]");
  const providerBadge = root.querySelector<HTMLElement>("[data-cal-provider-badge]");
  const providerNote = root.querySelector<HTMLElement>("[data-cal-provider-note]");
  const subscribeLinks = [...root.querySelectorAll<HTMLAnchorElement>("[data-cal-link]")];
  const statusCount = root.querySelector<HTMLElement>("[data-cal-status-count]");

  const todayBtn = root.querySelector<HTMLButtonElement>("[data-cal-today]");
  const prevBtn = root.querySelector<HTMLButtonElement>("[data-cal-prev]");
  const nextBtn = root.querySelector<HTMLButtonElement>("[data-cal-next]");
  const monthEl = root.querySelector<HTMLElement>("[data-cal-month-label]");
  const jumpsContainer = root.querySelector<HTMLElement>("[data-cal-jumps], .cal-board__jumps");
  const viewButtons = [...root.querySelectorAll<HTMLButtonElement>("[data-cal-view]")];

  const monthPanel = root.querySelector<HTMLElement>("[data-cal-month-panel]");
  const agendaPanel = root.querySelector<HTMLElement>("[data-cal-agenda-panel]");
  const gridEl = root.querySelector<HTMLElement>("[data-cal-grid]");
  const agendaListEl = root.querySelector<HTMLElement>("[data-cal-agenda-list]");

  const detailHeading = root.querySelector<HTMLElement>("[data-cal-detail-heading]");
  const detailReset = root.querySelector<HTMLButtonElement>("[data-cal-detail-reset]");
  const detailList = root.querySelector<HTMLElement>("[data-cal-detail-list]");

  const renderProvider = () => {
    const meta = PROVIDER_META[activeProvider];
    root.dataset.provider = activeProvider;
    for (const btn of providerButtons) {
      btn.setAttribute("aria-pressed", btn.dataset.calProvider === activeProvider ? "true" : "false");
    }
    const loggedIn = hasLoggedInCookie(document.cookie);
    const msGated =
      activeProvider === "outlook" &&
      Boolean(primaryCta?.dataset.requireAccountHref?.trim()) &&
      (!loggedIn ||
        (configuredProviders.microsoft === true && !linkedProviders.includes("microsoft")));
    const smartOutlookUnlocked =
      activeProvider === "outlook" &&
      Boolean(primaryCta?.dataset.requireAccountHref?.trim()) &&
      !msGated &&
      (microsoftAccountType === "work" || microsoftAccountType === "personal");

    if (primaryCta) {
      const oauthProvider = oauthProviderFor(activeProvider);
      let directHref = meta.ctaHref;
      let label = meta.ctaLabel;
      let trackSource = meta.trackSource;
      if (msGated) {
        label = "Add to Outlook";
      } else if (smartOutlookUnlocked) {
        if (microsoftAccountType === "work") {
          directHref = CALENDAR_OUTLOOK_365_URL;
          label = "Add to Outlook 365";
          trackSource = "outlook-365";
        } else {
          directHref = CALENDAR_OUTLOOK_COM_URL;
          label = "Add to Outlook.com";
          trackSource = "outlook-com";
        }
      }
      primaryCta.dataset.submitDirectHref = directHref;
      const loginHref = primaryCta.dataset.requireAccountHref?.trim() ?? "";
      if (loginHref) {
        primaryCta.dataset.requireProvider = oauthProvider;
        const resolved = resolveCalendarCtaHref({
          directHref,
          loginHref,
          requiredProvider: oauthProvider,
          nextPath: primaryCta.dataset.requireProviderNext,
          loggedIn,
          linkedProviders,
          configuredProviders,
        });
        primaryCta.setAttribute("href", resolved);
      } else {
        primaryCta.setAttribute("href", directHref);
      }
      primaryCta.textContent = label;
      primaryCta.dataset.trackSource = trackSource;
    }
    if (secondaryCta) {
      secondaryCta.hidden = activeProvider !== "outlook" || msGated || smartOutlookUnlocked;
    }
    if (providerBadge) providerBadge.textContent = meta.statusBadge;
    if (providerNote) providerNote.textContent = meta.note;
    for (const link of subscribeLinks) {
      link.dataset.active = link.dataset.calLink === activeProvider ? "true" : "false";
    }
  };

  const renderMonthJumps = () => {
    if (!jumpsContainer) return;
    const existing = [...jumpsContainer.querySelectorAll<HTMLButtonElement>("[data-cal-jump-month]")];
    const existingMonths = existing.map((b) => b.dataset.calJumpMonth);
    const same =
      existingMonths.length === months.length &&
      existingMonths.every((ym, idx) => ym === months[idx]);
    if (same) return;
    const activeEl = document.activeElement;
    const focusedJump =
      activeEl instanceof HTMLButtonElement && jumpsContainer.contains(activeEl)
        ? activeEl.dataset.calJumpMonth
        : undefined;
    const fragment = document.createDocumentFragment();
    let restoreFocusBtn: HTMLButtonElement | null = null;
    for (const ym of months) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "cal-jump-pill";
      btn.dataset.calJumpMonth = ym;
      btn.setAttribute("aria-pressed", ym === currentMonth ? "true" : "false");
      btn.textContent = shortMonthLabel(ym);
      if (focusedJump && ym === focusedJump) restoreFocusBtn = btn;
      fragment.appendChild(btn);
    }
    jumpsContainer.replaceChildren(fragment);
    restoreFocusBtn?.focus();
  };

  const renderToolbar = () => {
    if (monthEl) monthEl.textContent = monthLabel(currentMonth);
    if (prevBtn) prevBtn.disabled = currentMonth <= minMonth;
    if (nextBtn) nextBtn.disabled = currentMonth >= maxMonth;
    renderMonthJumps();
    for (const btn of root.querySelectorAll<HTMLButtonElement>("[data-cal-jump-month]")) {
      btn.setAttribute("aria-pressed", btn.dataset.calJumpMonth === currentMonth ? "true" : "false");
    }
    for (const btn of viewButtons) {
      btn.setAttribute("aria-pressed", btn.dataset.calView === activeView ? "true" : "false");
    }
    if (monthPanel) monthPanel.hidden = activeView !== "month";
    if (agendaPanel) agendaPanel.hidden = activeView !== "agenda";
    if (statusCount) {
      statusCount.textContent = `${upcomingCount} upcoming`;
    }
  };

  const renderGrid = () => {
    if (!gridEl) return;
    const cells = buildMonthGrid(currentMonth, events, todayDay);
    const fragment = document.createDocumentFragment();
    for (const cell of cells) {
      fragment.append(buildDayCell(cell, selectedEventId, selectedDay, currentNow));
    }
    gridEl.replaceChildren(fragment);
  };

  const renderAgenda = () => {
    if (!agendaListEl) return;
    const monthEvents = events.filter((e) => eventDays(e).some((d) => monthKey(d) === currentMonth));
    if (monthEvents.length === 0) {
      const empty = document.createElement("li");
      empty.className = "cal-agenda-empty";
      empty.textContent = `No events are listed for ${monthLabel(currentMonth)}.`;
      agendaListEl.replaceChildren(empty);
      return;
    }
    const fragment = document.createDocumentFragment();
    for (const ev of monthEvents) {
      fragment.append(buildAgendaRow(ev, ev.endMs <= currentNow));
    }
    agendaListEl.replaceChildren(fragment);
  };

  const renderDetail = () => {
    if (!detailList) return;
    const isDefaultSelection = !selectedDay && selectedEventId === (defaultEvent?.id ?? null);
    if (detailReset) detailReset.hidden = isDefaultSelection;

    if (selectedDay) {
      const dayEvents = events.filter((e) => eventDays(e).includes(selectedDay!));
      if (detailHeading) {
        detailHeading.textContent = `${formatDayHeading(selectedDay)} · ${dayEvents.length} ${dayEvents.length === 1 ? "event" : "events"}`;
      }
      if (dayEvents.length === 0) {
        const empty = document.createElement("li");
        empty.className = "cal-detail-card cal-detail-card--empty";
        empty.textContent = "No events scheduled on this day.";
        detailList.replaceChildren(empty);
        return;
      }
      const fragment = document.createDocumentFragment();
      for (const ev of dayEvents) {
        fragment.append(buildDetailCard(ev, ev.endMs <= currentNow));
      }
      detailList.replaceChildren(fragment);
      return;
    }

    const picked = (selectedEventId ? byId.get(selectedEventId) : null) ?? defaultEvent;
    if (!picked) {
      if (detailHeading) detailHeading.textContent = "Selected event";
      const empty = document.createElement("li");
      empty.className = "cal-detail-card cal-detail-card--empty";
      empty.textContent = "No upcoming events are listed right now.";
      detailList.replaceChildren(empty);
      return;
    }
    if (detailHeading) {
      detailHeading.textContent = isDefaultSelection ? "Up next on the calendar" : "Selected event";
    }
    detailList.replaceChildren(buildDetailCard(picked, picked.endMs <= currentNow));
  };

  for (const btn of providerButtons) {
    btn.addEventListener("click", () => {
      if (!isProvider(btn.dataset.calProvider)) return;
      activeProvider = btn.dataset.calProvider;
      renderProvider();
    });
  }

  todayBtn?.addEventListener("click", () => {
    hasNavigatedMonth = true;
    currentMonth = monthKey(todayDay);
    activeView = "month";
    selectedDay = null;
    selectedEventId = defaultEvent?.id ?? null;
    renderToolbar();
    renderGrid();
    renderAgenda();
    renderDetail();
  });

  prevBtn?.addEventListener("click", () => {
    if (currentMonth <= minMonth) return;
    hasNavigatedMonth = true;
    currentMonth = shiftMonth(currentMonth, -1);
    renderToolbar();
    renderGrid();
    renderAgenda();
  });

  nextBtn?.addEventListener("click", () => {
    if (currentMonth >= maxMonth) return;
    hasNavigatedMonth = true;
    currentMonth = shiftMonth(currentMonth, 1);
    renderToolbar();
    renderGrid();
    renderAgenda();
  });

  const handleJumpMonth = (target: string | undefined) => {
    if (!target) return;
    hasNavigatedMonth = true;
    currentMonth = target;
    renderToolbar();
    renderGrid();
    renderAgenda();
  };

  if (jumpsContainer) {
    jumpsContainer.addEventListener("click", (event) => {
      if (!(event.target instanceof Element)) return;
      const btn = event.target.closest<HTMLButtonElement>("button[data-cal-jump-month]");
      handleJumpMonth(btn?.dataset.calJumpMonth);
    });
  } else {
    for (const btn of root.querySelectorAll<HTMLButtonElement>("[data-cal-jump-month]")) {
      btn.addEventListener("click", () => handleJumpMonth(btn.dataset.calJumpMonth));
    }
  }

  for (const btn of viewButtons) {
    btn.addEventListener("click", () => {
      const next = btn.dataset.calView;
      if (next !== "month" && next !== "agenda") return;
      activeView = next;
      renderToolbar();
    });
  }

  const findGridBtn = (attr: string, key: "calEventId" | "calMoreDay" | "calDay", value: string) => {
    if (!gridEl) return null;
    for (const candidate of gridEl.querySelectorAll<HTMLButtonElement>(`button[${attr}]`)) {
      if (candidate.dataset[key] === value) return candidate;
    }
    return null;
  };

  const findCellPill = (cellDay: string | undefined, eventId: string) => {
    if (!gridEl || !cellDay) return null;
    for (const cell of gridEl.querySelectorAll<HTMLElement>("[data-cal-cell-day]")) {
      if (cell.dataset.calCellDay !== cellDay) continue;
      for (const candidate of cell.querySelectorAll<HTMLButtonElement>("button[data-cal-event-id]")) {
        if (candidate.dataset.calEventId === eventId) return candidate;
      }
    }
    return null;
  };

  gridEl?.addEventListener("click", (event) => {
    if (!(event.target instanceof Element)) return;
    const pill = event.target.closest<HTMLButtonElement>("button[data-cal-event-id]");
    if (pill?.dataset.calEventId) {
      const id = pill.dataset.calEventId;
      const clickedCellDay = pill.closest<HTMLElement>("[data-cal-cell-day]")?.dataset.calCellDay;
      selectedDay = null;
      selectedEventId = id;
      renderGrid();
      renderDetail();
      (findCellPill(clickedCellDay, id) ?? findGridBtn("data-cal-event-id", "calEventId", id))?.focus();
      return;
    }
    const more = event.target.closest<HTMLButtonElement>("button[data-cal-more-day]");
    if (more?.dataset.calMoreDay) {
      const day = more.dataset.calMoreDay;
      selectedEventId = null;
      selectedDay = day;
      renderGrid();
      renderDetail();
      (findGridBtn("data-cal-more-day", "calMoreDay", day) ?? findGridBtn("data-cal-day", "calDay", day))?.focus();
      return;
    }
    const dayBtn = event.target.closest<HTMLButtonElement>("button[data-cal-day]");
    if (dayBtn?.dataset.calDay) {
      const day = dayBtn.dataset.calDay;
      selectedEventId = null;
      selectedDay = selectedDay === day ? null : day;
      if (!selectedDay) selectedEventId = defaultEvent?.id ?? null;
      renderGrid();
      renderDetail();
      findGridBtn("data-cal-day", "calDay", day)?.focus();
    }
  });

  detailReset?.addEventListener("click", () => {
    selectedDay = null;
    selectedEventId = defaultEvent?.id ?? null;
    renderGrid();
    renderDetail();
    const target =
      (selectedEventId ? findGridBtn("data-cal-event-id", "calEventId", selectedEventId) : null) ??
      todayBtn ??
      providerButtons[0];
    target?.focus();
  });

  const mergeLiveEvents = (records: readonly LiveEventRecord[]): number => {
    const mergeNow = now();
    const hadEventsInCurrentMonth = events.some((e) =>
      eventDays(e).some((d) => monthKey(d) === currentMonth),
    );
    const prevDefaultId = defaultEvent?.id ?? null;

    let added = 0;
    for (const raw of records) {
      if (!isLiveEventRecord(raw)) continue;
      const ev = liveRecordToVisualEvent(raw, regionLabels);
      if (!ev || ev.endMs <= mergeNow) continue;
      const key = visualEventDedupKey(ev);
      if (seenIds.has(ev.id) || seenKeys.has(key)) continue;
      seenIds.add(ev.id);
      seenKeys.add(key);
      events.push(ev);
      added++;
    }

    if (added > 0) {
      const activeEl = document.activeElement;
      let focusedCell: { cellDay: string | undefined; kind: "pill" | "more" | "day"; value: string } | null = null;
      if (activeEl instanceof HTMLButtonElement && gridEl?.contains(activeEl)) {
        const cellDay = activeEl.closest<HTMLElement>("[data-cal-cell-day]")?.dataset.calCellDay;
        if (activeEl.dataset.calEventId) {
          focusedCell = { cellDay, kind: "pill", value: activeEl.dataset.calEventId };
        } else if (activeEl.dataset.calMoreDay) {
          focusedCell = { cellDay, kind: "more", value: activeEl.dataset.calMoreDay };
        } else if (activeEl.dataset.calDay) {
          focusedCell = { cellDay, kind: "day", value: activeEl.dataset.calDay };
        }
      }

      events.sort((a, b) => a.startMs - b.startMs || a.title.localeCompare(b.title));
      recomputeDerived(mergeNow);
      if (!hasNavigatedMonth && !hadEventsInCurrentMonth) {
        currentMonth = pickInitialMonth(events, todayDay);
      }
      if (!selectedDay && selectedEventId === prevDefaultId) {
        selectedEventId = defaultEvent?.id ?? null;
      }
      renderToolbar();
      renderGrid();
      renderAgenda();
      renderDetail();

      if (focusedCell) {
        const restored =
          focusedCell.kind === "pill"
            ? (findCellPill(focusedCell.cellDay, focusedCell.value) ??
              findGridBtn("data-cal-event-id", "calEventId", focusedCell.value))
            : focusedCell.kind === "more"
              ? (findGridBtn("data-cal-more-day", "calMoreDay", focusedCell.value) ??
                findGridBtn("data-cal-day", "calDay", focusedCell.value))
              : findGridBtn("data-cal-day", "calDay", focusedCell.value);
        restored?.focus();
      }
    }
    return added;
  };

  const hydrateLiveEvents = async (opts: HydrateLiveEventsOptions = {}): Promise<number> => {
    const records = await fetchLiveEventRecords({
      endpoint: opts.endpoint,
      fetchImpl: opts.fetchImpl,
    });
    const added = mergeLiveEvents(records);
    if (added > 0) opts.onUpdate?.();
    return added;
  };

  let loadGeneration = 0;
  const loadProviderLinkState = () => {
    if (!primaryCta?.dataset.requireAccountHref?.trim()) return;
    const gen = ++loadGeneration;
    if (!hasLoggedInCookie(document.cookie)) {
      linkedProviders = [];
      configuredProviders = {};
      microsoftAccountType = null;
      return;
    }
    void fetchSessionMe().then((res) => {
      if (gen !== loadGeneration || !res.ok) return;
      if (!hasLoggedInCookie(document.cookie)) return;
      linkedProviders = res.linkedProviders ?? [];
      configuredProviders = res.configuredProviders ?? {};
      microsoftAccountType = res.microsoftAccountType ?? null;
      renderProvider();
    });
  };

  renderProvider();
  loadProviderLinkState();
  if (typeof window !== "undefined") {
    window.addEventListener("cs:auth-state", () => {
      loadProviderLinkState();
      renderProvider();
    });
  }
  renderToolbar();
  renderGrid();
  renderAgenda();
  renderDetail();

  return { hydrateLiveEvents, mergeLiveEvents };
}
