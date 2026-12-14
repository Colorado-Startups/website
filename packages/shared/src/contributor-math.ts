// Zero-dependency contributor leaderboard helpers shared directly between
// @cs/shared schemas and scripts/contributors/sync-contributors.mjs (Node native TS).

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

/** Compute absolute lines changed, weighting additions and deletions equally. */
export function computeLinesChanged(additions: number, deletions: number): number {
  const safeAdd = Number.isFinite(additions) ? Math.abs(Math.trunc(additions)) : 0;
  const safeDel = Number.isFinite(deletions) ? Math.abs(Math.trunc(deletions)) : 0;
  return safeAdd + safeDel;
}

/** Normalize a GitHub login into a SlugSchema-compatible lowercase kebab id without regex backtracking. */
export function normalizeContributorId(login: string): string {
  const joined = login.trim().toLowerCase().split(/[^a-z0-9]+/).filter(Boolean).join("-");
  let out = joined.slice(0, 80);
  while (out.endsWith("-")) out = out.slice(0, -1);
  return out;
}

/** Return true when a GitHub author account is an automation or bot handle. */
export function isBotContributor(login: string, accountType?: string): boolean {
  const raw = login.trim();
  const clean = raw.startsWith("@") ? raw.slice(1).trim() : raw;
  if (!clean) return true;
  if (accountType && accountType.toLowerCase() === "bot") return true;
  const lower = clean.toLowerCase();
  if (lower.endsWith("[bot]")) return true;
  return KNOWN_BOT_LOGINS.has(lower);
}
