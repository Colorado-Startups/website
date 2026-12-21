// Open-source contributor leaderboard loader and summary helpers.
// Reads the static snapshot produced by scripts/contributors/sync-contributors.mjs
// and the opt-in region mapping file data/contributor-leaderboard/regions.yaml,
// validating both against @cs/shared schemas.

import {
  computeLinesChanged,
  type ContributorEntry,
  type ContributorLeaderboardSnapshot,
  ContributorLeaderboardSnapshotSchema,
  type ContributorRegionOptIn,
  type ContributorRegionsFile,
  ContributorRegionsFileSchema,
  normalizeContributorId,
  type RegionId,
} from "@cs/shared";
import { parse } from "yaml";

import snapshotRaw from "../../../../data/contributor-leaderboard/contributors.json?raw";
import regionsRaw from "../../../../data/contributor-leaderboard/regions.yaml?raw";

export const CONTRIBUTORS_SNAPSHOT: ContributorLeaderboardSnapshot =
  ContributorLeaderboardSnapshotSchema.parse(JSON.parse(snapshotRaw));

export const CONTRIBUTOR_REGIONS_FILE: ContributorRegionsFile =
  ContributorRegionsFileSchema.parse(parse(regionsRaw) ?? {});

export function buildContributorRegionMap(
  entries: readonly ContributorRegionOptIn[],
): ReadonlyMap<string, RegionId> {
  const map = new Map<string, RegionId>();
  for (const entry of entries) {
    const idKey = normalizeContributorId(entry.id);
    if (idKey) map.set(idKey, entry.region);
    if (entry.login) {
      const loginKey = normalizeContributorId(entry.login);
      if (loginKey) map.set(loginKey, entry.region);
    }
  }
  return map;
}

export const CONTRIBUTOR_REGION_MAP: ReadonlyMap<string, RegionId> =
  buildContributorRegionMap(CONTRIBUTOR_REGIONS_FILE.contributors);

export interface RegionContributorScore {
  readonly count: number;
  readonly linesChanged: number;
}

/**
 * Counts opted-in public-repo contributors for a single region and sums their
 * |additions| + |deletions| lines changed (deletions count equally with
 * additions). Contributors without an opt-in entry are excluded.
 */
export function scoreRegionContributors(
  region: RegionId,
  contributors: readonly ContributorEntry[],
  regionMap: ReadonlyMap<string, RegionId>,
): RegionContributorScore {
  const seen = new Set<string>();
  let count = 0;
  let linesChanged = 0;

  for (const contributor of contributors) {
    const idKey = normalizeContributorId(contributor.id || contributor.login);
    if (!idKey || seen.has(idKey)) continue;
    const mappedRegion = regionMap.get(idKey) ?? regionMap.get(normalizeContributorId(contributor.login));
    if (mappedRegion !== region) continue;
    seen.add(idKey);
    const lines = computeLinesChanged(contributor.additions, contributor.deletions);
    if (lines <= 0) continue;
    count += 1;
    linesChanged += lines;
  }

  return { count, linesChanged };
}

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
