// Pure view-model for /agents/ combining:
//   - PROJECT_AGENTS (lib/agents/agents.ts): canonical brand.json disclosures,
//     GitHub repo URLs, README summaries, app links, and install commands.
//   - COLYMPUS_TEAM_ROSTER (lib/colympus/team-bios.ts): startup-usefulness order,
//     3D model URLs, props, avatars, tracks, titles, catchphrases, and dialogs.
//   - KEEPERS (components/connect/keepers-data.ts): root and 4 Hero Agent topic
//     MCP servers.
import { KEEPERS as MCP_KEEPERS, type ConnectKeeper, type ConnectKeeperId } from "../../components/connect/keepers-data";
import type { NpcPropId } from "../../components/colympus/npc-props";
import type { TeammateTrack } from "../colympus/colympus";
import { COLYMPUS_TEAM_ROSTER, TEAMMATE_TRACKS } from "../colympus/team-bios";
import { type InstallApp, type InstallPath, PROJECT_AGENTS, type ProjectAgent, SITE_AGENTS } from "./agents";

export { TEAMMATE_TRACKS };

export type AgentGoalId = "ship-audit" | "runway" | "audience" | "ops-legal" | "community";

export interface AgentGoal {
  id: AgentGoalId;
  label: string;
  summary: string;
  slugs: readonly [string, string];
}

export const AGENT_GOALS: readonly AgentGoal[] = [
  {
    id: "ship-audit",
    label: "Ship & Harden",
    summary: "Fast Astro sites, Workers, and playable 3D demos",
    slugs: ["webseidon", "gameia"],
  },
  {
    id: "runway",
    label: "Stretch Runway",
    summary: "Verified cloud credits, grants, and playbooks",
    slugs: ["perkules", "knowstor"],
  },
  {
    id: "audience",
    label: "Grow Audience",
    summary: "Founder LinkedIn signal and community event calendars",
    slugs: ["linken", "calendriel"],
  },
  {
    id: "ops-legal",
    label: "Ops & Paperwork",
    summary: "Inbox triage, scheduling, and diligence rooms",
    slugs: ["assistwen", "legallas"],
  },
  {
    id: "community",
    label: "Build Community",
    summary: "Founder forums, peer circles, and honest leaderboards",
    slugs: ["guildalf", "leaderbeard"],
  },
] as const;

export interface AgentSetupTab {
  id: "colympus" | "cli";
  label: string;
  app?: InstallApp;
  hint: string;
  code?: string;
  copyLabel?: "Copy command" | "Copy prompt";
  stepsUrl?: string;
  connectHref?: string;
  installPaths?: readonly InstallPath[];
}

export interface AgentSiteLink {
  label: string;
  href: string;
}

export interface HeroAgentCard {
  id: string;
  name: string;
  title: string;
  role: string;
  what: string;
  note: string;
  onSiteSummary: string;
  onSiteDisclosure?: string;
  siteLinks: readonly AgentSiteLink[];
  track: TeammateTrack;
  trackLabel: string;
  goals: readonly AgentGoalId[];
  searchText: string;
  repoUrl: string;
  appPage?: { href: string; label: string };
  disclosure: string;
  cardAlt: string;
  prop: NpcPropId;
  modelUrl: string;
  posterSrc: string;
  dialogAvatarSrc: string;
  dialogAvatarAlt: string;
  catchphrase: string;
  intro: string;
  askMeAbout: readonly [string, string, string];
  mcpServerId?: ConnectKeeperId;
  setupTabs: readonly [AgentSetupTab, AgentSetupTab];
}

