// @vitest-environment jsdom
import { describe, expect, it } from "vitest";

import {
  availableMonths,
  buildMonthGrid,
  compactTimeLabel,
  eventDays,
  formatDayHeading,
  initCalendarHeaderVisual,
  monthKey,
  monthLabel,
  nextUpcomingEvent,
  pickInitialMonth,
  safeHttpUrl,
  safeIcsPath,
  shiftMonth,
  shortMonthLabel,
  type VisualEvent,
} from "../../../src/components/events/calendar-header-visual";
import {
  CALENDAR_GOOGLE_ICS_URL,
  CALENDAR_OUTLOOK_365_URL,
  CALENDAR_OUTLOOK_COM_URL,
  CALENDAR_WEBCAL_URL,
} from "../../../src/components/info/links";

const makeEvent = (over: Partial<VisualEvent>): VisualEvent => ({
  id: "ev-1",
  title: "Boulder Open Coffee Club",
  day: "2026-12-29",
  startMs: Date.parse("2026-12-29T15:00:00Z"),
  endMs: Date.parse("2026-12-29T16:00:00Z"),
  dayLabel: "Tue, Dec 29",
  time: "8:00 AM to 9:00 AM",
  shortTime: "8am",
  place: "Boulder",
  region: "neuron-basin",
  regionLabel: "Neuron Basin",
  formatTag: "In person",
  url: "https://luma.com/example",
  icsPath: "/events/2026-12-29-1234567890ab.ics",
  ...over,
});

const SAMPLE_EVENTS: VisualEvent[] = [
  makeEvent({ id: "ev-past", title: "Past Meetup", day: "2026-12-16", startMs: Date.parse("2026-12-16T15:00:00Z"), endMs: Date.parse("2026-12-16T16:00:00Z"), dayLabel: "Wed, Dec 16" }),
  makeEvent({ id: "ev-1", title: "Boulder Open Coffee Club", day: "2026-12-29" }),
  makeEvent({ id: "ev-2", title: "1 Million Cups Denver", day: "2026-12-30", startMs: Date.parse("2026-12-30T15:30:00Z"), endMs: Date.parse("2026-12-30T17:30:00Z"), dayLabel: "Wed, Dec 30", time: "8:30 AM to 10:30 AM", shortTime: "8:30am" }),
  makeEvent({ id: "ev-3", title: "Power Hour", day: "2026-12-30", startMs: Date.parse("2026-12-30T22:45:00Z"), endMs: Date.parse("2026-12-31T00:00:00Z"), dayLabel: "Wed, Dec 30", time: "3:45 PM to 5:00 PM", shortTime: "3:45pm" }),
  makeEvent({ id: "ev-4", title: "Evening Pitch", day: "2026-12-30", startMs: Date.parse("2026-12-30T23:30:00Z"), endMs: Date.parse("2026-12-31T01:00:00Z"), dayLabel: "Wed, Dec 30", time: "4:30 PM to 6:00 PM", shortTime: "4:30pm" }),
  makeEvent({ id: "ev-5", title: "Vibe AI Night", day: "2026-12-30", startMs: Date.parse("2026-12-31T00:00:00Z"), endMs: Date.parse("2026-12-31T02:00:00Z"), dayLabel: "Wed, Dec 30", time: "5:00 PM to 7:00 PM", shortTime: "5pm" }),
  makeEvent({ id: "ev-jan", title: "New Year Kickoff", day: "2027-01-06", startMs: Date.parse("2027-01-06T16:00:00Z"), endMs: Date.parse("2027-01-06T17:00:00Z"), dayLabel: "Wed, Jan 6", time: "9:00 AM to 10:00 AM", shortTime: "9am" }),
];

