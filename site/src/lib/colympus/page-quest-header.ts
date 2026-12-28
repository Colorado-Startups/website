// Declarative route-to-quest-header resolver for every page that uses
// BaseLayout's universal top-of-<main> <PageQuestHeader />.
// Zero Zod imports and zero Three.js imports so /account/, /login/,
// /oauth/authorize/, and / stay lean and Zod-free.
import { REGION_IDS } from "@cs/shared";

import { HUB_QUESTS, type HubQuestId } from "./quests";

const REGION_ID_SET: ReadonlySet<string> = new Set(REGION_IDS);

export type HeroAgentSlug =
  | "gameia"
  | "leaderbeard"
  | "resourzeus"
  | "perkules"
  | "calendriel"
  | "linken"
  | "webseidon"
  | "guildalf"
  | "assistwen"
  | "legallas";

export interface HeroAgentSpec {
  readonly slug: HeroAgentSlug;
  readonly name: string;
  readonly title: string;
  readonly appHref: string;
  readonly modelUrl: string;
  readonly posterSrc: string;
  readonly avatarSmallSrc: string;
  readonly baseYaw?: number;
  readonly cameraLookY?: number;
  readonly cameraZoom?: number;
}

export interface PageQuestHeaderSpec {
  readonly routeKey: string;
  readonly hubId?: HubQuestId;
  readonly questId?: string;
  readonly verification?: "server_action";
  readonly badge: string;
  readonly questTitle: string;
  readonly promptLine: string;
  readonly questTask: string;
  readonly questWhy: string;
  readonly reward: string;
  readonly ctaLabel: string;
  readonly ctaHref: string;
  readonly ctaExternal?: boolean;
  readonly keeper: HeroAgentSpec;
  readonly disclosure: string;
}

export const HERO_AGENT_SPECS: Readonly<Record<HeroAgentSlug, HeroAgentSpec>> = {
  gameia: {
    slug: "gameia",
    name: "Gameia",
    title: "World Builder",
    appHref: "/gameia-app/",
    modelUrl: "/art/quests/gameia.glb",
    posterSrc: "/art/avatars/gameia-256.webp",
    avatarSmallSrc: "/art/avatars/gameia-128.webp",
  },
  leaderbeard: {
    slug: "leaderbeard",
    name: "Leaderbeard",
    title: "Chronicler of Reach",
    appHref: "/leaderbeard-app/",
    modelUrl: "/art/quests/leaderbeard.glb",
    posterSrc: "/art/avatars/leaderbeard-256.webp",
    avatarSmallSrc: "/art/avatars/leaderbeard-128.webp",
  },
  resourzeus: {
    slug: "resourzeus",
    name: "Knowstor",
    title: "Keeper of Guides & Resources",
    appHref: "/resourzeus-app/",
    modelUrl: "/art/quests/resourzeus.glb",
    posterSrc: "/art/avatars/resourzeus-256.webp",
    avatarSmallSrc: "/art/avatars/resourzeus-128.webp",
  },
  perkules: {
    slug: "perkules",
    name: "Perkules",
    title: "Champion of Runway",
    appHref: "/perkules-app/",
    modelUrl: "/art/quests/perkules.glb",
    posterSrc: "/art/avatars/perkules-256.webp",
    avatarSmallSrc: "/art/avatars/perkules-128.webp",
    cameraLookY: 0.78,
    cameraZoom: 0.96,
  },
  calendriel: {
    slug: "calendriel",
    name: "Calendriel",
    title: "Keeper of Time",
    appHref: "/calendriel-app/",
    modelUrl: "/art/quests/calendriel.glb",
    posterSrc: "/art/avatars/calendriel-256.webp",
    avatarSmallSrc: "/art/avatars/calendriel-128.webp",
  },
  linken: {
    slug: "linken",
    name: "Linken",
    title: "Herald of Signal",
    appHref: "/linken-app/",
    modelUrl: "/art/characters/linken-ocarina.glb",
    posterSrc: "/art/avatars/linken-256.webp",
    avatarSmallSrc: "/art/avatars/linken-128.webp",
    baseYaw: 0.08,
    cameraLookY: 0.72,
    cameraZoom: 0.98,
  },
  webseidon: {
    slug: "webseidon",
    name: "Webseidon",
    title: "Sovereign of Edge",
    appHref: "/webseidon-app/",
    modelUrl: "/art/quests/webseidon.glb",
    posterSrc: "/art/avatars/webseidon-256.webp",
    avatarSmallSrc: "/art/avatars/webseidon-128.webp",
  },
  guildalf: {
    slug: "guildalf",
    name: "Guildalf",
    title: "Community Wizard",
    appHref: "/guildalf-app/",
    modelUrl: "/art/quests/guildalf.glb",
    posterSrc: "/art/avatars/guildalf-256.webp",
    avatarSmallSrc: "/art/avatars/guildalf-128.webp",
  },
  assistwen: {
    slug: "assistwen",
    name: "Assistwen",
    title: "Chief of Staff",
    appHref: "/assistwen-app/",
    modelUrl: "/art/quests/assistwen.glb",
    posterSrc: "/art/avatars/assistwen-256.webp",
    avatarSmallSrc: "/art/avatars/assistwen-128.webp",
  },
  legallas: {
    slug: "legallas",
    name: "Legallas",
    title: "Shield of Counsel",
    appHref: "/legallas-app/",
    modelUrl: "/art/quests/legallas.glb",
    posterSrc: "/art/avatars/legallas-256.webp",
    avatarSmallSrc: "/art/avatars/legallas-128.webp",
  },
};

