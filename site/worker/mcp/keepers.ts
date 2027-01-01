// The four named Hero Agent MCP servers (/mcp/knowstor, /mcp/perkules,
// /mcp/calendriel, /mcp/leaderbeard). Each is OAuth 2.1-protected, read-only
// and stateless, and reads the same open-data files as the umbrella /mcp
// instruction string carries the required disclosure that the server is a Hero
// Agent run by Colorado Startups.
import {
  ANGEL_CHECK_SIZES,
  BAYESIAN_MIN_RATINGS,
  CHECK_SIZES,
  criteriaFor,
  DEFAULT_INVESTOR_VISIBILITY_MODE,
  FAN_RATING_MAX,
  FAN_RATING_MIN,
  type FanRatingTargetType,
  INVESTOR_DECAY_HALF_LIFE_MONTHS,
  INVESTOR_RATING_MIN_PUBLIC,
  INVESTOR_STAGES,
  INVESTOR_TYPES,
  PERK_BUCKETS,
  PERK_CATEGORIES,
  PERK_COVERS,
  REGION_IDS,
  RESOURCE_TYPES,
  SlugSchema,
  STAGES,
  tierForTargetScore,
  tiersFor,
  type AngelCheckSize,
  type CheckSize,
  type ContributorEntry,
  type InvestorStage,
  type OpenAngelInvestor,
  type OpenCompany,
  type OpenEconDev,
  type OpenEvent,
  type OpenInvestor,
  type OpenMentor,
  type OpenPerk,
  type OpenSponsor,
  type RegionId,
  type ResourceCard,
} from "@cs/shared";
import { createMcpHandler, McpServer, type McpHttpHandler } from "@modelcontextprotocol/server";
import * as z from "zod";
import { perkCatalogUrl } from "../../src/lib/perks/perk-views";

import type { OpenData } from "./data";
import { errText } from "../lib/errors";
import { computeTargetRatingAggregates, filterPublicFanFavorites, type PublicTargetAggregate } from "../lib/investor-ratings";
import { withLiveEvents } from "../lib/live-events";
import {
  denverToday,
  events as listEvents,
  MAX_RESULTS,
  path as founderPath,
  region as regionDetails,
  thisWeek,
  words,
} from "./tools";
import { REGION_UI, registerUiResources, THIS_WEEK_UI, uiToolMeta } from "./ui/index";

export const KEEPER_IDS = ["knowstor", "perkules", "calendriel", "leaderbeard"] as const;
export type KeeperId = (typeof KEEPER_IDS)[number];

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;
const RegionArg = z.enum(REGION_IDS).describe(`Colorado Startups region slug: ${REGION_IDS.join(", ")}`);
const DayArg = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe("A day as YYYY-MM-DD, Mountain Time");
const limit = z.number().int().min(1).max(MAX_RESULTS).default(10);

function result(data: unknown) {
  return { content: [{ type: "text" as const, text: JSON.stringify(data) }] };
}

function errorResult(data: unknown) {
  return { ...result(data), isError: true };
}

function query(textValue: string | undefined): string[] {
  return [...new Set(words(textValue ?? ""))];
}

function score(queryWords: readonly string[], name: string, rest: string): number {
  if (queryWords.length === 0) return 1;
  const nameWords = words(name);
  const restWords = words(rest);
  let total = 0;
  for (const word of queryWords) {
    if (nameWords.some((w) => w.startsWith(word))) total += 3;
    else if (restWords.some((w) => w.startsWith(word))) total += 1;
  }
  return total;
}

const abs = (origin: string, pathValue: string) => new URL(pathValue, origin).toString();

function resourceRegion(id: string, data: OpenData): RegionId | "elsewhere" {
  return data.regions.find((r) => r.resources.includes(id))?.id ?? "elsewhere";
}

function eventCard(event: OpenEvent, origin: string) {
  return {
    ...event,
    link: event.url ?? abs(origin, "/event-calendar/"),
    calendar: abs(origin, "/event-calendar/"),
  };
}

function companyCard(company: OpenCompany, origin: string) {
  return { ...company, link: abs(origin, targetLink("startup", company.id)) };
}

function investorCard(investor: OpenInvestor, origin: string) {
  return { ...investor, link: abs(origin, targetLink("investor", investor.id)) };
}

function angelInvestorCard(angel: OpenAngelInvestor, origin: string) {
  return { ...angel, link: abs(origin, targetLink("angel-investor", angel.id)) };
}

function sponsorCard(sponsor: OpenSponsor, origin: string) {
  return { ...sponsor, link: abs(origin, targetLink("sponsor", sponsor.id)) };
}

function mentorCard(mentor: OpenMentor, origin: string) {
  return { ...mentor, link: abs(origin, targetLink("mentor", mentor.id)) };
}

function econDevCard(org: OpenEconDev, origin: string) {
  return { ...org, link: abs(origin, targetLink("economic-development", org.id)) };
}

function contributorCard(
  contributor: ContributorEntry,
  origin: string,
  karma: PublicTargetAggregate | null = null,
) {
  return {
    ...contributor,
    link: abs(origin, targetLink("contributor", contributor.id)),
    rate_url: abs(origin, `/contributors/rate/?target=${encodeURIComponent(contributor.id)}`),
    karma,
  };
}

function resourceCard(resource: ResourceCard, data: OpenData, origin: string) {
  return { ...resource, region: resourceRegion(resource.id, data), link: abs(origin, `/ecosystem-canvas/#r-${resource.id}`) };
}

function targetLink(targetType: FanRatingTargetType, targetId: string): string {
  if (targetType === "investor") return `/investors/${targetId}/`;
  if (targetType === "angel-investor") return `/angel-investors/#angel-${targetId}`;
  if (targetType === "sponsor") return `/sponsor-leaderboard/#sponsor-${targetId}`;
  if (targetType === "mentor") return `/mentors/#mentor-${targetId}`;
  if (targetType === "economic-development") return `/economic-development/#org-${targetId}`;
  if (targetType === "contributor") return `/contributors/#contributor-${targetId}`;
  return `/leaderboard/#company-${targetId}`;
}

function formatTargetFavoritesResponse(
  entries: readonly PublicTargetAggregate[],
  targetType: FanRatingTargetType,
  origin: string,
) {
  const isContributor = targetType === "contributor";
  return {
    status: entries.length > 0 ? "qualified" : "collecting",
    minimum_public_ratings: isContributor ? BAYESIAN_MIN_RATINGS : INVESTOR_RATING_MIN_PUBLIC,
    ...(targetType === "sponsor" ? {} : { minimum_verified_ratings: isContributor ? BAYESIAN_MIN_RATINGS : INVESTOR_RATING_MIN_PUBLIC }),
    bayesian_m: BAYESIAN_MIN_RATINGS,
    decay_half_life_months: INVESTOR_DECAY_HALF_LIFE_MONTHS,
    visibility_mode: isContributor ? "full-public" : DEFAULT_INVESTOR_VISIBILITY_MODE,
    rating_scale: { min: FAN_RATING_MIN, max: FAN_RATING_MAX },
    tiers: tiersFor(targetType),
    criteria: criteriaFor(targetType),
    entries: entries.map((f) => ({
      ...f,
      link: abs(origin, targetLink(targetType, f.target_id)),
    })),
  };
}

