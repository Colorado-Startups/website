// The eleven /mcp tools as pure functions over the open data: search, events,
// region, path, company, guide, this_week, regions_ranking, how_to_contribute,
// hero_agents and site_directory.
// No SDK imports, so test/unit/mcp/tools.test.ts runs them in plain Node. Every
// list holds at most MAX_RESULTS items, and every link is absolute on the origin
// the request came to.
import { REGION_META, SUBSTAGES, WAYS_IN, type OpenEvent, type OpenRegion, type RegionId, type ResourceCard, type Stage } from "@cs/shared";

import { ACTIVE_PUBLIC_REPO_COUNT, ALL_PUBLIC_REPOS, ALL_PUBLIC_REPOS_GROUPS } from "../../src/lib/open-source/repos";
import type { OpenData } from "./data";
import { perkCatalogUrl } from "../../src/lib/perks/perk-views";

export const MAX_RESULTS = 25;
export const SEARCH_TYPES = [
  "resource",
  "company",
  "guide",
  "agent",
  "perk",
  "investor",
  "angel-investor",
  "sponsor",
  "mentor",
  "economic-development",
  "contributor",
] as const;
export type SearchType = (typeof SEARCH_TYPES)[number];

const TIME_ZONE = "America/Denver";

export interface Hit {
  type: SearchType;
  id: string;
  name: string;
  description: string;
  /** The page on this site that shows it. */
  url: string;
  /** Its own website, for a resource or a company. */
  website?: string;
  city?: string;
  region?: string;
  kind?: string;
}

/** Lowercase words of two or more letters or digits. */
export function words(text: string): string[] {
  return text.toLowerCase().normalize("NFKC").match(/[\p{L}\p{N}]{2,}/gu) ?? [];
}

// The query words a record holds: each one found in the name or, failing
// that, in the rest of the text. A word matches as a prefix.
function matches(query: readonly string[], name: string, rest: string) {
  const inName = new Set(words(name));
  const inRest = new Set(words(rest));
  const named: string[] = [];
  const other: string[] = [];
  for (const w of query) {
    if ([...inName].some((n) => n.startsWith(w))) named.push(w);
    else if ([...inRest].some((n) => n.startsWith(w))) other.push(w);
  }
  return { named, other };
}

// Each query word found in the name counts 3, in the rest of the text 1. A
// record with no query word scores 0 and is left out.
function score(query: readonly string[], name: string, rest: string): number {
  const { named, other } = matches(query, name, rest);
  return named.length * 3 + other.length;
}

const resourceText = (r: ResourceCard) => `${r.description} ${r.city} ${r.type} ${r.stage} ${r.substage}`;

function regionOfResource(id: string, regions: readonly OpenRegion[]): RegionId | "elsewhere" {
  return regions.find((r) => r.resources.includes(id))?.id ?? "elsewhere";
}

export interface SearchInput {
  words: string;
  type?: SearchType;
  region?: RegionId;
}

