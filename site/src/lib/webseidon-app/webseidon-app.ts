// /webseidon-app/: the facts the Webseidon App page shows, and its store sale switch.
//
// Webseidon is the free, open-source website-building Hero Agent (Colorado-Startups/webseidon).
// Webseidon App is the desktop store app for Mac and Windows, built in private
// Colorado-Startups/webseidon-app (unlock inside Colympus on Mac App Store and Microsoft Store).
// No Linux build, no Flathub listing, and no Stripe checkout.
// Tracked under Colorado-Startups/website#230 (store toggle #232, Brand lock bump #231).
import type { AiHostGroup, HighlightCard, HostArchitecture } from "../../components/colympus/character-app";
import { PROJECT_AGENTS } from "../agents/agents";

export type CheckoutMode = "closed" | "live";

export interface Checkout {
  mode: CheckoutMode;
}

export const CHECKOUT: Checkout = { mode: "closed" };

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
export const PQ_AUTH_REPO = "https://github.com/Colorado-Startups/post-quantum-encrypted-logins";

/** Webseidon's entry from the brand release, word for word (lib/agents/agents.ts). */
export function webseidonAgent() {
  const webseidon = PROJECT_AGENTS.find((a) => a.repoUrl === WEBSEIDON_REPO);
  if (!webseidon) throw new Error(`/webseidon-app/: no Hero Agent with repo ${WEBSEIDON_REPO} (lib/agents/agents.ts)`);
  return webseidon;
}

export const WEBSEIDON_DISCLOSURE = webseidonAgent().disclosure;

export const AI_HOST_GROUPS: readonly AiHostGroup[] = [
  {
    id: "open-recommended",
    label: "Open & Recommended",
    tone: "pine",
    hosts: ["Hermes", "OpenCode", "Devin", "Zed", "Goose"],
  },
  {
    id: "desktop-frontier",
    label: "Desktop & Frontier AI",
    tone: "copper",
    hosts: ["Claude", "Antigravity", "Gemini"],
  },
  {
    id: "local-enterprise",
    label: "Enterprise & Local Open-Weight",
    tone: "sky",
    hosts: ["Copilot", "LM Studio", "AnythingLLM", "open-weight models"],
  },
];

export const AI_APPS = AI_HOST_GROUPS.flatMap((g) => g.hosts);

export const HOST_ARCHITECTURE: HostArchitecture = {
  summary: "Works with Hermes, OpenCode, Devin, and your other AI apps over Remote /mcp on free Cloudflare Workers and Static Assets.",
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
  {
    id: "pq-auth-boundaries",
    badge: "Auth & Scope",
    tone: "gold",
    name: "Post-Quantum Auth & Clear Boundaries",
    focus: "Works alongside the Apache-2.0 post-quantum-encrypted-logins SDK (ML-DSA-65, ML-KEM-768, Passkeys, TOTP) and declarative data/quests.json on coloradostartups.org, while forums, perks, events, and leaderboards stay in their own Hero Agents.",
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
      noindex: false,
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
  "One unlock per store. Apple handles Mac App Store refunds and shows store pricing; Microsoft handles Microsoft Store refunds and pricing.",
] as const;

export const COMPARE: readonly { row: string; app: string; free: string }[] = [
  { row: "Computers", app: "Mac and Windows", free: "Linux (.AppImage / .deb, Apache-2.0), web studio, or git" },
  { row: "Install", app: "Unlock inside Colympus via Mac App Store or Microsoft Store", free: "3D Web Studio, Linux .AppImage / .deb, or CLI" },
  { row: "Cloudflare edge", app: "Guided $0 PKCE setup with Direct Upload", free: "Run wrangler commands manually" },
  { row: "GitHub repository", app: "Guided Device Flow repo creation", free: "Set up repo and CI manually" },
  { row: "Remote /mcp", app: "One-click Streamable HTTP /mcp pairing + ZIP pack", free: "Configure desktop MCP clients manually" },
  { row: "Updates", app: "Every 1.x update via Colympus in your app store", free: "Pull from GitHub" },
  { row: "Availability", app: "Unlock inside Colympus (pricing shown in your app store)", free: "Free (Apache-2.0)" },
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
  { title: "Get the app", text: "Download Colympus on Mac App Store or Microsoft Store and unlock Webseidon inside Colympus." },
  { title: "Pick a Site Class", text: "Choose Harbor Folio, Launch Beacon, Atlas Wiki, or Signal Gate (20% Voyage starts lit)." },
  { title: "Connect Cloudflare", text: "Sign in with Cloudflare PKCE ($0 No-Card Free Workers + Static Assets)." },
  { title: "Connect GitHub", text: "Approve GitHub Device Flow to create and seed your repository automatically." },
  { title: "Pair your AI desktop app", text: "Export the setup ZIP or paste your site's Streamable HTTP /mcp URL.", code: "https://<your-site>.workers.dev/mcp" },
  { title: "Approve & Publish", text: "Review your preview and click Approve before your site or Worker goes live." },
];
