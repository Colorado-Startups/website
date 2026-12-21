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
  questLine: string;
  ctaLabel: string;
  ctaHref: string;
}

export const HUB_QUESTS: Readonly<Record<HubQuestId, HubQuest>> = {
  home: {
    hub: "home",
    route: "/",
    teammateSlug: "gameia",
    badge: "Colympus Quest",
    questTitle: "Gameia's Colorado Quest",
    questLine: "Download the Colympus app and join the Colorado Startups Founders Guild to build with other founders in the state.",
    ctaLabel: "Open Colympus",
    ctaHref: "/colympus/",
  },
  regions: {
    hub: "regions",
    route: "/regions/",
    teammateSlug: "webseidon",
    badge: "Region Quest",
    questTitle: "Webseidon's 7-Region Map Quest",
    questLine: "Compare all seven Colorado regions in the Region Games and open your regional hub site.",
    ctaLabel: "Meet Webseidon in Colympus",
    ctaHref: "/webseidon-app/",
  },
  startups: {
    hub: "startups",
    route: "/startups/",
    teammateSlug: "leaderbeard",
    badge: "Startups Quest",
    questTitle: "Leaderbeard's Startups Quest",
    questLine: "Rate Colorado startups on 7-criterion World Impact Karma or submit verified past-year economic figures.",
    ctaLabel: "Meet Leaderbeard in Colympus",
    ctaHref: "/leaderbeard-app/",
  },
  investors: {
    hub: "investors",
    route: "/investors/",
    teammateSlug: "leaderbeard",
    badge: "Investors Quest",
    questTitle: "Leaderbeard's Investors Quest",
    questLine: "Filter verified Colorado investor firms by region and stage, score World Impact Karma, or nominate a firm.",
    ctaLabel: "Meet Leaderbeard in Colympus",
    ctaHref: "/leaderbeard-app/",
  },
  sponsors: {
    hub: "sponsors",
    route: "/sponsors/",
    teammateSlug: "linken",
    badge: "Sponsors Quest",
    questTitle: "Linken's Community Sponsors Quest",
    questLine: "Recognize Colorado community sponsors with 7-criterion Impact Karma or submit verified past-year support.",
    ctaLabel: "Meet Linken in Colympus",
    ctaHref: "/linken-app/",
  },
  mentors: {
    hub: "mentors",
    route: "/mentors/",
    teammateSlug: "assistwen",
    badge: "Mentors Quest",
    questTitle: "Assistwen's Mentors Quest",
    questLine: "Explore Colorado mentor programs and advisory centers, rate World Impact Karma, or submit verified mentoring hours.",
    ctaLabel: "Meet Assistwen in Colympus",
    ctaHref: "/assistwen-app/",
  },
  "ecosystem-canvas": {
    hub: "ecosystem-canvas",
    route: "/ecosystem-canvas/",
    teammateSlug: "resourzeus",
    badge: "Resources Quest",
    questTitle: "Resourzeus's Startup Resources Quest",
    questLine: "Filter active Colorado programs, spaces, and support by stage or city, or suggest a missing resource.",
    ctaLabel: "Meet Resourzeus in Colympus",
    ctaHref: "/resourzeus-app/",
  },
  "event-calendar": {
    hub: "event-calendar",
    route: "/event-calendar/",
    teammateSlug: "calendriel",
    badge: "Events Quest",
    questTitle: "Calendriel's Events Quest",
    questLine: "Subscribe to the statewide Colorado startup calendar, RSVP on Luma, or submit your community event.",
    ctaLabel: "Meet Calendriel in Colympus",
    ctaHref: "/calendriel-app/",
  },
  contributors: {
    hub: "contributors",
    route: "/contributors/",
    teammateSlug: "leaderbeard",
    badge: "Builder Quest",
    questTitle: "Leaderbeard's Open-Source Quest",
    questLine: "Ship a pull request across Colorado Startups open-source repos to earn +25 Sparks karma and climb the standings.",
    ctaLabel: "Meet Leaderbeard in Colympus",
    ctaHref: "/leaderbeard-app/",
  },
  founders: {
    hub: "founders",
    route: "/founders/",
    teammateSlug: "guildalf",
    badge: "Guild Quest",
    questTitle: "Guildalf's Founders Guild Quest",
    questLine: "Apply to join verified Colorado founders from L0 Trailhead to L5 14er and earn Sparks karma.",
    ctaLabel: "Meet Guildalf in Colympus",
    ctaHref: "/guildalf-app/",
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
