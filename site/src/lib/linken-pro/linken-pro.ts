// /linken-pro/: the facts the Linken Pro page shows, and its one checkout switch.
//
// Linken is the free, open-source LinkedIn agent (Colorado-Startups/linken).
// Linken Pro is the Linken desktop app for Mac, Windows and Linux, which
// Colorado Startups sells and builds in the private Colorado-Startups/linken-pro.
// That repo's docs/brief.md is the home of these facts (the owner's decisions
// of 2026-11-13 and 2026-12-07); it wins over this file.
//
// CHECKOUT is the switch. "closed" shows "Sales open soon" and keeps the page
// out of search. "test" points the button at a Stripe test-mode Payment Link,
// which charges no card. "live" points it at the live link, and only the
// owner's yes to live selling sets it (linken-pro#76). The build stops on a
// link that does not match its mode, so a live link never shows as a test and
// a test link never shows as a sale.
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

/** linken-pro docs/brief.md, "The sale" (owner, 2026-11-13). */
export const SALE = {
  price: "$99",
  refundDays: 30,
  updates: "1.x",
} as const;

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

export interface BuyState {
  mode: CheckoutMode;
  /** The Payment Link, or null while closed. */
  href: string | null;
  kicker: string;
  label: string;
  note: string;
  /** Kept out of search until sales open. */
  noindex: boolean;
}

/** What the Buy panel shows for a checkout setting. Throws on a wrong one, so the build stops. */
export function buyState(c: Checkout = CHECKOUT): BuyState {
  const problem = checkoutProblem(c);
  if (problem) throw new Error(`/linken-pro/: ${problem} (lib/linken-pro/linken-pro.ts CHECKOUT)`);
  switch (c.mode) {
    case "closed":
      return {
        mode: c.mode,
        href: null,
        kicker: "Sales open soon",
        label: "Sales open soon",
        note: "Get the newsletter to hear when it opens. Linken itself is free today.",
        noindex: true,
      };
    case "test":
      return {
        mode: c.mode,
        href: c.url,
        kicker: "Test checkout",
        label: "Try the test checkout",
        note: "Stripe test mode. No card is charged, and nothing is sold.",
        noindex: true,
      };
    case "live":
      return {
        mode: c.mode,
        href: c.url,
        kicker: "Desktop app",
        label: `Buy Linken Pro, ${SALE.price}`,
        note: `Checkout runs on Stripe. Refunds for ${SALE.refundDays} days.`,
        noindex: false,
      };
  }
}

/** Linken's line from the brand, word for word, and its note (lib/agents/agents.ts). */
export function linkenAgent() {
  const linken = PROJECT_AGENTS.find((a) => a.repoUrl === LINKEN_REPO);
  if (!linken) throw new Error(`/linken-pro/: no AI agent project with repo ${LINKEN_REPO} (lib/agents/agents.ts)`);
  return linken;
}

/** The AI apps Linken Pro works with on day one (brief, "The product", owner 2026-12-07). */
export const AI_APPS = ["Claude Desktop", "Microsoft 365 Copilot", "Gemini"] as const;

/**
 * Free Linken beside Linken Pro. Pro: linken-pro docs/brief.md, "The product"
 * and "The sale". Free: Linken's README and docs/setup.md ("macOS only",
 * Node 26, clone and install.sh).
 */
export const COMPARE: readonly { row: string; pro: string; free: string }[] = [
  { row: "Computers", pro: "Mac, Windows and Linux", free: "Mac only" },
  { row: "Install", pro: "Download it and open it", free: "Clone, build, run a script" },
  { row: "Node.js", pro: "Built in", free: "Install Node 26 yourself" },
  { row: "AI apps", pro: "Claude Desktop, Microsoft 365 Copilot and Gemini, set up in the app", free: "Claude and other MCP apps, set up by hand" },
  { row: "LinkedIn setup", pro: "The app walks you through it", free: "Follow the setup guide" },
  { row: "Updates", pro: `Every ${SALE.updates} update`, free: "Pull from GitHub" },
  { row: "Price", pro: `${SALE.price} once`, free: "Free" },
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
    what: "Claude Desktop, on Mac, Windows or Linux (Linux in beta)",
    why: "Runs Linken on your own computer",
    href: CLAUDE_DOWNLOAD,
    link: "Get Claude",
  },
  {
    what: "Or Microsoft 365 Copilot, with a work or school account whose admin allows custom apps",
    why: "Copilot reaches tools only over the internet, through an agent with an MCP plugin",
  },
  {
    what: "Or the Gemini app, with a personal Google account, in the US, in English",
    why: "Gemini adds tools by server address only, set in the web app",
  },
];

/** The brief's design call for Copilot and Gemini, and its hard rule: the link runs on the buyer's account, never ours. */
export const RELAY_NOTE =
  "Copilot and Gemini also need a free Cloudflare account of your own. Linken runs its secure link there, so your token and your Publish click stay on your computer.";

export interface InstallStep {
  title: string;
  text: string;
  /** A command or prompt to show in code type, when the step has one. */
  code?: string;
}

/**
 * The desktop app's path, from linken-pro docs/brief.md ("The product",
 * "Design calls", "Delivery", "The hard rule") and Linken docs/setup.md for
 * the LinkedIn app and token. The brief's design calls stay reversible until
 * launch; change these steps with them.
 */
export const INSTALL_STEPS: readonly InstallStep[] = [
  { title: "Download", text: "After checkout, pick Mac, Windows or Linux. Each download link works for 10 minutes." },
  { title: "Open it", text: "Open Linken like any app you bought online. It walks you through the rest." },
  { title: "Make your LinkedIn app", text: "Linken shows each step of making your LinkedIn developer app and its token." },
  { title: "Save your token", text: "Paste the token into Linken. It goes to your computer's password store, never to us." },
  {
    title: "Connect your AI app",
    text: "Claude Desktop connects on your computer. Copilot and Gemini connect through a secure link on your own free Cloudflare account.",
  },
  { title: "Check it", text: "Ask your AI app this. It checks the connection.", code: "Call linken_status" },
];
