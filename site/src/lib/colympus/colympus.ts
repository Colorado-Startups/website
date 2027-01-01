import type { RegionId } from "@cs/shared";

import { brandArtUrl } from "../../components/art/art-assets";

// Public facts for /colympus/, grounded in Colorado-Startups/colympus and
// public store metadata.

export const COLYMPUS_DISCLOSURE =
  "The 10 Colympus Hero Agents are powered by AI, not people. They can make mistakes, and you review and approve their work.";

export const COLYMPUS_REPO = "https://github.com/Colorado-Startups/colympus";
export const COLYMPUS_WIKI = "https://github.com/Colorado-Startups/colympus/wiki";
export const COLYMPUS_LINUX_RELEASE = "https://github.com/Colorado-Startups/colympus/releases/tag/v1.3.0";
export const COLYMPUS_LINUX_INSTALL_CMD =
  "curl -fsSL https://raw.githubusercontent.com/Colorado-Startups/colympus/v1.3.0/scripts/install-linux.sh | bash";
export const PQ_AUTH_REPO = "https://github.com/Colorado-Startups/post-quantum-encrypted-logins";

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
    how: `${PRICING.download} download of the Colympus app to join the Colorado Startups Founders Guild and build with other founders in the state. Paid unlocks inside Colympus: ${PRICING.teammateIap} per teammate or ${PRICING.fullTeamPack} Full Team Pack.`,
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
    ? `${liveStores.map((s) => `${s.store} is live for ${s.computer}`).join(" and ")}. ${soonStores.map((s) => s.store).join(" and ")} ${soonStores.length === 1 ? "is" : "are"} in review; free open-source Linux v1.3.0 is available today.`
    : "Download the Colympus app free ($0) and join the Colorado Startups Founders Guild to build with other founders in the state. Unlock individual Hero Agents or the Full Team Pack inside Colympus.";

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
      note: "Mac App Store and Microsoft Store listings are in review. Free open-source Linux v1.3.0 with all 10 teammates unlocked is ready to install today.",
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
    detail: "One-time purchase unlocking one Hero Agent to run inside Colympus.",
  },
  {
    tier: "Full Team Pack",
    price: PRICING.fullTeamPack,
    platforms: "Mac App Store & Microsoft Store",
    detail: "One-time bundle unlocking all 10 Hero Agents inside Colympus.",
  },
  {
    tier: "Open-Source Repos & Linux (v1.3.0)",
    price: PRICING.download,
    platforms: "GitHub (Apache-2.0) & Linux x64/arm64",
    detail: "Every character repo is open source on GitHub, plus the Apache-2.0 Linux release (.AppImage and .deb).",
  },
] as const;

export type TeammateTrack = "community" | "growth" | "build";

export interface TeammateTrackOption {
  id: "all" | TeammateTrack;
  label: string;
  summary: string;
}

export const TEAMMATE_TRACKS: readonly TeammateTrackOption[] = [
  {
    id: "all",
    label: "All",
    summary: "All 10 open-source Hero Agents inside Colympus.",
  },
  {
    id: "community",
    label: "Community",
    summary: "Guilds, calendars, events, and transparent ecosystem reach.",
  },
  {
    id: "growth",
    label: "Growth",
    summary: "Founder stories, credits, grants, and canonical playbooks.",
  },
  {
    id: "build",
    label: "Build",
    summary: "Operations, playable demos, compliance hygiene, and edge engineering.",
  },
] as const;

export interface Teammate {
  slug: string;
  name: string;
  title: string;
  role: string;
  focus: string;
  track: TeammateTrack;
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
    alt: `${t.name}, a Hero Agent in Colympus (${t.title}).`,
  };
}