export const AGENT_SITE_ROLES: Readonly<Record<string, { summary: string; links: readonly AgentSiteLink[] }>> = {
  webseidon: {
    summary: "Powers edge architecture, OAuth 2.1 /mcp, and the 37-app AI explorer.",
    links: [{ label: "Connect your AI", href: "/connect/" }],
  },
  perkules: {
    summary: "Tracks 47 verified startup perks and cloud credit programs.",
    links: [
      { label: "Startup Perks", href: "/perks/" },
      { label: "Startup Credits", href: "/startup-credits/" },
    ],
  },
  knowstor: {
    summary: "Charts 758 Colorado resources with live AI Q&A via Ask Resourcus.",
    links: [
      { label: "Startup Resources", href: "/ecosystem-canvas/" },
      { label: "Ask Resourcus AI", href: "/ask/" },
    ],
  },
  linken: {
    summary: "Highlights community sponsors and founder signal on LinkedIn.",
    links: [{ label: "Sponsors & LinkedIn", href: "/sponsors/" }],
  },
  assistwen: {
    summary: "Guides mentor discovery and site-wide search.",
    links: [
      { label: "Mentors", href: "/mentors/" },
      { label: "Site Search", href: "/ask/" },
    ],
  },
  legallas: {
    summary: "Open-source legal data room and diligence prep (not a lawyer or law firm).",
    links: [{ label: "Legallas App", href: "/legallas-app/" }],
  },
  gameia: {
    summary: "Powers interactive 3D stages, 20 site quests (data/quests.json), and the Colympus world.",
    links: [{ label: "Colympus", href: "/colympus/" }],
  },
  guildalf: {
    summary: "Runs the community welcome desk, Founders Guild onboarding, and Slack bot.",
    links: [
      { label: "Welcome Desk", href: "/community/" },
      { label: "Founders Guild", href: "/founders/" },
    ],
  },
  calendriel: {
    summary: "Maintains regional Colorado startup events and .ics feeds.",
    links: [{ label: "Event Calendar", href: "/event-calendar/" }],
  },
  leaderbeard: {
    summary: "Tracks Startups, Investors, Angels, Sponsors, Mentors, Agencies, and Contributors.",
    links: [{ label: "All 7 Leaderboards", href: "/leaderboards/" }],
  },
};

export const AGENT_KEYWORDS: Readonly<Record<string, readonly string[]>> = {
  webseidon: ["astro", "cloudflare", "workers", "csp", "security", "audit", "website", "harbor", "edge", "deploy"],
  perkules: ["credits", "perks", "grants", "free tier", "runway", "cloud", "aws", "gcp", "azure", "ai credits"],
  knowstor: ["knowstor", "resourzeus", "guides", "knowledge", "docs", "resources", "directory", "playbooks", "atlas", "grants", "accelerators", "coworking", "cc0", "data"],
  linken: ["linkedin", "social", "posts", "founder updates", "trolls", "top voice", "signal", "plugin"],
  assistwen: ["inbox", "email", "calendar", "drive", "chief of staff", "triage", "follow-up", "travel", "ops"],
  legallas: ["legal", "nda", "contracts", "compliance", "license", "fundraising", "formation", "litigation", "data room"],
  gameia: ["game", "3d", "webgl", "demo", "interactive", "playtest", "godot", "three"],
  guildalf: ["community", "forum", "slack", "sparks", "karma", "peers", "onboarding", "chapters", "guild"],
  calendriel: ["events", "calendar", "ics", "rss", "rsvp", "meetups", "schedule", "time zone"],
  leaderbeard: [
    "leaderboards",
    "metrics",
    "investors",
    "investment firms",
    "angels",
    "angel investors",
    "sponsors",
    "mentors",
    "agencies",
    "econ dev",
    "sbdc",
    "startups",
    "contributors",
    "karma",
  ],
};

const SITE_DISCLOSURE_BY_PROJECT: Readonly<Record<string, string | undefined>> = {
  guildalf: SITE_AGENTS.find((a) => a.id === "communitas")?.disclosure,
  knowstor: SITE_AGENTS.find((a) => a.id === "resourcus")?.disclosure,
};

const LIVE_MCP_BY_AGENT: Readonly<Record<string, ConnectKeeperId>> = {
  perkules: "perkules",
  knowstor: "knowstor",
  calendriel: "calendriel",
  leaderbeard: "leaderbeard",
};

const TRACK_LABELS: Readonly<Record<TeammateTrack, string>> = {
  build: "Build",
  growth: "Growth",
  community: "Community",
};

export interface AgentCombo {
  id: string;
  title: string;
  slugs: readonly [string, string, string];
  summary: string;
  approvalNote: string;
}

