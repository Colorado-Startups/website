import { SNAPSHOT, upcomingEvents } from "../components/events/events";
import { calendarIcs } from "../components/events/ics";

export const prerender = true;

export function GET() {
  const events = upcomingEvents(SNAPSHOT, new Date());
  const stamp = SNAPSHOT?.fetchedAt ?? new Date().toISOString();
  return new Response(calendarIcs(events, { stamp }), {
    headers: { "Content-Type": "text/calendar; charset=utf-8" },
  });
}
