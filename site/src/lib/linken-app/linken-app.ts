// /linken-app/: the facts the Linken App page shows, and its store checkout switch.
//
// Linken is the free, open-source LinkedIn agent (Colorado-Startups/linken).
// Linken App is the Linken desktop app for Mac and Windows, which
// Colorado Startups sells and builds in the private Colorado-Startups/linken-app.
// Paul's 2026-12-11 decisions (Colorado-Startups/linken-app#226#issuecomment-7642858518)
// lock Mac App Store + Microsoft Store at $99.99 unlock inside Colympus (or $499.99 Full Team Pack) (Merchant of Record,
// 15% store fee), verified $0 open-source Linux source on GitHub,
// 14 verified AI desktop hosts over one shared /mcp + SKILL.md + server.json,
// 3 Adventures, and the 4-Step Setup Quest Wizard.
//
// STORES holds the two paid listings; each is a placeholder ("") until the owner
// publishes it. CHECKOUT.mode stays "closed" until Apple and Microsoft Store URLs
// are live. Per owner decision (2026-12-22), /linken-app/ is indexable and in the
// sitemap now (matching /colympus/).
import { PRICING } from "../colympus/colympus";
import { PROJECT_AGENTS } from "../agents/agents";

export type CheckoutMode = "closed" | "live";

export interface Checkout {
  mode: CheckoutMode;
}

/**
 * Closed until the owner publishes the Mac App Store and Microsoft Store URLs.
 */
export const CHECKOUT: Checkout = { mode: "closed" };

export const SALE = {
  price: PRICING.teammateIap,
  updates: "1.x",
} as const;

export const META_DESCRIPTION =
  "Linken is a human-in-the-loop LinkedIn AI agent for 14 desktop AI hosts. Nothing posts until you click Publish. Unlock inside Colympus or free Linux OSS.";

export type Os = "mac" | "windows";

export interface Store {
  os: Os;
  computer: string;
  store: string;
  /** How the app comes, in a line. */
  how: string;
  /** The listing link's words, once it shows. */
  action: string;
  /** The store listing. "" is a placeholder until the owner publishes it. */
  url: string;
}

export const STORES: readonly Store[] = [
  { os: "mac", computer: "Mac", store: "Mac App Store", how: `${SALE.price} unlock inside Colympus on the Mac App Store`, action: "Download on the Mac App Store", url: "" },
  { os: "windows", computer: "Windows", store: "Microsoft Store", how: `${SALE.price} unlock inside Colympus on the Microsoft Store`, action: "Get it from the Microsoft Store", url: "" },
];

/**
 * Each store's listing link, as each store shapes it: apps.apple.com/.../id
 * with Apple's numeric id (and Apple's optional ?mt=12), and
 * apps.microsoft.com/detail/ with the 12-character Store ID.
 * No other query string: strip one before pasting a link.
 */
const STORE_LINK: Record<Os, RegExp> = {
  mac: /^https:\/\/apps\.apple\.com\/([a-z]{2}\/)?app\/([a-z0-9-]+\/)?id\d+(\?mt=12)?$/,
  windows: /^https:\/\/apps\.microsoft\.com\/detail\/[0-9A-Za-z]{12}$/,
};

/** A store link still waiting on its listing. */
export const isPlaceholder = (s: Store) => s.url === "";

/** Why a store link is wrong, or null when it is right or still a placeholder. */
export function storeProblem(s: Store): string | null {
  if (isPlaceholder(s)) return null;
  return STORE_LINK[s.os].test(s.url)
    ? null
    : `the ${s.store} link is not a ${s.store} listing (strip any query string): ${s.url}`;
}

export const LINKEN_REPO = "https://github.com/Colorado-Startups/linken";
export const LINKEN_LINUX_SOURCE = LINKEN_REPO;
export const LINKEN_SETUP = `${LINKEN_REPO}/blob/main/docs/setup.md`;
export const LINKEN_SERVER_ID = "io.github.Colorado-Startups/linken";
export const CLAUDE_DOWNLOAD = "https://claude.ai/download";

