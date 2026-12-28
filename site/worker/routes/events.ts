// Live calendar routes served by the Worker so newly submitted events appear
// immediately on /event-calendar/, /calendar.ics, /data/events.json, and
// /api/events/<slug>.ics without waiting for a static rebuild.

import { calendarIcsWithSlugs, eventIcsWithSlug } from "../../src/lib/events/ics-core";
import { errText } from "../lib/errors";
import { eventSlugAsync, loadMergedOpenEvents } from "../lib/live-events";
import { isVerifiableSameOriginNavigation } from "./quest-go";
import { recordVerifiedQuestFromSession } from "./quests";

const CC0_LINK = '<https://creativecommons.org/publicdomain/zero/1.0/>; rel="license"';

function respond(body: string, request: Request, headers: Record<string, string>): Response {
  const isHead = request.method === "HEAD";
  return new Response(isHead ? null : body, { status: 200, headers });
}

/** GET/HEAD /api/events: live merged upcoming events with ICS download paths. */
export async function handleApiEvents(request: Request, env: Env): Promise<Response> {
  const now = new Date();
  const merged = await loadMergedOpenEvents(env, now);
  const events = await Promise.all(
    merged.map(async (event) => {
      const ics_slug = await eventSlugAsync(event);
      const ics_path = event.id.startsWith("community:")
        ? `/api/events/${ics_slug}.ics`
        : `/events/${ics_slug}.ics`;
      return { ...event, ics_slug, ics_path };
    }),
  );
  return respond(
    JSON.stringify({
      count: events.length,
      updated_at: now.toISOString(),
      events,
    }),
    request,
    {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, HEAD",
      Link: CC0_LINK,
    },
  );
}

/** GET/HEAD /api/events/<slug>.ics: single-event RFC 5545 download. */
export async function handleEventIcs(slug: string, request: Request, env: Env): Promise<Response> {
  const now = new Date();
  const merged = await loadMergedOpenEvents(env, now);
  for (const event of merged) {
    if ((await eventSlugAsync(event)) === slug) {
      if (request.method === "GET" && isVerifiableSameOriginNavigation(request)) {
        await recordVerifiedQuestFromSession(request, env.DB, "explore_events");
      }
      return respond(eventIcsWithSlug(event, slug, { stamp: now.toISOString() }), request, {
        "Content-Type": "text/calendar; charset=utf-8",
        "Content-Disposition": `attachment; filename="${slug}.ics"`,
        "Cache-Control": "public, max-age=300",
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "GET, HEAD",
      });
    }
  }
  return new Response(request.method === "HEAD" ? null : "Event not found", {
    status: 404,
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
  });
}

/** GET/HEAD /calendar.ics: full subscribable live iCalendar feed. */
export async function handleCalendarIcs(request: Request, env: Env): Promise<Response> {
  try {
    const now = new Date();
    const merged = await loadMergedOpenEvents(env, now);
    const items = await Promise.all(
      merged.map(async (event) => ({ event, slug: await eventSlugAsync(event) })),
    );
    if (request.method === "GET" && isVerifiableSameOriginNavigation(request)) {
      await recordVerifiedQuestFromSession(request, env.DB, "explore_events");
    }
    return respond(calendarIcsWithSlugs(items, { stamp: now.toISOString() }), request, {
      "Content-Type": "text/calendar; charset=utf-8",
      "Cache-Control": "public, max-age=60",
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, HEAD",
    });
  } catch (err) {
    console.error("calendar.ics: live merge failed, falling back to asset:", errText(err));
    return env.ASSETS.fetch(request);
  }
}

/** GET/HEAD /data/events.json: live CC0 open-data events array. */
export async function handleOpenEventsJson(request: Request, env: Env): Promise<Response> {
  try {
    const now = new Date();
    const merged = await loadMergedOpenEvents(env, now);
    return respond(JSON.stringify(merged), request, {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "public, max-age=60",
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, HEAD",
      Link: CC0_LINK,
    });
  } catch (err) {
    console.error("data/events.json: live merge failed, falling back to asset:", errText(err));
    return env.ASSETS.fetch(request);
  }
}
