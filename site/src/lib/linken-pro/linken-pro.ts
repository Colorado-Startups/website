// /linken-pro/: the facts the Linken Pro page shows, and its one checkout switch.
//
// Linken is the free, open-source LinkedIn agent (Colorado-Startups/linken).
// Linken Pro is the Mac installer Colorado Startups sells for it, built in the
// private Colorado-Startups/linken-pro. That repo's docs/brief.md is the home
// of the sale's facts (the owner's decisions of 2026-11-13); it wins over this
// file. Its docs/install.md is the home of the install steps.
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

/** Closed until a Stripe test link exists; the connected Stripe account had no sandbox on 2026-12-07. */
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
        kicker: "Mac installer",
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

/** Free Linken beside Linken Pro: linken-pro docs/brief.md, "What the buyer pays for". */
export const COMPARE: readonly { row: string; pro: string; free: string }[] = [
  { row: "Install", pro: "Open one package", free: "Clone, build, run a script" },
  { row: "Node.js", pro: "Included", free: "Install it yourself" },
  { row: "Claude setup", pro: "Done for you, with a backup", free: "Edit a config file" },
  { row: "LinkedIn setup", pro: "Linken Studio walks you through it", free: "Follow the setup guide" },
  { row: "Remove", pro: "One command", free: "By hand" },
  { row: "Updates", pro: `Every ${SALE.updates} package`, free: "Pull from GitHub" },
  { row: "Price", pro: `${SALE.price} once`, free: "Free" },
];

export interface InstallStep {
  title: string;
  text: string;
  /** A command or prompt to show in code type, when the step has one. */
  code?: string;
}

/** linken-pro docs/install.md and Linken docs/setup.md steps 3 to 8. */
export const INSTALL_STEPS: readonly InstallStep[] = [
  { title: "Download", text: "Open the download link after checkout. Save the Linken Pro package." },
  { title: "Open it", text: "Double-click the package. Installer opens. Click Install." },
  { title: "Type your password", text: "macOS asks for your admin password once. The installer adds Linken to Claude for you." },
  { title: "Make your LinkedIn app", text: "Open Linken Studio from Applications. It walks you through the app and its token." },
  { title: "Save your token", text: "Run this in Terminal, then paste the token into the hidden dialog. It goes to your Keychain.", code: "linken-token" },
  { title: "Restart Claude", text: "Quit Claude, then open it again." },
  { title: "Check it", text: "Ask Claude this. It checks the connection.", code: "Call linken_status" },
];
