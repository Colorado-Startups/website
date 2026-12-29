// Open data under /data/: the files the site build writes beside
// resources.json, and the record shapes the /mcp Worker reads back through
// the ASSETS binding. Each record carries its region, worked out at build
// time by the site's own regionForCity (site/src/lib/regions/match.ts), so
// the Worker never repeats the city rules.

import * as z from "zod";

import { FanFavoriteAggregateSchema } from "./fan-ratings";
import { InvestorSchema } from "./investors";
import { CompanySchema } from "./leaderboard";
import { REGION_IDS } from "./regions";
import { SlugSchema } from "./resource";

export { OpenPerkSchema } from "./perks";
export type { OpenPerk } from "./perks";
export { OpenSponsorSchema } from "./sponsor-leaderboard";
export type { OpenSponsor } from "./sponsor-leaderboard";
export { OpenMentorSchema } from "./mentor-leaderboard";
export type { OpenMentor } from "./mentor-leaderboard";
export { OpenEconDevSchema } from "./economic-development";
export type { OpenEconDev } from "./economic-development";
export { OpenAngelInvestorSchema } from "./angel-investors";
export type { OpenAngelInvestor } from "./angel-investors";

export const COMPANIES_JSON_PATH = "/data/companies.json";
export const EVENTS_JSON_PATH = "/data/events.json";
export const GUIDES_JSON_PATH = "/data/guides.json";
export const REGIONS_JSON_PATH = "/data/regions.json";
export const INVESTORS_JSON_PATH = "/data/investors.json";
export const ANGEL_INVESTORS_JSON_PATH = "/data/angel-investors.json";
export const PERKS_JSON_PATH = "/data/perks.json";
export const FAN_FAVORITES_JSON_PATH = "/data/fan-favorites.json";
export const SPONSOR_LEADERBOARD_JSON_PATH = "/data/sponsor-leaderboard.json";
export const MENTOR_LEADERBOARD_JSON_PATH = "/data/mentor-leaderboard.json";
export const ECON_DEV_LEADERBOARD_JSON_PATH = "/data/economic-development-leaderboard.json";
export const AGENTS_JSON_PATH = "/data/agents.json";

export const OpenAgentSchema = z.object({
  id: SlugSchema,
  name: z.string().min(1),
  title: z.string().min(1),
  role: z.string().min(1),
  track: z.enum(["build", "growth", "community"]),
  summary: z.string().min(1),
  on_site_summary: z.string().min(1),
  note: z.string().min(1),
  disclosure: z.string().min(1),
  url: z.string().min(1),
  app_url: z.string().min(1).optional(),
  repo_url: z.string().url(),
  mcp_url: z.string().min(1).optional(),
  keywords: z.array(z.string()),
});
export type OpenAgent = z.infer<typeof OpenAgentSchema>;

// A region id, or "elsewhere" for a place no region lists (statewide, online,
// or a city outside the three).
export const PlaceRegionSchema = z.enum([...REGION_IDS, "elsewhere"]);
export type PlaceRegion = z.infer<typeof PlaceRegionSchema>;

export const PlacementKindSchema = z.enum(["inside", "surrounding", "statewide", "elsewhere"]);
export type PlacementKindValue = z.infer<typeof PlacementKindSchema>;

// One Leaderboard honoree: its public company record, the boards it is on,
// and its region.
export const OpenCompanySchema = CompanySchema.extend({
  groups: z.array(z.string()),
  region: PlaceRegionSchema,
  placement: PlacementKindSchema.optional(),
  distance_km: z.number().nonnegative().optional(),
});
export type OpenCompany = z.infer<typeof OpenCompanySchema>;

// One listed investor, the boards it is on and its region.
export const OpenInvestorSchema = InvestorSchema.extend({
  groups: z.array(z.string()),
  region: PlaceRegionSchema,
  placement: PlacementKindSchema.optional(),
  distance_km: z.number().nonnegative().optional(),
});
export type OpenInvestor = z.infer<typeof OpenInvestorSchema>;

