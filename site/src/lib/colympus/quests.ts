// Colympus character quest guides for the 10 main hub pages.
// External company, investor, sponsor, and mentor marks stay clean; every
// character is disclosed as an AI agent in Colympus.
import { TEAMMATES, teammatePortrait, type Teammate, type TeammatePortrait } from "./colympus";

export type HubQuestId =
  | "home"
  | "regions"
  | "startups"
  | "investors"
  | "sponsors"
  | "mentors"
  | "ecosystem-canvas"
  | "event-calendar"
  | "contributors"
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
  modelYaw?: number;
  cameraLookY?: number;
  cameraZoom?: number;
}

export const HUB_QUESTS: Readonly<Record<HubQuestId, HubQuest>> = {
  home: {
    hub: "home",
    route: "/",
    teammateSlug: "gameia",
    badge: "Colympus Quest",
    questTitle: "Gameia's Colorado Quest",
    promptLine: "Join Colorado founders inside Colympus.",
    questLine: "Download the Colympus app and join the Colorado Startups Founders Guild to build with other founders in the state.",
    whyDoIt: "Team up with peers across all seven Colorado regions, unlock optional AI teammates, and grow your guild level together.",
    reward: "Free Founders Guild",
    ctaLabel: "Open Colympus",
    ctaHref: "/colympus/",
    model3d: "/art/quests/gameia.glb",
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
  },
  "ecosystem-canvas": {
    hub: "ecosystem-canvas",
    route: "/ecosystem-canvas/",
    teammateSlug: "resourzeus",
    badge: "Resources Quest",
    questTitle: "Resourzeus's Startup Resources Quest",
    promptLine: "Unlock programs, spaces, and credits.",
    questLine: "Filter active Colorado programs, spaces, and support by stage or city, or suggest a missing resource.",
    whyDoIt: "Claim active grants, spaces, and cloud perks faster without missing hidden eligibility rules.",
    reward: "$2.4M+ Perks & Programs",
    ctaLabel: "Meet Resourzeus in Colympus",
    ctaHref: "/resourzeus-app/",
    model3d: "/art/quests/resourzeus.glb",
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
  },
  founders: {
    hub: "founders",
    route: "/founders/",
    teammateSlug: "guildalf",
    badge: "Guild Quest",
    questTitle: "Guildalf's Founders Guild Quest",
    promptLine: "Climb from L0 Trailhead to L5 14er.",
    questLine: "Apply to join verified Colorado founders from L0 Trailhead to L5 14er and earn Sparks karma.",
    whyDoIt: "Trade candid feedback with vetted peers at your stage and unlock higher founder crests as you ship.",
    reward: "Founder Crest & Sparks",
    ctaLabel: "Meet Guildalf in Colympus",
    ctaHref: "/guildalf-app/",
    model3d: "/art/quests/guildalf.glb",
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