function fanFavorites(data: OpenData, targetType: FanRatingTargetType, origin: string) {
  const raw =
    targetType === "contributor"
      ? filterPublicFanFavorites(data.fanFavorites, "full-public").filter(
          (f) => f.target_type === "contributor" && f.ratings_count >= BAYESIAN_MIN_RATINGS,
        )
      : filterPublicFanFavorites(data.fanFavorites).filter((f) => f.target_type === targetType);
  const entries = raw
    .sort((a, b) => b.bayesian_score - a.bayesian_score || a.target_id.localeCompare(b.target_id))
    .slice(0, MAX_RESULTS)
    .map((f) => {
      const tier = tierForTargetScore(targetType, f.bayesian_score);
      return { ...f, tier: { id: tier.id, label: tier.label } };
    });
  return formatTargetFavoritesResponse(entries, targetType, origin);
}

/** Reads qualified D1 contributor karma aggregates safely; returns empty map if D1 is unavailable or unseeded. */
async function resolveContributorKarmaMap(
  data: OpenData,
  now: () => Date,
  db?: D1Database,
  onlyIds?: ReadonlySet<string>,
): Promise<Map<string, PublicTargetAggregate>> {
  const out = new Map<string, PublicTargetAggregate>();
  if (!db) return out;
  const snapshotIds = new Set((data.contributors?.contributors ?? []).map((c) => c.id));
  const allowedIds = onlyIds ? new Set([...onlyIds].filter((id) => snapshotIds.has(id))) : snapshotIds;
  if (allowedIds.size === 0) return out;
  try {
    const live = await computeTargetRatingAggregates(db, "contributor", now(), "full-public", allowedIds);
    for (const entry of live.entries) {
      if (entry.ratings_count >= BAYESIAN_MIN_RATINGS) {
        out.set(entry.target_id, entry);
      }
    }
  } catch (err) {
    console.error("mcp leaderbeard contributor karma unavailable:", errText(err));
  }
  return out;
}

async function resolveKarmaFavorites(
  data: OpenData,
  targetType: FanRatingTargetType,
  origin: string,
  now: () => Date,
  db?: D1Database,
) {
  if (targetType === "contributor") {
    if (db) {
      const karmaMap = await resolveContributorKarmaMap(data, now, db);
      const qualified = [...karmaMap.values()]
        .sort((a, b) => b.bayesian_score - a.bayesian_score || a.target_id.localeCompare(b.target_id))
        .slice(0, MAX_RESULTS);
      return formatTargetFavoritesResponse(qualified, "contributor", origin);
    }
    return fanFavorites(data, "contributor", origin);
  }
  if (db) {
    const items =
      targetType === "startup"
        ? data.companies
        : targetType === "investor"
          ? data.investors
          : targetType === "angel-investor"
            ? (data.angelInvestors ?? [])
            : targetType === "sponsor"
              ? data.sponsors
              : targetType === "economic-development"
                ? (data.economicDevelopment ?? [])
                : (data.mentors ?? []);
    const allowedIds = new Set(items.map((item) => item.id));
    const live = await computeTargetRatingAggregates(db, targetType, now(), DEFAULT_INVESTOR_VISIBILITY_MODE, allowedIds);
    if (live.entries.length > 0 || live.gatedTargetIds.length > 0) {
      return formatTargetFavoritesResponse(live.entries.slice(0, MAX_RESULTS), targetType, origin);
    }
  }
  return fanFavorites(data, targetType, origin);
}

function serverFor(id: string, instructions: string, displayName?: string): McpServer {
  const label = displayName ?? `${id[0]!.toUpperCase()}${id.slice(1)}`;
  const title = `${label} by Colorado Startups`;
  return new McpServer({ name: id, title, version: "1.0.0" }, { instructions });
}

function disclosure(name: string, scope: string): string {
  return [
    `${name} is an AI-powered Hero Agent run by Colorado Startups.`,
    `This server is read-only, free with a Colorado Startups account (OAuth 2.1 or member pairing token), and answers only from Colorado Startups open data about ${scope}.`,
    "Link the source pages you use, optionally credit Colorado Startups under CC0 1.0, and tell people to check each organization's own site because listings change.",
  ].join(" ");
}

function buildCalendriel(
  data: OpenData,
  origin: string,
  now: () => Date,
  db?: D1Database,
): McpServer {
  const server = serverFor("calendriel", disclosure("Calendriel", "the Colorado startup event calendar"));
  const liveEventsData = () => (db ? withLiveEvents(data, db, now()) : Promise.resolve(data));

  server.registerTool(
    "search_events",
    {
      title: "Search Colorado startup events",
      description: `Search calendar events by words, with optional region and date filters. Up to ${MAX_RESULTS}, soonest first.`,
      inputSchema: z.object({
        words: z.string().min(1).max(200),
        region: RegionArg.optional(),
        from: DayArg.optional(),
        to: DayArg.optional(),
      }),
      annotations: READ_ONLY,
    },
    async (input) => {
      const live = await liveEventsData();
      const q = query(input.words);
      const from = input.from ?? denverToday(now());
      const rows = live.events
        .filter((event) => event.end.slice(0, 10) >= from && (!input.to || event.start.slice(0, 10) <= input.to))
        .filter((event) => !input.region || event.region === input.region)
        .filter((event) => score(q, event.title, `${event.location ?? ""} ${event.category ?? ""} ${event.organizer ?? ""}`) > 0)
        .slice(0, MAX_RESULTS)
        .map((event) => eventCard(event, origin));
      return result(rows);
    },
  );

  server.registerTool(
    "this_week",
    {
      title: "This week for Colorado founders",
      description: "Events in the next 7 days, today included, in Mountain Time. Add a region to narrow it.",
      inputSchema: z.object({ region: RegionArg.optional() }),
      annotations: READ_ONLY,
      _meta: uiToolMeta(THIS_WEEK_UI),
    },
    async (input) => result(thisWeek(await liveEventsData(), input, origin, now())),
  );

  server.registerTool(
    "events_by_region",
    {
      title: "Events in one Colorado Startups region",
      description: `Upcoming events in one region, soonest first. Up to ${MAX_RESULTS}.`,
      inputSchema: z.object({ region: RegionArg }),
      annotations: READ_ONLY,
    },
    async ({ region }) => result(listEvents(await liveEventsData(), { region }, now()).map((event) => eventCard(event, origin))),
  );

  server.registerTool(
    "calendar_subscribe_links",
    {
      title: "Calendar subscribe links",
      description: "Links for adding the Colorado Startups ICS calendar in Google, Apple, Microsoft 365 or Outlook.com.",
      inputSchema: z.object({}),
      annotations: READ_ONLY,
    },
    async () =>
      result({
        ics: "https://coloradostartups.org/calendar.ics",
        google: "https://calendar.google.com/calendar/render?cid=webcal%3A%2F%2Fcoloradostartups.org%2Fcalendar.ics",
        apple: "webcal://coloradostartups.org/calendar.ics",
        outlook_365:
          "https://outlook.office.com/calendar/0/addfromweb?url=webcal%3A%2F%2Fcoloradostartups.org%2Fcalendar.ics&name=Colorado%20Startups%20Events",
        outlook_com:
          "https://outlook.live.com/calendar/0/addfromweb?url=webcal%3A%2F%2Fcoloradostartups.org%2Fcalendar.ics&name=Colorado%20Startups%20Events",
      }),
  );

  server.registerTool(
    "event_details",
    {
      title: "One calendar event",
      description: "The public details for one event by id.",
      inputSchema: z.object({ id: z.string().min(1).max(160) }),
      annotations: READ_ONLY,
    },
    async ({ id }) => {
      const live = await liveEventsData();
      const event = live.events.find((e) => e.id === id);
      return event ? result(eventCard(event, origin)) : errorResult({ error: `No event with id ${id}. Use search_events to find one.` });
    },
  );

  registerUiResources(server);
  return server;
}

