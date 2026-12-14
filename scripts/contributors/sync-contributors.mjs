#!/usr/bin/env node
// Fetches GitHub contributor addition/deletion statistics across all active,
// non-archived, non-fork public repositories in Colorado-Startups and writes
// data/contributor-leaderboard/contributors.json.
//
// Metric: |additions| + |deletions| (removing dead code weighs equally with adding
// code), both all-time and trailing 52 weeks, excluding bot accounts.

import { execFile } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const OUT_FILE = path.join(ROOT, "data/contributor-leaderboard/contributors.json");
const ORG = "Colorado-Startups";
const WINDOW_WEEKS = 52;
const FORMULA = "abs(additions) + abs(deletions)";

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

function isBotContributor(login, accountType) {
  const trimmed = String(login ?? "").trim();
  if (!trimmed) return true;
  if (accountType && String(accountType).toLowerCase() === "bot") return true;
  const lower = trimmed.toLowerCase();
  if (lower.endsWith("[bot]")) return true;
  return KNOWN_BOT_LOGINS.has(lower);
}

function normalizeId(login) {
  return String(login)
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

function computeLinesChanged(additions, deletions) {
  return Math.abs(Math.trunc(additions || 0)) + Math.abs(Math.trunc(deletions || 0));
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function ghJson(endpoint, { paginate = false } = {}) {
  const args = ["api", endpoint];
  if (paginate) args.push("--paginate", "--slurp");
  const { stdout } = await execFileAsync("gh", args, { maxBuffer: 20 * 1024 * 1024 });
  if (!stdout.trim()) return null;
  const parsed = JSON.parse(stdout);
  if (paginate && Array.isArray(parsed) && parsed.every((chunk) => Array.isArray(chunk))) {
    return parsed.flat();
  }
  return parsed;
}

async function fetchRepoContributorStats(repoName) {
  const delays = [1500, 2500, 4000, 6000, 8000];
  for (let attempt = 0; attempt <= delays.length; attempt++) {
    try {
      const data = await ghJson(`repos/${ORG}/${repoName}/stats/contributors`);
      if (Array.isArray(data)) return data;
      // HTTP 202 returns {} while GitHub warms contributor stats cache.
      if (data && typeof data === "object" && Object.keys(data).length === 0) {
        if (attempt < delays.length) {
          await sleep(delays[attempt]);
          continue;
        }
        return [];
      }
      if (data === null) return [];
    } catch (err) {
      const msg = String(err?.stderr || err?.message || "");
      if (msg.includes("404") || msg.includes("422")) return [];
      if (attempt < delays.length) {
        await sleep(delays[attempt]);
        continue;
      }
      throw err;
    }
  }
  return [];
}

async function main() {
  const rawRepos = await ghJson(`orgs/${ORG}/repos?type=public&per_page=100`, { paginate: true });
  const activeRepos = (Array.isArray(rawRepos) ? rawRepos : [])
    .filter((r) => !r.archived && !r.fork)
    .sort((a, b) => a.name.localeCompare(b.name));

  const cutoffEpoch = Math.floor(Date.now() / 1000) - WINDOW_WEEKS * 7 * 24 * 3600;
  const contributorsById = new Map();

  // Fetch stats in small batches to avoid secondary rate limits while remaining fast.
  const CONCURRENCY = 5;
  for (let i = 0; i < activeRepos.length; i += CONCURRENCY) {
    const chunk = activeRepos.slice(i, i + CONCURRENCY);
    const results = await Promise.all(
      chunk.map(async (repo) => ({
        repo: repo.name,
        stats: await fetchRepoContributorStats(repo.name),
      })),
    );

    for (const { repo, stats } of results) {
      for (const entry of stats) {
        const author = entry?.author;
        const login = author?.login;
        if (!login || isBotContributor(login, author?.type)) continue;
        const id = normalizeId(login);
        if (!id) continue;

        let additions = 0;
        let deletions = 0;
        let pastYearAdditions = 0;
        let pastYearDeletions = 0;
        const weeks = Array.isArray(entry?.weeks) ? entry.weeks : [];
        for (const w of weeks) {
          const a = Number(w?.a) || 0;
          const d = Number(w?.d) || 0;
          additions += a;
          deletions += d;
          if ((Number(w?.w) || 0) >= cutoffEpoch) {
            pastYearAdditions += a;
            pastYearDeletions += d;
          }
        }
        const commits = Number(entry?.total) || 0;
        const linesChanged = computeLinesChanged(additions, deletions);
        const pastYearLinesChanged = computeLinesChanged(pastYearAdditions, pastYearDeletions);
        if (linesChanged === 0 && commits === 0) continue;

        let acc = contributorsById.get(id);
        if (!acc) {
          acc = {
            id,
            login,
            avatar_url: author.avatar_url || `https://github.com/${encodeURIComponent(login)}.png`,
            profile_url: author.html_url || `https://github.com/${encodeURIComponent(login)}`,
            additions: 0,
            deletions: 0,
            lines_changed: 0,
            past_year_additions: 0,
            past_year_deletions: 0,
            past_year_lines_changed: 0,
            commits: 0,
            repos: [],
          };
          contributorsById.set(id, acc);
        }

        acc.additions += additions;
        acc.deletions += deletions;
        acc.lines_changed += linesChanged;
        acc.past_year_additions += pastYearAdditions;
        acc.past_year_deletions += pastYearDeletions;
        acc.past_year_lines_changed += pastYearLinesChanged;
        acc.commits += commits;
        acc.repos.push({
          repo,
          additions,
          deletions,
          lines_changed: linesChanged,
          past_year_additions: pastYearAdditions,
          past_year_deletions: pastYearDeletions,
          past_year_lines_changed: pastYearLinesChanged,
          commits,
        });
      }
    }
  }

  const contributors = [...contributorsById.values()]
    .map((c) => {
      const sortedRepos = c.repos.sort(
        (a, b) =>
          b.past_year_lines_changed - a.past_year_lines_changed ||
          b.lines_changed - a.lines_changed ||
          a.repo.localeCompare(b.repo),
      );
      return {
        id: c.id,
        login: c.login,
        avatar_url: c.avatar_url,
        profile_url: c.profile_url,
        additions: c.additions,
        deletions: c.deletions,
        lines_changed: c.lines_changed,
        past_year_additions: c.past_year_additions,
        past_year_deletions: c.past_year_deletions,
        past_year_lines_changed: c.past_year_lines_changed,
        commits: c.commits,
        repos_count: sortedRepos.length,
        top_repos: sortedRepos.slice(0, 6),
      };
    })
    .sort(
      (a, b) =>
        b.past_year_lines_changed - a.past_year_lines_changed ||
        b.lines_changed - a.lines_changed ||
        b.commits - a.commits ||
        a.login.localeCompare(b.login),
    );

  const snapshot = {
    generated_at: new Date().toISOString().replace(/\.\d{3}Z$/, "Z"),
    org: ORG,
    repos_scanned: activeRepos.length,
    window_weeks: WINDOW_WEEKS,
    formula: FORMULA,
    contributors,
  };

  await mkdir(path.dirname(OUT_FILE), { recursive: true });
  await writeFile(OUT_FILE, `${JSON.stringify(snapshot, null, 2)}\n`, "utf8");
  console.log(
    `Synced ${contributors.length} contributors across ${activeRepos.length} active public ${ORG} repos -> ${path.relative(ROOT, OUT_FILE)}`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
