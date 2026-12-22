// /assistwen-app/: the facts the Assistwen App page shows, and its store sale switch.
//
// Assistwen is the free, open-source sunlit executive assistant for Inbox Zero,
// Chrono Calendar, contacts, and Drive Scrolls (Colorado-Startups/assistwen).
// Assistwen App is the desktop app for Mac and Windows, built in private
// Colorado-Startups/assistwen-pro ($99.99 unlock inside Colympus on Mac App Store and Microsoft Store, or $499.99 Full Team Pack).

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