/** Resources, companies and guides that match the words, best first. */
export function search(data: OpenData, input: SearchInput, origin: string): Hit[] {
  const query = [...new Set(words(input.words))];
  if (query.length === 0) return [];
  const abs = (path: string) => new URL(path, origin).toString();
  const hits: { hit: Hit; score: number }[] = [];
  const want = (t: SearchType) => !input.type || input.type === t;
  const inRegion = (r: string) => !input.region || input.region === r;

  if (want("resource")) {
    for (const r of data.resources) {
      const region = regionOfResource(r.id, data.regions);
      if (!inRegion(region)) continue;
      const s = score(query, r.name, resourceText(r));
      if (s > 0) {
        hits.push({
          score: s,
          hit: {
            type: "resource",
            id: r.id,
            name: r.name,
            description: r.description,
            url: abs(`/ecosystem-canvas/#r-${r.id}`),
            website: r.url,
            city: r.city,
            region,
            kind: r.type,
          },
        });
      }
    }
  }
  if (want("company")) {
    for (const c of data.companies) {
      if (!inRegion(c.region)) continue;
      const s = score(query, c.name, `${c.description} ${c.sector} ${c.hq_city}`);
      if (s > 0) {
        hits.push({
          score: s,
          hit: {
            type: "company",
            id: c.id,
            name: c.name,
            description: c.description,
            url: abs("/leaderboard/"),
            website: c.website,
            city: c.hq_city,
            region: c.region,
            kind: c.sector,
          },
        });
      }
    }
  }
  if (want("guide")) {
    for (const g of data.guides) {
      if (!inRegion(g.region)) continue;
      const s = score(query, g.title, `${g.description} ${g.answer}`);
      if (s > 0) {
        hits.push({
          score: s,
          hit: { type: "guide", id: g.id, name: g.title, description: g.description, url: abs(g.url), region: g.region },
        });
      }
    }
  }
  if (want("agent") && (!input.region || input.type === "agent")) {
    for (const a of data.agents ?? []) {
      const s = score(query, a.name, `${a.title} ${a.role} ${a.summary} ${a.on_site_summary} ${a.keywords.join(" ")}`);
      if (s > 0) {
        hits.push({
          score: s,
          hit: {
            type: "agent",
            id: a.id,
            name: a.name,
            description: a.summary,
            url: abs(a.app_url ?? a.url),
            website: a.repo_url,
            kind: a.track,
          },
        });
      }
    }
  }
  if (want("perk") && (!input.region || input.type === "perk")) {
    for (const p of data.perks) {
      const s = score(query, p.program, `${p.provider} ${p.category} ${p.amount_note} ${p.requirements.join(" ")} ${p.covers.join(" ")}`);
      if (s > 0) {
        hits.push({
          score: s,
          hit: {
            type: "perk",
            id: p.id,
            name: p.program,
            description: p.amount_note,
            url: abs(`/perks/${p.id}/`),
            website: perkCatalogUrl(p),
            kind: p.category,
          },
        });
      }
    }
  }
  if (want("investor")) {
    for (const inv of data.investors) {
      if (!inRegion(inv.region)) continue;
      const s = score(query, inv.name, `${inv.description} ${inv.hq_city} ${inv.investor_type} ${inv.stages.join(" ")} ${inv.sectors.join(" ")}`);
      if (s > 0) {
        hits.push({
          score: s,
          hit: {
            type: "investor",
            id: inv.id,
            name: inv.name,
            description: inv.description,
            url: abs(`/investors/${inv.id}/`),
            website: inv.website,
            city: inv.hq_city,
            region: inv.region,
            kind: inv.investor_type,
          },
        });
      }
    }
  }
  if (want("angel-investor")) {
    for (const a of data.angelInvestors ?? []) {
      if (!inRegion(a.region)) continue;
      const s = score(
        query,
        a.name,
        `${a.description} ${a.hq_city} ${a.role_headline ?? ""} ${a.firm_affiliation ?? ""} ${a.stages.join(" ")} ${a.sectors.join(" ")}`,
      );
      if (s > 0) {
        hits.push({
          score: s,
          hit: {
            type: "angel-investor",
            id: a.id,
            name: a.name,
            description: a.description,
            url: abs(`/angel-investors/${a.id}/`),
            website: a.website,
            city: a.hq_city,
            region: a.region,
            kind: "angel-investor",
          },
        });
      }
    }
  }
  if (want("sponsor")) {
    for (const sp of data.sponsors) {
      if (!inRegion(sp.region)) continue;
      const s = score(query, sp.name, `${sp.description} ${sp.hq_city} ${sp.sponsor_type} ${sp.support_types.join(" ")}`);
      if (s > 0) {
        hits.push({
          score: s,
          hit: {
            type: "sponsor",
            id: sp.id,
            name: sp.name,
            description: sp.description,
            url: abs(`/sponsor-leaderboard/${sp.id}/`),
            website: sp.website,
            city: sp.hq_city,
            region: sp.region,
            kind: sp.sponsor_type,
          },
        });
      }
    }
  }
  if (want("mentor")) {
    for (const m of data.mentors ?? []) {
      if (!inRegion(m.region)) continue;
      const s = score(query, m.name, `${m.description} ${m.hq_city} ${m.mentor_type} ${m.focus_areas.join(" ")}`);
      if (s > 0) {
        hits.push({
          score: s,
          hit: {
            type: "mentor",
            id: m.id,
            name: m.name,
            description: m.description,
            url: abs(`/mentors/${m.id}/`),
            website: m.website,
            city: m.hq_city,
            region: m.region,
            kind: m.mentor_type,
          },
        });
      }
    }
  }
  if (want("economic-development")) {
    for (const e of data.economicDevelopment ?? []) {
      if (!inRegion(e.region)) continue;
      const s = score(query, e.name, `${e.description} ${e.hq_city} ${e.org_type} ${e.focus_areas.join(" ")}`);
      if (s > 0) {
        hits.push({
          score: s,
          hit: {
            type: "economic-development",
            id: e.id,
            name: e.name,
            description: e.description,
            url: abs(`/economic-development/${e.id}/`),
            website: e.website,
            city: e.hq_city,
            region: e.region,
            kind: e.org_type,
          },
        });
      }
    }
  }
  if (want("contributor") && (!input.region || input.type === "contributor")) {
    for (const c of data.contributors?.contributors ?? []) {
      const repoNames = c.repos && c.repos.length > 0 ? c.repos : c.top_repos.map((r) => r.repo);
      const s = score(query, c.name ?? c.id, `${c.id} ${repoNames.join(" ")}`);
      if (s > 0) {
        hits.push({
          score: s,
          hit: {
            type: "contributor",
            id: c.id,
            name: c.name ?? c.id,
            description: `Open-source contributor across ${repoNames.slice(0, 3).join(", ") || "Colorado Startups repositories"} (${c.commits} commits, ${c.lines_changed} lines changed).`,
            url: abs(`/contributors/#contributor-${c.id}`),
            website: c.profile_url,
            kind: "contributor",
          },
        });
      }
    }
  }
  return hits
    .sort((a, b) => b.score - a.score || a.hit.name.localeCompare(b.hit.name, "en"))
    .slice(0, MAX_RESULTS)
    .map((h) => h.hit);
}

/** Today in Denver, as YYYY-MM-DD. */
export function denverToday(now: Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TIME_ZONE }).format(now);
}

export interface EventsInput {
  /** First day, YYYY-MM-DD in Mountain Time. Default: today. */
  from?: string;
  /** Last day, YYYY-MM-DD in Mountain Time. Default: no end. */
  to?: string;
  region?: RegionId;
}

// An event's start and end carry Denver's local date in their first ten
// characters, for all-day events and timed ones alike.
const localDay = (value: string) => value.slice(0, 10);

