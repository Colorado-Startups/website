// Open-source contributor leaderboard loader and summary helpers.
// Reads the static snapshot produced by scripts/contributors/sync-contributors.mjs
// and validates it against @cs/shared's ContributorLeaderboardSnapshotSchema.

import {
  type ContributorLeaderboardSnapshot,
  ContributorLeaderboardSnapshotSchema,
} from "@cs/shared";

import snapshotRaw from "../../../../data/contributor-leaderboard/contributors.json?raw";

export const CONTRIBUTORS_SNAPSHOT: ContributorLeaderboardSnapshot =
  ContributorLeaderboardSnapshotSchema.parse(JSON.parse(snapshotRaw));

export interface ContributorSummary {
  readonly contributorsCount: number;
  readonly reposScanned: number;
  readonly totalAdditions: number;
  readonly totalDeletions: number;
  readonly totalLinesChanged: number;
  readonly pastYearAdditions: number;
  readonly pastYearDeletions: number;
  readonly pastYearLinesChanged: number;
  readonly totalCommits: number;
}

export function summarizeContributors(snapshot: ContributorLeaderboardSnapshot): ContributorSummary {
  let totalAdditions = 0;
  let totalDeletions = 0;
  let totalLinesChanged = 0;
  let pastYearAdditions = 0;
  let pastYearDeletions = 0;
  let pastYearLinesChanged = 0;
  let totalCommits = 0;

  for (const entry of snapshot.contributors) {
    totalAdditions += entry.additions;
    totalDeletions += entry.deletions;
    totalLinesChanged += entry.lines_changed;
    pastYearAdditions += entry.past_year_additions;
    pastYearDeletions += entry.past_year_deletions;
    pastYearLinesChanged += entry.past_year_lines_changed;
    totalCommits += entry.commits;
  }

  return {
    contributorsCount: snapshot.contributors.length,
    reposScanned: snapshot.repos_scanned,
    totalAdditions,
    totalDeletions,
    totalLinesChanged,
    pastYearAdditions,
    pastYearDeletions,
    pastYearLinesChanged,
    totalCommits,
  };
}

export const CONTRIBUTOR_SUMMARY: ContributorSummary = summarizeContributors(CONTRIBUTORS_SNAPSHOT);