// One public fan favorite aggregate and the region of its target.
export const OpenFanFavoriteSchema = FanFavoriteAggregateSchema.extend({
  region: PlaceRegionSchema,
});
export type OpenFanFavorite = z.infer<typeof OpenFanFavoriteSchema>;

// One event on the calendar that had not ended when the site was built.
export const OpenEventSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  start: z.string(),
  end: z.string(),
  allDay: z.boolean(),
  location: z.string().nullable(),
  url: z.string().nullable(),
  inPerson: z.boolean(),
  region: PlaceRegionSchema,
  placement: PlacementKindSchema.optional(),
  distance_km: z.number().nonnegative().optional(),
  address: z.string().min(1).max(200).optional(),
  lat: z.number().min(-90).max(90).optional(),
  lon: z.number().min(-180).max(180).optional(),
  geo_source: z.string().optional(),
  category: z.string().optional(),
  source_name: z.string().optional(),
  organizer: z.string().optional(),
});
export type OpenEvent = z.infer<typeof OpenEventSchema>;

// One guide page: its path, title, description and the answer in plain text.
export const OpenGuideSchema = z.object({
  id: SlugSchema,
  title: z.string(),
  description: z.string(),
  url: z.string(),
  answer: z.string(),
  region: PlaceRegionSchema,
});
export type OpenGuide = z.infer<typeof OpenGuideSchema>;

// One region: its page and the cities that map to it. The counts, activity
// and geography blocks are the Activity Leaderboard's numbers, computed at
// build time by the site (site/src/lib/regions/activity.ts); they are additive,
// so a reader written before them still parses.
export const OpenRegionCountsSchema = z.object({
  startups: z.number(),
  investors: z.number(),
  angelInvestors: z.number().optional(),
  sponsors: z.number().optional(),
  mentors: z.number().optional(),
  contributors: z.number().optional(),
  contributorLinesChanged: z.number().int().nonnegative().optional(),
  events: z.number(),
  resources: z.number(),
  inBoundary: z
    .object({
      startups: z.number(),
      investors: z.number(),
      angelInvestors: z.number().optional(),
      sponsors: z.number().optional(),
      mentors: z.number().optional(),
      contributors: z.number().optional(),
      events: z.number(),
      resources: z.number(),
    })
    .optional(),
  surrounding: z
    .object({
      startups: z.number(),
      investors: z.number(),
      angelInvestors: z.number().optional(),
      sponsors: z.number().optional(),
      mentors: z.number().optional(),
      contributors: z.number().optional(),
      events: z.number(),
      resources: z.number(),
    })
    .optional(),
});
export const OpenRegionSchema = z.object({
  id: z.enum(REGION_IDS),
  name: z.string(),
  summary: z.string(),
  url: z.string(),
  cities: z.array(z.string()),
  nearby: z.array(z.string()),
  // Ids of the active Startup Resources listings whose city maps here.
  resources: z.array(SlugSchema),
  siteUrl: z.string().optional(),
  repoUrl: z.string().optional(),
  boardUrl: z.string().optional(),
  mcpUrl: z.string().optional(),
  project: z
    .object({
      slug: z.string(),
      name: z.string(),
      summary: z.string(),
      license: z.string(),
      repoUrl: z.string().url(),
      boardUrl: z.string().url(),
      discussionsUrl: z.string().url(),
      viewerUrl: z.string().url().optional(),
    })
    .optional(),
  counts: OpenRegionCountsSchema.optional(),
  activity: z
    .object({
      score: z.number(),
      rank: z.number(),
      totalRegions: z.number(),
      formula: z.string(),
      asOf: z.string(),
    })
    .optional(),
  geography: z
    .object({
      areaSqMi: z.number(),
      spanMi: z.number(),
      vsSiliconValley: z.number(),
      roads: z.array(z.string()),
    })
    .optional(),
});
export type OpenRegion = z.infer<typeof OpenRegionSchema>;
