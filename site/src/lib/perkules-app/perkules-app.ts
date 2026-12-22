// /perkules-app/: the facts the Perkules App page shows, and its store sale switch.
//
// Perkules is the free, open-source self-hostable perks hub on Cloudflare
// Workers + D1 + /mcp (Colorado-Startups/perkules), with free Linux source
// builds (.AppImage and .deb; Flatpak planned) in Colorado-Startups/perkules.
// Perkules App is the desktop add-on for Mac and Windows, built in private
// Colorado-Startups/perkules-app ($99.99 unlock inside Colympus on Mac App Store and Microsoft Store, or $499.99 Full Team Pack).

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
  "Perkules launches a topic-first, trap-checked Perks Hub on $0 Cloudflare Workers and D1 with /mcp. Exclusive partner codes stay private. In Colympus.";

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
    url: "https://apps.microsoft.com/detail/9N40BR42MJND",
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

export const PERKULES_REPO = "https://github.com/Colorado-Startups/perkules";
export const PERKULES_RELEASE_LINUX = `${PERKULES_REPO}/releases/tag/desktop-v1.0.0`;
export const PERKULES_DEMO = "https://perkules.coloradostartups.workers.dev/";
export const PERKULES_WIKI = `${PERKULES_REPO}/wiki`;

export const PERKULES_DISCLOSURE =
  "Perkules is an open-source topic-first AI perks hub project from Colorado Startups. It checks credit eligibility and trap warnings while keeping exclusive community partner codes redacted from /mcp and unverified visitors.";

export const AI_APPS = [
  "ChatGPT",
  "Claude",
  "Microsoft 365 Copilot",
  "GitHub Copilot",
  "Gemini",
  "Antigravity",
  "Grok Build",
  "Devin",
  "OpenCode",
  "LM Studio",
  "AnythingLLM",
  "Goose",
  "Zed",
] as const;

export const AI_HOST_GROUPS: readonly AiHostGroup[] = [
  {
    id: "desktop-frontier",
    label: "Desktop & Frontier AI",
    tone: "copper",
    hosts: ["ChatGPT", "Claude", "Gemini", "Antigravity", "Grok Build"],
  },
  {
    id: "ide-enterprise",
    label: "IDE, CLI & Enterprise",
    tone: "sky",
    hosts: ["Microsoft 365 Copilot", "GitHub Copilot", "Devin", "OpenCode", "Goose", "Zed"],
  },
  {
    id: "local-open-weight",
    label: "Local Open-Weight",
    tone: "pine",
    hosts: ["LM Studio", "AnythingLLM"],
  },
];

export const HOST_ARCHITECTURE: HostArchitecture = {
  summary: `Works with all ${AI_APPS.length} supported AI desktop hosts over Remote /mcp on $0 cardless Cloudflare Workers and D1 (zero R2 card gate).`,
  guardrail:
    "China-hosted platforms are excluded by data-sovereignty policy so your D1 catalog, member gate secrets, and partner codes stay in approved jurisdictions.",
};

export const HIGHLIGHTS: readonly HighlightCard[] = [
  {
    id: "topic-first",
    badge: "Discovery",
    tone: "gold",
    name: "Topic-First Perks Blueprint",
    focus: "Define your community name and categories so your AI opens pull requests with verified first-party https:// offers.",
  },
  {
    id: "hydra-audit",
    badge: "Trap Checks",
    tone: "copper",
    name: "3-Head Hydra Boss Audit",
    focus: "Run Card Trap, HTTPS Freshness, and Zero-Leak /mcp checks automatically before unlocking the Aegis Seal.",
  },
  {
    id: "private-codes",
    badge: "Zero Leak",
    tone: "sky",
    name: "Redacted Partner Codes",
    focus: "Email-domain and HMAC passcode gating keeps exclusive redemption codes out of /mcp and unverified visitors.",
  },
];

