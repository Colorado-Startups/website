// Public facts for /colympus/, grounded in Colorado-Startups/colympus and
// public store metadata.

export const COLYMPUS_DISCLOSURE =
  "The 10 Colympus teammates are AI agents, not people. They can make mistakes, and you review and approve their work.";

export const COLYMPUS_REPO = "https://github.com/Colorado-Startups/colympus";
export const COLYMPUS_WIKI = "https://github.com/Colorado-Startups/colympus/wiki";
export const COLYMPUS_LINUX_RELEASE = "https://github.com/Colorado-Startups/colympus/releases/tag/v1.1.0";
export const COLYMPUS_LINUX_INSTALL_CMD =
  "curl -fsSL https://raw.githubusercontent.com/Colorado-Startups/colympus/v1.1.0/scripts/install-linux.sh | bash";

export type CheckoutMode = "closed" | "live";

export interface Checkout {
  mode: CheckoutMode;
}

export const CHECKOUT: Checkout = { mode: "closed" };

export const PRICING = {
  download: "$0",
  teammateIap: "$99.99",
  fullTeamPack: "$499.99",
} as const;

export type StoreOs = "mac" | "windows";

export interface Store {
  os: StoreOs;
  computer: string;
  store: string;
  appId: string;
  how: string;
  action: string;
  url: string;
}

export const STORES: readonly Store[] = [
  {
    os: "mac",
    computer: "Mac",
    store: "Mac App Store",
    appId: "org.coloradostartups.colympus",
    how: `${PRICING.download} download of the Colympus app to join the Colorado Startups Founders Guild and build with other founders in the state. Paid unlocks inside Colympus: ${PRICING.teammateIap} per teammate or ${PRICING.fullTeamPack} Full Team Pack.`,
    action: "Download on the Mac App Store",
    url: "",
  },
  {
    os: "windows",
    computer: "Windows",
    store: "Microsoft Store",
    appId: "ColoradoStartups.Colympus",
    how: `${PRICING.download} download of the Colympus app to join the Colorado Startups Founders Guild and build with other founders in the state. Paid Durable Add-on unlocks inside Colympus: ${PRICING.teammateIap} per teammate or ${PRICING.fullTeamPack} Full Team Pack.`,
    action: "Get it from the Microsoft Store",
    url: "",
  },
];

const STORE_LINK: Record<StoreOs, RegExp> = {
  mac: /^https:\/\/apps\.apple\.com\/([a-z]{2}\/)?app\/([a-z0-9-]+\/)?id\d+(\?mt=12)?$/,
  windows: /^https:\/\/apps\.microsoft\.com\/detail\/[0-9A-Za-z]{12}$/,
};

export const isPlaceholder = (s: Store) => s.url === "";

export function storeProblem(s: Store): string | null {
  if (isPlaceholder(s)) return null;
  return STORE_LINK[s.os].test(s.url)
    ? null
    : `the ${s.store} link is not a ${s.store} listing (strip any query string): ${s.url}`;
}

export interface BuyOption {
  os: StoreOs;
  computer: string;
  storeName: string;
  appId: string;
  how: string;
  store: { href: string; label: string } | null;
  comingSoon: string | null;
}

export interface BuyState {
  mode: CheckoutMode;
  kicker: string;
  pending: string | null;
  note: string;
  options: BuyOption[];
}

export function buyState(c: Checkout = CHECKOUT, stores: readonly Store[] = STORES): BuyState {
  const problem =
    stores.map(storeProblem).find((p) => p !== null) ??
    (c.mode === "live" && stores.every(isPlaceholder)
      ? `a live checkout needs at least one store link; still a placeholder: ${stores
          .filter(isPlaceholder)
          .map((s) => s.store)
          .join(", ")}`
      : null);
  if (problem) throw new Error(`/colympus/: ${problem} (lib/colympus/colympus.ts)`);

  const live = c.mode === "live";
  const liveStores = stores.filter((s) => !isPlaceholder(s));
  const soonStores = stores.filter(isPlaceholder);
  const partialLive = live && soonStores.length > 0;
  const note = partialLive
    ? `${liveStores.map((s) => `${s.store} is live for ${s.computer}`).join(" and ")}. ${soonStores.map((s) => s.store).join(" and ")} ${soonStores.length === 1 ? "is" : "are"} in review; free open-source Linux v1.1.0 is available today.`
    : "Download the Colympus app free ($0) and join the Colorado Startups Founders Guild to build with other founders in the state. Unlock individual AI teammates or the Full Team Pack inside Colympus.";

  const options = stores.map(
    (s): BuyOption => ({
      os: s.os,
      computer: s.computer,
      storeName: s.store,
      appId: s.appId,
      how: s.how,
      store: live && !isPlaceholder(s) ? { href: s.url, label: s.action } : null,
      comingSoon: live && isPlaceholder(s) ? "In store review" : null,
    }),
  );

  if (c.mode === "closed") {
    return {
      mode: c.mode,
      kicker: "Free $0 desktop coworking space",
      pending: "In store review",
      note: "Mac App Store and Microsoft Store listings are in review. Free open-source Linux v1.1.0 with all 10 teammates unlocked is ready to install today.",
      options,
    };
  }
  return {
    mode: c.mode,
    kicker: "Free $0 desktop coworking space",
    pending: null,
    note,
    options,
  };
}

