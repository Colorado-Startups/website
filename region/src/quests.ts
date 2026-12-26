// Colympus character quest guides for all 9 regional hub surfaces,
// mirroring site/src/lib/colympus/quests.ts and colympus.ts (#358, #360).
// Every character is disclosed as a Hero Agent in Colympus.
import { MAIN_SITE_URL } from "./nav.ts";

export type RegionQuestHubId =
  | "home"
  | "startups"
  | "investors"
  | "angel-investors"
  | "sponsors"
  | "mentors"
  | "resources"
  | "events"
  | "map"
  | "community";

export interface QuestTeammate {
  slug: string;
  name: string;
  title: string;
  artKey: string;
}

export interface RegionQuestEntry {
  hub: RegionQuestHubId;
  badge: string;
  questTitle: string;
  questLine: string;
  ctaLabel: string;
  ctaHref: string;
  teammate: QuestTeammate;
  portraitSrc: string;
  portraitSrcset: string;
  portraitAlt: string;
  disclosure: string;
}

const TEAMMATE_MAP: Readonly<Record<string, QuestTeammate>> = {
  gameia: { slug: "gameia", name: "Gameia", title: "World Builder", artKey: "gameia" },
  leaderbeard: { slug: "leaderbeard", name: "Leaderbeard", title: "Chronicler of Reach", artKey: "leaderbeard" },
  linken: { slug: "linken", name: "Linken", title: "Herald of Signal", artKey: "link" },
  assistwen: { slug: "assistwen", name: "Assistwen", title: "Chief of Staff", artKey: "assistwen" },
  resourzeus: { slug: "resourzeus", name: "Resourzeus", title: "Architect of Systems", artKey: "resourzeus" },
  calendriel: { slug: "calendriel", name: "Calendriel", title: "Keeper of Time", artKey: "calendriel" },
  webseidon: { slug: "webseidon", name: "Webseidon", title: "Sovereign of Edge", artKey: "webseidon" },
  guildalf: { slug: "guildalf", name: "Guildalf", title: "Community Wizard", artKey: "guildalf" },
};

export const REGION_QUEST_HUBS: readonly RegionQuestHubId[] = [
  "home",
  "startups",
  "investors",
  "angel-investors",
  "sponsors",
  "mentors",
  "resources",
  "events",
  "map",
  "community",
];

interface QuestTemplate {
  teammateSlug: string;
  badge: string;
  questTitle: (siteName: string) => string;
  questLine: (siteName: string) => string;
  ctaLabel: string;
  ctaPath: string;
}