describe("calendar-header-visual pure helpers", () => {
  it("compacts time labels cleanly for month pills", () => {
    expect(compactTimeLabel("8:00 AM to 9:00 AM")).toBe("8am");
    expect(compactTimeLabel("8:30 AM to 10:30 AM")).toBe("8:30am");
    expect(compactTimeLabel("3:45 PM to 5:00 PM")).toBe("3:45pm");
    expect(compactTimeLabel("12:00 PM")).toBe("12pm");
    expect(compactTimeLabel("All day")).toBe("All day");
    expect(compactTimeLabel("All day, through Fri, May 14")).toBe("All day");
  });

  it("handles month formatting, rollover, and initial selection", () => {
    expect(monthKey("2026-12-29")).toBe("2026-12");
    expect(monthLabel("2026-12")).toBe("December 2026");
    expect(shortMonthLabel("2026-12")).toBe("Dec");
    expect(shiftMonth("2026-12", 1)).toBe("2027-01");
    expect(shiftMonth("2027-01", -1)).toBe("2026-12");
    expect(availableMonths(SAMPLE_EVENTS, "2026-12-28")).toEqual(["2026-12", "2027-01"]);
    expect(pickInitialMonth(SAMPLE_EVENTS, "2026-12-28")).toBe("2026-12");
    expect(pickInitialMonth([SAMPLE_EVENTS.at(-1)!], "2026-12-28")).toBe("2027-01");
    expect(nextUpcomingEvent(SAMPLE_EVENTS, Date.parse("2026-12-28T15:00:00Z"))?.id).toBe("ev-1");
  });

  it("validates external RSVP URLs and local .ics paths strictly", () => {
    expect(safeHttpUrl("https://luma.com/example")).toBe("https://luma.com/example");
    expect(safeHttpUrl("javascript:alert(1)")).toBeNull();
    expect(safeHttpUrl("data:text/html,<script>alert(1)</script>")).toBeNull();
    expect(safeHttpUrl("//evil.example/x")).toBeNull();
    expect(safeIcsPath("/events/2026-12-29-1234567890ab.ics")).toBe("/events/2026-12-29-1234567890ab.ics");
    expect(safeIcsPath("//evil.example/a.ics")).toBeNull();
    expect(safeIcsPath("/events/../secret.ics")).toBeNull();
    expect(safeIcsPath(null)).toBeNull();
  });

  it("spans multi-day events across active days without spilling past exclusive midnight ends", () => {
    const symposium = makeEvent({
      id: "ev-symp",
      title: "Rocky Mountain Cyberspace Symposium",
      day: "2027-02-08",
      startMs: Date.parse("2027-02-08T07:00:00Z"),
      endMs: Date.parse("2027-02-12T07:00:00Z"), // midnight MT Feb 12 exclusive
      dayLabel: "Mon, Feb 8",
      time: "All day, through Thu, Feb 11",
      shortTime: "All day",
    });
    expect(eventDays(symposium)).toEqual(["2027-02-08", "2027-02-09", "2027-02-10", "2027-02-11"]);
    expect(formatDayHeading("2027-02-10")).toBe("Wed, Feb 10");
    const grid = buildMonthGrid("2027-02", [symposium], "2027-02-01");
    for (const day of ["2027-02-08", "2027-02-09", "2027-02-10", "2027-02-11"]) {
      expect(grid.find((c) => c.day === day)?.events.map((e) => e.id)).toEqual(["ev-symp"]);
    }
    expect(grid.find((c) => c.day === "2027-02-12")?.events).toEqual([]);
  });

  it("builds a Monday-start month grid with overflow events attached", () => {
    const cells = buildMonthGrid("2026-12", SAMPLE_EVENTS, "2026-12-28");
    expect(cells).toHaveLength(35);
    expect(cells[0]?.day).toBe("2026-11-30"); // Monday before Dec 1, 2026
    expect(cells[1]?.day).toBe("2026-12-01");
    expect(cells[1]?.isFirstOfMonth).toBe(true);
    expect(cells.at(-1)?.day).toBe("2027-01-03"); // Sunday after Dec 31, 2026
    const today = cells.find((c) => c.day === "2026-12-28");
    expect(today?.isToday).toBe(true);
    const busy = cells.find((c) => c.day === "2026-12-30");
    expect(busy?.events).toHaveLength(4);
    expect(busy?.events.map((e) => e.id)).toEqual(["ev-2", "ev-3", "ev-4", "ev-5"]);
  });
});