export const STORE_NOTES = [
  "Apple handles Mac App Store billing and refunds; Microsoft handles Microsoft Store billing and refunds. Restore Purchases works inside the app on both stores.",
] as const;

export const IAP_TIERS = [
  {
    tier: "Free Colympus App",
    price: PRICING.download,
    platforms: "macOS, Windows, Linux",
    detail: "Download the Colympus app and join the Colorado Startups Founders Guild to build with other founders in the state. Earn karma, level up, or join the separate guild for founders anywhere.",
  },
  {
    tier: "Single Teammate Unlock",
    price: PRICING.teammateIap,
    platforms: "Mac App Store & Microsoft Store",
    detail: "One-time Non-Consumable IAP or Durable Add-on unlocking one AI character to run inside Colympus.",
  },
  {
    tier: "Full Team Pack",
    price: PRICING.fullTeamPack,
    platforms: "Mac App Store & Microsoft Store",
    detail: "One-time bundle unlocking all 10 AI teammates inside Colympus.",
  },
  {
    tier: "Open-Source Repos & Linux (v1.1.0)",
    price: PRICING.download,
    platforms: "GitHub (Apache-2.0) & Linux x64/arm64",
    detail: "Every character repo is open source on GitHub, plus the Apache-2.0 Linux release (.AppImage and .deb).",
  },
] as const;

export interface Teammate {
  slug: string;
  name: string;
  title: string;
  role: string;
  focus: string;
  artKey: string;
  appPage: string | null;
  repoUrl: string;
  unlockPrice: string;
}

export interface TeammatePortrait {
  src: string;
  srcset: string;
  alt: string;
}

export function teammatePortrait(t: Teammate): TeammatePortrait {
  return {
    src: `/art/avatars/${t.slug}.png`,
    srcset: `/art/avatars/${t.slug}-128.webp 128w, /art/avatars/${t.slug}-256.webp 256w, /art/avatars/${t.slug}.png 512w`,
    alt: `${t.name}, an AI agent in Colympus (${t.title}).`,
  };
}

