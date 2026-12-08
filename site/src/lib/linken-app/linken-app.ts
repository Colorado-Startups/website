// /linken-app/: the facts the Linken App page shows, and its one checkout switch.
//
// Linken is the free, open-source LinkedIn agent (Colorado-Startups/linken).
// Linken App is the Linken desktop app for Mac, Windows and Linux, which
// Colorado Startups sells and builds in the private Colorado-Startups/linken-pro.
// That repo's docs/brief.md is the home of these facts (the owner's decisions
// of 2026-11-13 and 2026-12-07); it wins over this file.
//
// Where it sells (owner, 2026-12-07): the Mac App Store and the Microsoft
// Store at $99 each, and Linux as a free Flathub listing that a $99 Stripe
// purchase unlocks. STORES holds the three listings; each is a placeholder
// ("") until the owner publishes it.
//
// CHECKOUT is the switch for the whole sale. "closed" shows "Sales open soon",
// shows no store or checkout link, and keeps the page out of search. "test"
// points the Linux button at a Stripe test-mode Payment Link, which charges no
// card; the stores have no test mode, so their links stay hidden. "live" shows
// every link, and only the owner's yes to live selling sets it (linken-pro#76).
// The build stops on a link that does not match its mode or its store, and on
// a live sale with a placeholder left.
import { PROJECT_AGENTS } from "../agents/agents";

export type CheckoutMode = "closed" | "test" | "live";

export interface Checkout {
  mode: CheckoutMode;
  /** A Stripe Payment Link (https://buy.stripe.com/...), empty while closed. */
  url: string;
}

/**
 * Closed until the owner switches the sale on: no early access and no
 * pre-orders (linken-pro docs/brief.md, "When sales open", owner 2026-12-07).
 */
export const CHECKOUT: Checkout = { mode: "closed", url: "" };

/** linken-pro docs/brief.md, "The sale" (owner, 2026-11-13 and 2026-12-07). */
export const SALE = {
  price: "$99",
  /** On Stripe sales only. Store sales follow Apple's and Microsoft's refund processes. */
  refundDays: 30,
  updates: "1.x",
} as const;

export type Os = "mac" | "windows" | "linux";

export interface Store {
  os: Os;
  computer: string;
  store: string;
  /** How the app comes, in a line. */
  how: string;
  /** The listing link's words, once it shows. */
  action: string;
  /** The store listing. "" is a placeholder until the owner publishes it (brief, "Owner's queue"). */
  url: string;
}

/** linken-pro docs/brief.md, "The sale" and "Delivery" (owner, 2026-12-07). */
export const STORES: readonly Store[] = [
  {
    os: "mac",
    computer: "Mac",
    store: "Mac App Store",
    how: `${SALE.price} in the Mac App Store`,
    action: "Download on the Mac App Store",
    url: "",
  },
  {
    os: "windows",
    computer: "Windows",
    store: "Microsoft Store",
    how: `${SALE.price} in the Microsoft Store`,
    action: "Get it from the Microsoft Store",
    url: "",
  },
  {
    os: "linux",
    computer: "Linux",
    store: "Flathub",
    how: `Free on Flathub, then unlocked by a ${SALE.price} purchase through Stripe`,
    action: "Get it on Flathub",
    url: "",
  },
];

/**
 * Each store's listing link, as each store shapes it: apps.apple.com/.../id
 * with Apple's numeric id (and Apple's optional ?mt=12), apps.microsoft.com/
 * detail/ with the 12-character Store ID, and flathub.org/apps/ with the
 * reverse-DNS app id. No other query string: strip one before pasting a link.
 */