/** Events on the calendar between two days, soonest first. */
export function events(data: OpenData, input: EventsInput, now: Date): OpenEvent[] {
  const from = input.from ?? denverToday(now);
  return data.events
    .filter((e) => localDay(e.end) >= from && (!input.to || localDay(e.start) <= input.to))
    .filter((e) => !input.region || e.region === input.region)
    .slice(0, MAX_RESULTS);
}

/** One region: its page, cities and counts, then up to 25 of its listings, honorees and events. */
const MOONSHOT_PROJECTS = (
  ALL_PUBLIC_REPOS_GROUPS.find((g) => g.group === "7 Regional Moonshot Projects")?.repos ?? []
).map((repo) => ({
  id: repo.name,
  name: repo.name,
  region_id: repo.regionId ?? null,
  repo_url: repo.repoUrl,
  ...(repo.boardUrl ? { board_url: repo.boardUrl } : {}),
  role: repo.role,
}));

const MOONSHOT_BY_REGION = new Map(
  MOONSHOT_PROJECTS.filter((m) => m.region_id !== null).map((m) => [m.region_id!, m]),
);

export function region(data: OpenData, id: RegionId, origin: string, now: Date) {
  const r = data.regions.find((x) => x.id === id);
  if (!r) return null;
  const abs = (path: string) => new URL(path, origin).toString();
  const resources = data.resources.filter((c) => r.resources.includes(c.id));
  const companies = data.companies.filter((c) => c.region === id);
  const upcoming = events(data, { region: id }, now);
  const activity = r.activity || r.counts ? { ...(r.activity ?? {}), ...(r.counts ? { counts: r.counts } : {}) } : undefined;
  const moonshot = MOONSHOT_BY_REGION.get(id);
  return {
    id: r.id,
    name: r.name,
    summary: r.summary,
    url: abs(r.url),
    cities: r.cities,
    nearby: r.nearby,
    counts: {
      resources: resources.length,
      companies: companies.length,
      upcomingEvents: upcoming.length,
    },
    ...(activity ? { activity } : {}),
    ...(r.siteUrl ? { siteUrl: r.siteUrl } : {}),
    ...(r.repoUrl ? { repoUrl: r.repoUrl } : {}),
    ...(r.boardUrl ? { boardUrl: r.boardUrl } : {}),
    ...(r.mcpUrl ? { mcpUrl: r.mcpUrl } : {}),
    ...(r.geography ? { geography: r.geography } : {}),
    ...(moonshot ? { moonshot_project: moonshot } : {}),
    resources: resources.slice(0, 10).map((c) => ({
      id: c.id,
      name: c.name,
      city: c.city,
      kind: c.type,
      url: abs(`/ecosystem-canvas/#r-${c.id}`),
      website: c.url,
    })),
    companies: companies.slice(0, 10).map((c) => ({ id: c.id, name: c.name, city: c.hq_city, sector: c.sector, website: c.website })),
    events: upcoming.slice(0, 5),
  };
}

export const PATH_STEPS = 5;
// At most this many steps of one resource type, so a path is not five
// investors in a row. Relaxed only when the stage has too few other types.
const PER_TYPE = 2;
// A listing in the founder's own region counts this much more than a
// statewide or online one.
const LOCAL_BONUS = 2;

export interface PathInput {
  stage: Stage;
  /** What the founder needs now, in their words. */
  need?: string;
  region?: RegionId;
}

const kindLabel = (type: string) => type.replace(/-/g, " ");
const withArticle = (noun: string) => `${/^[aeiou]/.test(noun) ? "an" : "a"} ${noun}`;

function whyLine(r: ResourceCard, place: string, local: boolean, matched: readonly string[]): string {
  const where = local ? `in ${r.city}, in your region` : place === "elsewhere" ? `${r.city}, open statewide` : `in ${r.city}`;
  const fits = matched.length > 0 ? `; it covers ${matched.map((w) => `"${w}"`).join(", ")}` : "";
  return `${withArticle(kindLabel(r.type))} for the ${kindLabel(r.substage)} step of ${r.stage}, ${where}${fits}.`;
}

/**
 * A short path for a founder at one stage: up to five Startup Resources, best
 * fit first, then laid out in the order of the stage's substages. With a
 * region, listings in other regions are left out and local ones rank first.
 * With a need, only listings that mention it are kept, unless none do.
 */