export const TEAMMATES: readonly Teammate[] = [
  {
    slug: "assistwen",
    name: "Assistwen",
    title: "Chief of Staff",
    role: "Executive & Inbox Operations",
    focus: "Email triage, calendar defense, travel, and follow-up queues.",
    artKey: "assistwen",
    appPage: "/assistwen-app/",
    repoUrl: "https://github.com/Colorado-Startups/assistwen",
    unlockPrice: PRICING.teammateIap,
  },
  {
    slug: "calendriel",
    name: "Calendriel",
    title: "Keeper of Time",
    role: "Scheduling & Event Coordination",
    focus: "Community events, RSVPs, ICS feeds, and time-zone sync.",
    artKey: "calendriel",
    appPage: "/calendriel-app/",
    repoUrl: "https://github.com/Colorado-Startups/calendriel",
    unlockPrice: PRICING.teammateIap,
  },
  {
    slug: "gameia",
    name: "Gameia",
    title: "World Builder",
    role: "Interactive Product & Playable Demos",
    focus: "WebGL stages, playtest loops, SFX, and interactive launches.",
    artKey: "gameia",
    appPage: null,
    repoUrl: "https://github.com/Colorado-Startups/gameia",
    unlockPrice: PRICING.teammateIap,
  },
  {
    slug: "guildalf",
    name: "Guildalf",
    title: "Community Wizard",
    role: "Guilds, Chapters & Member Onboarding",
    focus: "Peer circles, mentor matching, and community health.",
    artKey: "guildalf",
    appPage: "/guildalf-app/",
    repoUrl: "https://github.com/Colorado-Startups/guildalf",
    unlockPrice: PRICING.teammateIap,
  },
  {
    slug: "leaderbeard",
    name: "Leaderbeard",
    title: "Chronicler of Reach",
    role: "Leaderboards, Metrics & Recognition",
    focus: "Ecosystem directories, verified milestones, and transparent KPIs.",
    artKey: "leaderbeard",
    appPage: "/leaderbeard-app/",
    repoUrl: "https://github.com/Colorado-Startups/leaderbeard",
    unlockPrice: PRICING.teammateIap,
  },
  {
    slug: "legallas",
    name: "Legallas",
    title: "Shield of Counsel",
    role: "Contract Hygiene & Compliance",
    focus: "NDA triage, privacy disclosures, OSS license audits, and risk tables. Not a lawyer or law firm.",
    artKey: "legallas",
    appPage: "/legallas-app/",
    repoUrl: "https://github.com/Colorado-Startups/legallas",
    unlockPrice: PRICING.teammateIap,
  },
  {
    slug: "linken",
    name: "Linken",
    title: "Herald of Signal",
    role: "Authentic Social & Founder Updates",
    focus: "Release notes, founder stories, and human-clicked publishing.",
    artKey: "link",
    appPage: "/linken-app/",
    repoUrl: "https://github.com/Colorado-Startups/linken",
    unlockPrice: PRICING.teammateIap,
  },
  {
    slug: "perkules",
    name: "Perkules",
    title: "Champion of Runway",
    role: "Startup Credits, Grants & Perks",
    focus: "Cloud credits, free tiers, and zero-overage tooling.",
    artKey: "perkules",
    appPage: "/perkules-app/",
    repoUrl: "https://github.com/Colorado-Startups/perkules",
    unlockPrice: PRICING.teammateIap,
  },
  {
    slug: "resourzeus",
    name: "Resourzeus",
    title: "Architect of Systems",
    role: "Playbooks, Capital & Team Docs",
    focus: "Operational playbooks, grant packets, and canonical docs.",
    artKey: "resourzeus",
    appPage: "/resourzeus-app/",
    repoUrl: "https://github.com/Colorado-Startups/resourzeus",
    unlockPrice: PRICING.teammateIap,
  },
  {
    slug: "webseidon",
    name: "Webseidon",
    title: "Sovereign of Edge",
    role: "Websites, Workers & Security Audits",
    focus: "Cloudflare Workers, CSP hardening, Boss Audits, and live checks.",
    artKey: "webseidon",
    appPage: "/webseidon-app/",
    repoUrl: "https://github.com/Colorado-Startups/webseidon",
    unlockPrice: PRICING.teammateIap,
  },
];

export const BYOK_PROVIDERS = ["Anthropic", "OpenAI", "Google Gemini", "OpenRouter"] as const;

export const CAPABILITIES = [
  {
    name: "Colorado Startups Founders Guild",
    detail: "Free ($0) in the Colympus app: join the Colorado Startups Founders Guild to build with other founders in the state, earn karma, and level up. A separate guild is included for founders anywhere.",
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
    pricing: `Free (${PRICING.download}) Colympus app with the Colorado Startups Founders Guild to build with other founders in the state. Optional Non-Consumable IAP unlocks: ${PRICING.teammateIap} per teammate or ${PRICING.fullTeamPack} Full Team Pack.`,
  },
  {
    platform: "Windows (Microsoft Store, x64 & arm64)",
    id: "ColoradoStartups.Colympus",
    pricing: `Free (${PRICING.download}) Colympus app with the Colorado Startups Founders Guild to build with other founders in the state. Optional Durable Add-on unlocks: ${PRICING.teammateIap} per teammate or ${PRICING.fullTeamPack} Full Team Pack.`,
  },
  {
    platform: "Linux (Apache-2.0 Open Source)",
    id: "v1.1.0 (x64 & arm64 .AppImage and .deb)",
    pricing: `Free (${PRICING.download}) open-source release on GitHub with all 10 teammates unlocked.`,
  },
] as const;

export const PRIVACY_CONTROLS = [
  {
    control: "Founders Guild & local-first defaults",
    detail: "Download the Colympus app free ($0) and join the Colorado Startups Founders Guild to build with other founders in the state. No cloud AI key is required until you unlock a teammate and opt in.",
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
