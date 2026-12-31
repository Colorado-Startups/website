// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";

import {
  availableMonths,
  buildMonthGrid,
  compactTimeLabel,
  CONTINUATION_PILL_LABEL,
  eventDays,
  formatDayHeading,
  initCalendarHeaderVisual,
  liveRecordToVisualEvent,
  monthKey,
  monthLabel,
  nextUpcomingEvent,
  pickInitialMonth,
  pillTimeLabel,
  safeHttpUrl,
  safeIcsPath,
  shiftMonth,
  shortMonthLabel,
  type VisualEvent,
} from "../../../src/components/events/calendar-header-visual";
import { fetchLiveEventRecords } from "../../../src/components/events/list-filter";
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

  it("returns shortTime on start day and continuation label on later days of timed multi-day events", () => {
    const timed = { day: "2027-02-08", shortTime: "8am" };
    expect(pillTimeLabel(timed, "2027-02-08")).toBe("8am");
    expect(pillTimeLabel(timed, "2027-02-09")).toBe(CONTINUATION_PILL_LABEL);
    expect(pillTimeLabel(timed, "2027-02-11")).toBe("Cont.");

    const allDay = { day: "2027-02-08", shortTime: "All day" };
    expect(pillTimeLabel(allDay, "2027-02-08")).toBe("All day");
    expect(pillTimeLabel(allDay, "2027-02-09")).toBe("All day");
  });

  it("validates external RSVP URLs and local .ics paths strictly", () => {
    expect(safeHttpUrl("https://luma.com/example")).toBe("https://luma.com/example");
    expect(safeHttpUrl("javascript:alert(1)")).toBeNull();
    expect(safeHttpUrl("data:text/html,<script>alert(1)</script>")).toBeNull();
    expect(safeHttpUrl("//evil.example/x")).toBeNull();
    expect(safeIcsPath("/events/2026-12-29-1234567890ab.ics")).toBe("/events/2026-12-29-1234567890ab.ics");
    expect(safeIcsPath("/api/events/2026-12-29-1234567890ab.ics")).toBe("/api/events/2026-12-29-1234567890ab.ics");
    expect(safeIcsPath("/api/events/../secret.ics")).toBeNull();
    expect(safeIcsPath("//evil.example/a.ics")).toBeNull();
    expect(safeIcsPath("/events/../secret.ics")).toBeNull();
    expect(safeIcsPath(null)).toBeNull();
  });

  it("includes continuation months when a multi-day event crosses a month boundary", () => {
    const crossMonth = makeEvent({
      id: "ev-cross",
      title: "Month Boundary Summit",
      day: "2027-01-30",
      startMs: Date.parse("2027-01-30T15:00:00Z"),
      endMs: Date.parse("2027-02-02T23:00:00Z"),
      dayLabel: "Sat, Jan 30",
      time: "8:00 AM to Tue, Feb 2, 4:00 PM",
      shortTime: "8am",
    });
    expect(availableMonths([crossMonth], "2027-01-15")).toEqual(["2027-01", "2027-02"]);
    expect(pickInitialMonth([crossMonth], "2027-02-01")).toBe("2027-02");
  });

  it("enforces HTTPS without credentials and statewide region guard on live records", () => {
    const httpEv = liveRecordToVisualEvent({
      id: "community:http",
      title: "HTTP Event",
      start: "2027-01-10T10:00:00-07:00",
      end: "2027-01-10T12:00:00-07:00",
      url: "http://example.com/event",
      inPerson: true,
      region: "statewide",
    });
    expect(httpEv?.url).toBeNull();
    expect(httpEv?.region).toBe("");
    expect(httpEv?.regionLabel).toBe("");

    const credUrl = `https://${["u", "p"].join(":")}@example.com/event`;
    const credEv = liveRecordToVisualEvent({
      id: "community:cred",
      title: "Cred Event",
      start: "2027-01-10T10:00:00-07:00",
      end: "2027-01-10T12:00:00-07:00",
      url: credUrl,
      inPerson: true,
      region: "fluxon-ridge",
    });
    expect(credEv?.url).toBeNull();
    expect(credEv?.region).toBe("fluxon-ridge");
    expect(credEv?.regionLabel).toBe("Fluxon Ridge");
  });

  it("deduplicates concurrent default fetchLiveEventRecords calls and clears cache on settlement", async () => {
    const mockFetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          events: [
            {
              id: "community:shared",
              title: "Shared Fetch Event",
              start: "2027-01-20T10:00:00-07:00",
              end: "2027-01-20T12:00:00-07:00",
            },
          ],
        }),
        { status: 200 },
      ),
    );
    vi.stubGlobal("fetch", mockFetch);
    try {
      const [first, second] = await Promise.all([
        fetchLiveEventRecords({ endpoint: "/api/events-dedup-test" }),
        fetchLiveEventRecords({ endpoint: "/api/events-dedup-test" }),
      ]);
      expect(mockFetch).toHaveBeenCalledTimes(1);
      expect(first).toHaveLength(1);
      expect(second).toHaveLength(1);

      // After settlement, cache is cleared so a subsequent call re-fetches.
      await fetchLiveEventRecords({ endpoint: "/api/events-dedup-test" });
      expect(mockFetch).toHaveBeenCalledTimes(2);
    } finally {
      vi.unstubAllGlobals();
    }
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
  const buildRoot = (initialEvents: VisualEvent[] = SAMPLE_EVENTS) => {
    const root = document.createElement("div");
    root.dataset.provider = "google";
    root.dataset.calRegionLabels = JSON.stringify({
      "photon-mountain": "Photon Mountain",
      "fluxon-ridge": "Fluxon Ridge",
      "neuron-basin": "Neuron Basin",
    });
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
      <div class="cal-board__jumps" data-cal-jumps>
        <button type="button" data-cal-jump-month="2026-12">Dec</button>
        <button type="button" data-cal-jump-month="2027-01">Jan</button>
      </div>
      <button type="button" data-cal-view="month" aria-pressed="true">Month</button>
      <button type="button" data-cal-view="agenda" aria-pressed="false">Agenda</button>
      <div data-cal-month-panel><div data-cal-grid></div></div>
      <div data-cal-agenda-panel hidden><ul data-cal-agenda-list></ul></div>
      <p data-cal-detail-heading></p>
      <button type="button" data-cal-detail-reset hidden>Reset</button>
      <ul data-cal-detail-list></ul>
      <script type="application/json" data-cal-visual-events>${JSON.stringify(initialEvents)}</script>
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

  it("keeps primary CTA gated to login when switching providers as a guest, and unlocks when signed in", () => {
    const loginHref = "/login/?next=%2Fevent-calendar%2F";
    const root = buildRoot();
    const cta = root.querySelector<HTMLAnchorElement>("[data-cal-primary-cta]")!;
    cta.dataset.requireAccountHref = loginHref;

    document.cookie = "cs_logged_in=; Max-Age=0; path=/";
    initCalendarHeaderVisual(root, () => Date.parse("2026-12-28T15:00:00Z"));
    expect(cta.getAttribute("href")).toBe(loginHref);
    expect(cta.dataset.submitDirectHref).toBe(CALENDAR_GOOGLE_ICS_URL);

    root.querySelector<HTMLButtonElement>('[data-cal-provider="apple"]')!.click();
    expect(cta.textContent).toBe("Subscribe in Apple / iCal");
    expect(cta.getAttribute("href")).toBe(loginHref);
    expect(cta.dataset.submitDirectHref).toBe(CALENDAR_WEBCAL_URL);

    root.querySelector<HTMLButtonElement>('[data-cal-provider="outlook"]')!.click();
    expect(cta.textContent).toBe("Add to Outlook");
    expect(cta.getAttribute("href")).toBe(loginHref);
    expect(cta.dataset.submitDirectHref).toBe(CALENDAR_OUTLOOK_365_URL);
    expect(root.querySelector<HTMLAnchorElement>("[data-cal-secondary-cta]")!.hidden).toBe(true);

    document.cookie = "cs_logged_in=1; path=/";
    root.querySelector<HTMLButtonElement>('[data-cal-provider="apple"]')!.click();
    expect(cta.getAttribute("href")).toBe(CALENDAR_WEBCAL_URL);

    root.querySelector<HTMLButtonElement>('[data-cal-provider="outlook"]')!.click();
    expect(cta.getAttribute("href")).toBe(CALENDAR_OUTLOOK_365_URL);
    document.cookie = "cs_logged_in=; Max-Age=0; path=/";
  });

  it("routes signed-in members to intent=link for configured unlinked Google/Microsoft providers when switching tabs", async () => {
    const loginHref = "/login/?next=%2Fevent-calendar%2F";
    const root = buildRoot();
    const cta = root.querySelector<HTMLAnchorElement>("[data-cal-primary-cta]")!;
    cta.dataset.requireAccountHref = loginHref;
    cta.dataset.requireProvider = "google";
    cta.dataset.requireProviderNext = "/event-calendar/";

    const { resetSessionClientCache } = await import("../../../src/lib/auth/session-client");
    resetSessionClientCache();
    const origFetch = globalThis.fetch;
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({
          member: { email: "builder@co.org", email_verified: true },
          linked_providers: [],
          configured_providers: { google: true, microsoft: true, apple: false },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      )) as typeof fetch;

    try {
      document.cookie = "cs_logged_in=1; path=/";
      initCalendarHeaderVisual(root, () => Date.parse("2026-12-28T15:00:00Z"));
      await new Promise((r) => setTimeout(r, 10));

      expect(cta.getAttribute("href")).toBe(
        "/api/auth/oauth/google/start?intent=link&next=%2Fevent-calendar%2F",
      );

      root.querySelector<HTMLButtonElement>('[data-cal-provider="apple"]')!.click();
      expect(cta.getAttribute("href")).toBe(CALENDAR_WEBCAL_URL);

      root.querySelector<HTMLButtonElement>('[data-cal-provider="outlook"]')!.click();
      expect(cta.textContent).toBe("Add to Outlook");
      expect(cta.getAttribute("href")).toBe(
        "/api/auth/oauth/microsoft/start?intent=link&next=%2Fevent-calendar%2F",
      );
      expect(root.querySelector<HTMLAnchorElement>("[data-cal-secondary-cta]")!.hidden).toBe(true);
    } finally {
      globalThis.fetch = origFetch;
      resetSessionClientCache();
      document.cookie = "cs_logged_in=; Max-Age=0; path=/";
    }
  });

  it.each([
    {
      accountType: "work" as const,
      expectedText: "Add to Outlook 365",
      expectedHref: CALENDAR_OUTLOOK_365_URL,
      expectedSecondaryHidden: true,
    },
    {
      accountType: "personal" as const,
      expectedText: "Add to Outlook.com",
      expectedHref: CALENDAR_OUTLOOK_COM_URL,
      expectedTrackSource: "outlook-com",
      expectedSecondaryHidden: true,
    },
    {
      accountType: null,
      expectedText: "Add to Outlook 365",
      expectedHref: CALENDAR_OUTLOOK_365_URL,
      expectedTrackSource: "outlook-365",
      expectedSecondaryHidden: false,
    },
  ])("shows matching Outlook destination when microsoft_account_type is $accountType", async ({
    accountType,
    expectedText,
    expectedHref,
    expectedTrackSource,
    expectedSecondaryHidden,
  }) => {
    const root = buildRoot();
    const cta = root.querySelector<HTMLAnchorElement>("[data-cal-primary-cta]")!;
    const secondary = root.querySelector<HTMLAnchorElement>("[data-cal-secondary-cta]")!;
    cta.dataset.requireAccountHref = "/login/?next=%2Fevent-calendar%2F";
    cta.dataset.requireProvider = "google";
    cta.dataset.requireProviderNext = "/event-calendar/";

    const { resetSessionClientCache } = await import("../../../src/lib/auth/session-client");
    resetSessionClientCache();
    const origFetch = globalThis.fetch;
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({
          member: { email: "builder@co.org", email_verified: true },
          linked_providers: ["microsoft"],
          configured_providers: { google: true, microsoft: true, apple: false },
          microsoft_account_type: accountType,
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      )) as typeof fetch;

    try {
      document.cookie = "cs_logged_in=1; path=/";
      initCalendarHeaderVisual(root, () => Date.parse("2026-12-28T15:00:00Z"));
      await new Promise((r) => setTimeout(r, 10));

      root.querySelector<HTMLButtonElement>('[data-cal-provider="outlook"]')!.click();
      expect(cta.textContent).toBe(expectedText);
      expect(cta.getAttribute("href")).toBe(expectedHref);
      expect(cta.dataset.submitDirectHref).toBe(expectedHref);
      if (expectedTrackSource) expect(cta.dataset.trackSource).toBe(expectedTrackSource);
      expect(secondary.hidden).toBe(expectedSecondaryHidden);
    } finally {
      globalThis.fetch = origFetch;
      resetSessionClientCache();
      document.cookie = "cs_logged_in=; Max-Age=0; path=/";
    }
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

  it("renders Cont. on Day 2+ pills for timed multi-day events and preserves focus on the clicked cell", () => {
    const symposium = makeEvent({
      id: "ev-symp",
      title: "Rocky Mountain Cyberspace Symposium 2027",
      day: "2027-02-08",
      startMs: Date.parse("2027-02-08T15:00:00Z"),
      endMs: Date.parse("2027-02-12T00:00:00Z"),
      dayLabel: "Mon, Feb 8",
      time: "8:00 AM to Thu, Feb 11, 5:00 PM",
      shortTime: "8am",
      region: "fluxon-ridge",
      regionLabel: "Fluxon Ridge",
    });
    const root = buildRoot([symposium]);
    initCalendarHeaderVisual(root, () => Date.parse("2027-02-01T15:00:00Z"));

    const pillTime = (day: string) =>
      root.querySelector(`[data-cal-cell-day="${day}"] button[data-cal-event-id="ev-symp"] .cal-pill__time`)?.textContent;
    expect(pillTime("2027-02-08")).toBe("8am");
    expect(pillTime("2027-02-09")).toBe("Cont.");
    expect(pillTime("2027-02-10")).toBe("Cont.");
    expect(pillTime("2027-02-11")).toBe("Cont.");

    const day2Pill = root.querySelector<HTMLButtonElement>(
      '[data-cal-cell-day="2027-02-09"] button[data-cal-event-id="ev-symp"]',
    )!;
    day2Pill.click();
    expect(document.activeElement?.closest("[data-cal-cell-day]")?.getAttribute("data-cal-cell-day")).toBe(
      "2027-02-09",
    );
    expect(root.querySelector("[data-cal-detail-list]")?.textContent).toContain(
      "Mon, Feb 8 · 8:00 AM to Thu, Feb 11, 5:00 PM",
    );
  });

  it("hydrates live /api/events into grid, jumps, agenda, status count, and detail tray safely", async () => {
    const allDayExisting = makeEvent({
      id: "ev-all-day",
      title: "Colorado Startup Day",
      day: "2026-12-31",
      startMs: Date.parse("2026-12-31T07:00:00Z"),
      endMs: Date.parse("2027-01-01T07:00:00Z"),
      dayLabel: "Thu, Dec 31",
      time: "All day",
      shortTime: "All day",
    });
    const root = buildRoot([...SAMPLE_EVENTS, allDayExisting]);
    const cal = initCalendarHeaderVisual(root, () => Date.parse("2026-12-28T15:00:00Z"));
    expect(root.querySelector("[data-cal-status-count]")?.textContent).toBe("7 upcoming");

    // User selects a specific event before hydration completes; selection must stick.
    root.querySelector<HTMLButtonElement>('button[data-cal-event-id="ev-2"]')!.click();

    const xssTitle = '<img src=x onerror="alert(1)"> Live Pitch';
    const fetchImpl = vi.fn(async () =>
      new Response(
        JSON.stringify({
          events: [
            // Ended event: ignored
            {
              id: "community:past",
              title: "Old Meetup",
              start: "2026-12-20T10:00:00-07:00",
              end: "2026-12-20T11:00:00-07:00",
              location: "Denver, CO",
              inPerson: true,
              region: "neuron-basin",
            },
            // Duplicate timed event by dedup key: ignored
            {
              id: "community:dup-timed",
              title: "boulder open coffee club!",
              start: "2026-12-29T08:00:00-07:00",
              end: "2026-12-29T09:00:00-07:00",
              location: "Boulder, CO",
              inPerson: true,
              region: "neuron-basin",
            },
    // Duplicate all-day event by ISO timestamp dedup key: ignored
            {
              id: "community:dup-all-day-iso",
              title: "Colorado Startup Day",
              start: "2026-12-31T07:00:00Z",
              end: "2027-01-01T07:00:00Z",
              allDay: true,
              location: "Denver, CO",
              inPerson: true,
              region: "neuron-basin",
            },
            // Duplicate all-day event by date-only dedup key: ignored
            {
              id: "community:dup-all-day",
              title: "Colorado Startup Day",
              start: "2026-12-31",
              end: "2026-12-31",
              allDay: true,
              location: "Denver, CO",
              inPerson: true,
              region: "neuron-basin",
            },
            // New same-month hostile live event with unsafe URL and unsafe ics_path
            {
              id: "community:live-dec",
              title: xssTitle,
              start: "2026-12-30T10:00:00-07:00",
              end: "2026-12-30T12:00:00-07:00",
              location: "Online",
              url: "javascript:alert(1)",
              inPerson: false,
              region: "elsewhere",
              placement: "statewide",
              ics_path: "/api/events/../evil.ics",
            },
            // New multi-day timed live event in a new month (2027-02) with valid /api/events/*.ics
            {
              id: "community:live-feb",
              title: "Live Space Week",
              start: "2027-02-08T08:00:00-07:00",
              end: "2027-02-10T17:00:00-07:00",
              location: "Basecamp, 100 Main St, Colorado Springs, CO 80903, USA",
              url: "https://example.com/space-week",
              inPerson: true,
              region: "fluxon-ridge",
              placement: "inside",
              ics_path: "/api/events/2027-02-08-abcdef123456.ics",
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    ) as unknown as typeof fetch;

    const added = await cal.hydrateLiveEvents({ fetchImpl });
    expect(added).toBe(2);
    expect(root.querySelector("[data-cal-status-count]")?.textContent).toBe("9 upcoming");

    // Existing manual selection is preserved.
    expect(root.querySelector("[data-cal-detail-list]")?.textContent).toContain("1 Million Cups Denver");

    // Hostile event rendered safely with textContent and no unsafe links.
    const decPill = root.querySelector<HTMLButtonElement>(
      '[data-cal-cell-day="2026-12-30"] button[data-cal-event-id="community:live-dec"]',
    )!;
    expect(decPill).not.toBeNull();
    expect(decPill.querySelector("img")).toBeNull();
    expect(decPill.querySelector(".cal-pill__title")?.textContent).toBe(xssTitle);
    decPill.click();
    expect(root.querySelector("[data-cal-detail-list] a")).toBeNull();

    // New month jump button added dynamically and Next button enabled.
    const febJump = root.querySelector<HTMLButtonElement>('button[data-cal-jump-month="2027-02"]')!;
    expect(febJump).not.toBeNull();
    expect(febJump.textContent).toBe("Feb");
    febJump.click();
    expect(root.querySelector("[data-cal-month-label]")?.textContent).toBe("February 2027");
    expect(
      root.querySelector('[data-cal-cell-day="2027-02-08"] button[data-cal-event-id="community:live-feb"] .cal-pill__time')
        ?.textContent,
    ).toBe("8am");
    expect(
      root.querySelector('[data-cal-cell-day="2027-02-09"] button[data-cal-event-id="community:live-feb"] .cal-pill__time')
        ?.textContent,
    ).toBe("Cont.");
    expect(root.querySelector("[data-cal-agenda-list]")?.textContent).toContain("Live Space Week");
    expect(root.querySelector('[data-cal-agenda-list] a[data-cal-event-ics]')?.getAttribute("href")).toBe(
      "/api/events/2027-02-08-abcdef123456.ics",
    );

    // Clicking the live event shows Fluxon Ridge badge and valid /api/events .ics link.
    root.querySelector<HTMLButtonElement>('[data-cal-cell-day="2027-02-09"] button[data-cal-event-id="community:live-feb"]')!.click();
    expect(root.querySelector("[data-cal-detail-list]")?.textContent).toContain("Fluxon Ridge");
    expect(root.querySelector("[data-cal-detail-list]")?.textContent).toContain("Basecamp, Colorado Springs");
    expect(root.querySelector('[data-cal-detail-list] a[data-cal-event-ics]')?.getAttribute("href")).toBe(
      "/api/events/2027-02-08-abcdef123456.ics",
    );
  });

  it("updates a selected day's detail tray when a live event lands on that day and fails silently on HTTP 500", async () => {
    const root = buildRoot();
    const cal = initCalendarHeaderVisual(root, () => Date.parse("2026-12-28T15:00:00Z"));

    const dayBtn = root.querySelector<HTMLButtonElement>('button[data-cal-day="2026-12-29"]')!;
    dayBtn.click();
    expect(root.querySelector("[data-cal-detail-heading]")?.textContent).toBe("Tue, Dec 29 · 1 event");

    const okFetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          events: [
            {
              id: "community:dec29",
              title: "Evening Founders Social",
              start: "2026-12-29T18:00:00-07:00",
              end: "2026-12-29T20:00:00-07:00",
              location: "Denver, CO",
              inPerson: true,
              region: "neuron-basin",
            },
          ],
        }),
        { status: 200 },
      ),
    ) as unknown as typeof fetch;

    expect(await cal.hydrateLiveEvents({ fetchImpl: okFetch })).toBe(1);
    expect(root.querySelector("[data-cal-detail-heading]")?.textContent).toBe("Tue, Dec 29 · 2 events");
    expect(root.querySelector("[data-cal-detail-list]")?.textContent).toContain("Evening Founders Social");

    const errFetch = vi.fn(async () => new Response("err", { status: 500 })) as unknown as typeof fetch;
    expect(await cal.hydrateLiveEvents({ fetchImpl: errFetch })).toBe(0);
    expect(root.querySelector("[data-cal-detail-heading]")?.textContent).toBe("Tue, Dec 29 · 2 events");
  });

  it("shows cross-month multi-day events in continuation month Agenda view and preserves focus on hydration", async () => {
    const crossMonth = makeEvent({
      id: "ev-cross",
      title: "Month Boundary Summit",
      day: "2027-01-30",
      startMs: Date.parse("2027-01-30T15:00:00Z"),
      endMs: Date.parse("2027-02-02T23:00:00Z"),
      dayLabel: "Sat, Jan 30",
      time: "8:00 AM to Tue, Feb 2, 4:00 PM",
      shortTime: "8am",
    });
    const root = buildRoot([crossMonth]);
    const cal = initCalendarHeaderVisual(root, () => Date.parse("2027-01-15T15:00:00Z"));

    const febJump = root.querySelector<HTMLButtonElement>('button[data-cal-jump-month="2027-02"]')!;
    febJump.click();
    root.querySelector<HTMLButtonElement>('[data-cal-view="agenda"]')!.click();
    expect(root.querySelector("[data-cal-agenda-list]")?.textContent).toContain("Month Boundary Summit");

    root.querySelector<HTMLButtonElement>('[data-cal-view="month"]')!.click();
    const feb2Pill = root.querySelector<HTMLButtonElement>(
      '[data-cal-cell-day="2027-02-02"] button[data-cal-event-id="ev-cross"]',
    )!;
    feb2Pill.focus();
    expect(document.activeElement).toBe(feb2Pill);

    const marFetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          events: [
            {
              id: "community:mar",
              title: "March Founder Forum",
              start: "2027-03-10T10:00:00-07:00",
              end: "2027-03-10T12:00:00-07:00",
              location: "Denver, CO",
              inPerson: true,
              region: "neuron-basin",
            },
          ],
        }),
        { status: 200 },
      ),
    ) as unknown as typeof fetch;

    expect(await cal.hydrateLiveEvents({ fetchImpl: marFetch })).toBe(1);
    expect(document.activeElement?.closest("[data-cal-cell-day]")?.getAttribute("data-cal-cell-day")).toBe(
      "2027-02-02",
    );
    expect(document.activeElement?.getAttribute("data-cal-event-id")).toBe("ev-cross");
  });
});
