// Every outside address the info pages use, in one place, so the pages, the
// tests and llms.txt agree. Owner: L13.

/** The community inbox (decision 32 names it for privacy requests too). */
export const CONTACT_EMAIL = "info@coloradostartups.org";

/** The mailing address, as the site footer prints it. */
export const POSTAL_ADDRESS = ["Colorado Startups, Ltd.", "951 20th Street, Unit 2194", "Denver, CO 80201"] as const;

// The public Google Calendar behind the old /event-calendar page. Its id was
// read from the live Squarespace page's embed on 2026-10-18.
export const CALENDAR_ID = "c_9ae087f89282cf071479ae85476c1f22a42706b2cb05d9d3eb99204a41a5aaed@group.calendar.google.com";
export const CALENDAR_TIMEZONE = "America/Denver";

export const CALENDAR_ICS_PATH = "/calendar.ics";
export const CALENDAR_WEBCAL_URL = "webcal://coloradostartups.org/calendar.ics";
export const CALENDAR_GOOGLE_ICS_URL =
  "https://calendar.google.com/calendar/render?cid=webcal%3A%2F%2Fcoloradostartups.org%2Fcalendar.ics";
export const CALENDAR_OUTLOOK_365_URL =
  "https://outlook.office.com/calendar/0/addfromweb?url=webcal%3A%2F%2Fcoloradostartups.org%2Fcalendar.ics&name=Colorado%20Startups%20Events";
export const CALENDAR_OUTLOOK_COM_URL =
  "https://outlook.live.com/calendar/0/addfromweb?url=webcal%3A%2F%2Fcoloradostartups.org%2Fcalendar.ics&name=Colorado%20Startups%20Events";

/**
 * The embed URL. Agenda mode leads with what is coming up and stays readable
 * at phone width; the tabs let a visitor switch to the month grid. The host
 * must stay calendar.google.com, the one frame-src the CSP allows for it.
 */
export function calendarEmbedUrl(id: string = CALENDAR_ID): string {
  const url = new URL("https://calendar.google.com/calendar/embed");
  url.searchParams.set("src", id);
  url.searchParams.set("ctz", CALENDAR_TIMEZONE);
  url.searchParams.set("mode", "AGENDA");
  url.searchParams.set("showTitle", "0");
  url.searchParams.set("showPrint", "0");
  url.searchParams.set("showCalendars", "0");
  return url.toString();
}

/** Opens Google Calendar and offers to add this calendar to the visitor's own. */
export function calendarSubscribeUrl(id: string = CALENDAR_ID): string {
  const url = new URL("https://calendar.google.com/calendar/render");
  url.searchParams.set("cid", id);
  return url.toString();
}

/**
 * The calendar's public iCal feed, the one scripts/events/fetch-ics.mjs reads
 * (its feedUrl), as a webcal:// link so a visitor's calendar app subscribes to
 * it and stays current. Same host and path; only the scheme differs.
 */
export function calendarFeedSubscribeUrl(id: string = CALENDAR_ID): string {
  return `webcal://calendar.google.com/calendar/ical/${encodeURIComponent(id)}/public/basic.ics`;
}

/** Where Colorado Startups posts the events it hosts (the old page's Luma link, now on luma.com). */
export const LUMA_CS = "https://luma.com/coloradostartups";

/** Startup Hikes and Startup Ski Days live here now (the Oct 6 dispatch). */
export const LUMA_SCP = "https://luma.com/startup-community-project";

/** Colorado Startups' three regional Meetup chapters (none currently have scheduled events). */
export const MEETUP_GROUPS = [
  { name: "Boulder Startups", city: "Boulder", url: "https://www.meetup.com/boulderstartups/" },
  { name: "Louisville Startups", city: "Louisville", url: "https://www.meetup.com/louisvillestartups/" },
  { name: "Denver Startups", city: "Denver", url: "https://www.meetup.com/denverstartups/" },
] as const;

export const GOOGLE_PRIVACY = "https://policies.google.com/privacy";

/** A mailto link with a subject line, for the event submission ask. */
export function mailto(subject?: string): string {
  return subject ? `mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent(subject)}` : `mailto:${CONTACT_EMAIL}`;
}
