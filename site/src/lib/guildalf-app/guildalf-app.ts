// /guildalf-app/: the facts the Guildalf App page shows, and its store sale switch.
//
// Guildalf is the free, open-source community platform (Colorado-Startups/guildalf).
// Guildalf App is the desktop store app for Mac and Windows, built in private
// Colorado-Startups/guildalf-pro ($99.99 unlock inside Colympus on Mac App Store and Microsoft Store, or $499.99 Full Team Pack).
// Free Linux builds (.AppImage and .deb) publish from Colorado-Startups/guildalf releases.
// No Flathub listing and no Stripe checkout.
// Tracked under Colorado-Startups/website#243 and Colorado-Startups/guildalf-pro#3.
import type { AiHostGroup, HighlightCard, HostArchitecture, PricingTier } from "../../components/colympus/character-app";
import { PRICING } from "../colympus/colympus";
import { PROJECT_AGENTS } from "../agents/agents";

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
  "Guildalf runs open-source founder forums and Sparks karma on $0 Cloudflare Workers with Remote /mcp. Nothing deploys without Approve. In Colympus.";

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

export const GUILDALF_REPO = "https://github.com/Colorado-Startups/guildalf";
export const GUILDALF_RELEASES = `${GUILDALF_REPO}/releases`;
export const GUILDALF_DEMO = "https://guildalf-demo.coloradostartups.workers.dev";
export const GUILDALF_WIKI = `${GUILDALF_REPO}/wiki`;

/** Guildalf's entry from the brand release, word for word (lib/agents/agents.ts). */
export function guildalfAgent() {
  const guildalf = PROJECT_AGENTS.find((a) => a.repoUrl === GUILDALF_REPO);
  if (!guildalf) throw new Error(`/guildalf-app/: no AI agent project with repo ${GUILDALF_REPO} (lib/agents/agents.ts)`);
  return guildalf;
}

export const GUILDALF_DISCLOSURE = guildalfAgent().disclosure;

export const AI_APPS = [
  "Claude",
  "Antigravity",
  "OpenCode",
  "Devin",
  "Zed",
  "Goose",
  "Copilot",
  "Gemini",
  "LM Studio",
  "AnythingLLM",
  "open-weight models",
] as const;

export const AI_HOST_GROUPS: readonly AiHostGroup[] = [
  {
    id: "desktop-frontier",
    label: "Desktop & Frontier AI",
    tone: "copper",
    hosts: ["Claude", "Antigravity", "Gemini"],
  },
  {
    id: "ide-enterprise",
    label: "IDE, CLI & Enterprise",
    tone: "sky",
    hosts: ["OpenCode", "Devin", "Zed", "Goose", "Copilot"],
  },
  {
    id: "local-open-weight",
    label: "Local Open-Weight",
    tone: "pine",
    hosts: ["LM Studio", "AnythingLLM", "open-weight models"],
  },
];

export const HOST_ARCHITECTURE: HostArchitecture = {
  summary: `Works with all ${AI_APPS.length} supported AI desktop hosts over Remote /mcp on free Cloudflare Workers, D1, and R2.`,
  guardrail:
    "China-hosted platforms are excluded by data-sovereignty policy so your community forum, member records, and webhooks stay in approved jurisdictions.",
};

export const HIGHLIGHTS: readonly HighlightCard[] = [
  {
    id: "peer-halls",
    badge: "Community",
    tone: "gold",
    name: "L0-L5 Peer Halls & Tiers",
    focus: "Structured founder halls, transparent trust levels, and FTS5 search running on your own Cloudflare D1 database.",
  },
  {
    id: "sparks-karma",
    badge: "Engagement",
    tone: "copper",
    name: "30-Day Sparks Karma",
    focus: "Signed GitHub merged-PR webhooks and community contributions award resetting 30-day Sparks automatically.",
  },
  {
    id: "remote-mcp",
    badge: "AI Native",
    tone: "sky",
    name: "Remote /mcp & Bridges",
    focus: "Connect desktop AI tools over Streamable HTTP /mcp with optional Discourse bridge and 8 built-in trophies.",
  },
];