function disclosureFor(keeper: HeroAgentSpec): string {
  if (keeper.slug === "legallas") {
    return "Legallas · Hero Agent (not a lawyer or law firm)";
  }
  return `${keeper.name} · Hero Agent`;
}

function normalizePathname(raw: string): string {
  const withoutQuery = raw.split(/[?#]/, 1)[0] ?? "/";
  const trimmed = withoutQuery.trim();
  if (!trimmed || trimmed === "/") return "/";
  const withLeading = trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
  const withoutHtml = withLeading.replace(/\.html$/i, "");
  const withoutIndex = withoutHtml.replace(/\/index$/i, "/");
  if (!withoutIndex || withoutIndex === "/") return "/";
  return withoutIndex.endsWith("/") ? withoutIndex : `${withoutIndex}/`;
}

function inSection(pathname: string, prefix: string): boolean {
  const normalizedPrefix = prefix.endsWith("/") ? prefix : `${prefix}/`;
  return pathname === normalizedPrefix || pathname.startsWith(normalizedPrefix);
}

function fromHub(
  hubId: HubQuestId,
  routeKey: string,
  options: {
    includeHubId: boolean;
    questId?: string;
    verification?: "server_action";
    ctaExternal?: boolean;
    ctaHref?: string;
    ctaLabel?: string;
  },
): PageQuestHeaderSpec {
  const hub = HUB_QUESTS[hubId];
  const keeper = HERO_AGENT_SPECS[hub.teammateSlug as HeroAgentSlug];
  return {
    routeKey,
    hubId: options.includeHubId ? hubId : undefined,
    questId: options.questId,
    verification: options.verification,
    badge: hub.badge,
    questTitle: hub.questTitle,
    promptLine: hub.promptLine,
    questTask: hub.questLine,
    questWhy: hub.whyDoIt,
    reward: hub.reward,
    ctaLabel: options.ctaLabel ?? hub.ctaLabel,
    ctaHref: options.ctaHref ?? hub.ctaHref,
    ctaExternal: options.ctaExternal,
    keeper,
    disclosure: disclosureFor(keeper),
  };
}

function makeSpec(
  routeKey: string,
  keeperSlug: HeroAgentSlug,
  fields: Omit<PageQuestHeaderSpec, "routeKey" | "keeper" | "disclosure">,
): PageQuestHeaderSpec {
  const keeper = HERO_AGENT_SPECS[keeperSlug];
  return {
    routeKey,
    keeper,
    disclosure: disclosureFor(keeper),
    ...fields,
  };
}

export function resolvePageQuestHeader(rawPathname: string): PageQuestHeaderSpec {
  const pathname = normalizePathname(rawPathname);

  // /leaderboards/ hub (explicit unified board comparison quest)
  if (inSection(pathname, "/leaderboards/")) {
    return makeSpec("leaderboards", "leaderbeard", {
      questId: "explore_leaderboards",
      verification: "server_action",
      badge: "Leaderboards Quest",
      questTitle: "Leaderbeard's Leaderboards Quest",
      promptLine: "Compare all seven dual-pillar Colorado leaderboards and open a board to rate or submit.",
      questTask:
        "Compare all seven dual-pillar Colorado leaderboards side by side, then open a board to review standings, submit past-year figures, or rate World Impact Karma.",
      questWhy:
        "Each board pairs verified activity or public output with live World Impact Karma ratings so founders can spot high-impact builders and backers across Colorado.",
      reward: "Leaderboard Scout Badge",
      ctaLabel: "Explore Startups",
      ctaHref: "/api/quests/go/explore_leaderboards?target=startups",
    });
  }

  // /startups/ and /leaderboard/* (Decision 17: zero "investor" word)
  if (pathname === "/startups/" || inSection(pathname, "/leaderboard/")) {
    return fromHub("startups", "startups", {
      includeHubId: pathname === "/startups/",
      questId: "karma_startups",
      verification: "server_action",
      ctaLabel: "Rate a Startup",
      ctaHref: "/leaderboard/rate/",
    });
  }

  // /investors/*
  if (inSection(pathname, "/investors/")) {
    return fromHub("investors", "investors", {
      includeHubId: pathname === "/investors/",
      questId: "karma_investors",
      verification: "server_action",
      ctaLabel: "Rate an Investor",
      ctaHref: "/investors/rate/",
    });
  }

  // /angel-investors/*
  if (inSection(pathname, "/angel-investors/")) {
    return makeSpec("angel-investors", "leaderbeard", {
      questId: "karma_angel_investors",
      verification: "server_action",
      badge: "Angel Investors Quest",
      questTitle: "Leaderbeard's Angel Investors Quest",
      promptLine: "Discover individual Colorado angel investors and share verified karma ratings.",
      questTask:
        "Browse publicly self-disclosed individual Colorado angel investors, filter by stage and region, or rate World Impact Karma.",
      questWhy:
        "Transparent feedback helps founders spot early-check builders who show up for Colorado teams.",
      reward: "Angel Rater Badge",
      ctaLabel: "Rate an Angel",
      ctaHref: "/angel-investors/rate/",
    });
  }

  // /sponsors/ (Decision 17: zero "investor" word)
  if (pathname === "/sponsors/") {
    return fromHub("sponsors", "sponsors", {
      includeHubId: true,
      questId: "karma_sponsors",
      verification: "server_action",
      ctaLabel: "Rate a Sponsor",
      ctaHref: "/sponsor-leaderboard/rate/",
    });
  }

  // /sponsor-leaderboard/* (Decision 17: zero "investor" word)
  if (inSection(pathname, "/sponsor-leaderboard/")) {
    return makeSpec("sponsor-leaderboard", "leaderbeard", {
      questId: "karma_sponsors",
      verification: "server_action",
      badge: "Sponsors Quest",
      questTitle: "Leaderbeard's Sponsors Quest",
      promptLine: "Review community sponsor methodology and rate verified Colorado sponsors.",
      questTask:
        "Check the 7-criterion rubric and verified past-year sponsorship methodology, then submit ratings for Colorado community sponsors.",
      questWhy:
        "Clear, public methodology keeps sponsor recognition fair and transparent for everyone building in Colorado.",
      reward: "Sponsor Rater Badge",
      ctaLabel: "Rate a Sponsor",
      ctaHref: "/sponsor-leaderboard/rate/",
    });
  }

  // /mentors/*
  if (inSection(pathname, "/mentors/")) {
    return fromHub("mentors", "mentors", {
      includeHubId: pathname === "/mentors/",
      questId: "karma_mentors",
      verification: "server_action",
      ctaLabel: "Rate a Mentor",
      ctaHref: "/mentors/rate/",
    });
  }

  // /economic-development/*
  if (inSection(pathname, "/economic-development/")) {
    return makeSpec("economic-development", "leaderbeard", {
      questId: "karma_economic_development",
      verification: "server_action",
      badge: "Economic Dev Quest",
      questTitle: "Leaderbeard's Economic Dev & SBDC Quest",
      promptLine: "Explore Colorado SBDC centers and economic development organizations.",
      questTask:
        "Browse statewide Small Business Development Centers and economic development organizations, then rate World Impact Karma or submit past-year impact.",
      questWhy:
        "Surface the centers, grants, and local advisors helping Colorado founders launch and grow across every region.",
      reward: "Ecosystem Rater Badge",
      ctaLabel: "Rate an Org",
      ctaHref: "/economic-development/rate/",
    });
  }

  // /contributors/* (informational PR quest: karma_contributors tracks ratings, not PRs)
  if (inSection(pathname, "/contributors/")) {
    return fromHub("contributors", "contributors", {
      includeHubId: pathname === "/contributors/",
    });
  }

  // /contribute/* (informational PR quest: karma_contributors tracks ratings, not PRs)
  if (inSection(pathname, "/contribute/")) {
    return makeSpec("contribute", "leaderbeard", {
      badge: "Builder Quest",
      questTitle: "Leaderbeard's Open-Source Quest",
      promptLine: "Ship a pull request across public repositories and climb the standings.",
      questTask:
        "Pick an open issue or open-data improvement, open a pull request, and get counted in the Colorado Startups Contributor Leaderboard.",
      questWhy:
        "Clean code and accurate open data make Colorado's startup directory stronger for every founder in the state.",
      reward: "+25 Sparks Karma",
      ctaLabel: "View Contributors",
      ctaHref: "/contributors/",
    });
  }

  // /regions/ and /regions/*
  if (inSection(pathname, "/regions/")) {
    const regionMatch = /^\/regions\/([a-z-]+)\/$/.exec(pathname);
    const regionId = regionMatch && REGION_ID_SET.has(regionMatch[1]!) ? regionMatch[1]! : null;
    if (regionId) {
      return fromHub("regions", "regions", {
        includeHubId: false,
        questId: "explore_regions",
        verification: "server_action",
        ctaLabel: "Open Regional Site",
        ctaHref: `/api/quests/go/explore_regions?target=${regionId}&kind=hub`,
        ctaExternal: true,
      });
    }
    return fromHub("regions", "regions", {
      includeHubId: pathname === "/regions/",
      questId: "explore_regions",
      verification: "server_action",
      ctaLabel: "Explore a Region",
      ctaHref: "/api/quests/go/explore_regions?target=photon-mountain",
    });
  }

  // /map/
  if (inSection(pathname, "/map/")) {
    return makeSpec("map", "gameia", {
      questId: "explore_map",
      verification: "server_action",
      badge: "Map Quest",
      questTitle: "Gameia's 3D Colorado Map Quest",
      promptLine: "Spin the interactive statewide map to spot hubs across all seven regions.",
      questTask:
        "Explore the 3D terrain map of Colorado and open a regional site to view local startups, resources, and events.",
      questWhy:
        "Seeing real hubs across the state helps you connect with builders and programs close to your city.",
      reward: "3D Cartographer Badge",
      ctaLabel: "Explore a Region",
      ctaHref: "/api/quests/go/explore_map?target=photon-mountain",
    });
  }

  // /ecosystem-canvas/*
  if (inSection(pathname, "/ecosystem-canvas/")) {
    return fromHub("ecosystem-canvas", "ecosystem-canvas", {
      includeHubId: pathname === "/ecosystem-canvas/",
      questId: "explore_resources",
      verification: "server_action",
      ctaLabel: "Ask Knowstor",
      ctaHref: "/ask/",
    });
  }

  // /guides/*
  if (inSection(pathname, "/guides/")) {
    return makeSpec("guides", "resourzeus", {
      questId: "explore_resources",
      verification: "server_action",
      badge: "Guides Quest",
      questTitle: "Knowstor's Founder Guides Quest",
      promptLine: "Read practical Colorado guides built straight from live startup resources.",
      questTask:
        "Pick a topic or city guide below to find verified programs, spaces, and practical next steps for your stage.",
      questWhy:
        "Every guide pulls directly from curated Colorado Startups listings so you skip stale links and guesswork.",
      reward: "Resource Finder Badge",
      ctaLabel: "Browse Resources",
      ctaHref: "/api/quests/go/explore_resources?target=guides",
    });
  }

  // /perks/ and /perks/*
  if (inSection(pathname, "/perks/")) {
    return fromHub("perks", "perks", {
      includeHubId: pathname === "/perks/",
      questId: "explore_perks",
      verification: "server_action",
      ctaLabel: "Browse Perks",
      ctaHref: pathname === "/perks/" ? "#perks-catalog" : "/perks/",
    });
  }

  // /startup-credits/ and /startup-credits/*
  if (inSection(pathname, "/startup-credits/")) {
    return fromHub("startup-credits", "startup-credits", {
      includeHubId: pathname === "/startup-credits/",
      questId: "explore_credit_programs",
      verification: "server_action",
      ctaLabel: "Browse Credit Programs",
      ctaHref: pathname === "/startup-credits/" ? "#credits-catalog" : "/startup-credits/",
    });
  }

  // /event-calendar/*
  if (inSection(pathname, "/event-calendar/")) {
    return fromHub("event-calendar", "event-calendar", {
      includeHubId: pathname === "/event-calendar/",
      questId: "explore_events",
      verification: "server_action",
      ctaLabel: "Subscribe to Calendar",
      ctaHref: "/api/quests/go/explore_events?target=google-calendar",
      ctaExternal: true,
    });
  }

  // /founders/*
  if (inSection(pathname, "/founders/")) {
    return fromHub("founders", "founders", {
      includeHubId: false,
      questId: "founders_guild_apply",
      verification: "server_action",
      ctaHref: pathname === "/founders/" ? "#waitlist" : "/founders/",
      ctaLabel: pathname === "/founders/" ? "Apply to join the Guild" : "Visit Founders Guild",
    });
  }

  // /community/* and /join/*
  if (inSection(pathname, "/community/") || inSection(pathname, "/join/")) {
    return makeSpec("community", "guildalf", {
      questId: "join_community",
      verification: "server_action",
      badge: "Community Quest",
      questTitle: "Guildalf's Community Quest",
      promptLine: "Pick your way into Colorado Startups and meet founders across the state.",
      questTask:
        "Join the Colorado Startups Slack, LinkedIn Group, or Startupers newsletter to plug into weekly community threads.",
      questWhy:
        "Founders move faster alongside peers who share warm intros, lessons learned, and local event invites.",
      reward: "Community Trailblazer",
      ctaLabel: "Join the Slack",
      ctaHref: "/join/slack/",
    });
  }

  // /links/*, /dispatches/*, /newsletter/*, /get-featured/*
  if (
    inSection(pathname, "/links/") ||
    inSection(pathname, "/dispatches/") ||
    inSection(pathname, "/newsletter/") ||
    inSection(pathname, "/get-featured/")
  ) {
    return fromHub("linkedin-group", "linkedin-group", {
      includeHubId: false,
      questId: "join_linkedin_group",
      verification: "server_action",
      ctaHref: "/api/quests/go/join_linkedin_group",
      ctaExternal: true,
    });
  }

  // /account/*
  if (inSection(pathname, "/account/")) {
    return makeSpec("account", "leaderbeard", {
      questId: "claim_profile",
      verification: "server_action",
      badge: "Account Quests",
      questTitle: "Leaderbeard's Quest Log & Profile Quest",
      promptLine: "Track your badges, verify your profile, and manage your connected AI apps.",
      questTask:
        "Open the Quests tab to review your Main Storyline progress, earn Steward Certification, and claim your directory profile.",
      questWhy:
        "Your community account syncs badges across devices and keeps your profile and AI app permissions in one place.",
      reward: "Verified Profile & Badges",
      ctaLabel: "Open Quests Tab",
      ctaHref: "#quests",
    });
  }

  // /login/* and /oauth/*
  if (inSection(pathname, "/login/") || inSection(pathname, "/oauth/")) {
    return makeSpec("member-access", "guildalf", {
      questId: "join_community",
      verification: "server_action",
      badge: "Member Access Quest",
      questTitle: "Guildalf's Community Account Quest",
      promptLine: "Sign in securely to unlock your quests, badges, and opt-in member directory.",
      questTask:
        "Log in or create your free Colorado Startups account with a passkey, email link, or password to sync your progress.",
      questWhy:
        "A verified account unlocks Steward Certification, profile claiming, and synced quest badges across Colorado.",
      reward: "Verified Community Account",
      ctaLabel: "Go to Account",
      ctaHref: "/account/",
    });
  }

  // /directory/*, /get-involved/*, /team/*
  if (
    inSection(pathname, "/directory/") ||
    inSection(pathname, "/get-involved/") ||
    inSection(pathname, "/team/")
  ) {
    return makeSpec("stewards", "guildalf", {
      questId: "claim_profile",
      verification: "server_action",
      badge: "Community Stewards Quest",
      questTitle: "Community Builder Quest",
      promptLine: "Connect with Colorado stewards, claim your profile, or step into a local role.",
      questTask:
        "Meet the people organizing Colorado's seven regions, browse open community seats, or claim your verified Startuper profile.",
      questWhy:
        "Local organizers and active peers turn directories into a real community across every region of Colorado.",
      reward: "Claimed Profile & Role",
      ctaLabel: "Get Involved",
      ctaHref: "/get-involved/",
    });
  }

  // /data/*, /ask/*, /search/*
  if (
    inSection(pathname, "/data/") ||
    inSection(pathname, "/ask/") ||
    inSection(pathname, "/search/")
  ) {
    return makeSpec("open-data", "resourzeus", {
      questId: "connect_mcp",
      verification: "server_action",
      badge: "Open Data Quest",
      questTitle: "Knowstor's Open Data & MCP Quest",
      promptLine: "Query live Colorado startup data right here or inside your favorite AI app.",
      questTask:
        "Explore CC0 open-data feeds, run a search, or connect the keyless Colorado Startups MCP endpoint to your AI tool.",
      questWhy:
        "Open, machine-readable data keeps Colorado's community resources searchable for founders and tools alike.",
      reward: "Keyless Colorado MCP",
      ctaLabel: "Connect Your AI",
      ctaHref: "/connect/",
    });
  }

  // /colympus/*, /agents/*, /download/* (informational desktop app quest: keep connect_mcp separate)
  if (
    inSection(pathname, "/colympus/") ||
    inSection(pathname, "/agents/") ||
    inSection(pathname, "/download/")
  ) {
    return makeSpec("colympus", "gameia", {
      badge: "Colympus Quest",
      questTitle: "Gameia's Colympus Hero Agents Quest",
      promptLine: "Meet all 10 open-source Hero Agents and bring live Colorado tools to your desktop.",
      questTask:
        "Explore the Colympus coworking space, review each Hero Agent's capabilities, and download the free desktop app.",
      questWhy:
        "Colympus pairs local-first privacy with open-source Hero Agents that wait for your approval before acting.",
      reward: "Free Colympus App",
      ctaLabel: "Open App Guide",
      ctaHref: "/colympus/app/",
    });
  }

  // /privacy/*, /terms/*, /code-of-conduct/*, /credits/*
  if (
    inSection(pathname, "/privacy/") ||
    inSection(pathname, "/terms/") ||
    inSection(pathname, "/code-of-conduct/") ||
    inSection(pathname, "/credits/")
  ) {
    return makeSpec("governance", "legallas", {
      badge: "Governance & Trust",
      questTitle: "Legallas's Trust & Transparency Guide",
      promptLine: "Review clear community standards, privacy controls, and open-source credits.",
      questTask:
        "Read how Colorado Startups protects member data, moderates community channels, and credits open-source contributors.",
      questWhy:
        "Plain-language policies help you use every tool and directory with clear consent and control over your data.",
      reward: "Clear Community Standards",
      ctaLabel: "Manage Privacy",
      ctaHref: "/account/#privacy",
    });
  }

  // /support/*, /contact/*
  if (inSection(pathname, "/support/") || inSection(pathname, "/contact/")) {
    return makeSpec("support", "assistwen", {
      badge: "Support Quest",
      questTitle: "Assistwen's Support & Routing Desk",
      promptLine: "Find fast answers, report an issue, or reach the right Colorado Startups steward.",
      questTask:
        "Search Colorado Startups first or use the routing links below to send your question to the right team or repository.",
      questWhy:
        "Clear routing gets your question answered faster without burying founders in dead-end forms.",
      reward: "Fast Answers & Routing",
      ctaLabel: "Ask Colorado Startups",
      ctaHref: "/ask/",
    });
  }

  // Default fallback (/404, /styleguide/, and any future route)
  return makeSpec("default", "gameia", {
    questId: "join_community",
    verification: "server_action",
    badge: "Starter Quest",
    questTitle: "Gameia's Colorado Startups Quest",
    promptLine: "Explore Colorado's seven regions, open data, and community quests.",
    questTask:
      "Visit your Quest Log to pick up Main Storyline quests, connect your AI app, and explore Colorado's seven startup regions.",
    questWhy:
      "Every page on Colorado Startups pairs practical open data with optional quests that track your progress across the state.",
    reward: "Community Trailblazer",
    ctaLabel: "Open Quest Log",
    ctaHref: "/account/#quests",
  });
}
