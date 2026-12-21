// Public facts for /colympus/, grounded in Colorado-Startups/colympus and
// public store metadata.

export const COLYMPUS_DISCLOSURE =
  "The 10 Colympus teammates are AI agents, not people. They can make mistakes, and you review and approve their work.";

export const COLYMPUS_REPO = "https://github.com/Colorado-Startups/colympus";
export const COLYMPUS_WIKI = "https://github.com/Colorado-Startups/colympus/wiki";
export const COLYMPUS_LINUX_RELEASE = "https://github.com/Colorado-Startups/colympus/releases/tag/v1.1.0";
export const COLYMPUS_LINUX_INSTALL_CMD =
  "curl -fsSL https://raw.githubusercontent.com/Colorado-Startups/colympus/v1.1.0/scripts/install-linux.sh | bash";

export interface Teammate {
  slug: string;
  name: string;
  title: string;
  role: string;
  focus: string;
  artKey?: string;
  repoUrl: string;
  appPath?: string;
}

export const TEAMMATES: readonly Teammate[] = [
  {
    slug: "assistwen",
    name: "Assistwen",
    title: "Chief of Staff",
    role: "Executive & Inbox Operations",
    focus: "Email triage, calendar defense, travel, and follow-up queues.",
    artKey: "assistwen",
    repoUrl: "https://github.com/Colorado-Startups/assistwen",
    appPath: "/assistwen-app/",
  },
  {
    slug: "calendriel",
    name: "Calendriel",
    title: "Keeper of Time",
    role: "Scheduling & Event Coordination",
    focus: "Community events, RSVPs, ICS feeds, and time-zone sync.",
    artKey: "calendriel",
    repoUrl: "https://github.com/Colorado-Startups/calendriel",
    appPath: "/calendriel-app/",
  },
  {
    slug: "gameia",
    name: "Gameia",
    title: "World Builder",
    role: "Interactive Product & Playable Demos",
    focus: "WebGL stages, playtest loops, SFX, and interactive launches.",
    artKey: "gameia",
    repoUrl: "https://github.com/Colorado-Startups/gameia",
  },
  {
    slug: "guildalf",
    name: "Guildalf",
    title: "Community Wizard",
    role: "Guilds, Chapters & Member Onboarding",
    focus: "Peer circles, mentor matching, and community health.",
    artKey: "guildalf",
    repoUrl: "https://github.com/Colorado-Startups/guildalf",
    appPath: "/guildalf-app/",
  },
  {
    slug: "leaderbeard",
    name: "Leaderbeard",
    title: "Chronicler of Reach",
    role: "Leaderboards, Metrics & Recognition",
    focus: "Ecosystem directories, verified milestones, and transparent KPIs.",
    repoUrl: "https://github.com/Colorado-Startups/leaderbeard",
    appPath: "/leaderbeard-app/",
  },
  {
    slug: "legallas",
    name: "Legallas",
    title: "Shield of Counsel",
    role: "Contract Hygiene & Compliance",
    focus: "NDA triage, privacy disclosures, OSS license audits, and risk tables. Not a lawyer or law firm.",
    artKey: "legallas",
    repoUrl: "https://github.com/Colorado-Startups/legallas",
    appPath: "/legallas-app/",
  },
  {
    slug: "linken",
    name: "Linken",
    title: "Herald of Signal",
    role: "Authentic Social & Founder Updates",
    focus: "Release notes, founder stories, and human-clicked publishing.",
    artKey: "link",
    repoUrl: "https://github.com/Colorado-Startups/linken",
    appPath: "/linken-app/",
  },
  {
    slug: "perkules",
    name: "Perkules",
    title: "Champion of Runway",
    role: "Startup Credits, Grants & Perks",
    focus: "Cloud credits, free tiers, and zero-overage tooling.",
    artKey: "perkules",
    repoUrl: "https://github.com/Colorado-Startups/perkules",
    appPath: "/perkules-app/",
  },
  {
    slug: "resourzeus",
    name: "Resourzeus",
    title: "Architect of Systems",
    role: "Playbooks, Capital & Team Docs",
    focus: "Operational playbooks, grant packets, and canonical docs.",
    artKey: "resourzeus",
    repoUrl: "https://github.com/Colorado-Startups/resourzeus",
    appPath: "/resourzeus-app/",
  },
  {
    slug: "webseidon",
    name: "Webseidon",
    title: "Sovereign of Edge",
    role: "Websites, Workers & Security Audits",
    focus: "Cloudflare Workers, CSP hardening, Boss Audits, and live checks.",
    artKey: "webseidon",
    repoUrl: "https://github.com/Colorado-Startups/webseidon",
    appPath: "/webseidon-app/",
  },
];

export const BYOK_PROVIDERS = ["Anthropic", "OpenAI", "Google Gemini", "OpenRouter"] as const;

export const CAPABILITIES = [
  {
    name: "Free Sample Mode",
    detail: "Test prompts, role handoffs, and setup flows for all 10 teammates offline with no account or payment.",
  },
  {
    name: "Hermes-first MCP setup wizard",
    detail: "Validate your HTTPS MCP endpoint and copy runnable CLI or YAML configs across 19 non-PRC AI hosts.",
  },
  {
    name: "Cross-character handoffs",
    detail: "Pass drafts between teammates with a 10-second Recall timer so nothing moves before you are ready.",
  },
  {
    name: "Wax Seal human approvals",
    detail: "Side-effecting actions open an isolated approval dialog showing the exact payload and SHA-256 digest.",
  },
] as const;

export const PLATFORMS = [
  {
    platform: "macOS (Mac App Store)",
    id: "org.coloradostartups.colympus",
    pricing: "Free ($0) download with Sample Mode. Optional Non-Consumable IAP unlocks: $99.99 per teammate or $499.99 Full Team Pack.",
  },
  {
    platform: "Windows (Microsoft Store, x64 & arm64)",
    id: "ColoradoStartups.Colympus",
    pricing: "Free ($0) download with Sample Mode. Optional Durable Add-on unlocks: $99.99 per teammate or $499.99 Full Team Pack.",
  },
  {
    platform: "Linux (Apache-2.0 Open Source)",
    id: "v1.1.0 (x64 & arm64 .AppImage and .deb)",
    pricing: "Free ($0) open-source release on GitHub with all 10 teammates unlocked.",
  },
] as const;

export const PRIVACY_CONTROLS = [
  {
    control: "Sample Mode",
    detail: "Runs completely offline on your device with zero account, login, or cloud API key required.",
  },
  {
    control: "Optional BYOK cloud providers",
    detail: "Supports Anthropic, OpenAI, Google Gemini, and OpenRouter. Prompts leave your device only after explicit consent for that provider.",
  },
  {
    control: "Local Ollama loopback",
    detail: "Connects only to your user-hosted loopback server on 127.0.0.1:11434 so prompts stay on your machine.",
  },
  {
    control: "Write-only key storage",
    detail: "Cloud API keys are saved write-only in macOS Keychain, Windows Credential Locker, or your Linux keyring.",
  },
  {
    control: "OS app-store billing",
    detail: "Purchases and Restore Purchases are processed by the Apple App Store or Microsoft Store.",
  },
  {
    control: "Zero telemetry",
    detail: "No third-party analytics SDKs, no advertising trackers, and no crash-reporting telemetry.",
  },
] as const;
