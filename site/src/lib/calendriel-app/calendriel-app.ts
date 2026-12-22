import type { AiHostGroup, HighlightCard, HostArchitecture, PricingTier } from "../../components/colympus/character-app";
import { PRICING } from "../colympus/colympus";

export type CheckoutMode = "closed" | "live";

export interface Checkout {
  mode: CheckoutMode;
}

export const CHECKOUT: Checkout = { mode: "closed" };

export const SALE = {
  price: PRICING.teammateIap,
  updates: "1.x",
} as const;

export const META_DESCRIPTION =
  "Calendriel runs a topic-and-region event calendar with ICS, RSS, and /mcp on $0 Cloudflare Workers. Unlock inside Colympus ($99.99 once) or Linux.";

export type Os = "mac" | "windows";

export interface Store {
  os: Os;
  computer: string;
  store: string;
  how: string;
  action: string;
  url: string;
}

export const STORES: readonly Store[] = [
  {
    os: "mac",
    computer: "Mac",
    store: "Mac App Store",
    how: `${SALE.price} unlock inside Colympus on the Mac App Store`,
    action: "Download on the Mac App Store",
    url: "",
  },
  {
    os: "windows",
    computer: "Windows",
    store: "Microsoft Store",
    how: `${SALE.price} unlock inside Colympus on the Microsoft Store`,
    action: "Get it from the Microsoft Store",
    url: "",
  },
];

