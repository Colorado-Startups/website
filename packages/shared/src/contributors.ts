// Contributor Leaderboard contracts: public Colorado-Startups open-source
// repository contributors tracked by absolute lines changed (|additions| +
// |deletions|, weighting code added and code removed equally) and paired with
// World Impact Karma community ratings.

import * as z from "zod";

import { SlugSchema } from "./resource";

export const CONTRIBUTOR_LEADERBOARD_JSON_PATH = "/data/contributor-leaderboard.json";
export const CONTRIBUTOR_WINDOW_WEEKS = 52;
export const CONTRIBUTOR_FORMULA = "abs(additions) + abs(deletions)";

const KNOWN_BOT_LOGINS = new Set([
  "allcontributors",
  "claude",
  "cloudflare-workers-and-pages",
  "codecov",
  "copilot-swe-agent",
  "dependabot",
  "dependabot-preview",
  "devin-ai-integration",
  "github-actions",
  "mergify",
  "pre-commit-ci",
  "renovate",
  "semantic-release-bot",
  "snyk-bot",
]);

const httpsUrl = z.url({ protocol: /^https?$/ });

/** Compute absolute lines changed, weighting additions and deletions equally. */
export function computeLinesChanged(additions: number, deletions: number): number {
  const safeAdd = Number.isFinite(additions) ? Math.abs(Math.trunc(additions)) : 0;
  const safeDel = Number.isFinite(deletions) ? Math.abs(Math.trunc(deletions)) : 0;
  return safeAdd + safeDel;
}

/** Normalize a GitHub login into a SlugSchema-compatible lowercase kebab id. */
export function normalizeContributorId(login: string): string {
  return login
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

/** Return true when a GitHub author account is an automation or bot handle. */
export function isBotContributor(login: string, accountType?: string): boolean {
  const trimmed = login.trim();
  if (!trimmed) return true;
  if (accountType && accountType.toLowerCase() === "bot") return true;
  const lower = trimmed.toLowerCase();
  if (lower.endsWith("[bot]")) return true;
  return KNOWN_BOT_LOGINS.has(lower);
}

export const ContributorRepoBreakdownSchema = z.object({
  repo: z.string().min(1).max(120),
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
  top_repos: z.array(ContributorRepoBreakdownSchema),
});
export type ContributorEntry = z.infer<typeof ContributorEntrySchema>;

export const ContributorLeaderboardSnapshotSchema = z.object({
  generated_at: z.iso.datetime({ offset: true }),
  org: z.string().min(1).max(80),
  repos_scanned: z.number().int().nonnegative(),
  window_weeks: z.number().int().positive(),
  formula: z.string().min(1).max(120),
  contributors: z.array(ContributorEntrySchema),
});
export type ContributorLeaderboardSnapshot = z.infer<typeof ContributorLeaderboardSnapshotSchema>;
