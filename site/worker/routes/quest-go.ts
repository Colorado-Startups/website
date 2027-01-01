// GET /api/quests/go/:questId: strict allowlisted redirect gateway that
// verifies a signed-in member followed a quest action link before redirecting.
// Zero user-supplied URLs, zero open redirects, and 0 D1 reads for guests.

import { REGION_IDS, REGION_META, WAYS_IN, type RegionId } from "@cs/shared";

import openPerks from "../../../data/perks/open-perks.json";
import { calendarSubscribeUrl, LUMA_CS } from "../../src/components/info/links";
import { partitionPerks } from "../../src/lib/perks/perk-views";
import { json } from "../lib/forms";
import { recordVerifiedQuestFromSession } from "./quests";

const { perks: PERK_ITEMS, programs: PROGRAM_ITEMS } = partitionPerks(openPerks);

const PERK_LINKS: ReadonlyMap<string, string> = new Map(PERK_ITEMS.map((p) => [p.id, p.link]));
const PROGRAM_LINKS: ReadonlyMap<string, string> = new Map(PROGRAM_ITEMS.map((p) => [p.id, p.link]));
const REGION_SET: ReadonlySet<string> = new Set(REGION_IDS);

const EVENT_TARGETS: Readonly<Record<string, string>> = {
  luma: LUMA_CS,
  "google-calendar": calendarSubscribeUrl(),
  ics: "/calendar.ics",
};

const LEADERBOARD_TARGETS: Readonly<Record<string, string>> = {
  startups: "/startups/",
  investors: "/investors/",
  "angel-investors": "/angel-investors/",
  sponsors: "/sponsors/",
  mentors: "/mentors/",
  "economic-development": "/economic-development/",
  contributors: "/contributors/",
};

const RESOURCE_TARGETS: Readonly<Record<string, string>> = {
  "service-providers": "/ecosystem-canvas/category/service-providers/",
  "communities-and-spaces": "/ecosystem-canvas/category/communities-and-spaces/",
  funding: "/ecosystem-canvas/category/funding/",
  events: "/ecosystem-canvas/category/events/",
  programs: "/ecosystem-canvas/category/programs/",
  "workforce-development": "/ecosystem-canvas/category/workforce-development/",
  "economic-development": "/ecosystem-canvas/category/economic-development/",
  media: "/ecosystem-canvas/category/media/",
  "universities-and-research": "/ecosystem-canvas/category/universities-and-research/",
  "job-sources": "/ecosystem-canvas/category/job-sources/",
  guides: "/guides/",
};

export function resolveQuestGoDestination(
  questId: string,
  target: string | null,
  kind: string | null = null,
): string | null {
  switch (questId) {
    case "join_linkedin_group":
      return target === null || target === "" || target === "default" ? WAYS_IN["linkedin-group"] : null;
    case "explore_events":
      if (!target) return null;
      return Object.hasOwn(EVENT_TARGETS, target) ? EVENT_TARGETS[target]! : null;
    case "explore_regions":
      if (!target || !REGION_SET.has(target)) return null;
      if (kind === "hub") {
        const siteUrl = REGION_META[target as RegionId]?.siteUrl;
        return siteUrl ?? null;
      }
      return `/regions/${target}/`;
    case "explore_map":
      return target && REGION_SET.has(target) ? `/regions/${target}/` : null;
    case "explore_leaderboards":
      if (!target) return null;
      return Object.hasOwn(LEADERBOARD_TARGETS, target) ? LEADERBOARD_TARGETS[target]! : null;
    case "explore_resources":
      if (!target) return null;
      return Object.hasOwn(RESOURCE_TARGETS, target) ? RESOURCE_TARGETS[target]! : null;
    case "explore_perks":
      return target ? (PERK_LINKS.get(target) ?? null) : null;
    case "explore_credit_programs":
      return target ? (PROGRAM_LINKS.get(target) ?? null) : null;
    default:
      return null;
  }
}

export function isVerifiableSameOriginNavigation(request: Request): boolean {
  const purpose = (request.headers.get("Purpose") ?? "").toLowerCase();
  const secPurpose = (request.headers.get("Sec-Purpose") ?? "").toLowerCase();
  if (
    purpose.includes("prefetch") ||
    purpose.includes("prerender") ||
    secPurpose.includes("prefetch") ||
    secPurpose.includes("prerender")
  ) {
    return false;
  }

  const fetchMode = request.headers.get("Sec-Fetch-Mode");
  if (fetchMode !== null && fetchMode !== "navigate") {
    return false;
  }

  const fetchSite = request.headers.get("Sec-Fetch-Site");
  if (fetchSite !== null) {
    return fetchSite === "same-origin";
  }

  const referer = request.headers.get("Referer");
  if (!referer) return false;
  try {
    return new URL(referer).origin === new URL(request.url).origin;
  } catch {
    return false;
  }
}

export async function handleQuestGo(
  questId: string,
  request: Request,
  env: Env,
  ctx?: ExecutionContext,
): Promise<Response> {
  const url = new URL(request.url);
  const target = url.searchParams.get("target");
  const kind = url.searchParams.get("kind");
  const destination = resolveQuestGoDestination(questId, target, kind);
  if (!destination) {
    return json({ error: "not_found" }, 404, { "Cache-Control": "no-store" });
  }

  if (isVerifiableSameOriginNavigation(request)) {
    await recordVerifiedQuestFromSession(request, env.DB, questId, undefined, {
      request,
      env,
      ctx,
      where: "quest-go",
    });
  }

  return new Response(null, {
    status: 302,
    headers: {
      Location: destination,
      "Cache-Control": "no-store",
    },
  });
}