export const AGENT_COMBOS: readonly AgentCombo[] = [
  {
    id: "launch-week",
    title: "Launch Week",
    slugs: ["gameia", "linken", "calendriel"],
    summary: "Shape a playable 3D demo, draft the founder announcement, and line up launch-day events on one calendar.",
    approvalNote: "You review and approve every post and invite before anything goes out.",
  },
  {
    id: "runway-diligence",
    title: "Runway & Diligence",
    slugs: ["perkules", "knowstor", "legallas"],
    summary: "Stack trap-checked cloud credits, organize grant playbooks, and prep formation or fundraising diligence folders.",
    approvalNote: "You approve every submission and review legal items with a licensed attorney.",
  },
  {
    id: "ship-community",
    title: "Ship & Community",
    slugs: ["webseidon", "leaderbeard", "guildalf"],
    summary: "Harden live Workers, track verified milestone reach, and welcome founders into peer circles.",
    approvalNote: "You approve every deploy and community message before release.",
  },
  {
    id: "daily-ops",
    title: "Daily Founder Ops",
    slugs: ["assistwen", "calendriel", "linken"],
    summary: "Triage incoming leads, protect focus blocks around pitch nights, and turn real wins into crisp drafts.",
    approvalNote: "Nothing sends, schedules, or publishes without your click.",
  },
] as const;

export const ALL_IN_ONE_MCP_URL = "https://coloradostartups.org/mcp";
export const PQ_AUTH_REPO = "https://github.com/Colorado-Startups/post-quantum-encrypted-logins";

export interface PlatformBoundaryRow {
  id: string;
  scope: string;
  live: string;
  boundary: string;
}

export const PLATFORM_BOUNDARIES: readonly PlatformBoundaryRow[] = [
  {
    id: "pq-auth",
    scope: "Post-Quantum Auth SDK",
    live: "Apache-2.0 post-quantum-encrypted-logins runs /login/, /account/#security, and /.well-known/jwks.json with ML-DSA-65 verified-member tokens, ML-KEM-768 encrypted TOTP and recovery codes, and WebAuthn L3 Passkeys.",
    boundary: "Host-only cookies and isolated tenant tables keep Founders Guild (guild.coloradostartups.org) separate from core community accounts.",
  },
  {
    id: "split-mcp",
    scope: "OAuth 2.1 /mcp* & 37 AI Apps",
    live: "All 5 /mcp* endpoints require a free Colorado Startups account via OAuth 2.1 or a 1-time pairing code from /account/#ai-apps. Built for Light Side (Open Weight Models & Open Training Data); using a Dark Side (Closed Weight Models & Closed Training Data) app? That's your choice, it connects here too.",
    boundary: "Public web pages, 14 CC0 /data/*.json files, /llms.txt, and /llms-full.txt remain open without sign-in. AI app tokens never bypass your explicit consent or approval click.",
  },
  {
    id: "site-quests",
    scope: "Declarative Quests (data/quests.json)",
    live: "21 community quests (colorado-startups.site-quests/v2) span membership, onboarding, AI MCP setup, 7 regions, 7 leaderboards, perks, resources, events, and claims.",
    boundary: "Quests stay declarative JSON with server-verified actions where needed and an optional separate Founders Guild application quest.",
  },
  {
    id: "character-boundaries",
    scope: "Hero Agent Ownership",
    live: "Each Hero Agent owns one domain: Webseidon (sites and edge), Guildalf (forums and Sparks), Leaderbeard (7 leaderboards), Knowstor (758 resources and guides), Perkules (47 perks), Calendriel (events), Legallas (legal data rooms), Assistwen (ops), Linken (LinkedIn), Gameia (3D stages and quests).",
    boundary: "No Hero Agent duplicates another's domain. Legallas is not a lawyer or law firm, and human moderators govern community rooms.",
  },
] as const;
export const ALL_IN_ONE_MCP_PROMPT =
  'Add the Colorado Startups remote MCP server (https://coloradostartups.org/mcp, Streamable HTTP, OAuth 2.1 sign-in with my free Colorado Startups account, or a Bearer token from https://coloradostartups.org/account/#ai-apps) under "coloradostartups" in my MCP configuration, preserving existing servers. Then verify the connection.';

export const ROOT_MCP_KEEPER: ConnectKeeper = MCP_KEEPERS.find((k) => k.id === "coloradostartups")!;
const PRIMARY_MCP_IDS: readonly ConnectKeeperId[] = ["leaderbeard", "knowstor", "perkules", "calendriel"];