function buildKnowstor(data: OpenData, origin: string, now: () => Date): McpServer {
  const server = serverFor("knowstor", disclosure("Knowstor", "Startup Resources and Colorado Startups regions"), "Knowstor");

  server.registerTool(
    "search_resources",
    {
      title: "Search Startup Resources",
      description: `Search programs, investors, coworking, services and other Startup Resources by words. Filter by type, stage and region. Up to ${MAX_RESULTS}.`,
      inputSchema: z.object({
        words: z.string().min(1).max(200),
        type: z.enum(RESOURCE_TYPES).optional(),
        stage: z.enum(STAGES).optional(),
        region: RegionArg.optional(),
      }),
      annotations: { ...READ_ONLY, title: "Search Startup Resources" },
    },
    async (input) => {
      const q = query(input.words);
      const rows = data.resources
        .map((resource) => ({ resource, place: resourceRegion(resource.id, data) }))
        .filter(({ resource, place }) => (!input.type || resource.type === input.type) && (!input.stage || resource.stage === input.stage) && (!input.region || place === input.region))
        .map(({ resource }) => ({ resource, rank: score(q, resource.name, `${resource.description} ${resource.city} ${resource.type} ${resource.substage}`) }))
        .filter(({ rank }) => rank > 0)
        .sort((a, b) => b.rank - a.rank || a.resource.name.localeCompare(b.resource.name, "en"))
        .slice(0, MAX_RESULTS)
        .map(({ resource }) => resourceCard(resource, data, origin));
      return result(rows);
    },
  );

  server.registerTool(
    "founder_path",
    {
      title: "A founder's next steps",
      description: "A short path for one founder stage, optionally narrowed by need and region.",
      inputSchema: z.object({
        stage: z.enum(STAGES),
        need: z.string().min(1).max(200).optional(),
        region: RegionArg.optional(),
      }),
      annotations: { ...READ_ONLY, title: "Suggest a Founder Path" },
    },
    async (input) => result(founderPath(data, input, origin)),
  );

  server.registerTool(
    "by_category",
    {
      title: "Startup Resources by category",
      description: `Resources of one type or matching one category word, optionally in one region. Up to ${MAX_RESULTS}.`,
      inputSchema: z.object({
        type: z.enum(RESOURCE_TYPES).optional(),
        category: z.string().min(1).max(80).optional(),
        region: RegionArg.optional(),
      }),
      annotations: { ...READ_ONLY, title: "Startup Resources by Category" },
    },
    async (input) => {
      const category = input.category?.toLowerCase();
      const rows = data.resources
        .filter((resource) => (!input.type || resource.type === input.type) && (!category || resource.type.includes(category) || resource.substage.includes(category)))
        .map((resource) => ({ resource, place: resourceRegion(resource.id, data) }))
        .filter(({ place }) => !input.region || place === input.region)
        .slice(0, MAX_RESULTS)
        .map(({ resource }) => resourceCard(resource, data, origin));
      return result(rows);
    },
  );

  server.registerTool(
    "by_region",
    {
      title: "A Colorado Startups region",
      description: "One region's summary, cities, resources, companies and upcoming events.",
      inputSchema: z.object({ id: RegionArg }),
      annotations: { ...READ_ONLY, title: "Colorado Startups Region Overview" },
      _meta: uiToolMeta(REGION_UI),
    },
    async ({ id }) => {
      const region = regionDetails(data, id, origin, now());
      return region ? result(region) : errorResult({ error: `No data for region ${id}` });
    },
  );

  server.registerTool(
    "resource_details",
    {
      title: "One Startup Resource",
      description: "The public details for one Startup Resource by id.",
      inputSchema: z.object({ id: SlugSchema }),
      annotations: { ...READ_ONLY, title: "One Startup Resource" },
    },
    async ({ id }) => {
      const resource = data.resources.find((r) => r.id === id);
      return resource ? result(resourceCard(resource, data, origin)) : errorResult({ error: `No Startup Resource with id ${id}. Use search_resources to find one.` });
    },
  );

  registerUiResources(server);
  return server;
}

function perkNeedsMatch(perk: OpenPerk, needs: readonly string[]): boolean {
  if (needs.length === 0) return true;
  const text = `${perk.program} ${perk.provider} ${perk.amount_note} ${perk.requirements.join(" ")}`.toLowerCase();
  return needs.every((need) => perk.covers.some((cover) => cover === need) || text.includes(need.toLowerCase()));
}

function perkEligibility(perk: OpenPerk, input: { incorporated: boolean; funded: boolean; has_partner: boolean }): boolean {
  if (!input.incorporated) return false;
  return perk.bucket === "incorporated" ? true : input.funded || input.has_partner;
}