export const TEAMMATES: readonly Teammate[] = [
  {
    slug: "webseidon",
    name: "Webseidon",
    title: "Sovereign of Edge",
    role: "Websites, Workers & Security Audits",
    focus: "Cloudflare Workers, CSP hardening, Boss Audits, and live checks.",
    track: "build",
    artKey: "webseidon",
    appPage: "/webseidon-app/",
    repoUrl: "https://github.com/Colorado-Startups/webseidon",
    unlockPrice: PRICING.teammateIap,
  },
  {
    slug: "perkules",
    name: "Perkules",
    title: "Champion of Runway",
    role: "Startup Credits, Grants & Perks",
    focus: "Cloud credits, free tiers, and zero-overage tooling.",
    track: "growth",
    artKey: "perkules",
    appPage: "/perkules-app/",
    repoUrl: "https://github.com/Colorado-Startups/perkules",
    unlockPrice: PRICING.teammateIap,
  },
  {
    slug: "knowstor",
    name: "Knowstor",
    title: "Keeper of Guides & Resources",
    role: "AI-Searchable Guides & Resource Hubs",
    focus: "Curated guides, verified directories, link freshness, and OAuth 2.1-protected /mcp.",
    track: "growth",
    artKey: "knowstor",
    appPage: "/knowstor-app/",
    repoUrl: "https://github.com/Colorado-Startups/knowstor",
    unlockPrice: PRICING.teammateIap,
  },
  {
    slug: "linken",
    name: "Linken",
    title: "Herald of Signal",
    role: "Authentic Social & Founder Updates",
    focus: "Release notes, founder stories, and human-clicked publishing.",
    track: "growth",
    artKey: "link",
    appPage: "/linken-app/",
    repoUrl: "https://github.com/Colorado-Startups/linken",
    unlockPrice: PRICING.teammateIap,
  },
  {
    slug: "assistwen",
    name: "Assistwen",
    title: "Chief of Staff",
    role: "Executive & Inbox Operations",
    focus: "Email triage, calendar defense, travel, and follow-up queues.",
    track: "build",
    artKey: "assistwen",
    appPage: "/assistwen-app/",
    repoUrl: "https://github.com/Colorado-Startups/assistwen",
    unlockPrice: PRICING.teammateIap,
  },
  {
    slug: "legallas",
    name: "Legallas",
    title: "Shield of Counsel",
    role: "Contract Hygiene & Compliance",
    focus: "NDA triage, privacy disclosures, OSS license audits, and risk tables. Not a lawyer or law firm.",
    track: "build",
    artKey: "legallas",
    appPage: "/legallas-app/",
    repoUrl: "https://github.com/Colorado-Startups/legallas",
    unlockPrice: PRICING.teammateIap,
  },
  {
    slug: "gameia",
    name: "Gameia",
    title: "World Builder",
    role: "Interactive Product & Playable Demos",
    focus: "WebGL stages, playtest loops, SFX, and interactive launches.",
    track: "build",
    artKey: "gameia",
    appPage: "/gameia-app/",
    repoUrl: "https://github.com/Colorado-Startups/gameia",
    unlockPrice: PRICING.teammateIap,
  },
  {
    slug: "guildalf",
    name: "Guildalf",
    title: "Community Wizard",
    role: "Guilds, Chapters & Member Onboarding",
    focus: "Peer circles, mentor matching, and community health.",
    track: "community",
    artKey: "guildalf",
    appPage: "/guildalf-app/",
    repoUrl: "https://github.com/Colorado-Startups/guildalf",
    unlockPrice: PRICING.teammateIap,
  },
  {
    slug: "calendriel",
    name: "Calendriel",
    title: "Keeper of Time",
    role: "Scheduling & Event Coordination",
    focus: "Community events, RSVPs, ICS feeds, and time-zone sync.",
    track: "community",
    artKey: "calendriel",
    appPage: "/calendriel-app/",
    repoUrl: "https://github.com/Colorado-Startups/calendriel",
    unlockPrice: PRICING.teammateIap,
  },
  {
    slug: "leaderbeard",
    name: "Leaderbeard",
    title: "Chronicler of Reach",
    role: "Leaderboards, Metrics & Recognition",
    focus: "Ecosystem directories, verified milestones, and transparent KPIs.",
    track: "community",
    artKey: "leaderbeard",
    appPage: "/leaderbeard-app/",
    repoUrl: "https://github.com/Colorado-Startups/leaderbeard",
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
    name: "Colorado, the Open State",
    detail: "Choose the Light Side: start with your own open-weight model on Cloudflare paired with each character's built-in docs, then connect Light Side apps (Hermes, OpenCode) or optional Dark Side apps (like Devin). Only you see your data.",
  },
  {
    name: "Cross-character handoffs",
    detail: "Pass drafts smoothly between teammates whenever you want a second pair of eyes.",
  },
  {
    name: "You stay in charge",
    detail: "Review drafts before they go live, and keep full control over every action.",
  },
] as const;