export function path(data: OpenData, input: PathInput, origin: string) {
  const abs = (p: string) => new URL(p, origin).toString();
  const query = [...new Set(words(input.need ?? ""))];
  const order = SUBSTAGES[input.stage];

  const ranked = data.resources
    .filter((r) => r.stage === input.stage)
    .map((r) => {
      const place = regionOfResource(r.id, data.regions);
      const local = !!input.region && place === input.region;
      const { named, other } = matches(query, r.name, resourceText(r));
      const fit = named.length * 3 + other.length;
      return { r, place, local, matched: [...named, ...other], fit, rank: fit + (local ? LOCAL_BONUS : 0) };
    })
    .filter((c) => !input.region || c.local || c.place === "elsewhere");

  const fitting = ranked.filter((c) => c.fit > 0);
  const needMatched = query.length === 0 || fitting.length > 0;
  const pool = (query.length > 0 && fitting.length > 0 ? fitting : ranked).sort(
    (a, b) =>
      b.rank - a.rank ||
      order.indexOf(a.r.substage) - order.indexOf(b.r.substage) ||
      a.r.name.localeCompare(b.r.name, "en"),
  );

  const picked: typeof pool = [];
  const perType = new Map<string, number>();
  for (const c of pool) {
    if (picked.length === PATH_STEPS) break;
    const n = perType.get(c.r.type) ?? 0;
    if (n >= PER_TYPE) continue;
    perType.set(c.r.type, n + 1);
    picked.push(c);
  }
  for (const c of pool) {
    if (picked.length === PATH_STEPS) break;
    if (!picked.includes(c)) picked.push(c);
  }

  const steps = picked
    .map((c, i) => ({ c, i }))
    .sort((a, b) => order.indexOf(a.c.r.substage) - order.indexOf(b.c.r.substage) || a.i - b.i)
    .map(({ c }, n) => ({
      step: n + 1,
      id: c.r.id,
      name: c.r.name,
      kind: c.r.type,
      substage: c.r.substage,
      city: c.r.city,
      region: c.place,
      why: whyLine(c.r, c.place, c.local, c.matched),
      url: abs(`/ecosystem-canvas/#r-${c.r.id}`),
      website: c.r.url,
    }));

  let note: string | undefined;
  if (steps.length === 0) note = `No Startup Resources listed for the ${input.stage} stage${input.region ? " in that region" : ""} yet.`;
  // The note never repeats the caller's own words: a tool result that echoes
  // its input is a path for text aimed at the model.
  else if (!needMatched) note = "No listing at this stage mentions that need, so this path covers the stage as a whole.";

  return {
    stage: input.stage,
    need: input.need ?? null,
    region: input.region ?? null,
    steps,
    ...(note ? { note } : {}),
    more: abs("/ecosystem-canvas/"),
  };
}

/** One Leaderboard honoree's public record, or null for an id the Leaderboard does not have. */
export function company(data: OpenData, id: string, origin: string) {
  const c = data.companies.find((x) => x.id === id);
  if (!c) return null;
  return {
    id: c.id,
    name: c.name,
    description: c.description,
    sector: c.sector,
    city: c.hq_city,
    region: c.region,
    ...(c.founded_year ? { founded: c.founded_year } : {}),
    boards: c.groups,
    website: c.website,
    sources: c.sources,
    url: new URL(`/leaderboard/#company-${c.id}`, origin).toString(),
  };
}

// A guide's answer is plain text from the page; this caps what one call returns.
export const GUIDE_ANSWER_CHARS = 8000;

/** One founder guide's public content, or null for a slug the site does not have. */
export function guide(data: OpenData, slug: string, origin: string) {
  const g = data.guides.find((x) => x.id === slug);
  if (!g) return null;
  const cut = g.answer.length > GUIDE_ANSWER_CHARS;
  return {
    id: g.id,
    title: g.title,
    description: g.description,
    region: g.region,
    answer: cut ? `${g.answer.slice(0, GUIDE_ANSWER_CHARS).trimEnd()}...` : g.answer,
    ...(cut ? { truncated: true } : {}),
    url: new URL(g.url, origin).toString(),
  };
}

/** The guide slugs, sorted, at most MAX_RESULTS, for an error that names valid ones. */
export function guideSlugs(data: OpenData): { slugs: string[]; more: number } {
  const all = data.guides.map((g) => g.id).sort();
  return { slugs: all.slice(0, MAX_RESULTS), more: Math.max(0, all.length - MAX_RESULTS) };
}

export const WEEK_DAYS = 7;
export const WEEK_EVENTS = 10;

/** A YYYY-MM-DD day plus n days. */
function addDays(day: string, n: number): string {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/**
 * The events in the next seven days in Mountain Time, today included: at most
 * ten, soonest first. The weekly Slack threads are not in the open data the
 * Worker reads, so this answers with events only.
 */
export function thisWeek(data: OpenData, input: { region?: RegionId }, origin: string, now: Date) {
  const from = denverToday(now);
  const to = addDays(from, WEEK_DAYS - 1);
  const list = data.events
    .filter((e) => localDay(e.end) >= from && localDay(e.start) <= to)
    .filter((e) => !input.region || e.region === input.region)
    .sort((a, b) => a.start.localeCompare(b.start) || a.title.localeCompare(b.title, "en"));
  return {
    from,
    to,
    timeZone: TIME_ZONE,
    region: input.region ?? null,
    events: list.slice(0, WEEK_EVENTS),
    ...(list.length > WEEK_EVENTS ? { moreEvents: list.length - WEEK_EVENTS } : {}),
    calendar: new URL("/event-calendar/", origin).toString(),
  };
}

/**
 * The Activity Leaderboard over the open data: every region ranked #1 to #7
 * by the score regions.json carries, with its eight counts and links. A region
 * whose row predates the counts scores 0 rather than failing the game.
 */
export function regionsRanking(data: OpenData, origin: string) {
  const rows = data.regions.map((r) => ({
    id: r.id,
    name: r.name,
    url: new URL(r.url, origin).toString(),
    rank: r.activity?.rank ?? null,
    score: r.activity?.score ?? 0,
    counts: r.counts ?? null,
    geography: r.geography ?? null,
    siteUrl: r.siteUrl ?? null,
    mcpUrl: r.mcpUrl ?? null,
  }));
  rows.sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99) || b.score - a.score);
  return {
    formula: "Score = Startups + Investors + Angels + Sponsors + Mentors + Contributors + Upcoming Events + Non-Investor Resources",
    totalRegions: rows.length,
    note: "Activity reflects current open-data listings across coloradostartups.org, not intrinsic regional worth.",
    regions: rows,
  };
}