const QUEST_TEMPLATES: Readonly<Record<RegionQuestHubId, QuestTemplate>> = {
  home: {
    teammateSlug: "gameia",
    badge: "Colympus Quest",
    questTitle: (siteName) => `Gameia's ${siteName} Quest`,
    questLine: (siteName) =>
      `Download the Colympus app and join the Colorado Startups Founders Guild to build with other founders in ${siteName} and across Colorado.`,
    ctaLabel: "Open Colympus",
    ctaPath: "/colympus/",
  },
  startups: {
    teammateSlug: "leaderbeard",
    badge: "Startups Quest",
    questTitle: () => "Leaderbeard's Startups Quest",
    questLine: (siteName) =>
      `Rate ${siteName} startups on 7-criterion World Impact Karma or submit verified past-year economic figures.`,
    ctaLabel: "Meet Leaderbeard in Colympus",
    ctaPath: "/leaderbeard-app/",
  },
  investors: {
    teammateSlug: "leaderbeard",
    badge: "Investment Firms Quest",
    questTitle: () => "Leaderbeard's Investment Firms Quest",
    questLine: (siteName) =>
      `Explore verified investment firms active in ${siteName}, score World Impact Karma, or nominate a firm.`,
    ctaLabel: "Meet Leaderbeard in Colympus",
    ctaPath: "/leaderbeard-app/",
  },
  "angel-investors": {
    teammateSlug: "leaderbeard",
    badge: "Angel Investors Quest",
    questTitle: () => "Leaderbeard's Angel Investors Quest",
    questLine: (siteName) =>
      `Explore publicly self-disclosed individual angel investors active in ${siteName}, rate World Impact Karma, or nominate an angel.`,
    ctaLabel: "Meet Leaderbeard in Colympus",
    ctaPath: "/leaderbeard-app/",
  },
  sponsors: {
    teammateSlug: "linken",
    badge: "Sponsors Quest",
    questTitle: () => "Linken's Community Sponsors Quest",
    questLine: (siteName) =>
      `Recognize ${siteName} community sponsors with 7-criterion World Impact Karma or submit verified past-year support.`,
    ctaLabel: "Meet Linken in Colympus",
    ctaPath: "/linken-app/",
  },
  mentors: {
    teammateSlug: "assistwen",
    badge: "Mentors Quest",
    questTitle: () => "Assistwen's Mentors Quest",
    questLine: (siteName) =>
      `Explore ${siteName} mentor programs and advisory centers, rate World Impact Karma, or submit verified mentoring hours.`,
    ctaLabel: "Meet Assistwen in Colympus",
    ctaPath: "/assistwen-app/",
  },
  resources: {
    teammateSlug: "resourzeus",
    badge: "Resources Quest",
    questTitle: () => "Resourzeus's Startup Resources Quest",
    questLine: (siteName) =>
      `Filter active ${siteName} and statewide programs, spaces, and grants, or suggest a missing resource.`,
    ctaLabel: "Meet Resourzeus in Colympus",
    ctaPath: "/resourzeus-app/",
  },
  events: {
    teammateSlug: "calendriel",
    badge: "Events Quest",
    questTitle: () => "Calendriel's Events Quest",
    questLine: (siteName) =>
      `Subscribe to the ${siteName} .ics feed, browse upcoming startup events, or submit your community event.`,
    ctaLabel: "Meet Calendriel in Colympus",
    ctaPath: "/calendriel-app/",
  },
  map: {
    teammateSlug: "webseidon",
    badge: "Region Quest",
    questTitle: () => "Webseidon's 7-Region Map Quest",
    questLine: (siteName) =>
      `Compare all seven Colorado regions in the 8-metric Region Games and explore ${siteName} in 3D.`,
    ctaLabel: "Meet Webseidon in Colympus",
    ctaPath: "/webseidon-app/",
  },
  community: {
    teammateSlug: "guildalf",
    badge: "Guild Quest",
    questTitle: () => "Guildalf's Founders Guild Quest",
    questLine: () =>
      "Apply to join verified Colorado founders in the Founders Guild from L0 Trailhead to L5 14er and earn Sparks karma.",
    ctaLabel: "Meet Guildalf in Colympus",
    ctaPath: "/guildalf-app/",
  },
};

export function regionQuestEntry(hub: RegionQuestHubId, siteName: string): RegionQuestEntry {
  const tpl = QUEST_TEMPLATES[hub];
  const teammate = TEAMMATE_MAP[tpl.teammateSlug];
  if (!teammate) {
    throw new Error(`No Colympus teammate "${tpl.teammateSlug}" found for regional hub "${hub}"`);
  }
  const base = `${MAIN_SITE_URL}/art/brand/${teammate.artKey}`;
  return {
    hub,
    badge: tpl.badge,
    questTitle: tpl.questTitle(siteName),
    questLine: tpl.questLine(siteName),
    ctaLabel: tpl.ctaLabel,
    ctaHref: `${MAIN_SITE_URL}${tpl.ctaPath}`,
    teammate,
    portraitSrc: `${base}-720.webp`,
    portraitSrcset: `${base}-720.webp 720w, ${base}-1280.webp 1280w`,
    portraitAlt: `${teammate.name}, a Hero Agent in Colympus (${teammate.title}).`,
    disclosure: `${teammate.name} is a Hero Agent in Colympus.`,
  };
}
