// Canonical metadata for the 5 MCP servers featured in the /connect/ Keeper Armory.
// Each entry keeps its exact Hero Agent disclosure wording and a safe /art/avatars/
// portrait path rendered as a CSS medallion. The root server keeps the 5 default asks.

export const KEEPER_IDS = [
  "coloradostartups",
  "leaderbeard",
  "resourzeus",
  "perkules",
  "calendriel",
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
    id: "leaderbeard",
    name: "Leaderbeard",
    role: "All 7 Leaderboards (incl. Investment Firms & Angel Investors)",
    path: "/mcp/leaderbeard",
    repo: "https://github.com/Colorado-Startups/leaderbeard",
    board: "https://github.com/orgs/Colorado-Startups/projects/38",
    avatar: "/art/avatars/leaderbeard-256.webp",
    disclosure: "Leaderbeard is a Hero Agent run by Colorado Startups.",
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
  {
    id: "resourzeus",
    name: "Resourzeus",
    role: "Startup Resources Keeper",
    path: "/mcp/resourzeus",
    repo: "https://github.com/Colorado-Startups/resourzeus",
    board: "https://github.com/orgs/Colorado-Startups/projects/21",
    avatar: "/art/avatars/resourzeus-256.webp",
    disclosure: "Resourzeus is a Hero Agent run by Colorado Startups.",
    summary: "Search the open CC0 1.0 catalog of Colorado accelerators, coworking, programs, and founder support.",
    asks: [
      "I have an idea and no customers yet. What should I do first?",
      "Find Colorado resources for hardware founders.",
      "Show coworking spaces and hubs in Photon Mountain.",
      "What non-dilutive programs support Colorado startups at the launch stage?",
      "List founder resources in Western Slope regions like Zeolite Plateau and Therma Mesa.",
    ],
  },
  {
    id: "perkules",
    name: "Perkules",
    role: "Perks & Credits Keeper",
    path: "/mcp/perkules",
    repo: "https://github.com/Colorado-Startups/perkules",
    board: "https://github.com/orgs/Colorado-Startups/projects/16",
    avatar: "/art/avatars/perkules-256.webp",
    disclosure: "Perkules is a Hero Agent run by Colorado Startups.",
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
];

export const KEEPER_BY_ID: Readonly<Record<string, ConnectKeeper>> = Object.fromEntries(
  KEEPERS.map((k) => [k.id, k]),
);