export const PLATFORMS = [
  {
    platform: "macOS (Mac App Store)",
    id: "org.coloradostartups.colympus",
    pricing: `Free (${PRICING.download}) Colympus app with the Colorado Startups Founders Guild. Optional one-time unlocks: ${PRICING.teammateIap} per teammate or ${PRICING.fullTeamPack} Full Team Pack.`,
  },
  {
    platform: "Windows (Microsoft Store, x64 & arm64)",
    id: "ColoradoStartups.Colympus",
    pricing: `Free (${PRICING.download}) Colympus app with the Colorado Startups Founders Guild. Optional one-time unlocks: ${PRICING.teammateIap} per teammate or ${PRICING.fullTeamPack} Full Team Pack.`,
  },
  {
    platform: "Linux (Apache-2.0 Open Source)",
    id: "v1.3.0 (x64 & arm64 .AppImage and .deb)",
    pricing: `Free (${PRICING.download}) open-source release on GitHub with all 10 teammates unlocked.`,
  },
] as const;

export const PRIVACY_CONTROLS = [
  {
    control: "Founders Guild & local-first defaults",
    detail: "Download the Colympus app free ($0) and join the Colorado Startups Founders Guild to build with other founders in the state. No cloud AI key is required until you unlock a teammate and opt in.",
  },
  {
    control: "Bring your own AI",
    detail: "Start with your own open-weight model on Cloudflare, or connect providers like Anthropic, OpenAI, Google Gemini, and OpenRouter. Prompts go to a cloud provider only when you opt in.",
  },
  {
    control: "Local model support",
    detail: "Connect directly to your own local model server on your machine so prompts never leave your desk.",
  },
  {
    control: "Private credential storage",
    detail: "API keys are stored securely on your device using your operating system's built-in credential manager.",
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

export const COLYMPUS_PILLARS = [
  {
    title: "Sunlit Colorado meets Mount Olympus",
    detail: "A bright, focused desktop coworking space shaped by the Front Range, Western Slope, and classical teamwork.",
  },
  {
    title: "Colorado Startups Founders Guild",
    detail: "Free ($0) download to join Colorado founders, earn karma, and level up across all 7 regions, plus a separate guild for founders anywhere.",
  },
  {
    title: "10 open-source Hero Agents",
    detail: "Every character repo is open source on GitHub, runs inside Colympus with zero lock-in, and waits for your approval before acting.",
  },
] as const;

export interface RegionLore {
  id: RegionId;
  name: string;
  href: string;
  crest: string;
  accentVar: string;
  corridor: string;
}

export const COLYMPUS_REGION_LORE: readonly RegionLore[] = [
  {
    id: "photon-mountain",
    name: "Photon Mountain",
    href: "/regions/photon-mountain/",
    crest: brandArtUrl("brand/photon-mountain-512", 512),
    accentVar: "--c-region-photon-mountain",
    corridor: "Boulder, Golden, Arvada, and Denver",
  },
  {
    id: "fluxon-ridge",
    name: "Fluxon Ridge",
    href: "/regions/fluxon-ridge/",
    crest: brandArtUrl("brand/fluxon-ridge-512", 512),
    accentVar: "--c-region-fluxon-ridge",
    corridor: "Colorado Springs and Fountain",
  },
  {
    id: "plasma-prairie",
    name: "Plasma Prairie",
    href: "/regions/plasma-prairie/",
    crest: brandArtUrl("brand/plasma-prairie-512", 512),
    accentVar: "--c-region-plasma-prairie",
    corridor: "Fort Collins, Loveland, Windsor, and Greeley",
  },
  {
    id: "neuron-basin",
    name: "Neuron Basin",
    href: "/regions/neuron-basin/",
    crest: brandArtUrl("brand/neuron-basin-512", 512),
    accentVar: "--c-region-neuron-basin",
    corridor: "Aurora, Glendale, and Cherry Hills Village",
  },
  {
    id: "graviton-upland",
    name: "Graviton Upland",
    href: "/regions/graviton-upland/",
    crest: brandArtUrl("brand/graviton-upland-512", 512),
    accentVar: "--c-region-graviton-upland",
    corridor: "Centennial, Lone Tree, and Greenwood Village",
  },
  {
    id: "therma-mesa",
    name: "Therma Mesa",
    href: "/regions/therma-mesa/",
    crest: brandArtUrl("brand/therma-mesa-512", 512),
    accentVar: "--c-region-therma-mesa",
    corridor: "Durango, Bayfield, and Ignacio",
  },
  {
    id: "zeolite-plateau",
    name: "Zeolite Plateau",
    href: "/regions/zeolite-plateau/",
    crest: brandArtUrl("brand/zeolite-plateau-512", 512),
    accentVar: "--c-region-zeolite-plateau",
    corridor: "Grand Junction, Fruita, and Palisade",
  },
] as const;

export interface HandoffWorkflow {
  id: string;
  title: string;
  slugs: readonly string[];
  summary: string;
  approvalNote: string;
}

export const COLYMPUS_HANDOFFS: readonly HandoffWorkflow[] = [
  {
    id: "launch-week",
    title: "Launch Week",
    slugs: ["gameia", "linken", "calendriel"],
    summary: "Shape a playable demo, draft the founder announcement, and line up release-day events on one calendar.",
    approvalNote: "You review and approve every post and calendar invite before it goes out.",
  },
  {
    id: "runway-and-playbooks",
    title: "Runway & Playbooks",
    slugs: ["perkules", "knowstor", "legallas"],
    summary: "Track cloud credits and free tiers, organize grant playbooks, and flag contract or license hygiene issues.",
    approvalNote: "You approve every submission and consult a licensed lawyer for legal advice.",
  },
  {
    id: "ship-and-community",
    title: "Ship & Community",
    slugs: ["webseidon", "leaderbeard", "guildalf"],
    summary: "Verify live Worker hardening, publish milestone metrics, and welcome founders into peer circles.",
    approvalNote: "You approve every production deploy and community message before release.",
  },
] as const;

export const STORE_CHANNELS = [
  {
    platform: "macOS",
    store: "Mac App Store",
    appId: "org.coloradostartups.colympus",
    billing: "StoreKit 2",
    unlocks: `${PRICING.download} app; ${PRICING.teammateIap} single teammate; ${PRICING.fullTeamPack} Full Team Pack; Restore Purchases`,
  },
  {
    platform: "Windows (x64 & arm64)",
    store: "Microsoft Store",
    appId: "ColoradoStartups.Colympus",
    billing: "WinRT StoreContext",
    unlocks: `${PRICING.download} app; ${PRICING.teammateIap} single teammate; ${PRICING.fullTeamPack} Full Team Pack; Restore Purchases`,
  },
  {
    platform: "Linux (x64 & arm64)",
    store: "GitHub Releases (Apache-2.0)",
    appId: "v1.3.0 (.AppImage and .deb)",
    billing: "AlwaysUnlocked",
    unlocks: `${PRICING.download} open-source build with all 10 teammates unlocked`,
  },
] as const;

export const AI_RUNTIME_LANES = [
  {
    id: "cloudflare-workers-ai",
    name: "Light Side: Cloudflare Workers AI (Open-Weight)",
    endpoint: "Open-weight model + built-in character docs",
    custody: "Light Side · Colorado, the Open State default",
    detail: "Start with your own open-weight model on Cloudflare paired with each teammate's built-in docs. Only you see your data.",
  },
  {
    id: "ollama-local",
    name: "Light Side: Local Ollama",
    endpoint: "http://127.0.0.1:11434 (loopback only)",
    custody: "Light Side · Stays on your device",
    detail: "Connect directly to your local Ollama server on 127.0.0.1 so prompts and replies never leave your machine.",
  },
  {
    id: "byok-cloud",
    name: "Dark Side (Your choice): BYOK Cloud Providers",
    endpoint: "Anthropic, OpenAI, Google Gemini, OpenRouter",
    custody: "Dark Side · Closed Models & Closed Data · Write-only OS Keychain / Windows Credential Locker / Linux keyring",
    detail: "Using closed models? Well that's your choice, we're here to give you a steady nudge back toward the Light Side. Direct HTTPS only after explicit per-provider consent, with no HTTP redirects and no Colorado Startups relay.",
  },
] as const;

export const SECURITY_CONTROLS = [
  {
    name: "Wax Seal (approve-* SHA-256)",
    detail: "Outbound and mutating teammate actions wait behind a Wax Seal approve-* gate bound to a SHA-256 digest of the reviewed draft.",
  },
  {
    name: "Write-only secret custody",
    detail: "API keys save write-only to macOS Keychain, Windows Credential Locker, or Linux keyring. The app UI never reads saved keys back.",
  },
  {
    name: "Direct HTTPS, zero relay",
    detail: "Opt-in BYOK requests go straight to your chosen provider over HTTPS with no HTTP redirects and no Colorado Startups relay server.",
  },
  {
    name: "Zero telemetry",
    detail: "No third-party analytics SDKs, no advertising trackers, and no crash-reporting telemetry ship in Colympus.",
  },
  {
    name: "Hermes Desktop (MIT) + MCP",
    detail: "Built on Hermes Desktop (MIT) with standard MCP support so you can pair Colympus with the AI apps you already use.",
  },
  {
    name: "Post-Quantum Auth SDK & Clear Boundaries",
    detail: "Colorado Startups publishes the open-source Apache-2.0 post-quantum-encrypted-logins SDK (ML-DSA-65, ML-KEM-768, WebAuthn L3 Passkeys, and zero-WebView Rust/Tauri Keychain storage) powering coloradostartups.org, while each Colympus Hero Agent stays scoped to its own domain and isolated from Founders Guild credentials.",
  },
] as const;

export const MCP_SETUP_STEPS = [
  {
    step: "1",
    title: "Install Colympus",
    detail: `Download the ${PRICING.download} desktop app on macOS (Mac App Store), Windows (Microsoft Store), or Linux v1.3.0 (.AppImage or .deb with SHA256SUMS).`,
  },
  {
    step: "2",
    title: "Choose your AI lane",
    detail: "Pick the Light Side (Open Weight Models & Open Training Data) with your own open-weight model on Cloudflare Workers AI or local Ollama on 127.0.0.1. Using a Dark Side BYOK key? That's your choice, stored write-only in OS Keychain.",
  },
  {
    step: "3",
    title: "Unlock teammates or run Linux",
    detail: `Unlock a single teammate (${PRICING.teammateIap}) or the Full Team Pack (${PRICING.fullTeamPack}) via StoreKit 2 or WinRT StoreContext, or run Linux v1.3.0 with AlwaysUnlocked.`,
  },
  {
    step: "4",
    title: "Connect MCP tools and seal drafts",
    detail: "Wire standard MCP servers into Hermes Desktop (MIT) and Light Side apps (Hermes, OpenCode). Using a Dark Side app (like Devin)? That's your choice, it connects too, and actions stay behind Wax Seal approve-* SHA-256 gates.",
  },
] as const;