const STORE_LINK: Record<Os, RegExp> = {
  mac: /^https:\/\/apps\.apple\.com\/([a-z]{2}\/)?app\/([a-z0-9-]+\/)?id\d+(\?mt=12)?$/,
  windows: /^https:\/\/apps\.microsoft\.com\/detail\/[0-9A-Za-z]{12}$/,
  linux: /^https:\/\/flathub\.org\/apps\/[A-Za-z0-9_-]+(\.[A-Za-z0-9_-]+){2,}$/,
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
export const LINKEN_SETUP = `${LINKEN_REPO}/blob/main/docs/setup.md`;
export const CLAUDE_DOWNLOAD = "https://claude.ai/download";

/** A Stripe Payment Link: test-mode ids start with test_ (docs.stripe.com/payment-links). */
const STRIPE_LINK = /^https:\/\/buy\.stripe\.com\/(test_)?[A-Za-z0-9]+$/;

/** Why a checkout setting is wrong, or null when it is right. */
export function checkoutProblem(c: Checkout): string | null {
  if (c.mode === "closed") return c.url === "" ? null : "a closed checkout has no link";
  const m = STRIPE_LINK.exec(c.url);
  if (!m) return `${c.mode} checkout needs a https://buy.stripe.com/ Payment Link`;
  const isTest = m[1] === "test_";
  if (c.mode === "test" && !isTest) return "test checkout needs a test-mode link (buy.stripe.com/test_...)";
  if (c.mode === "live" && isTest) return "live checkout cannot use a test-mode link";
  return null;
}

export interface BuyOption {
  os: Os;
  computer: string;
  how: string;
  /** The store listing and its words, or null while the sale is not live. */
  store: { href: string; label: string } | null;
  /** Linux only: the Stripe Payment Link for the unlock, or null while closed. */
  checkout: { href: string; label: string } | null;
}

export interface BuyState {
  mode: CheckoutMode;
  kicker: string;
  /** Shown in place of the links while the sale is closed, or null. */
  pending: string | null;
  note: string;
  /** Mac, Windows and Linux, in that order. */
  options: BuyOption[];
  /** Kept out of search until sales open. */
  noindex: boolean;
}

/**
 * What the Buy panel shows for a checkout setting and the store links. Throws
 * on a wrong one, so the build stops.
 */
export function buyState(c: Checkout = CHECKOUT, stores: readonly Store[] = STORES): BuyState {
  const problem =
    checkoutProblem(c) ??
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
      checkout:
        s.os === "linux" && c.mode !== "closed"
          ? { href: c.url, label: live ? `Buy for Linux, ${SALE.price}` : "Try the test checkout" }
          : null,
    }),
  );
  switch (c.mode) {
    case "closed":
      return {
        mode: c.mode,
        kicker: "Sales open soon",
        pending: "Sales open soon",
        note: "Get the newsletter to hear when it opens. Linken itself is free today.",
        options,
        noindex: true,
      };
    case "test":
      return {
        mode: c.mode,
        kicker: "Test checkout",
        pending: null,
        note: "Stripe test mode. No card is charged, and nothing is sold.",
        options,
        noindex: true,
      };
    case "live":
      return {
        mode: c.mode,
        kicker: "Desktop app",
        pending: null,
        note: "The Linux checkout runs on Stripe.",
        options,
        noindex: false,
      };
  }
}

/** One purchase per store, and who refunds what (brief, "The sale"). */
export const STORE_NOTES = [
  "One purchase per store. A Mac and a Windows PC each need their own.",
  `Refunds for ${SALE.refundDays} days on the Linux purchase through Stripe. Apple and Microsoft handle refunds for their stores.`,
] as const;

/** Linken's line from the brand, word for word, and its note (lib/agents/agents.ts). */
export function linkenAgent() {
  const linken = PROJECT_AGENTS.find((a) => a.repoUrl === LINKEN_REPO);
  if (!linken) throw new Error(`/linken-app/: no AI agent project with repo ${LINKEN_REPO} (lib/agents/agents.ts)`);
  return linken;
}

/** The AI apps Linken App works with on day one (brief, "The product", owner 2026-12-07). */
export const AI_APPS = ["Claude Desktop", "Microsoft 365 Copilot", "Gemini"] as const;

/**
 * Free Linken beside Linken App. App: linken-pro docs/brief.md, "The product",
 * "The sale" and "Design calls". Free: Linken's README and docs/setup.md
 * ("macOS only", Node 26, clone and install.sh).
 */
