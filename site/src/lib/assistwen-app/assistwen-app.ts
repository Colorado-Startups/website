// /assistwen-app/: the facts the Assistwen App page shows, and its store sale switch.
//
// Assistwen is the free, open-source sunlit executive assistant for Inbox Zero,
// Chrono Calendar, contacts, and Drive Scrolls (Colorado-Startups/assistwen).
// Assistwen App is the desktop app for Mac and Windows, built in private
// Colorado-Startups/assistwen-pro ($99.99 unlock inside Colympus on Mac App Store and Microsoft Store, or $499.99 Full Team Pack).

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
  "Assistwen runs Inbox Zero, Chrono Calendar, and Drive triage behind SHA-256 Wax Seal approval. Unlock inside Colympus ($99.99 once) or open source.";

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

export const ASSISTWEN_REPO = "https://github.com/Colorado-Startups/assistwen";
export const ASSISTWEN_WIKI = `${ASSISTWEN_REPO}/wiki`;

export const ASSISTWEN_DISCLOSURE =
  "Assistwen is an open-source AI executive assistant project from Colorado Startups. It stages plain-text drafts, calendar slots, contact notes, and Drive Scroll links behind SHA-256 Wax Seal approval with zero autonomous send, delete, or unsubscribe.";

export const AI_APPS = [
  "Antigravity",
  "Gemini",
  "OpenCode",
  "Devin",
  "Goose",
  "Zed",
  "Claude",
  "ChatGPT & Codex",
  "Microsoft 365 Copilot",
  "GitHub Copilot",
  "Grok Build",
  "LM Studio",
  "AnythingLLM",
] as const;

export const AI_HOST_GROUPS: readonly AiHostGroup[] = [
  {
    id: "desktop-frontier",
    label: "Desktop & Frontier AI",
    tone: "copper",
    hosts: ["Antigravity", "Gemini", "Claude", "ChatGPT & Codex", "Grok Build"],
  },
  {
    id: "ide-enterprise",
    label: "IDE, CLI & Enterprise",
    tone: "sky",
    hosts: ["OpenCode", "Devin", "Goose", "Zed", "Microsoft 365 Copilot", "GitHub Copilot"],
  },
  {
    id: "local-open-weight",
    label: "Local Open-Weight",
    tone: "pine",
    hosts: ["LM Studio", "AnythingLLM"],
  },
];

export const HOST_ARCHITECTURE: HostArchitecture = {
  summary: `Works with all ${AI_APPS.length} supported AI desktop hosts over Remote /mcp on free Cloudflare Workers and SQLite Durable Objects.`,
  guardrail:
    "China-hosted platforms are excluded by data-sovereignty policy so your email headers, calendar slots, and OAuth tokens stay in approved jurisdictions.",
};

export const HIGHLIGHTS: readonly HighlightCard[] = [
  {
    id: "mirror-spire",
    badge: "Inbox Zero",
    tone: "gold",
    name: "Mirror Spire 5-Card Hands",
    focus: "Triage high-signal threads in calm five-card hands with HTML email blobs kept off the Cloudflare edge.",
  },
  {
    id: "chrono-calendar",
    badge: "Scheduling",
    tone: "copper",
    name: "Chrono Calendar 3-Chip Slots",
    focus: "Propose crisp three-chip meeting windows across Google Workspace, Microsoft 365, and Apple iCloud.",
  },
  {
    id: "wax-seal",
    badge: "Safety Gate",
    tone: "sky",
    name: "SHA-256 Wax Seal & 10s Recall",
    focus: "Stage plain-text drafts, contact updates, and Drive Scroll links with zero autonomous send or delete.",
  },
];