export interface BuyOption {
  os: Os;
  computer: string;
  how: string;
  /** The store listing and its words, or null while the sale is not live. */
  store: { href: string; label: string } | null;
}

export interface BuyState {
  mode: CheckoutMode;
  kicker: string;
  /** Shown in place of the links while the sale is closed, or null. */
  pending: string | null;
  note: string;
  /** Mac and Windows store options, in that order. */
  options: BuyOption[];
  /** Indexable now (matching /colympus/) per owner decision 2026-12-22. */
  noindex: boolean;
}

/**
 * What the Buy panel shows for a checkout setting and the store links. Throws
 * on a wrong one, so the build stops.
 */
export function buyState(c: Checkout = CHECKOUT, stores: readonly Store[] = STORES): BuyState {
  const problem =
    stores.map(storeProblem).find((p) => p !== null) ??
    (c.mode === "live" && stores.some(isPlaceholder)
      ? `a live sale needs every store link; still a placeholder: ${stores
          .filter(isPlaceholder)
          .map((s) => s.store)
          .join(", ")}`
      : null);
  if (problem) throw new Error(`/linken-app/: ${problem} (lib/linken-app/linken-app.ts)`);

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
      note: "Linken is not a standalone app. Unlock Linken inside Colympus once the Mac App Store and Microsoft Store listings open. Verified $0 open-source Linux source is available on GitHub today. No packaged Linux installer is offered.",
      options,
      noindex: false,
    };
  }
  return {
    mode: c.mode,
    kicker: "Desktop app",
    pending: null,
    note: "Download Colympus from the Mac App Store or Microsoft Store, unlock Linken inside Colympus, then deploy your own Linken Worker on Cloudflare.",
    options,
    noindex: false,
  };
}

/** One purchase per store, Merchant of Record refund handling, and free Linux OSS. */
export const STORE_NOTES = [
  "One purchase per store. A Mac and a Windows PC each need their own.",
  "Apple and Microsoft serve as Merchant of Record (15% store fee, source: Apple and Microsoft store terms) and handle refunds for their stores. Linux is $0 open source on GitHub with no paid unlock.",
] as const;

/** Linken's line from the brand, word for word, and its note (lib/agents/agents.ts). */
export function linkenAgent() {
  const linken = PROJECT_AGENTS.find((a) => a.repoUrl === LINKEN_REPO);
  if (!linken) throw new Error(`/linken-app/: no AI agent project with repo ${LINKEN_REPO} (lib/agents/agents.ts)`);
  return linken;
}

/** All 14 verified AI desktop hosts supported over one shared /mcp, SKILL.md, and server.json. */
export const AI_APPS = [
  "Claude Desktop, Cowork & Code", "OpenAI ChatGPT & Codex", "xAI Grok Build",
  "Antigravity & Gemini", "Microsoft 365 Copilot", "GitHub Copilot", "Devin Desktop",
  "Cursor", "Windsurf", "Zed", "OpenCode", "Goose", "Ollama", "LM Studio & AnythingLLM",
] as const;

export interface AiHostGroup {
  id: string;
  label: string;
  tone: "copper" | "sky" | "pine";
  hosts: readonly string[];
}

export const AI_HOST_GROUPS: readonly AiHostGroup[] = [
  {
    id: "desktop-frontier",
    label: "Desktop & Frontier AI",
    tone: "copper",
    hosts: [
      "Claude Desktop, Cowork & Code",
      "OpenAI ChatGPT & Codex",
      "xAI Grok Build",
      "Antigravity & Gemini",
    ],
  },
  {
    id: "ide-enterprise",
    label: "IDE, CLI & Enterprise",
    tone: "sky",
    hosts: [
      "Microsoft 365 Copilot",
      "GitHub Copilot",
      "Devin Desktop",
      "Cursor",
      "Windsurf",
      "Zed",
      "OpenCode",
      "Goose",
    ],
  },
  {
    id: "local-open-weight",
    label: "Local Open-Weight",
    tone: "pine",
    hosts: [
      "Ollama",
      "LM Studio & AnythingLLM",
    ],
  },
];

