// /leaderbeard-app/: the facts the Leaderbeard App page shows, and its store sale switch.
//
// Leaderbeard is the free, open-source dual-pillar (Proof $ + Community Karma)
// leaderboard engine (Colorado-Startups/leaderbeard, Apache-2.0) with a Free
// Linux desktop release.
// Leaderbeard App is the desktop store app for Mac and Windows (unlock inside
// Colympus on Mac App Store and Microsoft Store). Zero Stripe checkout and zero Flathub.

import type { AiHostGroup, HighlightCard, HostArchitecture } from "../../components/colympus/character-app";

export type CheckoutMode = "closed" | "live";

export interface Checkout {
  mode: CheckoutMode;
}

export const CHECKOUT: Checkout = { mode: "closed" };

export const META_DESCRIPTION =
  "Leaderbeard runs dual-pillar Proof and Community Karma leaderboards on $0 Cloudflare Workers with /mcp. Nothing deploys without Approve. In Colympus.";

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
    how: "Unlock inside Colympus on the Mac App Store",
    action: "Download on the Mac App Store",
    url: "",
  },
  {
    os: "windows",
    computer: "Windows",
    store: "Microsoft Store",
    how: "Unlock inside Colympus on the Microsoft Store",
    action: "Get it from the Microsoft Store",
    url: "https://apps.microsoft.com/detail/9P7JGK30560N",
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

export const LEADERBEARD_REPO_SLUG = "Colorado-Startups/leaderbeard";
export const LEADERBEARD_REPO = `https://github.com/${LEADERBEARD_REPO_SLUG}`;
export const LEADERBEARD_WIKI = `${LEADERBEARD_REPO}/wiki`;
export const LEADERBEARD_DISCLOSURE = "Leaderbeard is a Colorado Startups Hero Agent.";

// Allow-listed AI clients from 01_doctrine/ai_recommend.yaml.
export const AI_HOST_GROUPS: readonly AiHostGroup[] = [
  {
    id: "light-side",
    label: "Light Side · Open Models & Open Data",
    tone: "gold",
    hosts: ["Hermes", "OpenCode", "Zed", "Goose", "open-weight models"],
  },
  {
    id: "dark-side",
    label: "Dark Side · Closed Models & Closed Data",
    tone: "fire",
    hosts: ["Devin", "Claude", "Gemini", "Copilot"],
  },
];

export const AI_APPS = AI_HOST_GROUPS.flatMap((g) => g.hosts);

export const HOST_ARCHITECTURE: HostArchitecture = {
  summary: "Built for Light Side apps (Hermes, OpenCode, Zed). Using a Dark Side app (like Devin)? Well that's your choice, it connects here too, and any Streamable HTTP MCP client works over Remote /mcp on free Cloudflare Workers, D1, and R2.",
  guardrail:
    "China-hosted platforms are excluded by data-sovereignty policy so your leaderboard records, D1 tables, and Turnstile keys stay in approved jurisdictions.",
};

export interface PillarSummary extends HighlightCard {
  pillar: string;
  cadence: string;
  rule: string;
}

export const DUAL_PILLARS: readonly PillarSummary[] = [
  {
    id: "verified-directory",
    badge: "Directory",
    tone: "gold",
    name: "Verified Directory",
    pillar: "Verified Directory",
    cadence: "Always on",
    focus: "Alphabetical A-to-Z records backed by first-party HTTPS sources with zero private financials in git.",
    rule: "Alphabetical A-to-Z records backed by first-party HTTPS sources with zero private financials in git.",
  },
  {
    id: "proof-pillar",
    badge: "Proof",
    tone: "copper",
    name: "Proof Pillar ($ / #)",
    pillar: "Proof Pillar ($ / #)",
    cadence: "Annual (March intake, April reveal)",
    focus: "Past-year verified dollar (Startups, Investors, Sponsors) or mentoring-hour (Mentors) ranking; raw verification files purge 90 days after publication.",
    rule: "Past-year verified dollar (Startups, Investors, Sponsors) or mentoring-hour (Mentors) ranking; raw verification files purge 90 days after publication.",
  },
  {
    id: "community-karma",
    badge: "Karma",
    tone: "sky",
    name: "Community Karma (1 to 5)",
    pillar: "Community Karma (1 to 5)",
    cadence: "Always on",
    focus: "Five to seven weighted criteria (sum 1.00), Bayesian m = 10 (C = 3.0), 24-month half-life decay, and full-public display across all five tiers at N >= 5.",
    rule: "Five to seven weighted criteria (sum 1.00), Bayesian m = 10 (C = 3.0), 24-month half-life decay, and full-public display across all five tiers at N >= 5.",
  },
  {
    id: "quadrant",
    badge: "Quadrant",
    tone: "gold",
    name: "2D Quadrant",
    pillar: "2D Quadrant",
    cadence: "Always on",
    focus: "Plots verified Proof ($) against Community Karma across Community Champions, Beloved Emerging, High Proof, and Directory Only.",
    rule: "Plots verified Proof ($) against Community Karma across Community Champions, Beloved Emerging, High Proof, and Directory Only.",
  },
];

export interface BuyOption {
  os: Os;
  computer: string;
  how: string;
  store: { href: string; label: string } | null;
  comingSoon: string | null;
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
    (c.mode === "live" && stores.every(isPlaceholder)
      ? `a live sale needs at least one store link; still a placeholder: ${stores
          .filter(isPlaceholder)
          .map((s) => s.store)
          .join(", ")}`
      : null);
  if (problem) throw new Error(`/leaderbeard-app/: ${problem} (lib/leaderbeard-app/leaderbeard-app.ts)`);

  const live = c.mode === "live";
  const liveStores = stores.filter((s) => !isPlaceholder(s));
  const soonStores = stores.filter(isPlaceholder);
  const partialLive = live && soonStores.length > 0;
  const partialLiveNote = partialLive
    ? `${liveStores.map((s) => `${s.store} is live for ${s.computer}`).join(" and ")} to unlock Leaderbeard inside Colympus. ${soonStores.map((s) => s.store).join(" and ")} ${soonStores.length === 1 ? "is" : "are"} coming soon; free Open-Source Linux on GitHub is open today.`
    : "Download Colympus from your store, unlock Leaderbeard inside Colympus, and launch your dual-pillar leaderboard on your own Cloudflare account.";
  const options = stores.map(
    (s): BuyOption => ({
      os: s.os,
      computer: s.computer,
      how: s.how,
      store: live && !isPlaceholder(s) ? { href: s.url, label: s.action } : null,
      comingSoon: live && isPlaceholder(s) ? "Coming soon" : null,
    }),
  );

  if (c.mode === "closed") {
    return {
      mode: c.mode,
      kicker: "Sales open soon",
      pending: "Sales open soon",
      note: "Leaderbeard is not a standalone app. Unlock Leaderbeard inside Colympus once the Mac App Store and Microsoft Store listings open. Free Open-Source Linux Leaderbeard on GitHub is open today.",
      options,
      noindex: false,
    };
  }
  return {
    mode: c.mode,
    kicker: "Desktop app",
    pending: null,
    note: partialLiveNote,
    options,
    noindex: false,
  };
}

export const STORE_NOTES = [
  "One unlock per store. Apple handles Mac App Store refunds and shows store pricing; Microsoft handles Microsoft Store refunds and pricing.",
] as const;

export const COMPARE: readonly { row: string; app: string; free: string }[] = [
  { row: "Computers", app: "Mac and Windows", free: "Free open-source Apache-2.0 for Linux, Mac, and Windows" },
  { row: "Install", app: "Unlock inside Colympus via Mac App Store or Microsoft Store", free: "Clone repo or download the Free Linux bundle on GitHub" },
  { row: "Dual-pillar scoring", app: "Guided Proof ($) verification, Bayesian Community Karma, and 2D Quadrant setup", free: "Configure YAML rubrics, weights, and Bayesian rules by hand" },
  { row: "Cloudflare edge", app: "Guided $0 Cloudflare Workers, D1 database, R2 storage, and Turnstile setup", free: "Provision D1, R2, Turnstile, and migrations manually" },
  { row: "GitHub repository", app: "Guided Device Flow repo creation and leaderboard.config.yaml wiring", free: "Configure repo, workflows, and secrets manually" },
  { row: "Remote /mcp", app: "One-click Streamable HTTP /mcp pairing for AI clients", free: "Configure MCP clients manually" },
  { row: "Updates", app: "Every 1.x update via Colympus in your app store", free: "Pull from GitHub" },
  { row: "Availability", app: "Unlock inside Colympus (pricing shown in your app store)", free: "Free (Apache-2.0)" },
];

export const NEEDS: readonly { what: string; why: string }[] = [
  {
    what: "A free Cloudflare account",
    why: "Hosts your leaderboard Worker, D1 tables, R2 intake storage, Turnstile gate, and Remote /mcp endpoint at $0",
  },
  {
    what: "A free GitHub account",
    why: "Stores your alphabetical directory records, leaderboard.config.yaml, and deterministic dist/ builds",
  },
  {
    what: `One AI client (${AI_APPS.join(", ")}, or any Streamable HTTP MCP client)`,
    why: "Connects to your leaderboard /mcp endpoint to browse the directory, Proof ($) rankings, and Community Karma",
  },
];

export const OWN_ACCOUNT = {
  title: "Your leaderboard, directory, and intake data stay yours",
  note: "Your directory repository, Cloudflare Workers, D1 database, R2 storage, and Turnstile keys stay on your own accounts. Colorado Startups never hosts or touches your community leaderboard data.",
} as const;

export interface InstallStep {
  title: string;
  text: string;
  code?: string;
}

export const INSTALL_STEPS: readonly InstallStep[] = [
  {
    title: "Get the app",
    text: "Download Colympus on Mac App Store or Microsoft Store and unlock Leaderbeard inside Colympus, or run Free Open-Source Linux from GitHub.",
  },
  {
    title: "Set your dual pillars",
    text: "Define your annual Proof ($) metric and five to seven Community Karma criteria.",
  },
  {
    title: "Connect Cloudflare",
    text: "Deploy your Worker, D1 schema migrations, R2 bucket, and Turnstile gate on your own Cloudflare account.",
  },
  {
    title: "Connect GitHub",
    text: "Link your repository so your A-to-Z directory and deterministic dist/ builds stay in git.",
  },
  {
    title: "Pair your AI client",
    text: "Copy or auto-write your dual-spec Streamable HTTP /mcp endpoint config.",
    code: "https://<your-leaderboard>.workers.dev/mcp",
  },
  {
    title: "Approve & Publish",
    text: "Review your leaderboard preview and click Approve before your site goes live.",
  },
];
