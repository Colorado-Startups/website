// /gameia-app/: the facts the Gameia App page shows, and its store sale switch.
//
// Gameia is the free, open-source 3D game-forge AI agent studio (Colorado-Startups/gameia).
// Gameia App is the desktop store app for Mac and Windows (unlock inside Colympus
// on Mac App Store and Microsoft Store). Zero Stripe checkout and zero Flathub.
import type { AiHostGroup, HighlightCard, HostArchitecture } from "../../components/colympus/character-app";
import { PROJECT_AGENTS } from "../agents/agents";

export type CheckoutMode = "closed" | "live";

export interface Checkout {
  mode: CheckoutMode;
}

export const CHECKOUT: Checkout = { mode: "closed" };

export const META_DESCRIPTION =
  "Gameia forges AI-connected 3D game worlds on $0 Cloudflare Workers with Remote /mcp. Nothing ships until you click Approve. Unlock in Colympus.";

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

export const GAMEIA_REPO = "https://github.com/Colorado-Startups/gameia";
export const GAMEIA_RELEASES = `${GAMEIA_REPO}/releases`;
export const GAMEIA_DEMO = "https://gameia-demo.coloradostartups.workers.dev";
export const GAMEIA_WIKI = `${GAMEIA_REPO}/wiki`;

/** Gameia's entry from the brand release, word for word (lib/agents/agents.ts). */
export function gameiaAgent() {
  const gameia = PROJECT_AGENTS.find((a) => a.repoUrl === GAMEIA_REPO);
  if (!gameia) throw new Error(`/gameia-app/: no AI agent project with repo ${GAMEIA_REPO} (lib/agents/agents.ts)`);
  return gameia;
}

export const GAMEIA_DISCLOSURE = gameiaAgent().disclosure;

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
  summary: "Works with Hermes, OpenCode, Devin, and your other AI apps over Remote /mcp on free Cloudflare Workers with optional cardless Workers AI.",
  guardrail:
    "China-hosted platforms are excluded by data-sovereignty policy so your game repositories, 3D assets, and Cloudflare tokens stay in approved jurisdictions.",
};

export const HIGHLIGHTS: readonly HighlightCard[] = [
  {
    id: "playable-archetypes",
    badge: "5 Archetypes",
    tone: "gold",
    name: "Five Playable Archetypes",
    focus: "Forge directory, calendar, community, workflow, or custom 3D WebGL worlds with lighting presets, camera views, and a live GLB inspector.",
  },
  {
    id: "cloudflare-edge",
    badge: "$0 Edge",
    tone: "copper",
    name: "Free Cloudflare Workers & /mcp",
    focus: "Zero-cron Cloudflare Workers host your WebGL stage, server card, handshake checks, and Remote /mcp tools with optional cardless Workers AI.",
  },
  {
    id: "open-weight-seal",
    badge: "Wax Seal",
    tone: "sky",
    name: "Open-Weight Stack & Wax Seal",
    focus: "Defaults to open-source pipelines (Blender, Three.js, Godot, Kokoro) with strict CSP isolation and a SHA-256 Wax Seal before anything ships.",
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
  if (problem) throw new Error(`/gameia-app/: ${problem} (lib/gameia-app/gameia-app.ts)`);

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
      note: "Gameia is not a standalone app. Unlock Gameia inside Colympus once the Mac App Store and Microsoft Store listings open. Free Gameia on GitHub is open today.",
      options,
      noindex: true,
    };
  }
  return {
    mode: c.mode,
    kicker: "Desktop app",
    pending: null,
    note: "Download Colympus from your store, unlock Gameia inside Colympus, and forge worlds on your own Cloudflare account.",
    options,
    noindex: false,
  };
}

export const STORE_NOTES = [
  "One unlock per store. Apple handles Mac App Store refunds and shows store pricing; Microsoft handles Microsoft Store refunds and pricing.",
] as const;

export const COMPARE: readonly { row: string; app: string; free: string }[] = [
  { row: "Computers", app: "Mac and Windows", free: "Linux (.AppImage / .deb, Apache-2.0), live demo, or git" },
  { row: "Install", app: "Unlock inside Colympus via Mac App Store or Microsoft Store", free: "Live 3D Demo, Linux .AppImage / .deb, or CLI" },
  { row: "Game archetypes", app: "Guided 5-archetype forge wizard with live GLB inspector", free: "Run CLI forge commands manually" },
  { row: "Cloudflare edge", app: "Guided $0 Workers setup with zero crons and opt-in Workers AI", free: "Run wrangler commands manually" },
  { row: "GitHub repository", app: "Guided repo creation and blueprint sync", free: "Set up repo and CI manually" },
  { row: "Remote /mcp", app: "One-click Streamable HTTP /mcp pairing and handshake test", free: "Configure desktop MCP clients manually" },
  { row: "Updates", app: "Every 1.x update via Colympus in your app store", free: "Pull from GitHub" },
];

export const NEEDS: readonly { what: string; why: string }[] = [
  {
    what: "A free Cloudflare account",
    why: "Hosts your interactive 3D game stage and Remote /mcp Worker at $0 with zero crons",
  },
  {
    what: "A free GitHub account",
    why: "Stores your forged game repository, 3D GLB assets, blueprints, and test checks",
  },
  {
    what: `One desktop AI app (${AI_APPS.join(", ")})`,
    why: "Connects to your live game /mcp endpoint to inspect scenes, rigs, and launches",
  },
];

export const OWN_ACCOUNT = {
  title: "Your worlds, assets, and data stay yours",
  note: "Your game repository, 3D GLB assets, Cloudflare Workers, and API keys stay in your own accounts. Colorado Startups never hosts or touches your game data.",
} as const;

export interface InstallStep {
  title: string;
  text: string;
  code?: string;
}

export const INSTALL_STEPS: readonly InstallStep[] = [
  { title: "Get the app", text: "Download Colympus on Mac App Store or Microsoft Store and unlock Gameia inside Colympus." },
  { title: "Pick an Archetype", text: "Choose directory, calendar, community, workflow, or custom to seed your 3D stage." },
  { title: "Connect AI Desktop", text: "Select from 14 AI client connectors and pair your desktop tool cleanly." },
  { title: "Connect GitHub", text: "Create and sync your forged game repository with blueprint validation." },
  { title: "Deploy Cloudflare Edge", text: "Launch your zero-cron Worker and test your Remote /mcp handshake.", code: "https://<your-game>.workers.dev/mcp" },
  { title: "Approve & Ship", text: "Inspect your GLB stage and SHA-256 Wax Seal before anything ships live." },
];