export const HOST_ARCHITECTURE = {
  summary: `All ${AI_APPS.length} verified AI desktop hosts share one /mcp endpoint, one SKILL.md, and one server.json (${LINKEN_SERVER_ID}).`,
  guardrail:
    "China-hosted platforms are excluded by data-sovereignty policy so your LinkedIn tokens, exports, and drafts never leave approved jurisdictions.",
} as const;

export interface Adventure {
  id: string;
  tag: string;
  badge: string;
  tone: "gold" | "copper" | "sky";
  name: string;
  focus: string;
}

export const ADVENTURES: readonly Adventure[] = [
  {
    id: "personal",
    tag: "Adventure 1",
    badge: "Personal",
    tone: "gold",
    name: "Adventure 1: Personal Profile",
    focus: "Draft posts, reply to comments, clear your inbox, and reconnect with allies at paced limits behind your Publish click.",
  },
  {
    id: "company",
    tag: "Adventure 2",
    badge: "Organization",
    tone: "copper",
    name: "Adventure 2: Company Page",
    focus: "Run Company Pages in Terms-safe guided mode or API-ready mode with pillar scoring, comment triage, and analytics sync.",
  },
  {
    id: "group",
    tag: "Adventure 3",
    badge: "Community",
    tone: "sky",
    name: "Adventure 3: Group Citadel",
    focus: "Review group join requests and audit member fit locally from visible cards with pace caps and human click approval.",
  },
];

export interface SetupQuest {
  step: string;
  title: string;
  summary: string;
}

export const SETUP_QUESTS: readonly SetupQuest[] = [
  {
    step: "Quest 1",
    title: "14 Verified AI Hosts",
    summary: `Pick any of the ${AI_APPS.length} verified AI desktop hosts over one shared /mcp endpoint, SKILL.md, and server.json (${LINKEN_SERVER_ID}).`,
  },
  {
    step: "Quest 2",
    title: "GitHub App Vault",
    summary: "Connect your private GitHub App Vault so your voice guide, rater rules, and drafts live in your repository.",
  },
  {
    step: "Quest 3",
    title: "Buyer Cloudflare Worker + Auto-Pair",
    summary: "Deploy your own free Cloudflare Worker and auto-pair your desktop AI host with your Streamable HTTP /mcp address.",
  },
  {
    step: "Quest 4",
    title: "LinkedIn 1-Click PKCE",
    summary: "Authorize LinkedIn with 1-Click PKCE into your Cloudflare secret store. Nothing posts until you click Publish.",
  },
];

export interface PricingTier {
  id: string;
  badge: string;
  tone: "gold" | "copper" | "pine";
  featured?: boolean;
  name: string;
  price: string;
  cadence: string;
  highlights: readonly string[];
  ctaLabel: string;
  ctaHref: string;
  ctaVariant: "primary" | "secondary" | "stone";
}

