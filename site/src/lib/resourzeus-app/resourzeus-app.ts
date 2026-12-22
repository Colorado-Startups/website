// /resourzeus-app/: data model and store link guard for Resourzeus App.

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
  "Resourzeus builds verified community resource directories on $0 Cloudflare Workers with /mcp. Nothing deploys without Approve. Unlock in Colympus.";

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
    url: "https://apps.microsoft.com/detail/9NC58FVRGBF2",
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

export const RESOURZEUS_REPO_SLUG = "Colorado-Startups/resourzeus";
export const RESOURZEUS_REPO = `https://github.com/${RESOURZEUS_REPO_SLUG}`;
export const RESOURZEUS_RELEASE_LINUX = `${RESOURZEUS_REPO}/releases/tag/v1.0.0`;
export const RESOURZEUS_WIKI = `${RESOURZEUS_REPO}/wiki`;
export const RESOURZEUS_DISCLOSURE = "Resourzeus is an open-source AI agent project from Colorado Startups.";

export const AI_APPS = [
  "Claude",
  "Gemini",
  "Antigravity",
  "Copilot",
  "OpenCode",
  "Devin",
  "Zed",
  "Goose",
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
    hosts: ["Copilot", "OpenCode", "Devin", "Zed", "Goose"],
  },
];

export const HOST_ARCHITECTURE: HostArchitecture = {
  summary: `Works with all ${AI_APPS.length} supported AI desktop hosts over Streamable HTTP MCP on free Cloudflare Workers Static Assets.`,
  guardrail:
    "China-hosted platforms are excluded by data-sovereignty policy so your directory records, tokens, and pull requests stay in approved jurisdictions.",
};

export interface Capability extends HighlightCard {
  name: string;
  focus: string;
}

export const CAPABILITIES: readonly Capability[] = [
  {
    id: "topic-packs",
    badge: "Schemas",
    tone: "gold",
    name: "Topic Packs & Schema Validator",
    focus: "Startups, Investors, Sponsors, or Custom directories with 16 automated safety, email, URL hygiene, and prompt-injection checks.",
  },
  {
    id: "cloudflare-mcp",
    badge: "$0 Edge",
    tone: "copper",
    name: "Cloudflare $0 Edge & Streamable HTTP /mcp",
    focus: "Static Assets CDN paired with a stateless Worker supporting MCP 2026-07-28 down to 2024-11-05.",
  },
  {
    id: "atlas-mastery",
    badge: "Coverage",
    tone: "sky",
    name: "Atlas Mastery Coverage & 5 Shields",
    focus: "20% endowed launch baseline, Fog-of-War matrix, 60-second verification bounties, and five plain-labeled health checks.",
  },
  {
    id: "isolated-pr",
    badge: "Safety Gate",
    tone: "gold",
    name: "AI Desktop Bundle & Isolated PR Gate",
    focus: "Generate stored ZIP bundles for 8 supported AI desktop apps with local Builder MCP approval required before staging a pull request.",
  },
];

export const PRICING_TIERS: readonly PricingTier[] = [
  {
    id: "single",
    badge: "Single Teammate",
    tone: "gold",
    featured: true,
    name: "Resourzeus in Colympus",
    price: SALE.price,
    cadence: "once · Mac or Windows",
    highlights: [
      "Mac App Store & Microsoft Store",
      "Guided $0 Workers Static Assets & /mcp",
      "Live Fog-of-War matrix & 5 health shields",
      `One-click ZIP export for ${AI_APPS.length} AI desktop apps`,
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
      "Includes Resourzeus + 9 other AI teammates",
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
      "16 automated schema & safety checks",
      "Stateless Worker & Streamable HTTP /mcp",
      "Run CLI build & Wrangler manually",
    ],
    ctaLabel: "Download free for Linux",
    ctaHref: RESOURZEUS_RELEASE_LINUX,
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
  if (problem) throw new Error(`/resourzeus-app/: ${problem} (lib/resourzeus-app/resourzeus-app.ts)`);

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
      note: "Resourzeus is not a standalone app. Unlock Resourzeus inside Colympus once the Mac App Store and Microsoft Store listings open. Free open-source Linux packages and source code are live on GitHub today.",
      options,
      noindex: true,
    };
  }
  return {
    mode: c.mode,
    kicker: "Desktop app",
    pending: null,
    note: "Download Colympus from your store, unlock Resourzeus inside Colympus, and launch an exhaustive resource directory on your own Cloudflare and GitHub accounts.",
    options,
    noindex: false,
  };
}

export const STORE_NOTES = [
  "One purchase per store. Apple handles Mac App Store refunds; Microsoft handles Microsoft Store refunds.",
] as const;

export const COMPARE: readonly { row: string; app: string; free: string }[] = [
  { row: "Computers", app: "Mac and Windows", free: "Free Linux desktop release (.AppImage and .deb)" },
  { row: "Install", app: "Unlock inside Colympus via Mac App Store or Microsoft Store", free: "Download free Linux v1.0.0 release or build from source" },
  { row: "Cloudflare edge", app: "Guided $0 Workers Static Assets and /mcp deployment", free: "Run CLI build and Wrangler manually" },
  { row: "Atlas coverage", app: "Live Fog-of-War matrix, 5 health shields, and 60s verification queue", free: "Run atlas audit CLI command" },
  { row: "Desktop AI sync", app: "One-click ZIP export for 8 desktop AI apps plus open-weight tools", free: "Configure desktop MCP clients manually" },
  { row: "Updates", app: `Every ${SALE.updates} update via Colympus in your app store`, free: "Pull from GitHub" },
  { row: "Price", app: `${SALE.price} once inside Colympus, or ${PRICING.fullTeamPack} Full Team Pack`, free: "Free (Apache-2.0)" },
];

export const NEEDS: readonly { what: string; why: string }[] = [
  {
    what: "A free Cloudflare account",
    why: "Hosts your static directory site and stateless /mcp endpoint within the Cloudflare free tier",
  },
  {
    what: "A public GitHub repository",
    why: "Stores verified YAML records, runs weekly link checks, and opens pull requests you approve",
  },
  {
    what: `One desktop AI app (${AI_APPS.join(", ")})`,
    why: "Queries your directory over Streamable HTTP MCP or proposes vetted updates locally",
  },
];

export const OWN_ACCOUNT = {
  title: "Your directory data, domain, and secrets stay yours",
  note: "Tokens live only inside your operating system keyring, and nothing pushes or deploys until you click Approve.",
} as const;

export interface InstallStep {
  title: string;
  text: string;
  code?: string;
}

export const INSTALL_STEPS: readonly InstallStep[] = [
  { title: "Get the app", text: `Download the Colympus app free ($0) on Mac App Store or Microsoft Store and unlock Resourzeus inside Colympus (${SALE.price} once, or ${PRICING.fullTeamPack} Full Team Pack), or get Linux free.` },
  { title: "Pick a topic pack", text: "Initialize Startups, Investors, Sponsors, or a Custom schema with safety checks enabled." },
  { title: "Clear Fog-of-War gaps", text: "Fill uncharted category-by-region cells using 60-second verification checks and the 5 health shields." },
  { title: "Connect Cloudflare & GitHub", text: "Sign in with OAuth PKCE and Device Flow; approve every branch and pull request in the isolated gate." },
  { title: "Pair your AI desktop app", text: "Export native configurations for 8 AI desktop clients and local open-weight models.", code: "https://<your-directory>.workers.dev/mcp" },
  { title: "Launch & Share", text: "Publish your static site and share your verified directory across every connected AI assistant." },
];