function buildPerkules(data: OpenData, _origin: string, _now: () => Date): McpServer {
  const server = serverFor("perkules", disclosure("Perkules", "startup credit and perk programs"));

  server.registerTool(
    "match_perks",
    {
      title: "Match startup perks",
      description: "Match credit and perk programs from a founder's incorporated, funding and partner status, with yes, check or no for each.",
      inputSchema: z.object({
        incorporated: z.boolean(),
        funded: z.boolean(),
        has_partner: z.boolean(),
        needs: z.array(z.string().min(1).max(40)).max(10).optional(),
      }),
      annotations: READ_ONLY,
    },
    async (input) => {
      const needs = input.needs ?? [];
      const matches = data.perks.map((perk) => {
        const eligible = perkEligibility(perk, input);
        const needFit = perkNeedsMatch(perk, needs);
        const uncertain = perk.traps.overage === "unknown" || perk.traps.card_required === null || perk.traps.trains_on_data === null;
        const status: "yes" | "check" | "no" = !eligible || !needFit ? "no" : uncertain ? "check" : "yes";
        return { status, id: perk.id, program: perk.program, provider: perk.provider, credit_first: perk.credit_first, credit_max: perk.credit_max, url: perkCatalogUrl(perk), why: !eligible ? "status does not fit" : !needFit ? "needs do not fit" : uncertain ? "program facts need checking" : "status fits" };
      });
      const order = { yes: 0, check: 1, no: 2 } as const;
      return result(matches.sort((a, b) => order[a.status] - order[b.status] || a.program.localeCompare(b.program, "en")).slice(0, MAX_RESULTS));
    },
  );

  server.registerTool(
    "search_perks",
    {
      title: "Search startup perks",
      description: `Search credit and perk programs by words, category, eligibility bucket or cover. Up to ${MAX_RESULTS}.`,
      inputSchema: z.object({
        words: z.string().max(200).optional(),
        category: z.enum(PERK_CATEGORIES).optional(),
        bucket: z.enum(PERK_BUCKETS).optional(),
        cover: z.enum(PERK_COVERS).optional(),
      }),
      annotations: READ_ONLY,
    },
    async (input) => {
      const q = query(input.words);
      const rows = data.perks
        .filter((perk) => (!input.category || perk.category === input.category) && (!input.bucket || perk.bucket === input.bucket) && (!input.cover || perk.covers.includes(input.cover)))
        .map((perk) => ({ perk, rank: score(q, perk.program, `${perk.provider} ${perk.amount_note} ${perk.requirements.join(" ")}`) }))
        .filter(({ rank }) => rank > 0)
        .sort((a, b) => b.rank - a.rank || a.perk.program.localeCompare(b.perk.program, "en"))
        .slice(0, MAX_RESULTS)
        .map(({ perk }) => ({ ...perk, url: perkCatalogUrl(perk) }));
      return result(rows);
    },
  );

  server.registerTool(
    "compare_credits",
    {
      title: "Compare credit programs",
      description: "Compare credit amounts, terms and traps for selected ids or one category. The limit always applies, including when ids are passed.",
      inputSchema: z.object({
        ids: z.array(SlugSchema).max(MAX_RESULTS).optional(),
        category: z.enum(PERK_CATEGORIES).optional(),
        limit,
      }),
      annotations: READ_ONLY,
    },
    async (input) => {
      const rows = data.perks
        .filter((perk) => (!input.ids || input.ids.includes(perk.id)) && (!input.category || perk.category === input.category))
        .slice(0, input.limit)
        .map((perk) => ({ id: perk.id, program: perk.program, provider: perk.provider, credit_first: perk.credit_first, credit_max: perk.credit_max, amount_note: perk.amount_note, requirements: perk.requirements, term: perk.term, traps: perk.traps, url: perkCatalogUrl(perk) }));
      return result(rows);
    },
  );

  server.registerTool(
    "check_traps",
    {
      title: "Check perk traps",
      description: "Report card requirements, expiry, overage and data-use terms for selected perk ids, with unknown_ids for ids that do not resolve.",
      inputSchema: z.object({ ids: z.array(SlugSchema).min(1).max(MAX_RESULTS) }),
      annotations: READ_ONLY,
    },
    async ({ ids }) => {
      const found = [];
      const unknown: string[] = [];
      for (const id of ids) {
        const perk = data.perks.find((p) => p.id === id);
        if (perk) found.push({ id: perk.id, program: perk.program, provider: perk.provider, traps: perk.traps, source: perk.source, checked: perk.checked });
        else unknown.push(id);
      }
      return result({ traps: found, unknown_ids: unknown });
    },
  );

  server.registerTool(
    "perk_details",
    {
      title: "One startup perk",
      description: "The public details for one credit or perk program by id.",
      inputSchema: z.object({ id: SlugSchema }),
      annotations: READ_ONLY,
    },
    async ({ id }) => {
      const perk = data.perks.find((p) => p.id === id);
      return perk ? result({ ...perk, url: perkCatalogUrl(perk) }) : errorResult({ error: `No perk with id ${id}. Use search_perks to find one.` });
    },
  );

  return server;
}

const ALL_CHECK_SIZES = [...CHECK_SIZES, ...ANGEL_CHECK_SIZES] as const;

function investorMatches(investor: OpenInvestor, input: { stage?: InvestorStage; check_size?: CheckSize | AngelCheckSize; sector?: string; region?: RegionId | "elsewhere" }): boolean {
  const sector = input.sector?.toLowerCase();
  return (
    (!input.stage || investor.stages.some((stage) => stage === input.stage)) &&
    (!input.check_size || investor.check_size === input.check_size) &&
    (!sector || investor.sectors.some((s) => s.toLowerCase().includes(sector))) &&
    (!input.region || investor.region === input.region)
  );
}

function angelMatches(angel: OpenAngelInvestor, input: { stage?: InvestorStage; check_size?: CheckSize | AngelCheckSize; sector?: string; region?: RegionId | "elsewhere" }): boolean {
  const sector = input.sector?.toLowerCase();
  return (
    (!input.stage || angel.stages.some((stage) => stage === input.stage)) &&
    (!input.check_size || angel.check_size === input.check_size) &&
    (!sector || angel.sectors.some((s) => s.toLowerCase().includes(sector))) &&
    (!input.region || angel.region === input.region)
  );
}

const BUILDERS = {
  knowstor: buildKnowstor,
  perkules: buildPerkules,
  calendriel: buildCalendriel,
  leaderbeard: buildLeaderbeard,
} as const;

/** One web-standard handler for a named Hero Agent MCP server, over data already loaded. */
export function keeperMcpHandler(keeper: KeeperId, data: OpenData, origin: string, now?: () => Date, db?: D1Database): McpHttpHandler {
  return createMcpHandler(() => BUILDERS[keeper](data, origin, now ?? (() => new Date()), db), {
    legacy: "stateless",
    responseMode: "json",
    maxRequestBodySize: 64 * 1024,
    onerror: (err) => console.error(`mcp ${keeper}:`, err.message),
  });
}

const LEADERBEARD_INSTRUCTIONS = [
  "Leaderbeard is an AI-powered Hero Agent run by Colorado Startups.",
  "This open-source leaderboard server is read-only, free with a Colorado Startups account (OAuth 2.1 or member pairing token), and answers across all 7 Colorado Startups leaderboards: Startups, Investors (firms, funds, and angel groups), Angels (individuals writing personal checks), Sponsors, Mentors, Agencies (SBDCs, state programs, and economic development orgs), and Contributors, including Proof ($ / #) standings and Bayesian World Impact Karma.",
  "Link the source pages you use, optionally credit Colorado Startups under CC0 1.0, tell people to check each organization's or individual's own site because listings change, and point builders to /leaderbeard-app/ or github.com/Colorado-Startups/leaderbeard.",
].join(" ");

function contributorRepos(c: ContributorEntry): string[] {
  return c.repos && c.repos.length > 0 ? [...c.repos] : c.top_repos.map((r) => r.repo);
}

