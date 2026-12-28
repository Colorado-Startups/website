// One event as an iCalendar file (RFC 5545), for the "Add to calendar" link on
// each row of /event-calendar/'s list (EventList.astro). The files are built
// at build time by pages/events/[id].ics.ts. Owner: L2b.
//
// Core RFC 5545 serialization lives in src/lib/events/ics-core.ts (shared with
// the Cloudflare Worker). This module adds the synchronous node:crypto slug
// helper used at build time and by unit tests.
import { createHash } from "node:crypto";

import type { CalendarEvent } from "./events";
import {
  CALENDAR_PAGE,
  calendarIcsWithSlugs,
  escapeText,
  eventIcsWithSlug,
  foldLine,
  type IcsOptions,
  PRODID,
  SITE,
  utcStamp,
} from "../../lib/events/ics-core";

export { CALENDAR_PAGE, escapeText, foldLine, type IcsOptions, PRODID, SITE, utcStamp };

/**
 * A URL-safe, stable name for an event's file: its first day plus 12 hex
 * digits of a SHA-256 of the snapshot id ("2026-11-03-1a2b3c4d5e6f"). The
 * snapshot ids hold "@", "#" and ":", so they cannot be paths themselves.
 */
export function eventSlug(e: Pick<CalendarEvent, "id" | "start">): string {
  const hash = createHash("sha256").update(e.id).digest("hex").slice(0, 12);
  return `${e.start.slice(0, 10)}-${hash}`;
}

/** The site path of an event's .ics file. */
export const icsPath = (e: Pick<CalendarEvent, "id" | "start">) => `/events/${eventSlug(e)}.ics`;

/** The calendar file for one event. */
export function eventIcs(e: CalendarEvent, opts: IcsOptions): string {
  return eventIcsWithSlug(e, eventSlug(e), opts);
}

/** Full subscribable Colorado Startups iCalendar feed (/calendar.ics). */
export function calendarIcs(events: readonly CalendarEvent[], opts: IcsOptions): string {
  return calendarIcsWithSlugs(
    events.map((event) => ({ event, slug: eventSlug(event) })),
    opts,
  );
}
