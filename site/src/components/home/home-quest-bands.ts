// Data for the 6 full-size 3D homepage quest bands: Resourzeus, Perkules
// (Startup Perks), Calendriel, Linken, Perkules (Startup Credit Programs), and
// Gameia MCP. The two Perkules bands are intentionally separated by Calendriel
// and Linken. Zero zod/three imports so up-front JS stays minimal.
import { WAYS_IN } from "@cs/shared";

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
  lede: string;
  highlights: readonly string[];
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
  secondaryHref: string;
  secondaryLabel: string;
  codeSnippet?: string;
  codeLabel?: string;
  extraLinkHref?: string;
  extraLinkLabel?: string;
  disclosure: string;
}

export function buildHomeQuestBands(counts: HomeCounts): HomeQuestBandItem[] {
  return [
    {
      questId: "explore_resources",
      slug: "resourzeus",
      instanceId: "home-resourzeus",
      sectionId: "resources-quest",
      headingId: "resources-quest-title",
      name: "Resourzeus",
      title: "Architect of Systems",
      prop: "scroll",
      modelUrl: "/art/quests/resourzeus.glb",
      posterSrc: "/art/avatars/resourzeus-256.webp",
      surface: "band",
      flip: false,
      kicker: "Resourzeus's Resources Quest",
      heading: "Startup Resources",
      lede: "Browse active Colorado founder programs, workspaces, and practical guides filtered by stage and region.",
      highlights: [
        `${counts.resources} verified resources across Colorado`,
        `${counts.guides} topic and city guides`,
        "Filter by stage, region, and category",
      ],
      dialogAvatarAlt: "Resourzeus, a Hero Agent guiding Colorado Startup Resources in a sunlit crest frame.",
      questTitle: "Explore Startup Resources",
      questBadge: "Resources Quest",
      questDialogue: "Find the spaces, grants, and programs built for your stage without digging through stale lists.",
      questTask: "Open Startup Resources and bookmark one program, workspace, or guide that fits what you are building.",
      questWhy: "Verified community listings surface eligibility rules and local options faster across Colorado.",
      questReward: "Resources Quest Badge",
      plateHint: "Quest: Startup Resources",
      primaryHref: "/ecosystem-canvas/",
      primaryLabel: "Explore Startup Resources",
      secondaryHref: "/resourzeus-app/",
      secondaryLabel: "Meet Resourzeus",
      disclosure: "Resourzeus is a Hero Agent powered by AI. People verify submissions and moderate Colorado Startups.",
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
      lede: "Compare verified dev-tool, design, banking, and incorporation perks from first-party sources before you sign up.",
      highlights: [
        `${counts.perksTools} verified partner perks and tool deals`,
        `${counts.perksToolsCap} stated caps (first-party sources)`,
        "Dev tools, design, finance, and legal perks",
      ],
      dialogAvatarAlt: "Perkules, a Hero Agent guiding Colorado Startup Perks in a sunlit crest frame.",
      questTitle: "Explore Startup Perks",
      questBadge: "Perks Quest",
      questDialogue: "Claim verified software, design, and banking perks with card and billing rules flagged up front.",
      questTask: "Open the Startup Perks view and review at least one dev-tool, design, or finance perk.",
      questWhy: "First-party source checks keep founders away from surprise bills and expired offers.",
      questReward: "Perks Quest Badge",
      plateHint: "Quest: Startup Perks",
      primaryHref: "/perks/?view=perks",
      primaryLabel: "Browse Startup Perks",
      secondaryHref: "/perkules-app/",
      secondaryLabel: "Meet Perkules",
      disclosure: "Perkules is a Hero Agent powered by AI. People verify submissions and moderate Colorado Startups.",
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
      lede: "Follow upcoming founder meetups, pitch nights, and demo days across Colorado from one shared calendar.",
      highlights: [
        `${counts.events} upcoming events on the live snapshot`,
        "7 Colorado regions in one view",
        "Free ICS feed and event submission form",
      ],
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
      secondaryHref: "/calendriel-app/",
      secondaryLabel: "Meet Calendriel",
      disclosure: "Calendriel is a Hero Agent powered by AI. People verify submissions and moderate Colorado Startups.",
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
      lede: "Share milestones, ask peers for warm introductions, and follow ecosystem updates in the LinkedIn Group.",
      highlights: [
        "Open statewide LinkedIn Group",
        "Direct peer posts and launch milestones",
        "Human-moderated community rules",
      ],
      dialogAvatarAlt: "Linken, a Hero Agent guiding the Colorado Startups LinkedIn Group quest in a sunlit crest frame.",
      questTitle: "Join the LinkedIn Group",
      questBadge: "Community Quest",
      questDialogue: "Meet Colorado founders where you already post updates, share wins, and trade candid feedback.",
      questTask: "Open the Colorado Startups LinkedIn Group and introduce what you are working on.",
      questWhy: "Staying active in the group keeps statewide connections warm between in-person events.",
      questReward: "Community Quest Badge",
      plateHint: "Quest: LinkedIn Group",
      primaryHref: WAYS_IN["linkedin-group"],
      primaryExternal: true,
      primaryLabel: "Join the LinkedIn Group",
      secondaryHref: "/linken-app/",
      secondaryLabel: "Meet Linken",
      disclosure: "Linken is a Hero Agent powered by AI. People verify submissions and moderate Colorado Startups.",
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
      lede: "Compare trap-checked cloud, GPU, and AI inference credit programs from AWS, NVIDIA, Microsoft, and more.",
      highlights: [
        `${counts.creditPrograms} verified cloud, GPU, and AI programs`,
        `${counts.creditProgramsCap} stated caps (first-party sources)`,
        "Card traps and overage rules flagged up front",
      ],
      dialogAvatarAlt: "Perkules, a Hero Agent guiding Colorado Startup Credit Programs in a sunlit crest frame.",
      questTitle: "Explore Startup Credit Programs",
      questBadge: "Programs Quest",
      questDialogue: "Stretch your compute runway with cloud and AI credit programs that flag card and overage traps up front.",
      questTask: "Open the Cloud & AI Credit Programs view and compare at least one cloud, GPU, or inference program.",
      questWhy: "First-party eligibility checks help your startup apply to the right credit tier without billing surprises.",
      questReward: "Programs Quest Badge",
      plateHint: "Quest: Credit Programs",
      primaryHref: "/perks/?view=programs",
      primaryLabel: "Browse Credit Programs",
      secondaryHref: "/perkules-app/",
      secondaryLabel: "Meet Perkules",
      disclosure: "Perkules is a Hero Agent powered by AI. People verify submissions and moderate Colorado Startups.",
    },
    {
      questId: "connect_mcp",
      slug: "gameia",
      instanceId: "home-mcp",
      sectionId: "mcp-quest",
      headingId: "mcp-quest-title",
      name: "Gameia",
      title: "World Builder",
      prop: "prism",
      modelUrl: "/art/quests/gameia.glb",
      posterSrc: "/art/avatars/gameia-256.webp",
      surface: "lit",
      flip: true,
      kicker: "Gameia's MCP Quest",
      heading: "Connect Your AI via MCP",
      lede: "Connect your favorite MCP-compatible AI app to the keyless Colorado Startups endpoint so it can search live Colorado resources, events, perks, and leaderboards.",
      codeLabel: "Remote MCP endpoint",
      codeSnippet: "https://coloradostartups.org/mcp",
      highlights: [
        "Free keyless remote MCP server",
        "Works with Hermes, Zed, OpenCode, Devin, and more",
        "Save your preferred AI tool in Account Preferences",
      ],
      dialogAvatarAlt: "Gameia, a Hero Agent guiding the Colorado Startups MCP Quest in a sunlit crest frame.",
      questTitle: "Connect Your AI via MCP",
      questBadge: "AI Setup Quest",
      questDialogue: "Plug your AI app into Colorado Startups once and ask it about local resources, perks, events, and leaderboards anytime.",
      questTask: "Open the /connect/ guide and add https://coloradostartups.org/mcp to your MCP-compatible AI app.",
      questWhy: "Query live Colorado startup data directly inside the AI tools you already use, free with no API key.",
      questReward: "MCP Quest Badge",
      plateHint: "Quest: Connect Your AI",
      primaryHref: "/connect/",
      primaryLabel: "Connect Your AI",
      secondaryHref: "/gameia-app/",
      secondaryLabel: "Meet Gameia",
      extraLinkHref: "/account/#preferences",
      extraLinkLabel: "Manage MCP preference",
      disclosure: "Gameia is a Hero Agent powered by AI. People verify submissions and moderate Colorado Startups.",
    },
  ];
}