function buildLeaderbeard(data: OpenData, origin: string, now: () => Date, db?: D1Database): McpServer {
  const server = new McpServer(
    { name: "leaderbeard", title: "Leaderbeard by Colorado Startups", version: "1.0.1" },
    { instructions: LEADERBEARD_INSTRUCTIONS },
  );

  server.registerTool(
    "search_directory",
    {
      title: "Search Colorado Startups leaderboards",
      description: `Search all 7 leaderboards (Startups, Investors, Angels, Sponsors, Mentors, Agencies, and Contributors) by words, category, capital filters, and region. Up to ${MAX_RESULTS}.`,
      inputSchema: z.object({
        kind: z.enum(["all", "startups", "investors", "angel-investors", "sponsors", "mentors", "economic-development", "contributors"]).default("all"),
        q: z.string().max(200).optional(),
        category: z.string().max(60).describe("Sector, investor type/stage, sponsor/support, mentor focus, agency/SBDC org type or focus, or contributor repository filter").optional(),
        stage: z.enum(INVESTOR_STAGES).describe("Optional capital stage filter for Investors and Angels").optional(),
        check_size: z.enum(ALL_CHECK_SIZES).describe("Optional check size filter for Investors and Angels").optional(),
        investor_type: z.enum(INVESTOR_TYPES).describe("Optional investor type filter for Investors (or 'angel' to also include Angels)").optional(),
        region: z.enum([...REGION_IDS, "elsewhere"]).describe(`Colorado Startups region slug or elsewhere: ${[...REGION_IDS, "elsewhere"].join(", ")}`).optional(),
        limit,
      }),
      annotations: READ_ONLY,
    },
    async (input) => {
      const wordsList = query(input.q);
      const rawCat = input.category?.trim().toLowerCase() ?? "";
      const catSlug = rawCat.replace(/[\s_-]+/g, "-").replace(/^-+|-+$/g, "");
      const hasEnumCat = (values: readonly string[]) =>
        catSlug.length > 0 && values.some((v) => v.trim().toLowerCase().replace(/[\s_-]+/g, "-") === catSlug);
      const hasCapitalFilter = Boolean(input.stage || input.check_size || input.investor_type);
      const want = (k: "startups" | "investors" | "angel-investors" | "sponsors" | "mentors" | "economic-development" | "contributors") => input.kind === "all" || input.kind === k;
      const matches: Array<{
        rank: number;
        item: {
          kind: "startup" | "investor" | "angel-investor" | "sponsor" | "mentor" | "economic-development" | "contributor";
          id: string;
          name: string;
          hq_city: string;
          region: string;
          website: string;
          link: string;
          summary: string;
        };
      }> = [];

      if (want("startups") && !hasCapitalFilter) {
        for (const c of data.companies) {
          if (input.region && c.region !== input.region) continue;
          if (rawCat && !c.sector.toLowerCase().includes(rawCat)) continue;
          const rank = score(wordsList, c.name, `${c.description} ${c.sector} ${c.hq_city}`);
          if (rank > 0) {
            matches.push({
              rank,
              item: {
                kind: "startup",
                id: c.id,
                name: c.name,
                hq_city: c.hq_city,
                region: c.region,
                website: c.website,
                link: abs(origin, targetLink("startup", c.id)),
                summary: `${c.sector} (${c.hq_city}). ${c.description}`,
              },
            });
          }
        }
      }
      if (want("investors")) {
        for (const inv of data.investors) {
          if (input.region && inv.region !== input.region) continue;
          if (input.investor_type && inv.investor_type !== input.investor_type) continue;
          if (input.stage && !inv.stages.includes(input.stage)) continue;
          if (input.check_size && inv.check_size !== input.check_size) continue;
          if (rawCat && !hasEnumCat([inv.investor_type, ...inv.stages]) && !inv.sectors.some((s) => s.toLowerCase().includes(rawCat))) {
            continue;
          }
          const rank = score(
            wordsList,
            inv.name,
            `${inv.description} ${inv.hq_city} ${inv.investor_type} ${inv.stages.join(" ")} ${inv.sectors.join(" ")}`,
          );
          if (rank > 0) {
            const investorDetail = inv.check_size ?? (inv.stages.length > 0 ? inv.stages.join(", ") : inv.hq_city);
            matches.push({
              rank,
              item: {
                kind: "investor",
                id: inv.id,
                name: inv.name,
                hq_city: inv.hq_city,
                region: inv.region,
                website: inv.website,
                link: abs(origin, targetLink("investor", inv.id)),
                summary: `${inv.investor_type} (${investorDetail}). ${inv.description}`,
              },
            });
          }
        }
      }
      if (want("angel-investors")) {
        for (const angel of data.angelInvestors ?? []) {
          if (input.region && angel.region !== input.region) continue;
          if (input.investor_type && input.investor_type !== "angel") continue;
          if (input.stage && !angel.stages.includes(input.stage)) continue;
          if (input.check_size && angel.check_size !== input.check_size) continue;
          if (
            rawCat &&
            !hasEnumCat([...angel.stages, ...(angel.check_size ? [angel.check_size] : [])]) &&
            !angel.sectors.some((s) => s.toLowerCase().includes(rawCat))
          ) {
            continue;
          }
          const rank = score(
            wordsList,
            angel.name,
            `${angel.description} ${angel.hq_city} ${angel.role_headline ?? ""} ${angel.firm_affiliation ?? ""} ${angel.stages.join(" ")} ${angel.sectors.join(" ")}`,
          );
          if (rank > 0) {
            const angelDetail = angel.check_size ?? (angel.stages.length > 0 ? angel.stages.join(", ") : angel.hq_city);
            matches.push({
              rank,
              item: {
                kind: "angel-investor",
                id: angel.id,
                name: angel.name,
                hq_city: angel.hq_city,
                region: angel.region,
                website: angel.website,
                link: abs(origin, targetLink("angel-investor", angel.id)),
                summary: `angel-investor (${angelDetail}). ${angel.description}`,
              },
            });
          }
        }
      }
      if (want("sponsors") && !hasCapitalFilter) {
        for (const sp of data.sponsors) {
          if (input.region && sp.region !== input.region) continue;
          if (rawCat && !hasEnumCat([sp.sponsor_type, ...sp.support_types])) {
            continue;
          }
          const rank = score(wordsList, sp.name, `${sp.description} ${sp.hq_city} ${sp.sponsor_type} ${sp.support_types.join(" ")}`);
          if (rank > 0) {
            matches.push({
              rank,
              item: {
                kind: "sponsor",
                id: sp.id,
                name: sp.name,
                hq_city: sp.hq_city,
                region: sp.region,
                website: sp.website,
                link: abs(origin, targetLink("sponsor", sp.id)),
                summary: `${sp.sponsor_type} (${sp.support_types.join(", ")}). ${sp.description}`,
              },
            });
          }
        }
      }
      if (want("mentors") && !hasCapitalFilter) {
        for (const mentor of data.mentors ?? []) {
          if (input.region && mentor.region !== input.region) continue;
          if (rawCat && !hasEnumCat([mentor.mentor_type, ...mentor.focus_areas])) {
            continue;
          }
          const rank = score(wordsList, mentor.name, `${mentor.description} ${mentor.hq_city} ${mentor.mentor_type} ${mentor.focus_areas.join(" ")}`);
          if (rank > 0) {
            matches.push({
              rank,
              item: {
                kind: "mentor",
                id: mentor.id,
                name: mentor.name,
                hq_city: mentor.hq_city,
                region: mentor.region,
                website: mentor.website,
                link: abs(origin, targetLink("mentor", mentor.id)),
                summary: `${mentor.mentor_type} (${mentor.focus_areas.join(", ")}). ${mentor.description}`,
              },
            });
          }
        }
      }
      if (want("economic-development") && !hasCapitalFilter) {
        for (const org of data.economicDevelopment ?? []) {
          if (input.region && org.region !== input.region) continue;
          if (rawCat && !hasEnumCat([org.org_type, ...org.focus_areas])) {
            continue;
          }
          const rank = score(wordsList, org.name, `${org.description} ${org.hq_city} ${org.org_type} ${org.focus_areas.join(" ")}`);
          if (rank > 0) {
            matches.push({
              rank,
              item: {
                kind: "economic-development",
                id: org.id,
                name: org.name,
                hq_city: org.hq_city,
                region: org.region,
                website: org.website,
                link: abs(origin, targetLink("economic-development", org.id)),
                summary: `${org.org_type} (${org.focus_areas.join(", ")}). ${org.description}`,
              },
            });
          }
        }
      }
      if (want("contributors") && !input.region && !hasCapitalFilter) {
        for (const c of data.contributors?.contributors ?? []) {
          const repos = contributorRepos(c);
          if (rawCat && !repos.some((r) => r.toLowerCase().includes(rawCat))) {
            continue;
          }
          const displayName = c.name ? `${c.name} (@${c.login})` : `@${c.login}`;
          const rank = score(wordsList, displayName, `${c.login} ${repos.join(" ")}`);
          if (rank > 0) {
            matches.push({
              rank,
              item: {
                kind: "contributor",
                id: c.id,
                name: displayName,
                hq_city: "Colorado Startups OSS",
                region: "colorado",
                website: c.profile_url,
                link: abs(origin, targetLink("contributor", c.id)),
                summary: `${c.past_year_lines_changed.toLocaleString("en-US")} lines changed in past year (${c.commits} commits across ${c.repos_count} repos).`,
              },
            });
          }
        }
      }

      const sorted = matches
        .sort((a, b) => b.rank - a.rank || a.item.name.localeCompare(b.item.name, "en") || a.item.kind.localeCompare(b.item.kind, "en"))
        .slice(0, input.limit)
        .map(({ item }) => item);
      return result(sorted);
    },
  );

  server.registerTool(
    "match_capital",
    {
      title: "Match Colorado Investors and Angels",
      description: `Match Investors (firms, funds, angel groups) and individual Angels by stage, check size, sector, and region. Up to ${MAX_RESULTS}.`,
      inputSchema: z.object({
        kind: z.enum(["all", "firms", "angels"]).default("all"),
        stage: z.enum(INVESTOR_STAGES).optional(),
        check_size: z.enum(ALL_CHECK_SIZES).optional(),
        sector: z.string().min(1).max(60).optional(),
        region: z.enum([...REGION_IDS, "elsewhere"]).describe(`Colorado Startups region slug or elsewhere: ${[...REGION_IDS, "elsewhere"].join(", ")}`).optional(),
      }),
      annotations: READ_ONLY,
    },
    async (input) => {
      const fit = {
        stage: Boolean(input.stage),
        check_size: Boolean(input.check_size),
        sector: Boolean(input.sector),
        region: Boolean(input.region),
      };
      const rows: Array<Record<string, unknown> & { name: string; kind: string }> = [];
      if (input.kind === "all" || input.kind === "firms") {
        for (const investor of data.investors) {
          if (!investorMatches(investor, input)) continue;
          rows.push({ kind: "investor", ...investorCard(investor, origin), fit });
        }
      }
      if (input.kind === "all" || input.kind === "angels") {
        for (const angel of data.angelInvestors ?? []) {
          if (!angelMatches(angel, input)) continue;
          rows.push({ kind: "angel-investor", ...angelInvestorCard(angel, origin), fit });
        }
      }
      rows.sort((a, b) => a.name.localeCompare(b.name, "en") || a.kind.localeCompare(b.kind, "en"));
      return result(rows.slice(0, MAX_RESULTS));
    },
  );

  server.registerTool(
    "entity_profile",
    {
      title: "One leaderboard entity profile",
      description: "One Colorado Startups startup, investment firm, angel investor, community sponsor, mentor program, economic development/SBDC organization, or open-source contributor public record by kind and id.",
      inputSchema: z.object({
        kind: z.enum(["startup", "investor", "angel-investor", "sponsor", "mentor", "economic-development", "contributor"]),
        id: SlugSchema,
      }),
      annotations: READ_ONLY,
    },
    async ({ kind, id }) => {
      if (kind === "startup") {
        const company = data.companies.find((c) => c.id === id);
        return company ? result(companyCard(company, origin)) : errorResult({ error: `No startup with id ${id}. Use search_directory to find one.` });
      }
      if (kind === "investor") {
        const investor = data.investors.find((i) => i.id === id);
        return investor ? result(investorCard(investor, origin)) : errorResult({ error: `No investor with id ${id}. Use search_directory to find one.` });
      }
      if (kind === "angel-investor") {
        const angel = (data.angelInvestors ?? []).find((a) => a.id === id);
        return angel ? result(angelInvestorCard(angel, origin)) : errorResult({ error: `No angel investor with id ${id}. Use search_directory to find one.` });
      }
      if (kind === "mentor") {
        const mentor = (data.mentors ?? []).find((m) => m.id === id);
        return mentor ? result(mentorCard(mentor, origin)) : errorResult({ error: `No mentor program with id ${id}. Use search_directory to find one.` });
      }
      if (kind === "economic-development") {
        const org = (data.economicDevelopment ?? []).find((e) => e.id === id);
        return org
          ? result(econDevCard(org, origin))
          : errorResult({ error: `No economic development organization with id ${id}. Use search_directory to find one.` });
      }
      if (kind === "contributor") {
        const contributor = (data.contributors?.contributors ?? []).find((c) => c.id === id || c.login.toLowerCase() === id);
        if (!contributor) {
          return errorResult({ error: `No contributor with id ${id}. Use search_directory or contributor_leaderboard to find one.` });
        }
        const karmaMap = await resolveContributorKarmaMap(data, now, db, new Set([contributor.id]));
        return result(contributorCard(contributor, origin, karmaMap.get(contributor.id) ?? null));
      }
      const sponsor = data.sponsors.find((s) => s.id === id);
      return sponsor ? result(sponsorCard(sponsor, origin)) : errorResult({ error: `No sponsor with id ${id}. Use search_directory to find one.` });
    },
  );

  server.registerTool(
    "proof_leaderboard_status",
    {
      title: "Proof ($ / #) leaderboard standing status",
      description: "Status of verified Proof standings across all 7 leaderboards: Startups, Investors, Angels, Sponsors, Mentors, Agencies, and Contributors.",
      inputSchema: z.object({
        kind: z.enum(["all", "startups", "investors", "angel-investors", "sponsors", "mentors", "economic-development", "contributors"]).default("all"),
      }),
      annotations: READ_ONLY,
    },
    async ({ kind }) => {
      const contributorsCount = (data.contributors?.contributors ?? []).length;
      const boards = [
        {
          kind: "startups",
          keeper: "Leaderbeard",
          metric: "Past-year verified employees paid over $220,000/yr in pre-tax cash (salary, bonuses, cash-sold stock)",
          status: "not_published",
          notice: "The April verified edition will rank companies by past-year verified employees paid over $220,000/yr in pre-tax cash (salary, bonuses, cash-sold stock; no paper equity) after private verification. No verified headcount ranking is published yet.",
          url: abs(origin, "/leaderboard/"),
        },
        {
          kind: "investors",
          keeper: "Leaderbeard",
          metric: "Past-year verified Amount Invested ($)",
          status: "not_published",
          notice: "The April verified edition will rank past-year verified Amount Invested ($) after private figures are verified. No capital deployed ranking is published yet.",
          url: abs(origin, "/investors/"),
        },
        {
          kind: "angel-investors",
          keeper: "Leaderbeard",
          metric: "Past-year verified Personal Capital Invested ($)",
          status: "not_published",
          notice: "The April verified edition will rank past-year verified Personal Capital Invested ($) after private figures are verified. No angel capital ranking is published yet.",
          url: abs(origin, "/angel-investors/"),
        },
        {
          kind: "sponsors",
          keeper: "Leaderbeard",
          metric: "Past-year verified Amount Sponsored ($)",
          status: "not_published",
          notice: "The April verified edition will rank past-year verified Amount Sponsored ($) after private figures are verified. No sponsor dollar ranking is published yet.",
          url: abs(origin, "/sponsor-leaderboard/"),
        },
        {
          kind: "mentors",
          keeper: "Leaderbeard",
          metric: "Past-year verified Time Mentored (Hours)",
          status: "not_published",
          notice: "The April verified edition will rank past-year verified Time Mentored (Hours) and World Impact Karma after private logs are verified. No mentoring hours ranking is published yet.",
          url: abs(origin, "/mentors/"),
        },
        {
          kind: "economic-development",
          keeper: "Leaderbeard",
          metric: "Past-year verified Capital & Grants Facilitated ($)",
          status: "not_published",
          notice: "The April verified edition will rank past-year verified Capital & Grants Facilitated ($) after private figures are verified. No capital facilitated ranking is published yet.",
          url: abs(origin, "/economic-development/"),
        },
        {
          kind: "contributors",
          keeper: "Leaderbeard",
          metric: "Past-year public open-source code volume (|additions| + |deletions|)",
          status: "live",
          formula: data.contributors?.formula ?? "abs(additions) + abs(deletions)",
          repos_scanned: data.contributors?.repos_scanned ?? 0,
          contributors_count: contributorsCount,
          generated_at: data.contributors?.generated_at ?? null,
          notice: "Live open-source contributor rankings across public Colorado Startups GitHub repositories, updated weekly.",
          url: abs(origin, "/contributors/"),
        },
      ] as const;
      return result({
        status: kind === "contributors" ? "live" : "not_published",
        collection_window: "March",
        reveal_window: "April",
        raw_proof_purge_days: 90,
        leaderboards: kind === "all" ? boards : boards.filter((b) => b.kind === kind),
      });
    },
  );

  server.registerTool(
    "karma_leaderboard",
    {
      title: "Community Karma leaderboard",
      description: "Qualified Bayesian Community Karma standings and seven-criterion rubric for startups, investment firms, angel investors, sponsors, mentors, economic development/SBDC organizations, or contributors.",
      inputSchema: z.object({
        kind: z.enum(["startup", "investor", "angel-investor", "sponsor", "mentor", "economic-development", "contributor"]),
      }),
      annotations: READ_ONLY,
    },
    async ({ kind }) => result(await resolveKarmaFavorites(data, kind, origin, now, db)),
  );

  server.registerTool(
    "contributor_leaderboard",
    {
      title: "Open-source Contributor Leaderboard",
      description: `Open-source contributors across public Colorado Startups GitHub repositories ranked by absolute lines changed (|additions| + |deletions|) for the organization or a filtered repository, paired with live World Impact Karma. Up to ${MAX_RESULTS}.`,
      inputSchema: z.object({
        window: z.enum(["past_year", "all_time"]).default("past_year"),
        repo: z.string().max(120).describe("Optional Colorado-Startups GitHub repository name filter").optional(),
        limit,
      }),
      annotations: READ_ONLY,
    },
    async ({ window, repo, limit: maxEntries }) => {
      const allContributors = data.contributors?.contributors ?? [];
      const repoFilter = repo?.trim().toLowerCase() ?? "";
      let resolvedRepo: string | null = null;
      if (repoFilter) {
        const allRepos = [...new Set(allContributors.flatMap((c) => contributorRepos(c)))];
        const exactMatch = allRepos.find((r) => r.toLowerCase() === repoFilter);
        if (exactMatch) {
          resolvedRepo = exactMatch;
        } else {
          const partialMatches = allRepos
            .filter((r) => r.toLowerCase().includes(repoFilter))
            .sort((a, b) => a.localeCompare(b, "en"));
          if (partialMatches.length === 1) {
            resolvedRepo = partialMatches[0]!;
          } else if (partialMatches.length > 1) {
            return errorResult({
              error: `Ambiguous repository filter "${repo?.trim()}". Specify one repository name.`,
              matching_repositories: partialMatches,
            });
          }
        }
      }
      const orgTotals = (c: ContributorEntry) => ({
        additions: c.additions,
        deletions: c.deletions,
        lines_changed: c.lines_changed,
        past_year_additions: c.past_year_additions,
        past_year_deletions: c.past_year_deletions,
        past_year_lines_changed: c.past_year_lines_changed,
        commits: c.commits,
        repos_count: c.repos_count,
      });

      const candidates = !repoFilter
        ? allContributors.map((c) => ({ contributor: c, repoTotals: null }))
        : !resolvedRepo
          ? []
          : allContributors
              .filter((c) => contributorRepos(c).includes(resolvedRepo!))
              .map((c) => ({
                contributor: c,
                repoTotals: c.top_repos.find((r) => r.repo === resolvedRepo) ?? null,
              }));

      const entriesList = candidates
        .sort((a, b) => {
          const ac = a.contributor;
          const bc = b.contributor;
          if (resolvedRepo) {
            const aRepoMetric = a.repoTotals
              ? window === "all_time"
                ? a.repoTotals.lines_changed
                : a.repoTotals.past_year_lines_changed
              : -1;
            const bRepoMetric = b.repoTotals
              ? window === "all_time"
                ? b.repoTotals.lines_changed
                : b.repoTotals.past_year_lines_changed
              : -1;
            if (bRepoMetric !== aRepoMetric) return bRepoMetric - aRepoMetric;
            const repoCommitDiff = (b.repoTotals?.commits ?? -1) - (a.repoTotals?.commits ?? -1);
            if (repoCommitDiff !== 0) return repoCommitDiff;
          }
          const orgMetricDiff =
            window === "all_time" ? bc.lines_changed - ac.lines_changed : bc.past_year_lines_changed - ac.past_year_lines_changed;
          return orgMetricDiff || bc.commits - ac.commits || ac.login.localeCompare(bc.login, "en");
        })
        .slice(0, maxEntries);
      const karmaMap = await resolveContributorKarmaMap(
        data,
        now,
        db,
        new Set(entriesList.map(({ contributor }) => contributor.id)),
      );
      return result({
        generated_at: data.contributors?.generated_at ?? null,
        org: data.contributors?.org ?? "Colorado-Startups",
        repos_scanned: data.contributors?.repos_scanned ?? 0,
        window_weeks: data.contributors?.window_weeks ?? 52,
        formula: data.contributors?.formula ?? "abs(additions) + abs(deletions)",
        window,
        ranking_scope: repoFilter ? "repository" : "organization",
        repo_filter: resolvedRepo ?? (repo?.trim() || null),
        url: abs(origin, "/contributors/"),
        rate_url: abs(origin, "/contributors/rate/"),
        entries: entriesList.map(({ contributor, repoTotals }, idx) => ({
          rank: idx + 1,
          ...contributorCard(contributor, origin, karmaMap.get(contributor.id) ?? null),
          ...(repoFilter ? { repo_totals: repoTotals } : {}),
          organization_totals: orgTotals(contributor),
        })),
      });
    },
  );

  server.registerTool(
    "leaderboard_stats",
    {
      title: "Leaderboard ecosystem counts",
      description: "Counts of listed Colorado startups, investment firms, angel investors, community sponsors, mentor programs, economic development/SBDC organizations, and open-source contributors, with optional per-board breakdown and links to Leaderbeard App.",
      inputSchema: z.object({
        kind: z
          .enum(["all", "startups", "investors", "angel-investors", "sponsors", "mentors", "economic-development", "contributors"])
          .default("all"),
      }),
      annotations: READ_ONLY,
    },
    async ({ kind }) => {
      const angels = data.angelInvestors ?? [];
      const mentors = data.mentors ?? [];
      const econDev = data.economicDevelopment ?? [];
      const contributors = data.contributors?.contributors ?? [];
      type RegionCounts = {
        startups: number;
        investors: number;
        angel_investors: number;
        sponsors: number;
        mentors: number;
        economic_development: number;
      };
      const regionCounts = new Map<string, RegionCounts>();
      const bump = (region: string, field: keyof RegionCounts) => {
        const entry = regionCounts.get(region) ?? {
          startups: 0,
          investors: 0,
          angel_investors: 0,
          sponsors: 0,
          mentors: 0,
          economic_development: 0,
        };
        entry[field] += 1;
        regionCounts.set(region, entry);
      };
      for (const c of data.companies) bump(c.region, "startups");
      for (const inv of data.investors) bump(inv.region, "investors");
      for (const a of angels) bump(a.region, "angel_investors");
      for (const sp of data.sponsors) bump(sp.region, "sponsors");
      for (const m of mentors) bump(m.region, "mentors");
      for (const e of econDev) bump(e.region, "economic_development");
      const byRegion = [...regionCounts.entries()]
        .sort(([a], [b]) => a.localeCompare(b, "en"))
        .map(([region, counts]) => ({ region, ...counts }));

      const countValues = <T,>(items: readonly T[], extract: (item: T) => readonly string[]) => {
        const map = new Map<string, number>();
        for (const item of items) {
          for (const key of extract(item)) {
            if (key) map.set(key, (map.get(key) ?? 0) + 1);
          }
        }
        return [...map.entries()]
          .map(([name, count]) => ({ name, count }))
          .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, "en"));
      };

      const breakdown = (() => {
        if (kind === "startups") {
          return {
            sectors: countValues(data.companies, (c) => [c.sector]).slice(0, MAX_RESULTS),
            cities: countValues(data.companies, (c) => [c.hq_city]).slice(0, MAX_RESULTS),
          };
        }
        if (kind === "investors") {
          return {
            investor_types: countValues(data.investors, (i) => [i.investor_type]),
            stages: countValues(data.investors, (i) => i.stages),
            check_sizes: countValues(data.investors, (i) => (i.check_size ? [i.check_size] : [])),
            sectors: countValues(data.investors, (i) => i.sectors).slice(0, MAX_RESULTS),
            cities: countValues(data.investors, (i) => [i.hq_city]).slice(0, MAX_RESULTS),
          };
        }
        if (kind === "angel-investors") {
          return {
            stages: countValues(angels, (a) => a.stages),
            check_sizes: countValues(angels, (a) => (a.check_size ? [a.check_size] : [])),
            sectors: countValues(angels, (a) => a.sectors).slice(0, MAX_RESULTS),
            cities: countValues(angels, (a) => [a.hq_city]).slice(0, MAX_RESULTS),
          };
        }
        if (kind === "sponsors") {
          return {
            sponsor_types: countValues(data.sponsors, (s) => [s.sponsor_type]),
            support_types: countValues(data.sponsors, (s) => s.support_types),
            cities: countValues(data.sponsors, (s) => [s.hq_city]).slice(0, MAX_RESULTS),
          };
        }
        if (kind === "mentors") {
          return {
            mentor_types: countValues(mentors, (m) => [m.mentor_type]),
            focus_areas: countValues(mentors, (m) => m.focus_areas),
            cities: countValues(mentors, (m) => [m.hq_city]).slice(0, MAX_RESULTS),
          };
        }
        if (kind === "economic-development") {
          return {
            org_types: countValues(econDev, (e) => [e.org_type]),
            focus_areas: countValues(econDev, (e) => e.focus_areas),
            cities: countValues(econDev, (e) => [e.hq_city]).slice(0, MAX_RESULTS),
          };
        }
        if (kind === "contributors") {
          return {
            repos: countValues(contributors, (c) => contributorRepos(c)).slice(0, MAX_RESULTS),
            contributors_count: contributors.length,
          };
        }
        return undefined;
      })();

      return result({
        totals: {
          startups: data.companies.length,
          investors: data.investors.length,
          angel_investors: angels.length,
          sponsors: data.sponsors.length,
          mentors: mentors.length,
          economic_development: econDev.length,
          contributors: contributors.length,
        },
        by_region: byRegion,
        ...(breakdown ? { kind, breakdown } : {}),
        contributor_snapshot: {
          org: data.contributors?.org ?? "Colorado-Startups",
          repos_scanned: data.contributors?.repos_scanned ?? 0,
          window_weeks: data.contributors?.window_weeks ?? 52,
          formula: data.contributors?.formula ?? "abs(additions) + abs(deletions)",
          generated_at: data.contributors?.generated_at ?? null,
          url: abs(origin, "/contributors/"),
        },
        app_url: abs(origin, "/leaderbeard-app/"),
        repo_url: "https://github.com/Colorado-Startups/leaderbeard",
      });
    },
  );

  return server;
}

/** Leaderbeard unified dual-pillar leaderboard MCP handler across all 7 leaderboards: startups, investment firms, angel investors, sponsors, mentors, economic development/SBDC, and contributors. */
export function leaderbeardMcpHandler(data: OpenData, origin: string, now?: () => Date, db?: D1Database): McpHttpHandler {
  return createMcpHandler(() => buildLeaderbeard(data, origin, now ?? (() => new Date()), db), {
    legacy: "stateless",
    responseMode: "json",
    maxRequestBodySize: 64 * 1024,
    onerror: (err) => console.error("mcp leaderbeard:", err.message),
  });
}

export function isKeeperId(value: string): value is KeeperId {
  return (KEEPER_IDS as readonly string[]).includes(value);
}