export const CONTRIBUTION_AREAS = ["all", "community", "github", "leaderboards", "resources", "events", "colympus"] as const;
export type ContributionArea = (typeof CONTRIBUTION_AREAS)[number];

const LEGACY_COMMUNITY_AND_ECOSYSTEM_REPOS = [
  "guild",
  "guildalf",
  "resources",
  "events",
  "perks",
  "leaderbeard",
  "startup-leaderboard",
  "investor-leaderboard",
  "sponsor-leaderboard",
  "mentor-leaderboard",
  "colympus",
  "brand",
  "webseidon",
  "knowstor",
  "calendriel",
  "perkules",
] as const;

const REGIONAL_MCP_NOTE =
  "Each of the 7 Colorado regions runs its own website and read-only /mcp server listed below, protected by the same free Colorado Startups OAuth 2.1 account.";

const COMMUNITY_GUIDE_LINKS = [
  { slug: "how-to-get-involved", title: "How to get involved in Colorado Startups", path: "/guides/how-to-get-involved/" },
  { slug: "how-to-help-build", title: "How to help build Colorado Startups", path: "/guides/how-to-help-build/" },
  { slug: "volunteer-leadership-playbook", title: "Volunteer leadership playbook", path: "/guides/volunteer-leadership-playbook/" },
] as const;

const COMMUNITY_AND_ECOSYSTEM_REPOS = LEGACY_COMMUNITY_AND_ECOSYSTEM_REPOS.filter((name) =>
  ALL_PUBLIC_REPOS.some((r) => r.name === name),
);

/**
 * Full map of available Colorado Startups information and how to contribute
 * across all six paths: community, github, leaderboards, resources, events,
 * and colympus.
 */
export interface HeroAgentsInput {
  id?: string;
  track?: "build" | "growth" | "community";
  words?: string;
}

/**
 * The 10 open-source Colorado Startups Hero Agents, with their roles,
 * disclosures, app pages, GitHub repos, and live MCP endpoints.
 */
export function heroAgents(data: OpenData, input: HeroAgentsInput, origin: string) {
  const abs = (p: string) => new URL(p, origin).toString();
  const queryWords = [...new Set(words(input.words ?? ""))];
  const lookupId = input.id === "resourzeus" ? "knowstor" : input.id;
  const all = data.agents ?? [];
  const filtered = all
    .filter((a) => (!lookupId || a.id === lookupId) && (!input.track || a.track === input.track))
    .map((a) => ({
      agent: a,
      rank:
        queryWords.length === 0
          ? 1
          : score(queryWords, a.name, `${a.title} ${a.role} ${a.summary} ${a.on_site_summary} ${a.keywords.join(" ")}`),
    }))
    .filter(({ rank }) => rank > 0)
    .sort((a, b) => b.rank - a.rank || a.agent.name.localeCompare(b.agent.name, "en"))
    .map(({ agent }) => ({
      ...agent,
      url: abs(agent.url),
      ...(agent.app_url ? { app_url: abs(agent.app_url) } : {}),
      ...(agent.mcp_url ? { mcp_url: abs(agent.mcp_url) } : {}),
    }));

  if (input.id && filtered.length === 0) return null;

  return {
    disclosure:
      "Colorado Startups Hero Agents are powered by AI and run by Colorado Startups. People review and approve their work.",
    colympus: {
      url: abs("/colympus/"),
      app_url: abs("/colympus/app/"),
      repo_url: "https://github.com/Colorado-Startups/colympus",
      summary: "Free ($0) sunlit desktop coworking app for Colorado founders with 10 open-source Hero Agents.",
    },
    count: filtered.length,
    agents: filtered,
  };
}

/**
 * Complete discovery map of coloradostartups.org: organization metadata,
 * discovery endpoints, all 5 MCP servers, key pages (including all 10 Hero
 * Agent pages), all 14 CC0 open-data JSON feeds, and all 7 regional sites.
 */
