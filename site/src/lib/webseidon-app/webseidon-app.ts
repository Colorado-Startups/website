// /webseidon-app/: the facts the Webseidon App page shows, and its store sale switch.
//
// Webseidon is the free, open-source website-building AI agent (Colorado-Startups/webseidon).
// Webseidon App is the desktop store app for Mac and Windows, built in private
// Colorado-Startups/webseidon-app ($99.99 unlock inside Colympus on Mac App Store and Microsoft Store, or $499.99 Full Team Pack).
// No Linux build, no Flathub listing, and no Stripe checkout.
// Tracked under Colorado-Startups/website#230 (store toggle #232, Brand lock bump #231).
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
  "Webseidon builds and ships Astro sites on $0 Cloudflare Workers with Remote /mcp. Nothing deploys until you click Approve. Unlock in Colympus.";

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

export const WEBSEIDON_REPO = "https://github.com/Colorado-Startups/webseidon";
export const WEBSEIDON_RELEASES = `${WEBSEIDON_REPO}/releases`;
export const WEBSEIDON_STUDIO = "https://webseidon-game.coloradostartups.workers.dev";
export const WEBSEIDON_WIKI = `${WEBSEIDON_REPO}/wiki`;

/** Webseidon's entry from the brand release, word for word (lib/agents/agents.ts). */
export function webseidonAgent() {
  const webseidon = PROJECT_AGENTS.find((a) => a.repoUrl === WEBSEIDON_REPO);
  if (!webseidon) throw new Error(`/webseidon-app/: no AI agent project with repo ${WEBSEIDON_REPO} (lib/agents/agents.ts)`);
  return webseidon;
}

export const WEBSEIDON_DISCLOSURE = webseidonAgent().disclosure;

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
  summary: `Works with all ${AI_APPS.length} supported AI desktop hosts over Remote /mcp on free Cloudflare Workers and Static Assets.`,
  guardrail:
    "China-hosted platforms are excluded by data-sovereignty policy so your site repository, Cloudflare tokens, and Harbor snapshots stay in approved jurisdictions.",
};

export const HIGHLIGHTS: readonly HighlightCard[] = [
  {
    id: "harbor-classes",
    badge: "Site Classes",
    tone: "gold",
    name: "Four Astro Site Classes",
    focus: "Start from Harbor Folio, Launch Beacon, Atlas Wiki, or Signal Gate with accessible tokens and fast edge builds.",
  },
  {
    id: "cloudflare-edge",
    badge: "$0 Edge",
    tone: "copper",
    name: "No-Card Cloudflare Workers",
    focus: "Guided PKCE deployment to Cloudflare Workers + Static Assets paired with a live Remote /mcp endpoint.",
  },
  {
    id: "harbor-audits",
    badge: "Quality Gate",
    tone: "sky",
    name: "3D Harbor Audits & Previews",
    focus: "Inspect Lighthouse, CSP hardening, and mobile layouts before you click Approve to ship.",
  },
];

export const PRICING_TIERS: readonly PricingTier[] = [
  {
    id: "single",
    badge: "Single Teammate",
    tone: "gold",
    featured: true,
    name: "Webseidon in Colympus",
    price: SALE.price,
    cadence: "once · Mac or Windows",
    highlights: [
      "Mac App Store & Microsoft Store",
      "Guided $0 Cloudflare PKCE & GitHub Device Flow",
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
      "Includes Webseidon + 9 other AI teammates",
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
      "Live 3D Web Studio in your browser",
      "Full Astro starter & Remote /mcp Worker",
      "Manual wrangler & MCP config setup",
    ],
    ctaLabel: "Download free for Linux",
    ctaHref: WEBSEIDON_RELEASES,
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
  if (problem) throw new Error(`/webseidon-app/: ${problem} (lib/webseidon-app/webseidon-app.ts)`);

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
      note: "Webseidon is not a standalone app. Unlock Webseidon inside Colympus once the Mac App Store and Microsoft Store listings open. Free Webseidon on GitHub is open today.",
      options,
      noindex: true,
    };
  }
  return {
    mode: c.mode,
    kicker: "Desktop app",
    pending: null,
    note: "Download Colympus from your store, unlock Webseidon inside Colympus, and publish on your own Cloudflare account.",
    options,
    noindex: false,
  };
}

export const STORE_NOTES = [
  "One purchase per store. Apple handles Mac App Store refunds; Microsoft handles Microsoft Store refunds.",
] as const;

export const COMPARE: readonly { row: string; app: string; free: string }[] = [
  { row: "Computers", app: "Mac and Windows", free: "Linux (.AppImage / .deb, Apache-2.0), web studio, or git" },
  { row: "Install", app: "Unlock inside Colympus via Mac App Store or Microsoft Store", free: "3D Web Studio, Linux .AppImage / .deb, or CLI" },
  { row: "Cloudflare edge", app: "Guided $0 PKCE setup with Direct Upload", free: "Run wrangler commands manually" },
  { row: "GitHub repository", app: "Guided Device Flow repo creation", free: "Set up repo and CI manually" },
  { row: "Remote /mcp", app: "One-click Streamable HTTP /mcp pairing + ZIP pack", free: "Configure desktop MCP clients manually" },
  { row: "Updates", app: `Every ${SALE.updates} update via Colympus in your app store`, free: "Pull from GitHub" },
  { row: "Price", app: `${SALE.price} once inside Colympus, or ${PRICING.fullTeamPack} Full Team Pack`, free: "Free (Apache-2.0)" },
];

export const NEEDS: readonly { what: string; why: string }[] = [
  {
    what: "A free Cloudflare account",
    why: "Hosts your Astro site, Static Assets, and Remote /mcp Worker at $0",
  },
  {
    what: "A free GitHub account",
    why: "Stores your site repository, Harbor snapshots, and deploy checks",
  },
  {
    what: `One desktop AI app (${AI_APPS.join(", ")})`,
    why: "Connects to your live site /mcp endpoint for design, speed, and copy checks",
  },
];

export const OWN_ACCOUNT = {
  title: "Your site and data stay yours",
  note: "Your website code, Cloudflare account, GitHub repo, and Harbor snapshots stay on your own accounts. Colorado Startups never hosts or touches your site data.",
} as const;

export interface InstallStep {
  title: string;
  text: string;
  code?: string;
}

export const INSTALL_STEPS: readonly InstallStep[] = [
  { title: "Get the app", text: `Download the Colympus app free ($0) on Mac App Store or Microsoft Store and unlock Webseidon inside Colympus (${SALE.price} once, or ${PRICING.fullTeamPack} Full Team Pack).` },
  { title: "Pick a Site Class", text: "Choose Harbor Folio, Launch Beacon, Atlas Wiki, or Signal Gate (20% Voyage starts lit)." },
  { title: "Connect Cloudflare", text: "Sign in with Cloudflare PKCE ($0 No-Card Free Workers + Static Assets)." },
  { title: "Connect GitHub", text: "Approve GitHub Device Flow to create and seed your repository automatically." },
  { title: "Pair your AI desktop app", text: "Export the setup ZIP or paste your site's Streamable HTTP /mcp URL.", code: "https://<your-site>.workers.dev/mcp" },
  { title: "Approve & Publish", text: "Review your preview and click Approve before your site or Worker goes live." },
];