export const COMPARE: readonly { row: string; app: string; free: string }[] = [
  { row: "Computers", app: "Mac, Windows and Linux", free: "Mac only" },
  { row: "Install", app: "From your computer's app store", free: "Clone, build, run a script" },
  { row: "Node.js", app: "Not needed", free: "Install Node 26 yourself" },
  { row: "Where it runs", app: "Your own free Cloudflare account", free: "Your Mac" },
  { row: "AI apps", app: "Claude Desktop, Microsoft 365 Copilot and Gemini, each by your server's address", free: "Claude and other MCP apps, set up by hand" },
  { row: "LinkedIn setup", app: "The app walks you through it", free: "Follow the setup guide" },
  { row: "Updates", app: `Every ${SALE.updates} update`, free: "Pull from GitHub" },
  { row: "Price", app: `${SALE.price} once`, free: "Free" },
];

export interface Need {
  what: string;
  why: string;
  /** A link to get it, when the site may offer one (01_doctrine/ai_recommend.yaml). */
  href?: string;
  link?: string;
}

/**
 * linken-pro docs/brief.md, "What the buyer needs", row for row, in the
 * buyer's words. The brief cites each row's source.
 */
export const NEEDS: readonly Need[] = [
  {
    what: "A LinkedIn Page you administer, and your own LinkedIn developer app",
    why: "LinkedIn grants posting through a developer app tied to a Page",
  },
  {
    what: "A free Cloudflare account",
    why: "Your own Linken server runs there",
  },
  {
    what: "Claude Desktop, on any plan. The free plan allows one custom connector",
    why: "Claude adds your Linken server as a custom connector by its address, and you sign in",
    href: CLAUDE_DOWNLOAD,
    link: "Get Claude",
  },
  {
    what: "Or Microsoft 365 Copilot, with a work or school account whose admin allows custom apps",
    why: "Copilot reaches tools through an agent with an MCP plugin",
  },
  {
    what: "Or the Gemini app, with a personal Google account, in the US, in English",
    why: "Gemini adds tools by server address, set in the web app",
  },
];

/**
 * The brief's hard rule: the server, the token and the data stay on the
 * buyer's account, never ours. The owner, 2026-12-07: "We don't want to touch
 * their data. Their data is theirs." We keep only the record of the purchase.
 */
export const OWN_ACCOUNT = {
  title: "Your data is yours",
  note: "Your Linken server, your LinkedIn token and your posts stay on your own Cloudflare account. Colorado Startups never sees them. We keep only the record that you bought Linken App.",
} as const;

export interface InstallStep {
  title: string;
  text: string;
  /** A command or prompt to show in code type, when the step has one. */
  code?: string;
}

/**
 * The desktop app's path, from linken-pro docs/brief.md ("The product",
 * "The sale", "Design calls", "Delivery", "The hard rule") and Linken
 * docs/setup.md for the LinkedIn app and token. The brief's design calls stay
 * reversible until launch; change these steps with them.
 */
export const INSTALL_STEPS: readonly InstallStep[] = [
  {
    title: "Get the app",
    text: "On a Mac, from the Mac App Store. On Windows, from the Microsoft Store. On Linux, from Flathub, then unlock it with your purchase.",
  },
  { title: "Open it", text: "Open Linken like any app from your store. It walks you through the rest." },
  {
    title: "Set up your server",
    text: "Sign in to your free Cloudflare account when Linken asks. Linken sets up your own Linken server there.",
  },
  { title: "Make your LinkedIn app", text: "Linken shows each step of making your LinkedIn developer app and its token." },
  {
    title: "Save your token",
    text: "Paste the token into Linken. It saves it as an encrypted secret on your Cloudflare account, never with us.",
  },
  {
    title: "Connect your AI app",
    text: "Linken shows your server's address. Add it to Claude Desktop, Copilot or Gemini, and sign in when it asks.",
  },
  { title: "Check it", text: "Ask your AI app this. It checks the connection.", code: "Call linken_status" },
];