describe("initCalendarHeaderVisual interactions", () => {
  const buildRoot = () => {
    const root = document.createElement("div");
    root.dataset.provider = "google";
    root.innerHTML = `
      <button type="button" data-cal-provider="google" aria-pressed="true">Google Calendar</button>
      <button type="button" data-cal-provider="apple" aria-pressed="false">Apple / iCal</button>
      <button type="button" data-cal-provider="outlook" aria-pressed="false">Outlook</button>
      <a data-cal-primary-cta href="${CALENDAR_GOOGLE_ICS_URL}">Add to Google Calendar</a>
      <a data-cal-secondary-cta href="${CALENDAR_OUTLOOK_COM_URL}" hidden>Outlook.com</a>
      <p data-cal-provider-note></p>
      <span data-cal-provider-badge></span>
      <span data-cal-status-count></span>
      <a data-cal-link="google" data-active="true" href="${CALENDAR_GOOGLE_ICS_URL}">Google</a>
      <a data-cal-link="apple" data-active="false" href="${CALENDAR_WEBCAL_URL}">Apple</a>
      <a data-cal-link="outlook" data-active="false" href="${CALENDAR_OUTLOOK_365_URL}">Outlook</a>
      <button type="button" data-cal-today>Today</button>
      <button type="button" data-cal-prev>Prev</button>
      <button type="button" data-cal-next>Next</button>
      <p data-cal-month-label></p>
      <button type="button" data-cal-jump-month="2026-12">Dec</button>
      <button type="button" data-cal-jump-month="2027-01">Jan</button>
      <button type="button" data-cal-view="month" aria-pressed="true">Month</button>
      <button type="button" data-cal-view="agenda" aria-pressed="false">Agenda</button>
      <div data-cal-month-panel><div data-cal-grid></div></div>
      <div data-cal-agenda-panel hidden><ul data-cal-agenda-list></ul></div>
      <p data-cal-detail-heading></p>
      <button type="button" data-cal-detail-reset hidden>Reset</button>
      <ul data-cal-detail-list></ul>
      <script type="application/json" data-cal-visual-events>${JSON.stringify(SAMPLE_EVENTS)}</script>
    `;
    document.body.replaceChildren(root);
    return root;
  };

  it("switches provider theme, primary CTA, secondary Outlook.com CTA, and active link", () => {
    const root = buildRoot();
    initCalendarHeaderVisual(root, () => Date.parse("2026-12-28T15:00:00Z"));
    const cta = root.querySelector<HTMLAnchorElement>("[data-cal-primary-cta]")!;
    const secondary = root.querySelector<HTMLAnchorElement>("[data-cal-secondary-cta]")!;

    root.querySelector<HTMLButtonElement>('[data-cal-provider="apple"]')!.click();
    expect(root.dataset.provider).toBe("apple");
    expect(cta.href).toBe(CALENDAR_WEBCAL_URL);
    expect(cta.textContent).toBe("Subscribe in Apple / iCal");
    expect(secondary.hidden).toBe(true);
    expect(root.querySelector('[data-cal-link="apple"]')?.getAttribute("data-active")).toBe("true");

    root.querySelector<HTMLButtonElement>('[data-cal-provider="outlook"]')!.click();
    expect(root.dataset.provider).toBe("outlook");
    expect(cta.href).toBe(CALENDAR_OUTLOOK_365_URL);
    expect(cta.textContent).toBe("Add to Outlook 365");
    expect(secondary.hidden).toBe(false);
    expect(root.querySelector('[data-cal-link="outlook"]')?.getAttribute("data-active")).toBe("true");
  });

  it("navigates months, jumps to Today, and toggles between Month and Agenda views", () => {
    const root = buildRoot();
    initCalendarHeaderVisual(root, () => Date.parse("2026-12-28T15:00:00Z"));
    const label = root.querySelector<HTMLElement>("[data-cal-month-label]")!;
    expect(label.textContent).toBe("December 2026");

    root.querySelector<HTMLButtonElement>('[data-cal-jump-month="2027-01"]')!.click();
    expect(label.textContent).toBe("January 2027");
    expect(root.querySelector("[data-cal-agenda-list]")?.textContent).toContain("New Year Kickoff");

    root.querySelector<HTMLButtonElement>('[data-cal-view="agenda"]')!.click();
    expect(root.querySelector<HTMLElement>("[data-cal-month-panel]")!.hidden).toBe(true);
    expect(root.querySelector<HTMLElement>("[data-cal-agenda-panel]")!.hidden).toBe(false);

    root.querySelector<HTMLButtonElement>("[data-cal-today]")!.click();
    expect(label.textContent).toBe("December 2026");
    expect(root.querySelector<HTMLElement>("[data-cal-month-panel]")!.hidden).toBe(false);
    expect(root.querySelector<HTMLElement>("[data-cal-agenda-panel]")!.hidden).toBe(true);
  });

  it("updates the detail tray when clicking an event pill, +N more, or reset", () => {
    const root = buildRoot();
    initCalendarHeaderVisual(root, () => Date.parse("2026-12-28T15:00:00Z"));
    const detail = root.querySelector<HTMLElement>("[data-cal-detail-list]")!;
    const reset = root.querySelector<HTMLButtonElement>("[data-cal-detail-reset]")!;

    expect(detail.textContent).toContain("Boulder Open Coffee Club");
    expect(reset.hidden).toBe(true);

    const pill = root.querySelector<HTMLButtonElement>('button[data-cal-event-id="ev-2"]')!;
    pill.click();
    expect(document.activeElement?.getAttribute("data-cal-event-id")).toBe("ev-2");
    expect(detail.textContent).toContain("1 Million Cups Denver");
    expect(detail.querySelector("a[data-cal-event-ics]")?.getAttribute("href")).toBe(
      "/events/2026-12-29-1234567890ab.ics",
    );
    expect(reset.hidden).toBe(false);

    const more = root.querySelector<HTMLButtonElement>('button[data-cal-more-day="2026-12-30"]')!;
    expect(more.getAttribute("aria-label")).toMatch(/^1 more,/);
    more.click();
    expect(document.activeElement?.getAttribute("data-cal-more-day")).toBe("2026-12-30");
    expect(detail.querySelectorAll(".cal-detail-card")).toHaveLength(4);
    expect(root.querySelector("[data-cal-detail-heading]")?.textContent).toBe("Wed, Dec 30 · 4 events");

    reset.click();
    expect(document.activeElement?.getAttribute("data-cal-event-id")).toBe("ev-1");
    expect(detail.querySelectorAll(".cal-detail-card")).toHaveLength(1);
    expect(detail.textContent).toContain("Boulder Open Coffee Club");
    expect(reset.hidden).toBe(true);
  });
});
