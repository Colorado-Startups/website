// /perkules-app/: the facts the Perkules App page shows, and its store sale switch.
//
// Perkules is the free, open-source self-hostable perks hub on Cloudflare
// Workers + D1 + R2 + /mcp (Colorado-Startups/perkules).
// Perkules App is the desktop add-on for Mac and Windows, built in private
// Colorado-Startups/perkules-pro ($99 once, Mac App Store and Microsoft Store only).

export type CheckoutMode = "closed" | "live";

export interface Checkout {
  mode: CheckoutMode;
}

export const CHECKOUT: Checkout = { mode: "closed" };

export const SALE = {
  price: "$99",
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
export const PERKULES_WIKI = `${PERKULES_REPO}/wiki`;

export const PERKULES_DISCLOSURE =
  "Perkules is an open-source AI perks hub project from Colorado Startups. It checks public credit eligibility and trap warnings while keeping exclusive community partner codes redacted from /mcp and unverified visitors.";

export const AI_APPS = [
  "Claude",
  "OpenCode",
  "Devin",
  "Zed",
  "Goose",
  "Copilot",
  "Gemini",
  "Antigravity",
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
      note: "Get the newsletter to hear when it opens. Free Perkules on GitHub is open today.",
      options,
      noindex: true,
    };
  }
  return {
    mode: c.mode,
    kicker: "Desktop app",
    pending: null,
    note: "Install from your store and launch a community or customer Perks Hub on Cloudflare.",
    options,
    noindex: false,
  };
}

export const STORE_NOTES = [
  "One purchase per store. Apple handles Mac App Store refunds; Microsoft handles Microsoft Store refunds.",
] as const;

export const COMPARE: readonly { row: string; app: string; free: string }[] = [
  { row: "Computers", app: "Mac and Windows", free: "Mac, Windows, or any workstation from git" },
  { row: "Install", app: "From the Mac App Store or Microsoft Store", free: "Clone repo and deploy by hand" },
  { row: "Cloudflare edge", app: "Guided Workers + D1 + R2 setup in 5 quests", free: "Provision Wrangler D1 & R2 manually" },
  { row: "Starter catalog", app: "Verified credits, trap alerts & sponsor deal packager", free: "Edit SQL & JSON seeds by hand" },
  { row: "Member gating", app: "Email-domain & HMAC passcode setup wizard", free: "Configure Worker vars by hand" },
  { row: "Remote /mcp", app: "One-click atomic 0600 pairing for 8 AI desktop apps", free: "Configure /mcp client JSON manually" },
  { row: "Updates", app: `Every ${SALE.updates} update via app store`, free: "Pull from GitHub" },
  { row: "Price", app: `${SALE.price} once`, free: "Free (Apache-2.0)" },
];

export const NEEDS: readonly { what: string; why: string }[] = [
  {
    what: "A free Cloudflare account",
    why: "Hosts your Perkules Worker, D1 catalog, R2 sponsor assets, and Remote /mcp endpoint at $0",
  },
  {
    what: "A free GitHub account",
    why: "Stores your community or company perks blueprint and triggers HMAC-verified catalog updates",
  },
  {
    what: `One desktop AI app (${AI_APPS.join(", ")})`,
    why: "Connects over Remote /mcp so members match credits and inspect traps without exposing partner codes",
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
  { title: "Get the app", text: `Download Perkules App on Mac App Store or Microsoft Store (${SALE.price} once).` },
  { title: "Fork & brand", text: "Clone your Perkules blueprint in Quest 1 and set your community or company name." },
  { title: "Deploy Cloudflare Free Edge", text: "Provision your $0 Cloudflare Worker, D1 catalog, and R2 media bucket." },
  { title: "Add credits & sponsor perks", text: "Seed verified startup credits, trap checks, and member-gated partner offers." },
  { title: "Pair your AI desktop app", text: "Write atomic 0600 /mcp configs across supported desktop AI tools.", code: "https://<your-perks-hub>.workers.dev/mcp" },
  { title: "Maintain freshness", text: "Keep links verified and member perks current alongside Webseidon, Legallas, Linken, Guildalf, and Assistwen." },
];
