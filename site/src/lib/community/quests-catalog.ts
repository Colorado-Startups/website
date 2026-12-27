// Catalog metadata for every quest ID in worker/lib/auth.ts VALID_QUEST_IDS.
// Separates the 19 general community quests from the optional Founders Guild
// badge so general community members never confuse the two.
// Separate from @cs/shared so client bundles stay free of Zod;
// test/unit/community/quests-catalog.test.ts asserts parity with WAYS_IN["linkedin-group"].
const LINKEDIN_GROUP_URL = "https://www.linkedin.com/groups/6786402";

export type QuestGroup = "general" | "founders_guild";

export interface QuestCatalogItem {
  id: string;
  title: string;
  keeper: string;
  href: string;
  description: string;
  group: QuestGroup;
}

export const QUEST_CATALOG: readonly QuestCatalogItem[] = [
  {
    id: "join_community",
    title: "Join Colorado Startups Community",
    keeper: "Gameia",
    href: "/",
    description: "Complete Gameia's onboarding quest from the homepage hero.",
    group: "general",
  },
  {
    id: "explore_regions",
    title: "Explore the 7 Colorado Regions",
    keeper: "Gameia",
    href: "/regions/",
    description: "Visit the seven Colorado startup regions and meet their local communities.",
    group: "general",
  },
  {
    id: "explore_map",
    title: "Explore the 3D Colorado Map",
    keeper: "Gameia",
    href: "/map/",
    description: "Open the interactive statewide map to browse ecosystem hubs.",
    group: "general",
  },
  {
    id: "explore_leaderboards",
    title: "Explore Colorado Leaderboards",
    keeper: "Leaderbeard",
    href: "/leaderboards/",
    description: "Review startups, investment firms, angel investors, sponsors, mentors, economic dev orgs, and contributors across Colorado.",
    group: "general",
  },
  {
    id: "explore_resources",
    title: "Explore Startup Resources",
    keeper: "Resourzeus",
    href: "/ecosystem-canvas/",
    description: "Browse curated Colorado founder programs, perks, and practical guides.",
    group: "general",
  },
  {
    id: "explore_perks",
    title: "Explore Startup Perks",
    keeper: "Perkules",
    href: "/perks/?view=perks",
    description: "Compare verified dev-tool, design, and finance perks for Colorado startups.",
    group: "general",
  },
  {
    id: "explore_credit_programs",
    title: "Explore Startup Credit Programs",
    keeper: "Perkules",
    href: "/perks/?view=programs",
    description: "Compare trap-checked cloud, GPU, and AI inference credit programs from first-party sources.",
    group: "general",
  },
  {
    id: "explore_events",
    title: "Explore Colorado Startup Events",
    keeper: "Calendriel",
    href: "/event-calendar/",
    description: "Check upcoming community gatherings and calendar feeds.",
    group: "general",
  },
  {
    id: "join_linkedin_group",
    title: "Join the Colorado Startups LinkedIn Group",
    keeper: "Linken",
    href: LINKEDIN_GROUP_URL,
    description: "Join Colorado founders and operators in the Colorado Startups LinkedIn Group.",
    group: "general",
  },
  {
    id: "connect_mcp",
    title: "Connect Your AI via MCP",
    keeper: "Webseidon",
    href: "/connect/",
    description: "Add the keyless Colorado Startups MCP endpoint to your preferred AI tool.",
    group: "general",
  },
  {
    id: "claim_certification",
    title: "Earn Steward Certification",
    keeper: "Leaderbeard",
    href: "/account/#claims",
    description: "Pass the 5-question Steward Certification to unlock profile claiming across all 6 directories.",
    group: "general",
  },
  {
    id: "claim_profile",
    title: "Claim Your Profile",
    keeper: "Leaderbeard",
    href: "/account/#claims",
    description: "Claim your startuper, startup, investor/angel, mentor, sponsor, or economic development profile.",
    group: "general",
  },
  {
    id: "karma_startups",
    title: "Rate a Colorado Startup",
    keeper: "Leaderbeard",
    href: "/startups/#rate-karma",
    description: "Submit a verified community rating for a Colorado startup.",
    group: "general",
  },
  {
    id: "karma_investors",
    title: "Rate an Investment Firm",
    keeper: "Leaderbeard",
    href: "/investors/#rate-karma",
    description: "Share founder feedback on an active Colorado investment firm.",
    group: "general",
  },
  {
    id: "karma_sponsors",
    title: "Rate a Colorado Sponsor",
    keeper: "Leaderbeard",
    href: "/sponsors/#rate-karma",
    description: "Rate a sponsor supporting Colorado startup events and programs.",
    group: "general",
  },
  {
    id: "karma_mentors",
    title: "Rate a Colorado Mentor",
    keeper: "Leaderbeard",
    href: "/mentors/#rate-karma",
    description: "Recognize a mentor helping Colorado founders move faster.",
    group: "general",
  },
  {
    id: "karma_contributors",
    title: "Rate a Community Contributor",
    keeper: "Leaderbeard",
    href: "/contributors/#rate-karma",
    description: "Thank a community builder contributing to Colorado Startups.",
    group: "general",
  },
  {
    id: "karma_economic_development",
    title: "Rate an Economic Dev / SBDC Org",
    keeper: "Leaderbeard",
    href: "/economic-development/#rate-karma",
    description: "Recognize a Colorado SBDC center or economic development organization supporting founders.",
    group: "general",
  },
  {
    id: "karma_angel_investors",
    title: "Rate a Colorado Angel Investor",
    keeper: "Leaderbeard",
    href: "/angel-investors/#rate-karma",
    description: "Share founder feedback on an individual Colorado angel investor writing personal checks.",
    group: "general",
  },
  {
    id: "founders_guild_apply",
    title: "Apply to the Founders Guild",
    keeper: "Guildalf",
    href: "/founders/",
    description: "Optional badge for active founders. Separate, acceptance-required forum.",
    group: "founders_guild",
  },
];

export const GENERAL_QUESTS: readonly QuestCatalogItem[] = QUEST_CATALOG.filter(
  (q) => q.group === "general",
);

export const FOUNDERS_GUILD_QUEST: QuestCatalogItem = QUEST_CATALOG.find(
  (q) => q.group === "founders_guild",
)!;