export function siteDirectory(data: OpenData, origin: string) {
  const abs = (p: string) => new URL(p, origin).toString();
  const agentPages = (data.agents ?? [])
    .filter((a) => a.app_url)
    .map((a) => ({ id: a.id, name: a.name, url: abs(a.app_url!) }));
  const mcpServers = [
    { id: "coloradostartups", name: "Colorado Startups", url: abs("/mcp"), server_card: abs("/mcp/server-card") },
    { id: "leaderbeard", name: "Leaderbeard", url: abs("/mcp/leaderbeard"), server_card: abs("/mcp/leaderbeard/server-card") },
    { id: "knowstor", name: "Knowstor", url: abs("/mcp/knowstor"), server_card: abs("/mcp/knowstor/server-card") },
    { id: "perkules", name: "Perkules", url: abs("/mcp/perkules"), server_card: abs("/mcp/perkules/server-card") },
    { id: "calendriel", name: "Calendriel", url: abs("/mcp/calendriel"), server_card: abs("/mcp/calendriel/server-card") },
  ];
  const openDataFiles = [
    "resources.json",
    "companies.json",
    "events.json",
    "guides.json",
    "regions.json",
    "investors.json",
    "angel-investors.json",
    "sponsor-leaderboard.json",
    "mentor-leaderboard.json",
    "economic-development-leaderboard.json",
    "contributor-leaderboard.json",
    "perks.json",
    "fan-favorites.json",
    "agents.json",
  ].map((file) => abs(`/data/${file}`));

  return {
    organization: {
      name: "Colorado Startups",
      legal_name: "Colorado Startups, Ltd.",
      url: abs("/"),
      founded: 2014,
      hq: "Denver, CO",
      founder: "Paul Foley",
      github: "https://github.com/Colorado-Startups",
    },
    discovery: {
      llms_txt: abs("/llms.txt"),
      llms_full_txt: abs("/llms-full.txt"),
      agents_markdown: abs("/agents/index.md"),
      robots_txt: abs("/robots.txt"),
      sitemap: abs("/sitemap-index.xml"),
      api_catalog: abs("/.well-known/api-catalog"),
      ard: abs("/.well-known/ard.json"),
      ai_catalog: abs("/.well-known/ai-catalog.json"),
      agent_card: abs("/.well-known/agent-card.json"),
      server_card_well_known: abs("/.well-known/mcp/server-card.json"),
      markdown_negotiation: "Send Accept: text/markdown on any coloradostartups.org HTML page to receive clean Markdown.",
    },
    mcp_servers: mcpServers,
    moonshot_projects: MOONSHOT_PROJECTS,
    pages: {
      home: abs("/"),
      agents: abs("/agents/"),
      colympus: abs("/colympus/"),
      colympus_app: abs("/colympus/app/"),
      connect: abs("/connect/"),
      ask: abs("/ask/"),
      search: abs("/search/"),
      ecosystem_canvas: abs("/ecosystem-canvas/"),
      perks: abs("/perks/"),
      startup_credits: abs("/startup-credits/"),
      event_calendar: abs("/event-calendar/"),
      guides: abs("/guides/"),
      regions: abs("/regions/"),
      map: abs("/map/"),
      leaderboards: abs("/leaderboards/"),
      startups: abs("/startups/"),
      leaderboard: abs("/leaderboard/"),
      investors: abs("/investors/"),
      angel_investors: abs("/angel-investors/"),
      sponsors: abs("/sponsor-leaderboard/"),
      mentors: abs("/mentors/"),
      economic_development: abs("/economic-development/"),
      contributors: abs("/contributors/"),
      community: abs("/community/"),
      directory: abs("/directory/"),
      founders: abs("/founders/"),
      team: abs("/team/"),
      dispatches: abs("/dispatches/"),
      newsletter: abs("/newsletter/"),
      contribute: abs("/contribute/"),
      get_involved: abs("/get-involved/"),
      data: abs("/data/"),
      contact: abs("/contact/"),
      support: abs("/support/"),
      privacy: abs("/privacy/"),
      terms: abs("/terms/"),
      code_of_conduct: abs("/code-of-conduct/"),
      hero_agent_pages: agentPages,
    },
    open_data: {
      license: "CC0 1.0 (https://creativecommons.org/publicdomain/zero/1.0/)",
      json_files: openDataFiles,
      feed_json: abs("/feed.json"),
      rss_xml: abs("/rss.xml"),
      calendar_ics: abs("/calendar.ics"),
      markdown_twins: [
        abs("/agents/index.md"),
        abs("/regions/index.md"),
        abs("/startups/index.md"),
        abs("/investors/index.md"),
        abs("/angel-investors/index.md"),
      ],
    },
    guides: COMMUNITY_GUIDE_LINKS.map((g) => ({ slug: g.slug, title: g.title, url: abs(g.path) })),
    regional_mcp_note: REGIONAL_MCP_NOTE,
    regions: Object.entries(REGION_META).map(([id, meta]) => ({
      id,
      page_url: abs(`/regions/${id}/`),
      site_url: meta.siteUrl,
      mcp_url: `${meta.siteUrl}/mcp`,
    })),
  };
}