export const PRICING_TIERS: readonly PricingTier[] = [
  {
    id: "single",
    badge: "Single Teammate",
    tone: "gold",
    featured: true,
    name: "Perkules in Colympus",
    price: SALE.price,
    cadence: "once · Mac or Windows",
    highlights: [
      "Mac App Store & Microsoft Store",
      "Guided $0 cardless Workers + D1 in 5 Labors",
      "Email-domain & HMAC passcode wizard",
      `One-click /mcp bundle for ${AI_APPS.length} AI hosts`,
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
      "Includes Perkules + 9 other AI teammates",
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
    name: "Linux Open Source",
    price: "$0",
    cadence: "free release on GitHub",
    highlights: [
      "Free Linux v1.0.0 .AppImage and .deb",
      "Live reference edge with topic-first discovery",
      "Full Worker, D1 catalog & dual-spec /mcp",
      "Manual wrangler & YAML setup",
    ],
    ctaLabel: "Download free for Linux",
    ctaHref: PERKULES_RELEASE_LINUX,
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
  if (problem) throw new Error(`/perkules-app/: ${problem} (lib/perkules-app/perkules-app.ts)`);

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
      note: "Perkules is not a standalone app. Unlock Perkules inside Colympus once the Mac App Store and Microsoft Store listings open. Free Perkules on GitHub is open today.",
      options,
      noindex: true,
    };
  }
  return {
    mode: c.mode,
    kicker: "Desktop app",
    pending: null,
    note: "Download Colympus from your store, unlock Perkules inside Colympus, and launch a community or customer Perks Hub on Cloudflare.",
    options,
    noindex: false,
  };
}

export const STORE_NOTES = [
  "One purchase per store. Apple handles Mac App Store refunds; Microsoft handles Microsoft Store refunds.",
] as const;

export const COMPARE: readonly { row: string; app: string; free: string }[] = [
  { row: "Computers", app: "Mac and Windows", free: "Free Linux desktop release (.AppImage, .deb)" },
  { row: "Install", app: "Unlock inside Colympus via Mac App Store or Microsoft Store", free: "Download free Linux v1.0.0 release or build from source" },
  { row: "Cloudflare edge", app: "Guided $0 cardless Workers + D1 setup in 5 Labors", free: "Provision Wrangler D1 manually" },
  { row: "Discovery model", app: "Pure topic-first AI discovery + 3-Head Hydra Boss audit", free: "Edit blueprints, YAML & SQL seeds by hand" },
  { row: "Member gating", app: "Email-domain & HMAC passcode setup wizard", free: "Configure Worker vars by hand" },
  { row: "Remote /mcp", app: "One-click 13+ AI desktop bundle & atomic 0600 pairing", free: "Configure /mcp client JSON manually" },
  { row: "Updates", app: `Every ${SALE.updates} update via Colympus in your app store`, free: "Pull updates from GitHub main" },
  { row: "Price", app: `${SALE.price} once inside Colympus, or ${PRICING.fullTeamPack} Full Team Pack`, free: "Free (Apache-2.0)" },
];

export const NEEDS: readonly { what: string; why: string }[] = [
  {
    what: "A free cardless Cloudflare account",
    why: "Hosts your Perkules Worker, D1 catalog, and dual-spec Remote /mcp endpoint at $0 (no credit card or R2 required)",
  },
  {
    what: "A free GitHub account",
    why: "Stores your custom-topic perks blueprint and runs weekly freshness & HMAC-verified catalog syncs",
  },
  {
    what: `One desktop AI app (${AI_APPS.join(", ")})`,
    why: "Discovers verified offers for your topic and connects over Remote /mcp without exposing partner codes",
  },
];

export const OWN_ACCOUNT = {
  title: "Your partner deals and member codes stay yours",
  note: "Every sponsor offer, D1 database row, member gate secret, and exclusive redemption code stays inside your own GitHub and Cloudflare account. Exclusive codes never appear in /mcp responses.",
} as const;

export interface InstallStep {
  title: string;
  text: string;
  code?: string;
}

export const INSTALL_STEPS: readonly InstallStep[] = [
  { title: "Get the app", text: `Download the Colympus app free ($0) on Mac App Store or Microsoft Store and unlock Perkules inside Colympus (${SALE.price} once, or ${PRICING.fullTeamPack} Full Team Pack), starting at Endowed L0 (100 / 850 XP).` },
  { title: "Forge topic & repo", text: "Enter your custom topic, community name, and dynamic categories in Labor 1." },
  { title: "Discover offers with AI", text: "Export 13+ AI Desktop configs in Labor 2 so your AI verifies first-party https:// offers into a PR." },
  { title: "Raise $0 cardless Cloudflare Edge", text: "Provision your $0 Cloudflare Worker and D1 database via PKCE in Labor 3." },
  { title: "Sever the 3-Head Hydra Boss", text: "Run Card Trap, HTTPS Freshness, and Zero-Leak /mcp checks in Labor 4 to unlock the Aegis Seal.", code: "https://<your-perks-hub>.workers.dev/mcp" },
  { title: "Crown Treasury Titan", text: "Verify live HTTP 200 & /mcp responses in Labor 5 to open your Savings Vault HUD." },
];
