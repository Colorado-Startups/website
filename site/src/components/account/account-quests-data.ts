// Declarative visual specs for /account/#quests: maps each of the 20 quests in
// data/quests.json to its assigned dancing Hero Agent stage config and custom
// forged quest badge metadata. Zero Zod and zero Three.js imports so /account/
// stays lean and Zod-free.
import {
  FOUNDERS_GUILD_QUEST,
  GENERAL_QUESTS,
  MAIN_QUESTS,
  SIDE_QUESTS,
  type QuestCatalogItem,
} from "../../lib/community/quests-catalog";
import type { NpcPropId } from "../colympus/npc-props";

export type QuestBadgeTone = "gold" | "sky" | "copper" | "pine" | "bronze";

export type QuestBadgeIconId =
  | "peak"
  | "profile-star"
  | "compass"
  | "globe"
  | "crown"
  | "scroll"
  | "gem"
  | "cloud-bolt"
  | "astrolabe"
  | "network"
  | "trident-plug"
  | "steward-shield"
  | "verified-crest"
  | "karma-rocket"
  | "karma-vault"
  | "karma-wings"
  | "karma-torch"
  | "karma-lantern"
  | "karma-code"
  | "karma-arch"
  | "guild-staff";

export interface KeeperStageSpec {
  readonly slug: string;
  readonly name: string;
  readonly title: string;
  readonly prop: NpcPropId;
  readonly modelUrl: string;
  readonly posterSrc: string;
  readonly avatarSmallSrc: string;
  readonly baseYaw?: number;
}

export interface QuestBadgeSpec {
  readonly badgeTitle: string;
  readonly icon: QuestBadgeIconId;
  readonly tone: QuestBadgeTone;
  readonly dialogue: string;
  readonly plateHint: string;
}

export interface AccountQuestViewItem {
  readonly quest: QuestCatalogItem;
  readonly keeper: KeeperStageSpec;
  readonly badge: QuestBadgeSpec;
}

export const KEEPER_STAGE_SPECS: Readonly<Record<string, KeeperStageSpec>> = {
  gameia: {
    slug: "gameia",
    name: "Gameia",
    title: "World Builder",
    prop: "prism",
    modelUrl: "/art/quests/gameia.glb",
    posterSrc: "/art/avatars/gameia-256.webp",
    avatarSmallSrc: "/art/avatars/gameia-128.webp",
  },
  leaderbeard: {
    slug: "leaderbeard",
    name: "Leaderbeard",
    title: "Chronicler of Reach",
    prop: "spyglass",
    modelUrl: "/art/quests/leaderbeard.glb",
    posterSrc: "/art/avatars/leaderbeard-256.webp",
    avatarSmallSrc: "/art/avatars/leaderbeard-128.webp",
  },
  resourzeus: {
    slug: "resourzeus",
    name: "Resourzeus",
    title: "Architect of Systems",
    prop: "scroll",
    modelUrl: "/art/quests/resourzeus.glb",
    posterSrc: "/art/avatars/resourzeus-256.webp",
    avatarSmallSrc: "/art/avatars/resourzeus-128.webp",
  },
  perkules: {
    slug: "perkules",
    name: "Perkules",
    title: "Champion of Runway",
    prop: "coin",
    modelUrl: "/art/quests/perkules.glb",
    posterSrc: "/art/avatars/perkules-256.webp",
    avatarSmallSrc: "/art/avatars/perkules-128.webp",
  },
  calendriel: {
    slug: "calendriel",
    name: "Calendriel",
    title: "Keeper of Time",
    prop: "astrolabe",
    modelUrl: "/art/quests/calendriel.glb",
    posterSrc: "/art/avatars/calendriel-256.webp",
    avatarSmallSrc: "/art/avatars/calendriel-128.webp",
  },
  linken: {
    slug: "linken",
    name: "Linken",
    title: "Herald of Signal",
    prop: "ocarina",
    modelUrl: "/art/characters/linken-ocarina.glb",
    posterSrc: "/art/avatars/linken-256.webp",
    avatarSmallSrc: "/art/avatars/linken-128.webp",
    baseYaw: 0.08,
  },
  webseidon: {
    slug: "webseidon",
    name: "Webseidon",
    title: "Sovereign of Edge",
    prop: "trident",
    modelUrl: "/art/quests/webseidon.glb",
    posterSrc: "/art/avatars/webseidon-256.webp",
    avatarSmallSrc: "/art/avatars/webseidon-128.webp",
  },
  guildalf: {
    slug: "guildalf",
    name: "Guildalf",
    title: "Community Wizard",
    prop: "staff",
    modelUrl: "/art/quests/guildalf.glb",
    posterSrc: "/art/avatars/guildalf-256.webp",
    avatarSmallSrc: "/art/avatars/guildalf-128.webp",
  },
};