export function howToContribute(origin: string, area: ContributionArea = "all") {
  const abs = (pathValue: string) => new URL(pathValue, origin).toString();

  const available_information = {
    summary:
      "Directly queryable on this /mcp server: Startup Resources, Startup Leaderboard honoree companies, founder guides, all 10 Hero Agents, Startup Perks and Startup Credits, Investors, Angels, Sponsors, Mentors, Agencies, Contributors, upcoming events, all 7 regions, Activity Leaderboard rankings, site directory, and full contribution guides. Specialized Hero Agent MCP servers below add deeper filtering, comparisons, and dual-pillar karma tools.",
    umbrella_mcp: {
      url: abs("/mcp"),
      tools: [
        "search",
        "events",
        "this_week",
        "region",
        "regions_ranking",
        "path",
        "company",
        "guide",
        "how_to_contribute",
        "hero_agents",
        "site_directory",
      ],
      queryable_here: [
        "Startup Resources, Perks, Guides, Companies, Investors, Angels, Sponsors, Mentors, Agencies, Contributors, and Hero Agents (search)",
        "All 10 Hero Agents and Colympus details (hero_agents)",
        "Full site directory, discovery files, and open-data URLs (site_directory)",
        "Startup Leaderboard honoree companies (company)",
        "Founder guides (guide)",
        "Colorado startup events (events, this_week)",
        "All 7 regions and Activity Leaderboard (region, regions_ranking)",
        "Contribution guides (how_to_contribute)",
      ],
    },
    hero_agent_mcp_servers_note:
      "Each specialized Hero Agent MCP server below is free, read-only, requires a Colorado Startups account (OAuth 2.1 or member pairing token), and uses its own MCP connection.",
    hero_agent_mcp_servers: [
      {
        name: "Leaderbeard",
        role: "Hero Agent covering all 7 leaderboards (Startups, Investors, Angels, Sponsors, Mentors, Agencies, Contributors)",
        url: abs("/mcp/leaderbeard"),
      },
      { name: "Knowstor", role: "Hero Agent covering Startup Resources and founder paths", url: abs("/mcp/knowstor") },
      { name: "Perkules", role: "Hero Agent covering startup perks and credit programs", url: abs("/mcp/perkules") },
      { name: "Calendriel", role: "Hero Agent covering Colorado startup events and calendar links", url: abs("/mcp/calendriel") },
    ],
    guides: COMMUNITY_GUIDE_LINKS.map((g) => ({ slug: g.slug, title: g.title, url: abs(g.path) })),
    regional_mcp_note: REGIONAL_MCP_NOTE,
    regions: Object.entries(REGION_META).map(([id, meta]) => ({
      id,
      page_url: abs(`/regions/${id}/`),
      site_url: meta.siteUrl,
      mcp_url: `${meta.siteUrl}/mcp`,
    })),
    open_data: {
      license: "CC0 1.0",
      data_url: abs("/data/"),
      llms_txt_url: abs("/llms.txt"),
    },
  };

  const allContributions = {
    community: {
      label: "Join the Colorado Startups community",
      summary:
        "Join founders and builders across Colorado via Slack, LinkedIn, the Startupers newsletter, an optional Community Account, GitHub Sponsors, or 33 open unpaid volunteer leadership seats.",
      open_seats_summary:
        "33 open unpaid volunteer seats (3 Community Captains, 7 Regional Connectors, 17 City Leads, and 6 Public Repo Maintainers). Every seat requires 4 free zero-coding courses and has its own role guide page at /get-involved/<seat>/.",
      links: {
        community_hub: abs("/community/"),
        slack: abs(WAYS_IN.slack),
        linkedin_group: WAYS_IN["linkedin-group"],
        linkedin_page: WAYS_IN["linkedin-page"],
        newsletter: abs(WAYS_IN.newsletter),
        founders_guild: abs("/founders/"),
        login: abs("/login/"),
        account: abs("/account/"),
        directory: abs("/directory/"),
        get_involved: abs("/get-involved/"),
        sponsors_page: abs("/sponsors/"),
        github_sponsors: "https://github.com/sponsors/Colorado-Startups",
        community_guide: abs("/guides/how-to-get-involved/"),
        leadership_playbook: abs("/guides/volunteer-leadership-playbook/"),
      },
    },
    github: {
      label: "Contribute to GitHub repos",
      summary:
        `Contribute with or without coding across all ${ACTIVE_PUBLIC_REPO_COUNT} active public Colorado Startups repositories (website, all 7 regional .co websites, 7 moonshot projects, leaderboards, resources, events, perks, legal templates, Colympus, and Hero Agents). Merged PRs earn +25 Sparks karma via Guildalf, a Hero Agent, and appear on the Contributor Leaderboard.`,
      total_active_public_repos: ACTIVE_PUBLIC_REPO_COUNT,
      non_coder_and_ai_workflows: [
        `Web forms: suggest a resource (${abs("/ecosystem-canvas/suggest/")}), submit an event (${abs("/event-calendar/submit/")}), or nominate and rate entries on all 7 leaderboards (${abs("/leaderboards/")}).`,
        "Browser editing: share ideas in Discussions, pick good first issues, or edit YAML/Markdown files directly in GitHub's web editor.",
        `AI-assisted PRs: connect any MCP-compatible AI app via ${abs("/connect/")} to search open data and draft pull requests.`,
      ],
      region_games_opt_in: {
        file_url: "https://github.com/Colorado-Startups/website/blob/main/data/contributor-leaderboard/regions.yaml",
        regions: Object.keys(REGION_META),
        note: "Contributors are never scraped or inferred from private addresses. Open a PR adding your normalized id, optional GitHub login, and one of the 7 official region slugs to credit |additions| + |deletions| in Region Games.",
      },
      links: {
        contribute_guide: abs("/contribute/"),
        build_guide: abs("/guides/how-to-help-build/"),
        contributor_leaderboard: abs("/contributors/"),
        github_org: "https://github.com/Colorado-Startups",
        website_repo: "https://github.com/Colorado-Startups/website",
        good_first_issues: "https://github.com/Colorado-Startups/website/labels/good%20first%20issue",
        ideas_discussions: "https://github.com/Colorado-Startups/website/discussions/categories/ideas",
        contributing_md: "https://github.com/Colorado-Startups/website/blob/main/CONTRIBUTING.md",
        regions_opt_in_yaml: "https://github.com/Colorado-Startups/website/blob/main/data/contributor-leaderboard/regions.yaml",
        sponsors_page: abs("/sponsors/"),
        github_sponsors: "https://github.com/sponsors/Colorado-Startups",
      },
      region_repos: Object.entries(REGION_META).map(([id, meta]) => ({
        id,
        site_url: meta.siteUrl,
        mcp_url: `${meta.siteUrl}/mcp`,
        repo_url: `https://github.com/${meta.repo}`,
        board_url: `https://github.com/orgs/Colorado-Startups/projects/${meta.boardNumber}`,
      })),
      community_and_ecosystem_repos: COMMUNITY_AND_ECOSYSTEM_REPOS.map((name) => ({
        name,
        repo_url: `https://github.com/Colorado-Startups/${name}`,
      })),
      all_public_repos: ALL_PUBLIC_REPOS_GROUPS.map((section) => ({
        group: section.group,
        count: section.repos.length,
        repos: section.repos.map((r) => ({
          name: r.name,
          role: r.role,
          repo_url: r.repoUrl,
          ...(r.boardUrl ? { board_url: r.boardUrl } : {}),
        })),
      })),
    },
    leaderboards: {
      label: "Suggest additions and review on the Leaderboards",
      summary:
        "Suggest additions (nominate or submit) and review/rate entries across all 7 dual-pillar Colorado Startups leaderboards, also queryable via Leaderbeard, a Hero Agent.",
      hub_url: abs("/leaderboards/"),
      mcp_url: abs("/mcp/leaderbeard"),
      boards: [
        {
          name: "Startups",
          url: abs("/startups/"),
          suggest_url: abs("/leaderboard/nominate/"),
          review_url: abs("/leaderboard/rate/"),
        },
        {
          name: "Investors",
          url: abs("/investors/"),
          suggest_url: abs("/investors/nominate/"),
          review_url: abs("/investors/rate/"),
        },
        {
          name: "Angels",
          url: abs("/angel-investors/"),
          suggest_url: abs("/angel-investors/nominate/"),
          review_url: abs("/angel-investors/rate/"),
        },
        {
          name: "Sponsors",
          url: abs("/sponsors/"),
          suggest_url: abs("/sponsor-leaderboard/nominate/"),
          review_url: abs("/sponsor-leaderboard/rate/"),
        },
        {
          name: "Mentors",
          url: abs("/mentors/"),
          suggest_url: abs("/mentors/nominate/"),
          review_url: abs("/mentors/rate/"),
        },
        {
          name: "Agencies",
          url: abs("/economic-development/"),
          suggest_url: abs("/economic-development/nominate/"),
          review_url: abs("/economic-development/rate/"),
        },
        {
          name: "Contributors",
          url: abs("/contributors/"),
          suggest_url: abs("/contribute/"),
          review_url: abs("/contributors/rate/"),
        },
      ],
    },
    resources: {
      label: "Suggest additions and edit Startup Resources",
      summary:
        "Suggest new Colorado founder resources or submit edits and corrections to existing listings and startup perks.",
      links: {
        directory: abs("/ecosystem-canvas/"),
        suggest_addition: abs("/ecosystem-canvas/suggest/"),
        edit_or_update_repo: "https://github.com/Colorado-Startups/resources",
        edit_via_contact: abs("/contact/"),
        perks_directory: abs("/perks/"),
        credits_directory: abs("/startup-credits/"),
        perks_repo: "https://github.com/Colorado-Startups/perks",
        mcp_url: abs("/mcp/knowstor"),
        perks_mcp_url: abs("/mcp/perkules"),
      },
      how_to_edit:
        "Open a pull request or issue on https://github.com/Colorado-Startups/resources to edit an existing listing, or send an update through the suggest form or contact page.",
    },
    events: {
      label: "Add events and subscribe to the calendar",
      summary:
        "Add Colorado startup events automatically through the online form. Valid submissions pass automated safety checks and publish right away to the event calendar, live ICS feed, open JSON feed, and Calendriel MCP. Subscribe in Google Calendar, Apple Calendar, or Outlook Calendar.",
      links: {
        calendar_page: abs("/event-calendar/"),
        add_event: abs("/event-calendar/submit/"),
        events_repo: "https://github.com/Colorado-Startups/events",
        mcp_url: abs("/mcp/calendriel"),
      },
      subscribe: {
        google_calendar: "https://calendar.google.com/calendar/render?cid=webcal%3A%2F%2Fcoloradostartups.org%2Fcalendar.ics",
        apple_calendar: "webcal://coloradostartups.org/calendar.ics",
        outlook_365:
          "https://outlook.office.com/calendar/0/addfromweb?url=webcal%3A%2F%2Fcoloradostartups.org%2Fcalendar.ics&name=Colorado%20Startups%20Events",
        outlook_com:
          "https://outlook.live.com/calendar/0/addfromweb?url=webcal%3A%2F%2Fcoloradostartups.org%2Fcalendar.ics&name=Colorado%20Startups%20Events",
        ics_download: abs("/calendar.ics"),
      },
    },
    colympus: {
      label: "Download Colympus, unlock Hero Agents, and join the Founders Guild",
      status:
        "Mac App Store and Microsoft Store launches are in review (free $0 app download once live); open-source Linux v1.3.0 is already available on GitHub.",
      summary:
        "Once Colympus is live, download the free ($0) desktop coworking app, optionally buy/unlock Hero Agents ($99.99 per Hero Agent teammate or $499.99 Full Team Pack) inside the app, and join the Colorado Startups Founders Guild.",
      disclosure:
        "The 10 Colympus Hero Agents are powered by AI, not people. They can make mistakes, and you review and approve their work.",
      links: {
        colympus_overview: abs("/colympus/"),
        colympus_download_guide: abs("/colympus/app/"),
        hero_agents: abs("/agents/"),
        founders_guild: abs("/founders/"),
        guild_portal: "https://guild.coloradostartups.org",
        colympus_repo: "https://github.com/Colorado-Startups/colympus",
        linux_release: "https://github.com/Colorado-Startups/colympus/releases/tag/v1.3.0",
      },
    },
  };

  const contributions =
    area === "all" ? allContributions : { [area]: allContributions[area] };

  return {
    disclosure: "Colorado Startups MCP and its specialized keepers are Hero Agents powered by AI and run by Colorado Startups.",
    area,
    available_information,
    contributions,
  };
}