export const PRIMARY_MCP_KEEPERS: readonly ConnectKeeper[] = PRIMARY_MCP_IDS.map((id) => {
  const found = MCP_KEEPERS.find((k) => k.id === id);
  if (!found) throw new Error(`/agents/: missing primary MCP keeper "${id}"`);
  return found;
});

function goalsForSlug(slug: string): AgentGoalId[] {
  return AGENT_GOALS.filter((g) => g.slugs.includes(slug)).map((g) => g.id);
}

function buildCliTab(agent: ProjectAgent, mcpServerId?: ConnectKeeperId): AgentSetupTab {
  const primary = agent.install[0];
  if (!primary) {
    throw new Error(`/agents/: ${agent.name} has no install path in PROJECT_README`);
  }
  const code = primary.commands.join("\n");
  const hint = mcpServerId
    ? `Connect live Colorado Startups data (${primary.app}):`
    : `Quick setup (${primary.app}):`;
  return {
    id: "cli",
    label: mcpServerId ? "Live MCP" : "CLI & Source",
    app: primary.app,
    hint,
    code,
    copyLabel: "Copy command",
    stepsUrl: primary.steps,
    ...(mcpServerId ? { connectHref: `/connect/#${mcpServerId}` } : {}),
    installPaths: agent.install,
  };
}

export function buildHeroAgentCards(
  projects: readonly ProjectAgent[] = PROJECT_AGENTS,
): HeroAgentCard[] {
  const byId = new Map(projects.map((p) => [p.id, p]));
  const cards = COLYMPUS_TEAM_ROSTER.map((member): HeroAgentCard => {
    const project = byId.get(member.slug);
    if (!project) {
      throw new Error(`/agents/: Colympus member "${member.slug}" is missing from PROJECT_AGENTS`);
    }
    byId.delete(member.slug);
    const mcpServerId = LIVE_MCP_BY_AGENT[member.slug];
    const siteRole = AGENT_SITE_ROLES[member.slug];
    if (!siteRole) {
      throw new Error(`/agents/: missing AGENT_SITE_ROLES entry for "${member.slug}"`);
    }
    const goals = goalsForSlug(member.slug);
    const keywords = AGENT_KEYWORDS[member.slug] ?? [];
    const searchText = [
      project.name,
      member.title,
      member.role,
      project.what,
      siteRole.summary,
      ...siteRole.links.map((link) => link.label),
      member.track,
      TRACK_LABELS[member.track],
      ...goals,
      ...keywords,
    ]
      .join(" ")
      .toLowerCase();

    const onSiteDisclosure = SITE_DISCLOSURE_BY_PROJECT[member.slug];

    return {
      id: project.id,
      name: project.name,
      title: member.title,
      role: member.role,
      what: project.what,
      note: project.note,
      onSiteSummary: siteRole.summary,
      ...(onSiteDisclosure ? { onSiteDisclosure } : {}),
      siteLinks: siteRole.links,
      track: member.track,
      trackLabel: TRACK_LABELS[member.track],
      goals,
      searchText,
      repoUrl: project.repoUrl,
      ...(project.appPage ? { appPage: project.appPage } : {}),
      disclosure: project.disclosure,
      cardAlt: project.cardAlt,
      prop: member.prop,
      modelUrl: member.modelUrl,
      posterSrc: member.posterSrc,
      dialogAvatarSrc: member.dialogAvatarSrc,
      dialogAvatarAlt: `${project.name}, an open-source Hero Agent (${member.title}).`,
      catchphrase: member.catchphrase,
      intro: member.intro,
      askMeAbout: member.askMeAbout,
      ...(mcpServerId ? { mcpServerId } : {}),
      setupTabs: [
        {
          id: "colympus",
          label: "Colympus App",
          hint: "Run in Colympus on Linux v1.3.0, or unlock on Mac & Windows.",
        },
        buildCliTab(project, mcpServerId),
      ],
    };
  });
  if (byId.size > 0) {
    throw new Error(`/agents/: PROJECT_AGENTS missing from COLYMPUS_TEAM_ROSTER: ${[...byId.keys()].join(", ")}`);
  }
  return cards;
}

export const HERO_AGENT_CARDS: readonly HeroAgentCard[] = buildHeroAgentCards();
