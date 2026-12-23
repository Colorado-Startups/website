// /gameia-app/: data model and store link guard for Gameia App.

import type { AiHostGroup, HighlightCard, HostArchitecture } from "../../components/colympus/character-app";
import { PROJECT_AGENTS } from "../agents/agents";

export type CheckoutMode = "closed" | "live";

export interface Checkout {
  mode: CheckoutMode;
}

export const CHECKOUT: Checkout = { mode: "closed" };

export const META_DESCRIPTION =
  "Gameia builds AI-connected 3D games and character apps on $0 Cloudflare Workers with /mcp. Nothing deploys without Approve. Unlock in Colympus.";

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

export const GAMEIA_REPO_SLUG = "Colorado-Startups/gameia";
export const GAMEIA_REPO = `https://github.com/${GAMEIA_REPO_SLUG}`;
export const GAMEIA_RELEASE_LINUX = `${GAMEIA_REPO}/releases/tag/v0.1.0`;
export const GAMEIA_DEMO = "https://gameia-demo.coloradostartups.workers.dev/";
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
  summary: "Works with Hermes, OpenCode, Devin, and your other AI apps over Streamable HTTP /mcp on free Cloudflare Workers with zero crons.",
  guardrail:
    "China-hosted platforms are excluded by data-sovereignty policy so your game repositories, 3D assets, and Cloudflare tokens stay in approved jurisdictions.",
};

export interface Capability extends HighlightCard {
  name: string;
  focus: string;
}

export const CAPABILITIES: readonly Capability[] = [
  {
    id: "archetypes",
    badge: "5 Archetypes",
    tone: "gold",
    name: "Five Starter Game Archetypes",
    focus: "Launch directory, calendar, community, workflow, or custom 3D character apps built on @colorado-startups/character-kit v1.2.0.",
  },
  {
    id: "open-stack",
    badge: "$0 Open Stack",
    tone: "copper",
    name: "Nine Default Open-Source Pipelines",
    focus: "Create with Blender, Rigify, ComfyUI, Shap-E, Three.js, Godot, Bevy, Rive runtime, and Kokoro WebAudio at $0 with optional paid BYO adapters disabled by default.",
  },
  {
    id: "cloudflare-mcp",
    badge: "$0 Edge",
    tone: "sky",
    name: "Zero-Cron Cloudflare Workers & /mcp",
    focus: "Deploy interactive 3D WebGL stages and an 8-tool Streamable HTTP /mcp Worker on your own Cloudflare free-tier account.",
  },
  {
    id: "approval-gate",
    badge: "Safety Gate",
    tone: "gold",
    name: "Isolated Approve Window & Keyring",
    focus: "Every generated repository, asset pipeline run, and edge deployment waits in an isolated SHA-256 verified approval dialog until you click Approve.",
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
      note: "Gameia is not a standalone app. Unlock Gameia inside Colympus once the Mac App Store and Microsoft Store listings open. Free open-source Linux v0.1.0 packages and source code are live on GitHub today.",
      options,
      noindex: true,
    };
  }
  return {
    mode: c.mode,
    kicker: "Desktop app",
    pending: null,
    note: "Download Colympus from your store, unlock Gameia inside Colympus, and forge AI-connected 3D games on your own Cloudflare and GitHub accounts.",
    options,
    noindex: false,
  };
}

export const STORE_NOTES = [
  "One unlock per store. Apple handles Mac App Store refunds and shows store pricing; Microsoft handles Microsoft Store refunds and pricing.",
] as const;

export const NEEDS: readonly { what: string; why: string }[] = [
  {
    what: "A free Cloudflare account",
    why: "Hosts your interactive 3D WebGL stage and zero-cron /mcp Worker within the Cloudflare free tier",
  },
  {
    what: "A free GitHub account",
    why: "Stores your Apache-2.0 game repository, blueprints, and automated checks you approve",
  },
  {
    what: `One desktop AI app (${AI_APPS.join(", ")})`,
    why: "Connects to your live game /mcp endpoint to plan levels, inspect scenes, and propose updates",
  },
];

export const OWN_ACCOUNT = {
  title: "Your game repos, 3D assets, and keys stay yours",
  note: "Source code stays in your GitHub repo, credentials live inside your OS keyring, and nothing pushes or deploys until you click Approve.",
} as const;

export interface InstallStep {
  title: string;
  text: string;
  code?: string;
}

export const INSTALL_STEPS: readonly InstallStep[] = [
  { title: "Get the app", text: "Download Colympus on Mac App Store or Microsoft Store and unlock Gameia inside Colympus, or grab the free Linux v0.1.0 release." },
  { title: "Pick an archetype", text: "Choose directory, calendar, community, workflow, or custom and scaffold your character blueprint." },
  { title: "Connect your AI app", text: "Pair Hermes, OpenCode, Devin, or any MCP desktop client with Gameia's local configuration pack." },
  { title: "Connect GitHub", text: "Approve GitHub Device Flow to create and seed your open-source Apache-2.0 game repository." },
  { title: "Deploy Cloudflare Edge", text: "Publish your 3D stage and zero-cron /mcp Worker to your own Cloudflare free-tier account.", code: "https://<your-game>.workers.dev/mcp" },
  { title: "Play & Forge", text: "Inspect your live 3D WebGL scene, test playtest loops, and click Approve before shipping updates." },
];