export const PRICING_TIERS: readonly PricingTier[] = [
  {
    id: "single",
    badge: "Single Teammate",
    tone: "gold",
    featured: true,
    name: "Guildalf in Colympus",
    price: SALE.price,
    cadence: "once · Mac or Windows",
    highlights: [
      "Mac App Store & Microsoft Store",
      "Guided Workers, D1, R2 & webhook setup",
      `Every ${SALE.updates} update inside Colympus`,
      `One-click /mcp pairing for ${AI_APPS.length} AI hosts`,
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
      "Includes Guildalf + 9 other AI teammates",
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
      "Free Linux .AppImage and .deb releases",
      "Live public sandbox with FTS5 search",
      "Full forum engine & Remote /mcp Worker",
      "Manual D1, R2 & webhook setup",
    ],
    ctaLabel: "Download free for Linux",
    ctaHref: GUILDALF_RELEASES,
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
  if (problem) throw new Error(`/guildalf-app/: ${problem} (lib/guildalf-app/guildalf-app.ts)`);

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
      note: "Guildalf is not a standalone app. Unlock Guildalf inside Colympus once the Mac App Store and Microsoft Store listings open. Free Guildalf on GitHub is open today.",
      options,
      noindex: true,
    };
  }
  return {
    mode: c.mode,
    kicker: "Desktop app",
    pending: null,
    note: "Download Colympus from your store, unlock Guildalf inside Colympus, and launch your own community on Cloudflare.",
    options,
    noindex: false,
  };
}

export const STORE_NOTES = [
  "One purchase per store. Apple handles Mac App Store refunds; Microsoft handles Microsoft Store refunds.",
] as const;

export const COMPARE: readonly { row: string; app: string; free: string }[] = [
  { row: "Computers", app: "Mac and Windows", free: "Linux (.AppImage / .deb, Apache-2.0), live demo, or git" },
  { row: "Install", app: "Unlock inside Colympus via Mac App Store or Microsoft Store", free: "Live sandbox, Linux .AppImage / .deb, or CLI" },
  { row: "Cloudflare edge", app: "Guided Workers, D1 database, optional R2, and /mcp setup", free: "Provision D1, optional R2, and migrations manually" },
  { row: "GitHub repository", app: "Guided Device Flow repo creation and webhook wiring", free: "Configure repo and webhooks manually" },
  { row: "Remote /mcp", app: "One-click Streamable HTTP /mcp pairing + ZIP bundle pack", free: "Configure desktop MCP clients manually" },
  { row: "Updates", app: `Every ${SALE.updates} update via Colympus in your app store`, free: "Pull from GitHub" },
  { row: "Price", app: `${SALE.price} once inside Colympus, or ${PRICING.fullTeamPack} Full Team Pack`, free: "Free (Apache-2.0)" },
];

export const NEEDS: readonly { what: string; why: string }[] = [
  {
    what: "A free Cloudflare account",
    why: "Hosts your community Worker, D1 tables, R2 media, and Remote /mcp endpoint at $0",
  },
  {
    what: "A free GitHub account",
    why: "Stores your declarative community blueprint and signed merged-PR webhooks",
  },
  {
    what: `One desktop AI app (${AI_APPS.join(", ")})`,
    why: "Connects to your community /mcp endpoint to browse halls, tiers, and Sparks karma",
  },
];

export const OWN_ACCOUNT = {
  title: "Your community and data stay yours",
  note: "Your forum code, Cloudflare Workers, D1 database, R2 storage, GitHub repo, and member data stay on your own accounts. Colorado Startups never hosts or touches your community data.",
} as const;

export interface InstallStep {
  title: string;
  text: string;
  code?: string;
}

export const INSTALL_STEPS: readonly InstallStep[] = [
  { title: "Get the app", text: `Download the Colympus app free ($0) on Mac App Store or Microsoft Store and unlock Guildalf inside Colympus (${SALE.price} once, or ${PRICING.fullTeamPack} Full Team Pack).` },
  { title: "Pick your halls and tiers", text: "Customize L0-L5 progression bands, peer halls, and resetting 30-day Sparks rules." },
  { title: "Connect Cloudflare", text: "Deploy your Worker, D1 schema migrations, and R2 bucket on your own Cloudflare account." },
  { title: "Connect GitHub", text: "Link your repository and webhook secret so merged open-source PRs award Sparks automatically." },
  { title: "Pair your AI desktop app", text: "Copy or auto-write your community Streamable HTTP /mcp endpoint config.", code: "https://<your-community>.workers.dev/mcp" },
  { title: "Approve & Publish", text: "Review your community preview and click Approve before your forum goes live." },
];
