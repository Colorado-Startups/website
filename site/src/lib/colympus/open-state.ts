// Shared Colorado Open State section for all 9 character pages.
// Leads with spinning up your own open-weight model on Cloudflare paired with
// each character's built-in docs, then connecting the AI apps you already use.
import type { OpenStateSection } from "../../components/colympus/character-app";

export const OPEN_STATE_APPS = [
  "Hermes",
  "OpenCode",
  "Devin",
  "Claude",
  "ChatGPT",
  "Zed",
  "Goose",
  "Copilot",
  "Gemini",
  "Antigravity",
] as const;

export const PRIVACY_LINE = "No one but you sees your data.";

export function buildOpenState(character: string): OpenStateSection {
  return {
    kicker: "Colorado, the Open State",
    title: `Run ${character} your way`,
    lede: `Start with your own open-weight model on Cloudflare paired with ${character}'s built-in docs, then connect the AI apps you already use.`,
    privacyLine: PRIVACY_LINE,
    openWeightTitle: "Your own open-weight model on Cloudflare",
    openWeightText: `Launch ${character} on your own Cloudflare account with an open-weight model and built-in docs ready from day one. No lock-in, no middleman.`,
    appsTitle: "Or connect the AI apps you already use",
    appsText: `Prefer working in your favorite coding or chat app? Pair ${character} in minutes with tools like Hermes, OpenCode, and Devin.`,
    apps: OPEN_STATE_APPS,
  };
}

export const STORE_URL_PATTERNS = {
  mac: /^https:\/\/apps\.apple\.com\/([a-z]{2}\/)?app\/([a-z0-9-]+\/)?id\d+(\?mt=12)?$/,
  windows: /^https:\/\/apps\.microsoft\.com\/detail\/[0-9A-Za-z]{12}$/,
} as const;
