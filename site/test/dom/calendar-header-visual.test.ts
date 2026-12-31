import { describe, expect, it } from "vitest";

import { pillTimeLabel, type VisualEvent } from "../../src/components/events/calendar-header-visual";
import {
  CALENDAR_GOOGLE_ICS_URL,
  CALENDAR_ICS_PATH,
  CALENDAR_OUTLOOK_365_URL,
  CALENDAR_OUTLOOK_COM_URL,
  CALENDAR_WEBCAL_URL,
} from "../../src/components/info/links";
import { readDist } from "./pages";

const doc = new DOMParser().parseFromString(readDist("event-calendar/index.html"), "text/html");
const board = doc.querySelector<HTMLElement>("[data-cal-visual]")!;

describe("/event-calendar/ top visual month calendar", () => {
  it("sits directly after .cal-top-bar and before #all-events", () => {
    const topBar = doc.querySelector(".cal-top-bar")!;
    const allEvents = doc.getElementById("all-events")!;
    expect(board).not.toBeNull();
    expect(topBar.compareDocumentPosition(board) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(board.compareDocumentPosition(allEvents) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("exposes Google, Apple / iCal, and Outlook switchers with one primary CTA and moves all 4 subscribe links below", () => {
    const providers = [...board.querySelectorAll<HTMLButtonElement>("button[data-cal-provider]")].map(
      (b) => b.dataset.calProvider,
    );
    expect(providers).toEqual(["google", "apple", "outlook"]);
    expect(board.querySelector("[data-cal-primary-cta]")).not.toBeNull();
    expect(board.querySelector(".cal-board__sub-bar")).toBeNull();
    expect(board.querySelector(".cal-board__sub-links")).toBeNull();
    const subNav = doc.querySelector('#subscribe-calendar nav[aria-label="Subscribe to the Colorado Startups event calendar"]')!;
    expect(subNav).not.toBeNull();
    for (const href of [
      CALENDAR_GOOGLE_ICS_URL,
      CALENDAR_WEBCAL_URL,
      CALENDAR_OUTLOOK_365_URL,
      CALENDAR_OUTLOOK_COM_URL,
    ]) {
      expect(subNav.querySelector(`a[href="${href}"]`), href).not.toBeNull();
    }
    expect(subNav.querySelector(`a[href="${CALENDAR_ICS_PATH}"]`)).toBeNull();
  });

  it("renders a Monday-start month grid, controls, SSR event pills, and detail tray", () => {
    const weekdays = [...board.querySelectorAll(".cal-weekdays span")].map((el) => el.textContent?.trim());
    expect(weekdays).toEqual(["MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN"]);
    expect(board.querySelector("button[data-cal-today]")).not.toBeNull();
    expect(board.querySelector('button[data-cal-view="month"]')).not.toBeNull();
    expect(board.querySelector('button[data-cal-view="agenda"]')).not.toBeNull();
    expect(board.querySelectorAll(".cal-cell").length).toBeGreaterThanOrEqual(35);
    expect(board.querySelectorAll("button[data-cal-event-id]").length).toBeGreaterThan(0);
    expect(board.querySelectorAll("[data-cal-detail-list] .cal-detail-card").length).toBeGreaterThan(0);
  });

  it("exposes live hydration hooks and renders continuation labels for multi-day timed SSR pills", () => {
    expect(board.querySelector("[data-cal-jumps]")).not.toBeNull();
    const rawRegions = board.dataset.calRegionLabels;
    expect(rawRegions).toBeTruthy();
    const parsedRegions = JSON.parse(rawRegions!) as Record<string, string>;
    expect(Object.keys(parsedRegions).length).toBeGreaterThanOrEqual(7);

    const jsonNode = board.querySelector<HTMLScriptElement>(
      'script[type="application/json"][data-cal-visual-events]',
    );
    const events = JSON.parse(jsonNode?.textContent ?? "[]") as VisualEvent[];
    const byId = new Map(events.map((ev) => [ev.id, ev]));

    for (const cell of board.querySelectorAll<HTMLElement>("[data-cal-cell-day]")) {
      const cellDay = cell.dataset.calCellDay!;
      for (const pill of cell.querySelectorAll<HTMLButtonElement>("button[data-cal-event-id]")) {
        const ev = byId.get(pill.dataset.calEventId!);
        expect(ev).toBeDefined();
        expect(pill.querySelector(".cal-pill__time")?.textContent?.trim()).toBe(pillTimeLabel(ev!, cellDay));
      }
    }
  });

  it("respects page outline, first-picture, and track-attrs invariants", () => {
    expect(board.querySelectorAll("h1, h2, h3, h4, h5, h6")).toHaveLength(0);
    expect(board.querySelectorAll('img, figure, canvas, video, [role="img"]')).toHaveLength(0);
    expect(board.querySelectorAll("[data-add-ics]")).toHaveLength(0);
    for (const btn of board.querySelectorAll("button[data-cal-day]")) {
      expect(btn.hasAttribute("aria-label")).toBe(false);
    }
    for (const more of board.querySelectorAll("button[data-cal-more-day]")) {
      expect(more.getAttribute("aria-label")?.startsWith(more.textContent!.trim())).toBe(true);
    }
  });
});