const STORE_LINK: Record<Os, RegExp> = {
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

export const CALENDRIEL_REPO_SLUG = "Colorado-Startups/calendriel";
export const CALENDRIEL_REPO = `https://github.com/${CALENDRIEL_REPO_SLUG}`;
export const CALENDRIEL_WIKI = `${CALENDRIEL_REPO}/wiki`;
export const CALENDRIEL_DISCLOSURE = "Calendriel is an open-source AI agent project from Colorado Startups.";

export const AI_APPS = [
  "Claude",
  "OpenCode",
  "Devin",
  "Zed",
  "Goose",
  "Copilot",
  "Gemini",
  "Antigravity",
] as const;

export const AI_HOST_GROUPS: readonly AiHostGroup[] = [
  {
    id: "desktop-frontier",
    label: "Desktop & Frontier AI",
    tone: "copper",
    hosts: ["Claude", "Gemini", "Antigravity"],
  },
  {
    id: "ide-enterprise",
    label: "IDE, CLI & Enterprise",
    tone: "sky",
    hosts: ["OpenCode", "Devin", "Zed", "Goose", "Copilot"],
  },
];

export const HOST_ARCHITECTURE: HostArchitecture = {
  summary: `Works with all ${AI_APPS.length} supported AI desktop hosts over Streamable HTTP Remote MCP on free Cloudflare Workers and SQLite Durable Objects.`,
  guardrail:
    "China-hosted platforms are excluded by data-sovereignty policy so your feed configs, Durable Object snapshots, and sync secrets stay in approved jurisdictions.",
};

export interface Adventure extends HighlightCard {
  name: string;
  focus: string;
}

export const ADVENTURES: readonly Adventure[] = [
  {
    id: "local-calendar",
    badge: "Harvest",
    tone: "gold",
    name: "Local Topic & Region Calendar",
    focus: "Curated public ICS, RSS, and JSON-LD feeds filtered by your topic, city list, and Noise Shield blocklist.",
  },
  {
    id: "edge-mirror",
    badge: "$0 Edge",
    tone: "copper",
    name: "Edge Mirror & /mcp (2026-07-28)",
    focus: "Zero-cost Cloudflare Worker and SQLite Durable Object serving web calendar, RFC 5545 ICS, RSS, and Streamable HTTP /mcp.",
  },
  {
    id: "dual-loop",
    badge: "Engagement",
    tone: "sky",
    name: "Dual-Loop Mirror of Events",
    focus: "5-Quest setup HUD with 20% endowed progress locally plus Constellation Fog Map and Moonlit Itinerary for visitors.",
  },
];

export const PRICING_TIERS: readonly PricingTier[] = [
  {
    id: "single",
    badge: "Single Teammate",
    tone: "gold",
    featured: true,
    name: "Calendriel in Colympus",
    price: SALE.price,
    cadence: "once · Mac or Windows",
    highlights: [
      "Mac App Store & Microsoft Store",
      "Guided $0 Workers & SQLite Durable Object",
      "Interactive Noise Shield Boss & blueprint builder",
      `One-click /mcp pairing for ${AI_APPS.length} AI desktop apps`,
    ],
    ctaLabel: "Unlock inside Colympus",
    ctaHref: "/colympus/",
    ctaVariant: "primary",
  },
  {
    id: "team",
    badge: "All 10 Teammates",
    tone: "copper",
    name: "Full Team Pack",
    price: PRICING.fullTeamPack,
    cadence: "once · Mac or Windows",
    highlights: [
      "Includes Calendriel + 9 other AI teammates",
      "Cross-character handoffs & Wax Seal approvals",
      "Local Ollama + optional BYOK OS Keychain",
      "One-time purchase inside Colympus",
    ],
    ctaLabel: "Explore Colympus",
    ctaHref: "/colympus/",
    ctaVariant: "secondary",
  },
  {
    id: "linux",
    badge: "Apache-2.0 OSS",
    tone: "pine",
    name: "Open Source",
    price: "$0",
    cadence: "free for Linux, Mac & Windows",
    highlights: [
      "Free .AppImage, .deb & Flatpak bundles",
      "6-hour feed harvest via GitHub Actions",
      "RFC 5545 ICS, RSS & Streamable HTTP /mcp",
      "Manual emit-worker & YAML configuration",
    ],
    ctaLabel: "Get Calendriel on GitHub",
    ctaHref: CALENDRIEL_REPO,
    ctaVariant: "stone",
  },
];

export interface BuyOption {
  os: Os;
  computer: string;
  how: string;
  store: { href: string; label: string } | null;
}

export interface BuyState {
  mode: CheckoutMode;
  kicker: string;
  pending: string | null;
  note: string;
  options: BuyOption[];
  noindex: boolean;
}

export function buyState(c: Checkout = CHECKOUT, stores: readonly Store[] = STORES): BuyState {
  const problem =
    stores.map(storeProblem).find((p) => p !== null) ??
    (c.mode === "live" && stores.some(isPlaceholder)
      ? `a live sale needs every store link; still a placeholder: ${stores
          .filter(isPlaceholder)
          .map((s) => s.store)
          .join(", ")}`
      : null);
  if (problem) throw new Error(`/calendriel-app/: ${problem} (lib/calendriel-app/calendriel-app.ts)`);

  const live = c.mode === "live";
  const options = stores.map(
    (s): BuyOption => ({
      os: s.os,
      computer: s.computer,
      how: s.how,
      store: live ? { href: s.url, label: s.action } : null,
    }),
  );

  if (c.mode === "closed") {
    return {
      mode: c.mode,
      kicker: "Sales open soon",
      pending: "Sales open soon",
      note: "Calendriel is not a standalone app. Unlock Calendriel inside Colympus once the Mac App Store and Microsoft Store listings open. Free Apache-2.0 Calendriel on GitHub is open today for Linux, Mac, and Windows.",
      options,
      noindex: true,
    };
  }
  return {
    mode: c.mode,
    kicker: "Desktop app",
    pending: null,
    note: "Download Colympus from your store, unlock Calendriel inside Colympus, and launch your community event calendar on your own Cloudflare account.",
    options,
    noindex: false,
  };
}

export const STORE_NOTES = [
  "One purchase per store. Apple handles Mac App Store refunds; Microsoft handles Microsoft Store refunds.",
] as const;

export const COMPARE: readonly { row: string; app: string; free: string }[] = [
  { row: "Computers", app: "Mac and Windows", free: "Free open-source Apache-2.0 (.AppImage, .deb, Flatpak) for Linux, Mac, and Windows" },
  { row: "Install", app: "Unlock inside Colympus via Mac App Store or Microsoft Store", free: "Clone repo or download Linux bundle on GitHub" },
  { row: "Cloudflare edge", app: "Guided $0 Cloudflare Worker and SQLite Durable Object setup", free: "Run emit-worker and Wrangler or deploy manually" },
  { row: "Noise Shield", app: "Interactive Card Boss preview and one-click blueprint generator", free: "Edit blueprints/calendriel.yaml and sources.yaml by hand" },
  { row: "Sync secret", app: "Guided GitHub Device Flow and HMAC-SHA256 webhook setup", free: "Configure SYNC_WEBHOOK_SECRET manually" },
  { row: "Remote MCP", app: "One-click Streamable HTTP /mcp pairing for 8 desktop AI apps", free: "Configure desktop MCP clients manually" },
  { row: "Updates", app: `Every ${SALE.updates} update via Colympus in your app store`, free: "Pull from GitHub" },
  { row: "Price", app: `${SALE.price} once inside Colympus, or ${PRICING.fullTeamPack} Full Team Pack`, free: "Free (Apache-2.0)" },
];

export const NEEDS: readonly { what: string; why: string }[] = [
  {
    what: "A free Cloudflare account",
    why: "Hosts your community Worker, SQLite Durable Object snapshot, ICS/RSS feeds, and Streamable HTTP /mcp endpoint at $0",
  },
  {
    what: "A public GitHub repository",
    why: "Runs your 6-hour multi-format feed harvest via GitHub Actions and pushes signed snapshots",
  },
  {
    what: `One desktop AI app (${AI_APPS.join(", ")})`,
    why: "Connects over Remote MCP or local stdio setup MCP to search events and propose feeds",
  },
];

export const OWN_ACCOUNT = {
  title: "Your feeds, calendar site, and secrets stay yours",
  note: "Your Cloudflare Worker, SQLite Durable Object, GitHub repository, and AI connections stay on your own accounts. Colorado Startups never hosts third-party community calendars.",
} as const;

export interface InstallStep {
  title: string;
  text: string;
  code?: string;
}

export const INSTALL_STEPS: readonly InstallStep[] = [
  { title: "Get the app", text: `Download the Colympus app free ($0) on Mac App Store or Microsoft Store and unlock Calendriel inside Colympus (${SALE.price} once, or ${PRICING.fullTeamPack} Full Team Pack).` },
  { title: "Frame topic & regions", text: "Choose your topic keywords, time zone, sub-regions, and Noise Shield blocklist." },
  { title: "Defeat Noise Shield Boss", text: "Preview how relevance multipliers block off-topic webinar and coupon spam." },
  { title: "Connect Cloudflare", text: "Sign in with PKCE OAuth and click Approve in Mirror Seal to deploy your $0 Worker." },
  { title: "Pair your AI desktop app", text: "Export ready-to-paste MCP configs for 8 AI desktop clients.", code: "https://<your-calendar>.workers.dev/mcp" },
  { title: "Launch & Share", text: "Share your live web calendar, RFC 5545 ICS links, and remote MCP endpoint." },
];
