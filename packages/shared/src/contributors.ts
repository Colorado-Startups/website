// Contributor Leaderboard contracts: public Colorado-Startups open-source
// repository contributors tracked by absolute lines changed (|additions| +
// |deletions|, weighting code added and code removed equally) and paired with
// World Impact Karma community ratings.

import * as z from "zod";

import { REGION_IDS } from "./regions";
import { SlugSchema } from "./resource";

export {
  CONTRIBUTOR_FORMULA,
  CONTRIBUTOR_LEADERBOARD_JSON_PATH,
  CONTRIBUTOR_WINDOW_WEEKS,
  computeLinesChanged,
  isBotContributor,
  normalizeContributorId,
} from "./contributor-math";

const httpsUrl = z.url({ protocol: /^https?$/ });
const githubNameSchema = z
  .string()
  .min(1)
  .max(120)
  .regex(/^(?!\.\.?$)[A-Za-z0-9._-]+$/, "must be a valid GitHub handle or repository name");

export const ContributorRepoBreakdownSchema = z.object({
  repo: githubNameSchema,
  additions: z.number().int().nonnegative(),
  deletions: z.number().int().nonnegative(),
  lines_changed: z.number().int().nonnegative(),
  past_year_additions: z.number().int().nonnegative(),
  past_year_deletions: z.number().int().nonnegative(),
  past_year_lines_changed: z.number().int().nonnegative(),
  commits: z.number().int().nonnegative(),
});
export type ContributorRepoBreakdown = z.infer<typeof ContributorRepoBreakdownSchema>;

export const ContributorEntrySchema = z.object({
  id: SlugSchema,
  login: z.string().min(1).max(80),
  name: z.string().min(1).max(120).optional(),
  avatar_url: httpsUrl,
  profile_url: httpsUrl,
  additions: z.number().int().nonnegative(),
  deletions: z.number().int().nonnegative(),
  lines_changed: z.number().int().nonnegative(),
  past_year_additions: z.number().int().nonnegative(),
  past_year_deletions: z.number().int().nonnegative(),
  past_year_lines_changed: z.number().int().nonnegative(),
  commits: z.number().int().nonnegative(),
  repos_count: z.number().int().nonnegative(),
  repos: z.array(githubNameSchema).optional(),
  top_repos: z.array(ContributorRepoBreakdownSchema),
});
export type ContributorEntry = z.infer<typeof ContributorEntrySchema>;

export const ContributorLeaderboardSnapshotSchema = z.object({
  generated_at: z.iso.datetime({ offset: true }),
  org: githubNameSchema,
  repos_scanned: z.number().int().nonnegative(),
  window_weeks: z.number().int().positive(),
  formula: z.string().min(1).max(120),
  contributors: z.array(ContributorEntrySchema),
});
export type ContributorLeaderboardSnapshot = z.infer<typeof ContributorLeaderboardSnapshotSchema>;

export const ContributorRegionOptInSchema = z.object({
  id: SlugSchema,
  login: z.string().min(1).max(80).optional(),
  region: z.enum(REGION_IDS),
  note: z.string().min(1).max(160).optional(),
});
export type ContributorRegionOptIn = z.infer<typeof ContributorRegionOptInSchema>;

export const ContributorRegionsFileSchema = z.object({
  schema_version: z.literal(1).default(1),
  description: z.string().min(1).max(300).optional(),
  contributors: z.array(ContributorRegionOptInSchema).default([]),
});
export type ContributorRegionsFile = z.infer<typeof ContributorRegionsFileSchema>;