export const QUEST_BADGE_SPECS: Readonly<Record<string, QuestBadgeSpec>> = {
  join_community: {
    badgeTitle: "Community Trailblazer",
    icon: "peak",
    tone: "gold",
    dialogue: "Step onto the trailhead and meet builders across all seven Colorado regions.",
    plateHint: "Quest: Join Community",
  },
  complete_profile: {
    badgeTitle: "Colorado Settler",
    icon: "profile-star",
    tone: "sky",
    dialogue: "Pick your Colorado region, Startuper role, newsletter, and Slack invite to finish onboarding.",
    plateHint: "Quest: Complete Onboarding",
  },
  explore_regions: {
    badgeTitle: "7-Region Explorer",
    icon: "compass",
    tone: "sky",
    dialogue: "Every corner of Colorado brings its own energy. Visit all seven regional hubs.",
    plateHint: "Quest: 7 Regions",
  },
  explore_map: {
    badgeTitle: "3D Cartographer",
    icon: "globe",
    tone: "copper",
    dialogue: "Spin the interactive statewide map to spot startup hubs from the plains to the slope.",
    plateHint: "Quest: 3D Map",
  },
  explore_leaderboards: {
    badgeTitle: "Leaderboard Scout",
    icon: "crown",
    tone: "gold",
    dialogue: "Review verified startups, backers, mentors, and builders shaping the state.",
    plateHint: "Quest: Leaderboards",
  },
  explore_resources: {
    badgeTitle: "Resource Finder",
    icon: "scroll",
    tone: "sky",
    dialogue: "Find active programs, workspaces, and guides tailored to your stage.",
    plateHint: "Quest: Resources",
  },
  explore_perks: {
    badgeTitle: "Perk Hunter",
    icon: "gem",
    tone: "gold",
    dialogue: "Compare verified software, design, and finance perks with rules flagged up front.",
    plateHint: "Quest: Startup Perks",
  },
  explore_credit_programs: {
    badgeTitle: "Runway Architect",
    icon: "cloud-bolt",
    tone: "copper",
    dialogue: "Stretch your compute runway with trap-checked cloud, GPU, and AI credit programs.",
    plateHint: "Quest: Credit Programs",
  },
  explore_events: {
    badgeTitle: "Gathering Guide",
    icon: "astrolabe",
    tone: "bronze",
    dialogue: "Sync the statewide calendar so you never miss a meetup, pitch night, or demo day.",
    plateHint: "Quest: Events",
  },
  join_linkedin_group: {
    badgeTitle: "Network Herald",
    icon: "network",
    tone: "copper",
    dialogue: "Join founders and operators sharing milestones in the Colorado Startups LinkedIn Group.",
    plateHint: "Quest: LinkedIn Group",
  },
  connect_mcp: {
    badgeTitle: "Edge Connector",
    icon: "trident-plug",
    tone: "sky",
    dialogue: "Wire the keyless Colorado Startups MCP endpoint straight into your AI app.",
    plateHint: "Quest: Connect MCP",
  },
  claim_certification: {
    badgeTitle: "Certified Steward",
    icon: "steward-shield",
    tone: "pine",
    dialogue: "Pass the 5-question Steward Certification to unlock profile claiming statewide.",
    plateHint: "Quest: Certification",
  },
  claim_profile: {
    badgeTitle: "Claimed Profile",
    icon: "verified-crest",
    tone: "pine",
    dialogue: "Claim your listing across Colorado Startups directories with verified attribution.",
    plateHint: "Quest: Claim Profile",
  },
  karma_startups: {
    badgeTitle: "Startup Rater",
    icon: "karma-rocket",
    tone: "gold",
    dialogue: "Spotlight a Colorado startup with a fair, verified community karma rating.",
    plateHint: "Quest: Rate Startup",
  },
  karma_investors: {
    badgeTitle: "Investor Rater",
    icon: "karma-vault",
    tone: "copper",
    dialogue: "Share candid founder feedback on an active Colorado investment firm.",
    plateHint: "Quest: Rate Investor",
  },
  karma_angel_investors: {
    badgeTitle: "Angel Rater",
    icon: "karma-wings",
    tone: "gold",
    dialogue: "Recognize an individual Colorado angel investor writing early personal checks.",
    plateHint: "Quest: Rate Angel",
  },
  karma_sponsors: {
    badgeTitle: "Sponsor Rater",
    icon: "karma-torch",
    tone: "bronze",
    dialogue: "Rate a sponsor keeping Colorado founder events and open data running.",
    plateHint: "Quest: Rate Sponsor",
  },
  karma_mentors: {
    badgeTitle: "Mentor Rater",
    icon: "karma-lantern",
    tone: "sky",
    dialogue: "Recognize a mentor helping Colorado founders get unstuck faster.",
    plateHint: "Quest: Rate Mentor",
  },
  karma_contributors: {
    badgeTitle: "Builder Rater",
    icon: "karma-code",
    tone: "pine",
    dialogue: "Thank a community builder shipping open-source code and guides.",
    plateHint: "Quest: Rate Builder",
  },
  karma_economic_development: {
    badgeTitle: "Ecosystem Rater",
    icon: "karma-arch",
    tone: "copper",
    dialogue: "Rate a Colorado SBDC center or economic development org backing local founders.",
    plateHint: "Quest: Rate Econ Dev",
  },
  founders_guild_apply: {
    badgeTitle: "Founders Guild Crest",
    icon: "guild-staff",
    tone: "gold",
    dialogue: "Apply to the separate, acceptance-required Founders Guild for active builders.",
    plateHint: "Quest: Founders Guild",
  },
};

