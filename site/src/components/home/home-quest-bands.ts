// Data for the 6 full-size 3D homepage quest bands: Knowstor, Perkules
// (Startup Perks), Calendriel, Linken, Perkules (Startup Credit Programs), and
// Webseidon MCP. The two Perkules bands are intentionally separated by Calendriel
// and Linken. Zero zod/three imports so up-front JS stays minimal.
import type { NpcPropId } from "../colympus/npc-props";
import type { HomeCounts } from "./home-data";

export const HOME_QUEST_BAND_IDS = [
  "explore_resources",
  "explore_perks",
  "explore_events",
  "join_linkedin_group",
  "explore_credit_programs",
  "connect_mcp",
] as const;

export type HomeQuestBandId = (typeof HOME_QUEST_BAND_IDS)[number];

export type QuestBriefWhatIcon = "compass" | "gift" | "calendar" | "network" | "cloud" | "plug";
export type QuestBriefWhyIcon = "shield" | "sparkles" | "clock" | "handshake" | "rocket" | "zap";

export interface HomeQuestBandItem {
  questId: HomeQuestBandId;
  slug: string;
  instanceId: string;
  sectionId: string;
  headingId: string;
  name: string;
  title: string;
  prop: NpcPropId;
  modelUrl: string;
  posterSrc: string;
  baseYaw?: number;
  surface: "band" | "lit";
  flip: boolean;
  kicker: string;
  heading: string;
  whatIcon: QuestBriefWhatIcon;
  whyIcon: QuestBriefWhyIcon;
  statValue: string;
  statLabel: string;
  whatHeadline: string;
  whatText: string;
  whyHeadline: string;
  whyText: string;
  dialogAvatarAlt: string;
  questTitle: string;
  questBadge: string;
  questDialogue: string;
  questTask: string;
  questWhy: string;
  questReward: string;
  plateHint: string;
  primaryHref: string;
  primaryLabel: string;
  primaryExternal?: boolean;
  codeSnippet?: string;
  codeLabel?: string;
}

