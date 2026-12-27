// Canonical metadata for the 10 MCP servers featured in the /connect/ Keeper Armory.
// Each keeper keeps its exact Hero Agent disclosure wording and a safe /art/avatars/
// portrait path rendered as a CSS medallion. The root server keeps the 5 default asks.

export const KEEPER_IDS = [
  "coloradostartups",
  "eventus",
  "resourcus",
  "perkus",
  "ascendus",
  "venturus",
  "sponsorus",
  "mentorus",
  "calendriel",
  "leaderbeard",
] as const;

export type ConnectKeeperId = (typeof KEEPER_IDS)[number];

export interface ConnectKeeper {
  id: ConnectKeeperId;
  name: string;
  role: string;
  path: string;
  repo: string;
  board: string;
  avatar: string;
  disclosure: string;
  summary: string;
  hasPlugin?: boolean;
  asks: readonly [string, string, string, string, string];
}

export const KEEPERS: readonly ConnectKeeper[] = [
  {
    id: "coloradostartups",
    name: "Colorado Startups",
    role: "All Colorado Startups Tools",
    path: "/mcp",
    repo: "https://github.com/Colorado-Startups/website",
    board: "https://github.com/orgs/Colorado-Startups/projects/13",
    avatar: "/art/avatars/resourzeus-256.webp",
    disclosure: "Colorado Startups MCP is a read-only Hero Agent server run by Colorado Startups.",
    summary:
      "Search Startup Resources, Leaderboard companies, founder guides, events, and all 7 regions, and get step-by-step guidance on how to contribute to Colorado Startups.",
    asks: [
      "What startup events are on in Colorado this week?",
      "I have an idea and no customers yet. What should I do first?",
      "Find Colorado resources for hardware founders.",
      "Which guide covers free startup credits?",
      "How can I contribute to Colorado Startups across GitHub, leaderboards, resources, events, and Colympus?",
    ],
  },
  {
    id: "eventus",
    name: "Eventus",
    role: "Events Keeper",
    path: "/mcp/eventus",
    repo: "https://github.com/Colorado-Startups/events",
    board: "https://github.com/orgs/Colorado-Startups/projects/20",
    avatar: "/art/avatars/calendriel-256.webp",
    disclosure: "Eventus is a Hero Agent run by Colorado Startups.",
    summary: "Browse upcoming Colorado startup events, filter by region or date window, and plan your founder week.",
    asks: [
      "What startup events are on in Colorado this week?",
      "Show upcoming startup events in Photon Mountain.",
      "Find founder meetups happening in Space Peak over the next 30 days.",
      "Are there any events in Fusion Canyon coming up soon?",
      "Which Colorado events can help me meet other founders this month?",
    ],
  },
  {
    id: "resourcus",
    name: "Resourcus",
    role: "Resources Keeper",
    path: "/mcp/resourcus",
    repo: "https://github.com/Colorado-Startups/resources",
    board: "https://github.com/orgs/Colorado-Startups/projects/21",
    avatar: "/art/avatars/resourzeus-256.webp",
    disclosure: "Resourcus is a Hero Agent run by Colorado Startups.",
    summary: "Search the open CC0 1.0 catalog of Colorado accelerators, coworking, programs, and founder support.",
    asks: [
      "I have an idea and no customers yet. What should I do first?",
      "Find Colorado resources for hardware founders.",
      "Show coworking spaces and hubs in Photon Mountain.",
      "What non-dilutive programs support Colorado startups at the launch stage?",
      "List founder resources in Western Slope regions like Helios Mesa and Therma Caldera.",
    ],
  },
  {
    id: "perkus",
    name: "Perkus",
    role: "Perks & Credits Keeper",
    path: "/mcp/perkus",
    repo: "https://github.com/Colorado-Startups/perks",
    board: "https://github.com/orgs/Colorado-Startups/projects/16",
    avatar: "/art/avatars/perkules-256.webp",
    disclosure: "Perkus is a Hero Agent run by Colorado Startups.",
    summary: "Find free cloud credits, AI credits, dev tools, and startup perks listed on Colorado Startups.",
    asks: [
      "Which startup perks offer free cloud credits right now?",
      "Find AI compute or API credit programs for early-stage founders.",
      "Show software perks that help with hosting and databases.",
      "What perks apply to pre-seed teams with no outside funding yet?",
      "Compare two cloud credit perks and link to their official pages.",
    ],
  },
  {
    id: "ascendus",
    name: "Ascendus",
    role: "Single-board compatibility alias (covered by Leaderbeard)",
    path: "/mcp/ascendus",
    repo: "https://github.com/Colorado-Startups/startup-leaderboard",
    board: "https://github.com/orgs/Colorado-Startups/projects/22",
    avatar: "/art/avatars/leaderbeard-256.webp",
    disclosure: "Ascendus is a Hero Agent run by Colorado Startups. This single-board endpoint is covered by Leaderbeard (/mcp/leaderbeard).",
    summary: "Single-board compatibility alias for Startup Leaderboard honorees. Prefer Leaderbeard (/mcp/leaderbeard) to query all 7 leaderboards from one connection.",
    asks: [
      "Show me a Leaderboard company in my sector, with its sources.",
      "Which Startup Leaderboard honorees are based in Photon Mountain?",
      "Find aerospace or deep tech companies on the Colorado Leaderboard.",
      "Compare two Startup Leaderboard companies by city and founding year.",
      "How does a Colorado startup qualify to appear on the Leaderboard?",
    ],
  },
  {
    id: "venturus",
    name: "Venturus",
    role: "Single-board compatibility alias (covered by Leaderbeard)",
    path: "/mcp/venturus",
    repo: "https://github.com/Colorado-Startups/investor-leaderboard",
    board: "https://github.com/orgs/Colorado-Startups/projects/23",
    avatar: "/art/avatars/leaderbeard-256.webp",
    disclosure: "Venturus is a Hero Agent run by Colorado Startups. This single-board endpoint is covered by Leaderbeard (/mcp/leaderbeard).",
    summary: "Single-board compatibility alias for Investment Firms. Prefer Leaderbeard (/mcp/leaderbeard) to query Investment Firms, Angel Investors, and all other leaderboards from one connection.",
    asks: [
      "Which Colorado investment firms back pre-seed or seed startups?",
      "Find investment firms based in Photon Mountain or Space Peak.",
      "Show investment firms that focus on climate, hardware, or aerospace.",
      "Explain the Founder Rating Tier Rubric used on the Investment Firms leaderboard.",
      "List investment firms with links to their Colorado Startups profiles.",
    ],
  },
  {
    id: "sponsorus",
    name: "Sponsorus",
    role: "Single-board compatibility alias (covered by Leaderbeard)",
    path: "/mcp/sponsorus",
    repo: "https://github.com/Colorado-Startups/sponsor-leaderboard",
    board: "https://github.com/orgs/Colorado-Startups/projects/40",
    avatar: "/art/avatars/linken-256.webp",
    disclosure: "Sponsorus is a Hero Agent run by Colorado Startups. This single-board endpoint is covered by Leaderbeard (/mcp/leaderbeard).",
    summary: "Single-board compatibility alias for the Sponsor Leaderboard. Prefer Leaderbeard (/mcp/leaderbeard) to query all 7 leaderboards from one connection.",
    asks: [
      "Which organizations sponsor Colorado Startups events and programs?",
      "Find community sponsors active in Photon Mountain.",
      "Show sponsors that support founders with space, hosting, or legal help.",
      "How are sponsors ranked on the Sponsor Leaderboard?",
      "List sponsors with links to their public profiles and sources.",
    ],
  },
  {
    id: "mentorus",
    name: "Mentorus",
    role: "Single-board compatibility alias (covered by Leaderbeard)",
    path: "/mcp/mentorus",
    repo: "https://github.com/Colorado-Startups/mentor-leaderboard",
    board: "https://github.com/orgs/Colorado-Startups/projects/44",
    avatar: "/art/avatars/assistwen-256.webp",
    disclosure: "Mentorus is a Hero Agent run by Colorado Startups. This single-board endpoint is covered by Leaderbeard (/mcp/leaderbeard).",
    summary: "Single-board compatibility alias for the Mentor Leaderboard. Prefer Leaderbeard (/mcp/leaderbeard) to query all 7 leaderboards from one connection.",
    asks: [
      "Find Colorado startup mentors focused on go-to-market or sales.",
      "Which mentors help founders with hardware or deep tech?",
      "Show mentors active in Fusion Canyon or Genome Basin.",
      "Find mentors who work with idea-stage founders.",
      "List mentors with links to their Colorado Startups profiles.",
    ],
  },
  {
    id: "calendriel",
    name: "Calendriel",
    role: "Open Calendar Keeper",
    path: "/mcp/calendriel",
    repo: "https://github.com/Colorado-Startups/calendriel",
    board: "https://github.com/orgs/Colorado-Startups/projects/36",
    avatar: "/art/avatars/calendriel-256.webp",
    disclosure: "Calendriel is a Hero Agent run by Colorado Startups.",
    summary: "Query the open-source Colorado startup calendar feed by region, day, and upcoming week.",
    asks: [
      "What events are on the Colorado Startups calendar this week?",
      "Show events happening in Boulder or Denver over the next 7 days.",
      "Find upcoming founder events in Colorado Springs.",
      "List events scheduled in Fort Collins or Grand Junction this month.",
      "Give me a day-by-day summary of upcoming startup events.",
    ],
  },
  {
    id: "leaderbeard",
    name: "Leaderbeard",
    role: "All 7 Leaderboards (incl. Investment Firms & Angel Investors)",
    path: "/mcp/leaderbeard",
    repo: "https://github.com/Colorado-Startups/leaderbeard",
    board: "https://github.com/orgs/Colorado-Startups/projects/38",
    avatar: "/art/avatars/leaderbeard-256.webp",
    disclosure: "Leaderbeard is a Hero Agent run by Colorado Startups.",
    hasPlugin: false,
    summary:
      "One MCP server covering all 7 Colorado Startups leaderboards: Startups, Investment Firms, Angel Investors, Sponsors, Mentors, Economic Dev & SBDC, and Contributors.",
    asks: [
      "Find individual Colorado angel investors writing personal seed checks in Boulder or Denver.",
      "Show the top open-source contributors across Colorado Startups repositories over the past year.",
      "Search Colorado startups, investment firms, and sponsors active in Photon Mountain.",
      "Compare leaderboard ecosystem counts across Colorado regions.",
      "Look up an economic development or SBDC organization in Colorado with its public profile link.",
    ],
  },
];

export const KEEPER_BY_ID: Readonly<Record<string, ConnectKeeper>> = Object.fromEntries(
  KEEPERS.map((k) => [k.id, k]),
);