export const PRICING_TIERS: readonly PricingTier[] = [
  {
    id: "single",
    badge: "Single Teammate",
    tone: "gold",
    featured: true,
    name: "Assistwen in Colympus",
    price: SALE.price,
    cadence: "once · Mac or Windows",
    highlights: [
      "Mac App Store & Microsoft Store",
      "Guided Mirror Spire SQLite DO setup",
      "Native SHA-256 Wax Seal with 10s Recall Undo",
      `${AI_APPS.length} AI desktop host Saved ZIP pack`,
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
      "Includes Assistwen + 9 other AI teammates",
      "Cross-character handoffs & Wax Seal approvals",
      "Local Ollama + optional BYOK OS Keychain",
      "One-time purchase inside Colympus",
    ],
    ctaLabel: "Explore Colympus",
    ctaHref: "/colympus/",
    ctaVariant: "secondary",
  },
  {
    id: "oss",
    badge: "Apache-2.0 OSS",
    tone: "pine",
    name: "Open Source",
    price: "$0",
    cadence: "free source on GitHub",
    highlights: [
      "Clone engine, Worker, HUD & /mcp server",
      "Run local IMAP/CalDAV sync via CLI",
      "Terminal and Web HUD approval queue",
      "Pull updates directly from GitHub",
    ],
    ctaLabel: "Get Assistwen on GitHub",
    ctaHref: ASSISTWEN_REPO,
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
  if (problem) throw new Error(`/assistwen-app/: ${problem} (lib/assistwen-app/assistwen-app.ts)`);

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
      note: "Assistwen is not a standalone app. Unlock Assistwen inside Colympus once the Mac App Store and Microsoft Store listings open. Free Assistwen on GitHub is open today.",
      options,
      noindex: true,
    };
  }
  return {
    mode: c.mode,
    kicker: "Desktop app",
    pending: null,
    note: "Download Colympus from your store, unlock Assistwen inside Colympus, and launch sunlit Inbox Zero, Chrono Calendar, and Drive Scrolls on Cloudflare.",
    options,
    noindex: false,
  };
}

export const STORE_NOTES = [
  "One purchase per store. Apple handles Mac App Store refunds; Microsoft handles Microsoft Store refunds.",
] as const;

export const COMPARE: readonly { row: string; app: string; free: string }[] = [
  { row: "Computers", app: "Mac and Windows", free: "Mac, Windows, or any workstation from git" },
  { row: "Install", app: "Unlock inside Colympus via Mac App Store or Microsoft Store", free: "Clone repo and deploy by hand" },
  { row: "Cloudflare edge", app: "Guided Workers + SQLite Durable Object deployment", free: "Provision Wrangler SQLite DO manually" },
  { row: "Workspace suite", app: "Sandboxed Google, Microsoft 365 & iCloud draft bridge", free: "Run local IMAP/CalDAV sync via CLI" },
  { row: "Remote /mcp", app: "13+ AI desktop client Save ZIP pack & OAuth 2.1 DCR pairing", free: "Run assistwen-connect from npm/git" },
  { row: "Wax Seal", app: "Native SHA-256 plain-text gate with 10s Recall Undo", free: "Terminal/Web HUD approval queue" },
  { row: "Updates", app: `Every ${SALE.updates} update via Colympus in your app store`, free: "Pull from GitHub" },
  { row: "Price", app: `${SALE.price} once inside Colympus, or ${PRICING.fullTeamPack} Full Team Pack`, free: "Free (Apache-2.0)" },
];

export const NEEDS: readonly { what: string; why: string }[] = [
  {
    what: "A free Cloudflare account",
    why: "Hosts your Mirror Spire SQLite Durable Object Worker and Remote /mcp endpoint at $0",
  },
  {
    what: "Your email and workspace account",
    why: "Google Workspace, Microsoft 365, or Apple iCloud messages, contacts, and calendar slots stay under your control",
  },
  {
    what: `One desktop AI app (${AI_APPS.join(", ")})`,
    why: "Connects over OAuth 2.1 DCR + PKCE to draft important replies, schedule slots, manage contacts, and attach Drive Scrolls",
  },
];

export const OWN_ACCOUNT = {
  title: "Your mailbox, calendar, and contacts stay yours",
  note: "Every email header, calendar event, Drive Scroll manifest, and OAuth token stays inside your own OS Keyring and Cloudflare account. Assistwen never stores HTML email blobs or sends mail autonomously.",
} as const;

export interface InstallStep {
  title: string;
  text: string;
  code?: string;
}

export const INSTALL_STEPS: readonly InstallStep[] = [
  { title: "Get the app", text: `Download the Colympus app free ($0) on Mac App Store or Microsoft Store and unlock Assistwen inside Colympus (${SALE.price} once, or ${PRICING.fullTeamPack} Full Team Pack).` },
  { title: "Connect Cloudflare", text: "Authorize your Cloudflare account with PKCE and deploy your $0 Mirror Spire SQLite DO Worker." },
  { title: "Sync workspace", text: "Pair Google Workspace, Microsoft 365, or Apple iCloud via HMAC-signed /link headers and calendars." },
  { title: "Pair your AI desktop app", text: "Export the 13+ AI desktop client Saved ZIP pack or connect any supported desktop client.", code: "https://<your-spire>.workers.dev/mcp" },
  { title: "Triage with Wax Seal", text: "Work 5-card Inbox Zero hands, pick 3-chip Chrono slots, and approve every send with 10s Recall Undo." },
];
