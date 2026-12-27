// The open data the /mcp tools read: the eight /data/*.json files the site
// build writes, fetched through the ASSETS binding and validated with the
// shared schemas. Read once per isolate; a deploy brings new assets and a new
// isolate. A missing or malformed file reads as an empty list, and a failed
// read is not kept, so the next request tries again.
import {
  AGENTS_JSON_PATH,
  ANGEL_INVESTORS_JSON_PATH,
  COMPANIES_JSON_PATH,
  CONTRIBUTOR_LEADERBOARD_JSON_PATH,
  ContributorLeaderboardSnapshotSchema,
  ECON_DEV_LEADERBOARD_JSON_PATH,
  EVENTS_JSON_PATH,
  FAN_FAVORITES_JSON_PATH,
  GUIDES_JSON_PATH,
  INVESTORS_JSON_PATH,
  MENTOR_LEADERBOARD_JSON_PATH,
  OpenAgentSchema,
  OpenAngelInvestorSchema,
  OpenEconDevSchema,
  OpenFanFavoriteSchema,
  OpenInvestorSchema,
  OpenMentorSchema,
  OpenPerkSchema,
  PERKS_JSON_PATH,
  OpenCompanySchema,
  OpenEventSchema,
  OpenGuideSchema,
  OpenRegionSchema,
  OpenResourceCardSchema,
  OpenSponsorSchema,
  REGIONS_JSON_PATH,
  RESOURCES_JSON_PATH,
  SPONSOR_LEADERBOARD_JSON_PATH,
  type ContributorLeaderboardSnapshot,
  type OpenAgent,
  type OpenAngelInvestor,
  type OpenCompany,
  type OpenEconDev,
  type OpenEvent,
  type OpenFanFavorite,
  type OpenGuide,
  type OpenInvestor,
  type OpenMentor,
  type OpenPerk,
  type OpenRegion,
  type OpenResourceCard,
  type OpenSponsor,
} from "@cs/shared";
import * as z from "zod";

import { errText } from "../lib/errors";

export interface OpenData {
  resources: readonly OpenResourceCard[];
  companies: readonly OpenCompany[];
  events: readonly OpenEvent[];
  guides: readonly OpenGuide[];
  regions: readonly OpenRegion[];
  investors: readonly OpenInvestor[];
  angelInvestors?: readonly OpenAngelInvestor[];
  sponsors: readonly OpenSponsor[];
  mentors?: readonly OpenMentor[];
  economicDevelopment?: readonly OpenEconDev[];
  contributors?: ContributorLeaderboardSnapshot;
  perks: readonly OpenPerk[];
  fanFavorites: readonly OpenFanFavorite[];
  agents?: readonly OpenAgent[];
}

export type AssetsFetcher = Pick<Fetcher, "fetch">;

async function readList<T>(assets: AssetsFetcher, path: string, schema: z.ZodType<T>): Promise<T[]> {
  const res = await assets.fetch(new Request(`https://assets.invalid${path}`));
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
  const parsed = z.array(schema).safeParse(await res.json());
  if (!parsed.success) throw new Error(`${path}: does not match its schema`);
  return parsed.data;
}

async function readOptionalList<T>(assets: AssetsFetcher, path: string, schema: z.ZodType<T>): Promise<T[]> {
  try {
    return await readList(assets, path, schema);
  } catch {
    return [];
  }
}

async function readOptionalObject<T>(assets: AssetsFetcher, path: string, schema: z.ZodType<T>): Promise<T | undefined> {
  try {
    const res = await assets.fetch(new Request(`https://assets.invalid${path}`));
    if (!res.ok) return undefined;
    const parsed = schema.safeParse(await res.json());
    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined;
  }
}

/** Reads every file. Throws when one cannot be read, so nothing half-loaded is kept. */
async function readOpenData(assets: AssetsFetcher): Promise<OpenData> {
  const [resources, companies, events, guides, regions, investors, angelInvestors, sponsors, mentors, economicDevelopment, contributors, perks, fanFavorites, agents] = await Promise.all([
    readList(assets, RESOURCES_JSON_PATH, OpenResourceCardSchema),
    readList(assets, COMPANIES_JSON_PATH, OpenCompanySchema),
    readList(assets, EVENTS_JSON_PATH, OpenEventSchema),
    readList(assets, GUIDES_JSON_PATH, OpenGuideSchema),
    readList(assets, REGIONS_JSON_PATH, OpenRegionSchema),
    readList(assets, INVESTORS_JSON_PATH, OpenInvestorSchema),
    readOptionalList(assets, ANGEL_INVESTORS_JSON_PATH, OpenAngelInvestorSchema),
    readList(assets, SPONSOR_LEADERBOARD_JSON_PATH, OpenSponsorSchema),
    readOptionalList(assets, MENTOR_LEADERBOARD_JSON_PATH, OpenMentorSchema),
    readOptionalList(assets, ECON_DEV_LEADERBOARD_JSON_PATH, OpenEconDevSchema),
    readOptionalObject(assets, CONTRIBUTOR_LEADERBOARD_JSON_PATH, ContributorLeaderboardSnapshotSchema),
    readList(assets, PERKS_JSON_PATH, OpenPerkSchema),
    readList(assets, FAN_FAVORITES_JSON_PATH, OpenFanFavoriteSchema),
    readOptionalList(assets, AGENTS_JSON_PATH, OpenAgentSchema),
  ]);
  return { resources, companies, events, guides, regions, investors, angelInvestors, sponsors, mentors, economicDevelopment, contributors, perks, fanFavorites, agents };
}

const NO_DATA: OpenData = { resources: [], companies: [], events: [], guides: [], regions: [], investors: [], angelInvestors: [], sponsors: [], mentors: [], economicDevelopment: [], perks: [], fanFavorites: [], agents: [] };

let cached: Promise<OpenData> | null = null;

/** The open data, read once per isolate. When a read fails, the tools answer from empty lists. */
export function loadOpenData(assets: AssetsFetcher | undefined): Promise<OpenData> {
  if (!assets) return Promise.resolve(NO_DATA);
  cached ??= readOpenData(assets).catch((err: unknown) => {
    console.error("mcp: open data unavailable:", errText(err));
    cached = null;
    return NO_DATA;
  });
  return cached;
}