function buildAccountQuestItem(quest: QuestCatalogItem): AccountQuestViewItem {
  const slug = quest.keeperSlug ?? quest.keeper.toLowerCase();
  const keeper = KEEPER_STAGE_SPECS[slug];
  if (!keeper) {
    throw new Error(`Missing KEEPER_STAGE_SPECS entry for quest "${quest.id}" (keeperSlug="${slug}")`);
  }
  const badge = QUEST_BADGE_SPECS[quest.id];
  if (!badge) {
    throw new Error(`Missing QUEST_BADGE_SPECS entry for quest "${quest.id}"`);
  }
  return Object.freeze({ quest, keeper, badge });
}

export const ACCOUNT_MAIN_QUESTS: readonly AccountQuestViewItem[] = Object.freeze(
  MAIN_QUESTS.map(buildAccountQuestItem),
);

export const ACCOUNT_SIDE_QUESTS: readonly AccountQuestViewItem[] = Object.freeze(
  SIDE_QUESTS.map(buildAccountQuestItem),
);

export const ACCOUNT_GENERAL_QUESTS: readonly AccountQuestViewItem[] = Object.freeze(
  GENERAL_QUESTS.map(buildAccountQuestItem),
);

export const ACCOUNT_FOUNDERS_GUILD_QUEST: AccountQuestViewItem = buildAccountQuestItem(
  FOUNDERS_GUILD_QUEST,
);