export function buildHomeQuestBands(counts: HomeCounts): HomeQuestBandItem[] {
  return [
    {
      questId: "explore_resources",
      slug: "knowstor",
      instanceId: "home-knowstor",
      sectionId: "resources-quest",
      headingId: "resources-quest-title",
      name: "Knowstor",
      title: "Keeper of Guides & Resources",
      prop: "scroll",
      modelUrl: "/art/quests/knowstor.glb",
      posterSrc: "/art/avatars/knowstor-256.webp",
      surface: "band",
      flip: false,
      kicker: "Knowstor's Resources Quest",
      heading: "Startup Resources",
      whatIcon: "compass",
      whyIcon: "shield",
      statValue: `${counts.resources} verified`,
      statLabel: `resources & ${counts.guides} guides`,
      whatHeadline: "Filter programs by stage",
      whatText: "Browse active Colorado founder programs, workspaces, and guides by region.",
      whyHeadline: "Skip stale lists & guesswork",
      whyText: "Verified listings show real eligibility rules and local options fast.",
      dialogAvatarAlt: "Knowstor, a Hero Agent guiding Colorado Startup Resources in a sunlit crest frame.",
      questTitle: "Explore Startup Resources",
      questBadge: "Resources Quest",
      questDialogue: "Find the spaces, grants, and programs built for your stage without digging through stale lists.",
      questTask: "Open Startup Resources and bookmark one program, workspace, or guide that fits what you are building.",
      questWhy: "Verified community listings surface eligibility rules and local options faster across Colorado.",
      questReward: "Resources Quest Badge",
      plateHint: "Quest: Startup Resources",
      primaryHref: "/ecosystem-canvas/",
      primaryLabel: "Explore Startup Resources",
    },
    {
      questId: "explore_perks",
      slug: "perkules",
      instanceId: "home-perkules-perks",
      sectionId: "perks-quest",
      headingId: "perks-quest-title",
      name: "Perkules",
      title: "Champion of Runway",
      prop: "coin",
      modelUrl: "/art/quests/perkules.glb",
      posterSrc: "/art/avatars/perkules-256.webp",
      surface: "lit",
      flip: true,
      kicker: "Perkules's Perks Quest",
      heading: "Startup Perks",
      whatIcon: "gift",
      whyIcon: "sparkles",
      statValue: `${counts.perksTools} perks`,
      statLabel: `${counts.perksToolsCap} caps`,
      whatHeadline: "Compare founder tool perks",
      whatText: "Review verified dev-tool, design, banking, and incorporation deals side by side.",
      whyHeadline: "Avoid surprise billing traps",
      whyText: "First-party checks flag card requirements and billing rules up front.",
      dialogAvatarAlt: "Perkules, a Hero Agent guiding Colorado Startup Perks in a sunlit crest frame.",
      questTitle: "Explore Startup Perks",
      questBadge: "Perks Quest",
      questDialogue: "Claim verified software, design, and banking perks with card and billing rules flagged up front.",
      questTask: "Open the Startup Perks view and review at least one dev-tool, design, or finance perk.",
      questWhy: "First-party source checks keep founders away from surprise bills and expired offers.",
      questReward: "Perks Quest Badge",
      plateHint: "Quest: Startup Perks",
      primaryHref: "/perks/",
      primaryLabel: "Browse Startup Perks",
    },
    {
      questId: "explore_events",
      slug: "calendriel",
      instanceId: "home-calendriel",
      sectionId: "events-quest",
      headingId: "events-quest-title",
      name: "Calendriel",
      title: "Keeper of Time",
      prop: "astrolabe",
      modelUrl: "/art/quests/calendriel.glb",
      posterSrc: "/art/avatars/calendriel-256.webp",
      surface: "band",
      flip: false,
      kicker: "Calendriel's Events Quest",
      heading: "Startup Events",
      whatIcon: "calendar",
      whyIcon: "clock",
      statValue: `${counts.events} upcoming`,
      statLabel: "across 7 regions",
      whatHeadline: "Follow one shared calendar",
      whatText: "Track founder meetups, pitch nights, and demo days with a free ICS feed.",
      whyHeadline: "Never miss a local meetup",
      whyText: "One statewide view helps you meet peer founders across every region.",
      dialogAvatarAlt: "Calendriel, a Hero Agent guiding Colorado Startup Events in a sunlit crest frame.",
      questTitle: "Explore Colorado Startup Events",
      questBadge: "Events Quest",
      questDialogue: "Sync the statewide calendar once and stay ahead of every meetup and demo day near you.",
      questTask: "Browse the Event Calendar, subscribe to the ICS feed, or submit a community event.",
      questWhy: "A single shared calendar helps founders meet peers in person across all seven regions.",
      questReward: "Events Quest Badge",
      plateHint: "Quest: Startup Events",
      primaryHref: "/event-calendar/",
      primaryLabel: "View Event Calendar",
    },
    {
      questId: "join_linkedin_group",
      slug: "linken",
      instanceId: "home-linken",
      sectionId: "linkedin-quest",
      headingId: "linkedin-quest-title",
      name: "Linken",
      title: "Herald of Signal",
      prop: "ocarina",
      modelUrl: "/art/characters/linken-ocarina.glb",
      posterSrc: "/art/avatars/linken-256.webp",
      baseYaw: 0.08,
      surface: "lit",
      flip: true,
      kicker: "Linken's Community Quest",
      heading: "Colorado Startups on LinkedIn",
      whatIcon: "network",
      whyIcon: "handshake",
      statValue: "Open group",
      statLabel: "statewide founders",
      whatHeadline: "Connect in the founder group",
      whatText: "Share launches, post milestones, and follow human-moderated ecosystem updates.",
      whyHeadline: "Get warm peer intros fast",
      whyText: "Stay visible to Colorado founders between in-person meetups and events.",
      dialogAvatarAlt: "Linken, a Hero Agent guiding the Colorado Startups LinkedIn Group quest in a sunlit crest frame.",
      questTitle: "Join the LinkedIn Group",
      questBadge: "Community Quest",
      questDialogue: "Meet Colorado founders where you already post updates, share wins, and trade candid feedback.",
      questTask: "Open the Colorado Startups LinkedIn Group and introduce what you are working on.",
      questWhy: "Staying active in the group keeps statewide connections warm between in-person events.",
      questReward: "Community Quest Badge",
      plateHint: "Quest: LinkedIn Group",
      primaryHref: "/api/quests/go/join_linkedin_group",
      primaryExternal: true,
      primaryLabel: "Join the LinkedIn Group",
    },
    {
      questId: "explore_credit_programs",
      slug: "perkules",
      instanceId: "home-perkules-programs",
      sectionId: "credit-programs-quest",
      headingId: "credit-programs-quest-title",
      name: "Perkules",
      title: "Champion of Runway",
      prop: "coin",
      modelUrl: "/art/quests/perkules.glb",
      posterSrc: "/art/avatars/perkules-256.webp",
      surface: "band",
      flip: false,
      kicker: "Perkules's Programs Quest",
      heading: "Startup Credit Programs",
      whatIcon: "cloud",
      whyIcon: "rocket",
      statValue: `${counts.creditPrograms} programs`,
      statLabel: `${counts.creditProgramsCap} caps`,
      whatHeadline: "Compare cloud & AI credits",
      whatText: "Explore trap-checked AWS, NVIDIA, Microsoft, and inference credit programs.",
      whyHeadline: "Extend your compute runway",
      whyText: "Apply to the right tier with overage and card rules flagged up front.",
      dialogAvatarAlt: "Perkules, a Hero Agent guiding Colorado Startup Credit Programs in a sunlit crest frame.",
      questTitle: "Explore Startup Credit Programs",
      questBadge: "Programs Quest",
      questDialogue: "Stretch your compute runway with cloud and AI credit programs that flag card and overage traps up front.",
      questTask: "Open Startup Credits and compare at least one cloud, GPU, or inference program.",
      questWhy: "First-party eligibility checks help your startup apply to the right credit tier without billing surprises.",
      questReward: "Programs Quest Badge",
      plateHint: "Quest: Credit Programs",
      primaryHref: "/startup-credits/",
      primaryLabel: "Browse Credit Programs",
    },
    {
      questId: "connect_mcp",
      slug: "webseidon",
      instanceId: "home-mcp",
      sectionId: "mcp-quest",
      headingId: "mcp-quest-title",
      name: "Webseidon",
      title: "Sovereign of Edge",
      prop: "trident",
      modelUrl: "/art/quests/webseidon.glb",
      posterSrc: "/art/avatars/webseidon-256.webp",
      surface: "lit",
      flip: true,
      kicker: "Webseidon's Light Side MCP Quest",
      heading: "Connect Your AI via MCP",
      whatIcon: "plug",
      whyIcon: "zap",
      statValue: "Free · Account",
      statLabel: "Light Side first · OAuth 2.1 MCP",
      whatHeadline: "Plug in live Colorado data",
      whatText: "Start on the Light Side (OpenCode, Zed, Hermes). Using closed models? Well that's your choice.",
      whyHeadline: "May the Open Source be with you",
      whyText: "Query Colorado resources, events, perks, and leaderboards from open or closed AI.",
      codeLabel: "Remote MCP endpoint",
      codeSnippet: "https://coloradostartups.org/mcp",
      dialogAvatarAlt: "Webseidon, a Hero Agent guiding the Colorado Startups MCP Quest in a sunlit crest frame.",
      questTitle: "Connect Your AI via MCP",
      questBadge: "AI Setup Quest",
      questDialogue: "Choose the Light Side (Open Weight Models & Open Training Data) first. Reaching for a Dark Side app? Well that's your choice, we're here to give you a steady nudge back toward the Light Side.",
      questTask: "Open /connect/ and pair your AI app via OAuth 2.1 or a member token in Account Settings to earn the Connect your AI quest badge.",
      questWhy: "Query live Colorado startup data inside Light Side (Open Models & Open Data) apps first, or closed apps if that's your choice, free with a Colorado Startups account.",
      questReward: "MCP Quest Badge",
      plateHint: "Quest: Connect Your AI",
      primaryHref: "/connect/",
      primaryLabel: "Connect Your AI",
    },
  ];
}
