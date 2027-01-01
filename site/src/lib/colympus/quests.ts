// Colympus character quest guides for hub and community pages.
// External company, investor, sponsor, and mentor marks stay clean; every
// character is disclosed as a Hero Agent in Colympus.
import { WAYS_IN } from "@cs/shared";

import type { NpcPropId } from "../../components/colympus/npc-props";
import { TEAMMATES, teammatePortrait, type Teammate, type TeammatePortrait } from "./colympus";

export type HubQuestId =
  | "home"
  | "regions"
  | "startups"
  | "investors"
  | "sponsors"
  | "mentors"
  | "ecosystem-canvas"
  | "perks"
  | "startup-credits"
  | "event-calendar"
  | "contributors"
  | "linkedin-group"
  | "mcp"
  | "founders";

export interface HubQuest {
  hub: HubQuestId;
  route: string;
  teammateSlug: string;
  badge: string;
  questTitle: string;
  promptLine: string;
  questLine: string;
  whyDoIt: string;
  reward: string;
  ctaLabel: string;
  ctaHref: string;
  model3d?: string;
  prop?: NpcPropId;
  modelYaw?: number;
  cameraLookY?: number;
  cameraZoom?: number;
}

export const HUB_QUESTS: Readonly<Record<HubQuestId, HubQuest>> = {
  home: {
    hub: "home",
    route: "/",
    teammateSlug: "gameia",
    badge: "AI Setup Quest",
    questTitle: "Gameia's Connect Your AI Quest",
    promptLine: "Connect your favorite AI app via MCP.",
    questLine: "Add https://coloradostartups.org/mcp to your favorite AI app via /connect/ so it can query live Colorado resources, events, perks, and leaderboards.",
    whyDoIt: "Connect any MCP-compatible AI app with a free Colorado Startups account (OAuth 2.1), then track progress and pick your preferred AI tool in Account Preferences.",
    reward: "Live Colorado MCP",
    ctaLabel: "Connect Your AI",
    ctaHref: "/connect/",
    model3d: "/art/quests/gameia.glb",
    prop: "prism",
  },
  regions: {
    hub: "regions",
    route: "/regions/",
    teammateSlug: "webseidon",
    badge: "Region Quest",
    questTitle: "Webseidon's 7-Region Map Quest",
    promptLine: "Compare all seven Colorado regions.",
    questLine: "Compare all seven Colorado regions in the Region Games and open your regional hub site.",
    whyDoIt: "Find the founders, events, and programs closest to your city and see how your region ranks statewide.",
    reward: "7-Region Live Map",
    ctaLabel: "Meet Webseidon in Colympus",
    ctaHref: "/webseidon-app/",
    model3d: "/art/quests/webseidon.glb",
    prop: "trident",
  },
  startups: {
    hub: "startups",
    route: "/startups/",
    teammateSlug: "leaderbeard",
    badge: "Startups Quest",
    questTitle: "Leaderbeard's Startups Quest",
    promptLine: "Spotlight Colorado startups with karma.",
    questLine: "Rate Colorado startups on 7-criterion World Impact Karma or submit verified past-year economic figures.",
    whyDoIt: "Help surface high-impact builders across Colorado and give the community transparent, verified milestones.",
    reward: "Verified Startup Karma",
    ctaLabel: "Meet Leaderbeard in Colympus",
    ctaHref: "/leaderbeard-app/",
    model3d: "/art/quests/leaderbeard.glb",
    prop: "spyglass",
  },
  investors: {
    hub: "investors",
    route: "/investors/",
    teammateSlug: "leaderbeard",
    badge: "Investors Quest",
    questTitle: "Leaderbeard's Investors Quest",
    promptLine: "Discover active Colorado investor firms.",
    questLine: "Filter verified Colorado investor firms by region and stage, score World Impact Karma, or nominate a firm.",
    whyDoIt: "Cut weeks of guesswork by mapping who backs your stage and sharing honest community ratings.",
    reward: "Verified Firm Signals",
    ctaLabel: "Meet Leaderbeard in Colympus",
    ctaHref: "/leaderbeard-app/",
    model3d: "/art/quests/leaderbeard.glb",
    prop: "spyglass",
  },
  sponsors: {
    hub: "sponsors",
    route: "/sponsors/",
    teammateSlug: "linken",
    badge: "Sponsors Quest",
    questTitle: "Linken's Community Sponsors Quest",
    promptLine: "Recognize sponsors powering the community.",
    questLine: "Recognize Colorado community sponsors with 7-criterion Impact Karma or submit verified past-year support.",
    whyDoIt: "Celebrate organizations that keep founder meetups, programs, and open data free for everyone in the state.",
    reward: "Community Sponsor Karma",
    ctaLabel: "Meet Linken in Colympus",
    ctaHref: "/linken-app/",
    model3d: "/art/characters/linken-ocarina.glb",
    prop: "ocarina",
    modelYaw: 0.08,
    cameraLookY: 0.72,
    cameraZoom: 0.98,
  },
  mentors: {
    hub: "mentors",
    route: "/mentors/",
    teammateSlug: "assistwen",
    badge: "Mentors Quest",
    questTitle: "Assistwen's Mentors Quest",
    promptLine: "Find trusted Colorado mentor programs.",
    questLine: "Explore Colorado mentor programs and advisory centers, rate World Impact Karma, or submit verified mentoring hours.",
    whyDoIt: "Connect with operators who have solved your exact bottleneck and reward advisors who show up for founders.",
    reward: "Mentor Impact Badges",
    ctaLabel: "Meet Assistwen in Colympus",
    ctaHref: "/assistwen-app/",
    model3d: "/art/quests/assistwen.glb",
    prop: "ledger",
  },
  "ecosystem-canvas": {
    hub: "ecosystem-canvas",
    route: "/ecosystem-canvas/",
    teammateSlug: "knowstor",
    badge: "Resources Quest",
    questTitle: "Knowstor's Startup Resources Quest",
    promptLine: "Unlock programs, spaces, and credits.",
    questLine: "Filter active Colorado programs, spaces, and support by stage or city, or suggest a missing resource.",
    whyDoIt: "Claim active grants, spaces, and cloud perks faster without missing hidden eligibility rules.",
    reward: "$2.4M+ Perks & Programs",
    ctaLabel: "Meet Knowstor in Colympus",
    ctaHref: "/knowstor-app/",
    model3d: "/art/quests/knowstor.glb",
    prop: "scroll",
  },
  perks: {
    hub: "perks",
    route: "/perks/",
    teammateSlug: "perkules",
    badge: "Perks Quest",
    questTitle: "Perkules's Startup Perks Quest",
    promptLine: "Claim verified dev-tool, design, and finance perks.",
    questLine: "Compare verified Colorado startup perks with eligibility traps called out before you apply.",
    whyDoIt: "Save cash on dev tools, design, banking, and incorporation perks checked against first-party sources.",
    reward: "$550K+ Verified Perks",
    ctaLabel: "Meet Perkules in Colympus",
    ctaHref: "/perkules-app/",
    model3d: "/art/quests/perkules.glb",
    prop: "coin",
    cameraLookY: 0.78,
    cameraZoom: 0.96,
  },
  "startup-credits": {
    hub: "startup-credits",
    route: "/startup-credits/",
    teammateSlug: "perkules",
    badge: "Credits Quest",
    questTitle: "Perkules's Startup Credits Quest",
    promptLine: "Claim verified cloud, GPU, and AI credits.",
    questLine: "Compare verified cloud, GPU, and AI inference credit programs with eligibility traps called out before you apply.",
    whyDoIt: "Extend your compute runway with trap-checked cloud, GPU, and AI inference credits from first-party sources.",
    reward: "$1.8M+ Cloud & AI Credits",
    ctaLabel: "Meet Perkules in Colympus",
    ctaHref: "/perkules-app/",
    model3d: "/art/quests/perkules.glb",
    prop: "coin",
    cameraLookY: 0.78,
    cameraZoom: 0.96,
  },
  "event-calendar": {
    hub: "event-calendar",
    route: "/event-calendar/",
    teammateSlug: "calendriel",
    badge: "Events Quest",
    questTitle: "Calendriel's Events Quest",
    promptLine: "Sync the statewide startup calendar.",
    questLine: "Subscribe to the statewide Colorado startup calendar, RSVP on Luma, or submit your community event.",
    whyDoIt: "Never miss a founder meetup, pitch night, or demo day across Colorado's seven regions.",
    reward: "Live Calendar Sync",
    ctaLabel: "Meet Calendriel in Colympus",
    ctaHref: "/calendriel-app/",
    model3d: "/art/quests/calendriel.glb",
    prop: "astrolabe",
  },
  contributors: {
    hub: "contributors",
    route: "/contributors/",
    teammateSlug: "leaderbeard",
    badge: "Builder Quest",
    questTitle: "Leaderbeard's Open-Source Quest",
    promptLine: "Ship a PR and earn Sparks.",
    questLine: "Ship a pull request across Colorado Startups open-source repos to earn +25 Sparks karma and climb the standings.",
    whyDoIt: "Improve public founder tools used across Colorado while building a verified track record of shipped code.",
    reward: "+25 Sparks Karma",
    ctaLabel: "Meet Leaderbeard in Colympus",
    ctaHref: "/leaderbeard-app/",
    model3d: "/art/quests/leaderbeard.glb",
    prop: "spyglass",
  },
  "linkedin-group": {
    hub: "linkedin-group",
    route: WAYS_IN["linkedin-group"],
    teammateSlug: "linken",
    badge: "Community Quest",
    questTitle: "Linken's LinkedIn Group Quest",
    promptLine: "Connect with Colorado founders on LinkedIn.",
    questLine: "Join the Colorado Startups LinkedIn Group to share milestones, ask peers for introductions, and stay in the loop.",
    whyDoIt: "Build real relationships with founders and operators across all seven Colorado regions where you already post updates.",
    reward: "Colorado Founder Network",
    ctaLabel: "Join the LinkedIn Group",
    ctaHref: WAYS_IN["linkedin-group"],
    model3d: "/art/characters/linken-ocarina.glb",
    prop: "ocarina",
    modelYaw: 0.08,
    cameraLookY: 0.72,
    cameraZoom: 0.98,
  },
  mcp: {
    hub: "mcp",
    route: "/connect/",
    teammateSlug: "gameia",
    badge: "AI Setup Quest",
    questTitle: "Gameia's Connect Your AI Quest",
    promptLine: "Connect your favorite AI app via MCP.",
    questLine: "Add https://coloradostartups.org/mcp (requires a free account via OAuth 2.1) to Hermes, OpenCode, Devin, Antigravity, or Claude Code.",
    whyDoIt: "Query live Colorado resources, events, perks, and leaderboards directly inside the AI tools you already use.",
    reward: "Live Colorado MCP",
    ctaLabel: "Connect Your AI",
    ctaHref: "/connect/",
    model3d: "/art/quests/gameia.glb",
    prop: "prism",
  },
  founders: {
    hub: "founders",
    route: "/founders/",
    teammateSlug: "guildalf",
    badge: "Guild Quest",
    questTitle: "Guildalf's Founders Guild Quest",
    promptLine: "Climb from Level 0 Trailhead to Level 5 14er.",
    questLine: "Apply to join verified Colorado founders from Level 0 Trailhead to Level 5 14er and earn Sparks karma.",
    whyDoIt: "Trade candid feedback with vetted peers at your stage and unlock higher founder crests as you ship.",
    reward: "Founder Crest & Sparks",
    ctaLabel: "Meet Guildalf in Colympus",
    ctaHref: "/guildalf-app/",
    model3d: "/art/quests/guildalf.glb",
    prop: "staff",
  },
};

export interface QuestEntry {
  quest: HubQuest;
  teammate: Teammate;
  portrait: TeammatePortrait;
}

export function questEntry(hub: HubQuestId): QuestEntry {
  const quest = HUB_QUESTS[hub];
  const teammate = TEAMMATES.find((t) => t.slug === quest.teammateSlug);
  if (!teammate) {
    throw new Error(`No Colympus teammate "${quest.teammateSlug}" found for hub quest "${hub}"`);
  }
  return {
    quest,
    teammate,
    portrait: teammatePortrait(teammate),
  };
}