export const PRICING_TIERS: readonly PricingTier[] = [
  {
    id: "single",
    badge: "Single Teammate",
    tone: "gold",
    featured: true,
    name: "Linken in Colympus",
    price: SALE.price,
    cadence: "once · Mac or Windows",
    highlights: [
      "Mac App Store & Microsoft Store",
      "4-Step Setup Quest Wizard & 1-Click PKCE",
      "No Node.js needed; every 1.x update",
      "All 3 Adventures & 14 verified AI hosts",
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
      "Includes Linken + 9 other AI teammates",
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
    cadence: "free source on GitHub",
    highlights: [
      "Build from source (Node 26, manual setup)",
      "Same /mcp, SKILL.md & 3 Adventures",
      "Renew manual token every 60 days",
      "No packaged Linux installer is offered.",
    ],
    ctaLabel: "Linux source ($0)",
    ctaHref: LINKEN_LINUX_SOURCE,
    ctaVariant: "stone",
  },
];

/**
 * Free Linken beside Linken App.
 */
export const COMPARE: readonly { row: string; app: string; free: string }[] = [
  { row: "Computers", app: "Mac and Windows", free: "Free Apache-2.0 Linux source, plus Mac from source" },
  { row: "Install", app: "Unlock inside Colympus via Mac App Store or Microsoft Store", free: "Build Linux from source with the setup guide" },
  { row: "Node.js", app: "Not needed", free: "Install Node 26 yourself" },
  { row: "Where it runs", app: "Your own free Cloudflare Worker and GitHub App Vault", free: "Your own machine or self-deployed Worker" },
  { row: "AI platforms", app: "14 verified AI desktop hosts via /mcp, SKILL.md, and server.json", free: "Same shared /mcp, SKILL.md, and server.json, configured by hand" },
  { row: "Setup wizard", app: "4-Step Setup Quest Wizard with 1-Click PKCE and Auto-Pair", free: "Follow the manual setup guide" },
  { row: "Adventures", app: "Personal Profile, Company Page, and Group Citadel", free: "Personal Profile, Company Page, and Group Citadel" },
  { row: "Updates", app: `Every ${SALE.updates} update via Colympus in your app store`, free: "Pull from GitHub" },
  { row: "Price", app: `${SALE.price} once inside Colympus, or ${PRICING.fullTeamPack} Full Team Pack`, free: "$0 (Free, Apache-2.0)" },
];

export interface Need {
  what: string;
  why: string;
  /** A link to get it, when the site may offer one (01_doctrine/ai_recommend.yaml). */
  href?: string;
  link?: string;
}

export const NEEDS: readonly Need[] = [
  { what: "A LinkedIn account", why: "Authorizes with 1-Click PKCE and holds every action behind your Publish click" },
  { what: "A free Cloudflare account", why: "Your own Linken Worker and Streamable HTTP /mcp endpoint run there at $0" },
  { what: "A GitHub account for your App Vault", why: "Stores your voice guide, rater rules, and drafts inside your own private repository" },
  { what: "One of the 14 verified AI hosts", why: `Connects over the shared /mcp endpoint, SKILL.md, and server.json (${LINKEN_SERVER_ID})`, href: CLAUDE_DOWNLOAD, link: "Get Claude" },
];

export const OWN_ACCOUNT = {
  title: "Your data is yours",
  note: "Your Linken Worker, GitHub App Vault, LinkedIn token, and drafts stay on your own accounts. Colorado Startups never sees them, and China-hosted platforms are excluded.",
} as const;

export interface InstallStep {
  title: string;
  text: string;
  /** A command or prompt to show in code type, when the step has one. */
  code?: string;
}

export const INSTALL_STEPS: readonly InstallStep[] = [
  { title: "Get Linken App", text: `Download the Colympus app free ($0) on the Mac App Store or Microsoft Store and unlock Linken inside Colympus (${SALE.price} once, or ${PRICING.fullTeamPack} Full Team Pack).` },
  { title: "Quest 1: Pick your AI host", text: `Choose any of the ${AI_APPS.length} verified AI desktop hosts. All share one /mcp endpoint, SKILL.md, and server.json (${LINKEN_SERVER_ID}).` },
  { title: "Quest 2: Connect GitHub App Vault", text: "Connect your private GitHub App Vault so your voice guide, rater rules, and drafts stay in your repository." },
  { title: "Quest 3: Deploy Cloudflare Worker + Auto-Pair", text: "Sign in to your free Cloudflare account. Linken deploys your Worker and auto-pairs your desktop AI host." },
  { title: "Quest 4: LinkedIn 1-Click PKCE", text: "Complete LinkedIn 1-Click PKCE OAuth. Your token is saved as an encrypted secret on your Cloudflare account, never with us." },
  { title: "Verify with linken_status", text: "Ask your AI host to check the connection. Nothing posts until you click Publish.", code: "Call linken_status" },
];

export const LINUX_INSTALL_STEPS: readonly InstallStep[] = [
  { title: "Build Linux from source with the setup guide", text: "Use the verified $0 Apache-2.0 source on GitHub. No packaged Linux installer is offered." },
  { title: "Create your LinkedIn app and token", text: "Follow the Linken setup guide to install the local helper, create your LinkedIn developer app, and store your manual token." },
  { title: "Pair your AI host and verify", text: "Point one of the 14 verified AI hosts at your MCP config, then verify. Renew your manual token every 60 days.", code: "Call linken_status" },
];
