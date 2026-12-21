// Canonical Guildalf founder progression ladder (Decision 131), regional Guild Halls,
// and 30-day Sparks quests shared by the main site and all seven regional websites.

export const GUILD_URL = "https://guild.coloradostartups.org";
export const SLACK_LINK = "https://coloradostartups.org/join/slack/";
export const LINKEDIN_GROUP_LINK = "https://www.linkedin.com/groups/6786402";

export type TierCode = "L0" | "L1" | "L2" | "L3" | "L4" | "L5";
export type TrackKind = "revenue" | "capital";

export interface GuildTier {
  code: TierCode;
  name: string;
  minUsd: number;
  revLabel: string;
  capLabel: string;
  hallSlug: string;
  adventure: string;
  quest: string;
  sparksReward: number;
}

export interface RegionalHall {
  regionId: string;
  name: string;
  corridor: string;
  hallUrl: string;
}

export const CANONICAL_TIERS: readonly GuildTier[] = [
  {
    code: "L0",
    name: "Trailhead",
    minUsd: 0,
    revLabel: "$0 to $10K revenue",
    capLabel: "$0 to $10K raised",
    hallSlug: "l0-trailhead",
    adventure: "First Ascent",
    quest: "Welcome a newcomer in your regional hall",
    sparksReward: 15,
  },
  {
    code: "L1",
    name: "Foothills",
    minUsd: 10_000,
    revLabel: "$10K to $200K revenue",
    capLabel: "$10K to $200K raised",
    hallSlug: "l1-foothills",
    adventure: "Weekly Bounties",
    quest: "Check in at a Colorado region event",
    sparksReward: 25,
  },
  {
    code: "L2",
    name: "Basecamp",
    minUsd: 200_000,
    revLabel: "$200K to $1M revenue",
    capLabel: "$200K to $1M raised",
    hallSlug: "l2-basecamp",
    adventure: "Demo Rally",
    quest: "Post an accepted peer solution",
    sparksReward: 40,
  },
  {
    code: "L3",
    name: "Timberline",
    minUsd: 1_000_000,
    revLabel: "$1M to $10M revenue",
    capLabel: "$1M to $10M raised",
    hallSlug: "l3-timberline",
    adventure: "Colorado Region Cup",
    quest: "Ship a merged open-source PR",
    sparksReward: 50,
  },
  {
    code: "L4",
    name: "Alpine",
    minUsd: 10_000_000,
    revLabel: "$10M to $100M revenue",
    capLabel: "$10M to $100M raised",
    hallSlug: "l4-alpine",
    adventure: "Mentor Boost",
    quest: "Give peer kudos across halls",
    sparksReward: 60,
  },
  {
    code: "L5",
    name: "14er",
    minUsd: 100_000_000,
    revLabel: "$100M+ revenue / Exit",
    capLabel: "$100M+ raised / Exit",
    hallSlug: "l5-14er",
    adventure: "Summit Raids",
    quest: "Lead a statewide founder council session",
    sparksReward: 100,
  },
];

export const REGIONAL_HALLS: readonly RegionalHall[] = [
  { regionId: "photon-mountain", name: "Photon Mountain Hall", corridor: "Boulder, Denver, US-36", hallUrl: `${GUILD_URL}/halls/photon-mountain` },
  { regionId: "fusion-canyon", name: "Fusion Canyon Hall", corridor: "Fort Collins, Greeley, Loveland", hallUrl: `${GUILD_URL}/halls/fusion-canyon` },
  { regionId: "space-peak", name: "Space Peak Hall", corridor: "Colorado Springs, Pikes Peak", hallUrl: `${GUILD_URL}/halls/space-peak` },
  { regionId: "genome-basin", name: "Genome Basin Hall", corridor: "Aurora, Fitzsimons, DTC", hallUrl: `${GUILD_URL}/halls/genome-basin` },
  { regionId: "aero-plateau", name: "Aero Plateau Hall", corridor: "DIA, Pena Blvd, E-470", hallUrl: `${GUILD_URL}/halls/aero-plateau` },
  { regionId: "therma-caldera", name: "Therma Caldera Hall", corridor: "Durango, Bayfield, Ignacio", hallUrl: `${GUILD_URL}/halls/therma-caldera` },
  { regionId: "helios-mesa", name: "Helios Mesa Hall", corridor: "Grand Junction, Fruita, Palisade", hallUrl: `${GUILD_URL}/halls/helios-mesa` },
];

/** Returns the founder's tier from the larger of revenue or capital (Decision 131). */
export function tierForMetrics(revenueUsd: number, capitalUsd: number): GuildTier {
  const rev = Number.isFinite(revenueUsd) && revenueUsd > 0 ? revenueUsd : 0;
  const cap = Number.isFinite(capitalUsd) && capitalUsd > 0 ? capitalUsd : 0;
  const effective = Math.max(rev, cap);
  for (let i = CANONICAL_TIERS.length - 1; i >= 0; i--) {
    if (effective >= CANONICAL_TIERS[i]!.minUsd) {
      return CANONICAL_TIERS[i]!;
    }
  }
  return CANONICAL_TIERS[0]!;
}

export function hallForRegion(regionId: string): RegionalHall | undefined {
  return REGIONAL_HALLS.find((h) => h.regionId === regionId);
}

export function tierUrl(hallSlug: string): string {
  return `${GUILD_URL}/halls/${encodeURIComponent(hallSlug)}`;
}
