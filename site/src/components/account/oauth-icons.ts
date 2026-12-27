// Self-contained official logo URLs for all 23 canonical AI apps, companion
// surface marks, and all 15 OAuth / OIDC login providers. Supports SVG, WebP,
// and PNG interchangeably via standard <img> rendering with zero external requests.

import type { AiDesktopClientId, OAuthProviderId } from "../../lib/auth/oauth-catalog";

export const CLIENT_LOGO_URLS: Readonly<Record<AiDesktopClientId, string>> = {
  hermes: "/art/clients/hermes.svg",
  goose: "/art/clients/goose.svg",
  openclaw: "/art/clients/openclaw.svg",
  openhands: "/art/clients/openhands.svg",
  opencode: "/art/clients/opencode.svg",
  "mistral-vibe": "/art/clients/mistral-vibe.svg",
  kilo: "/art/clients/kilo.svg",
  cline: "/art/clients/cline.svg",
  jan: "/art/clients/jan.webp",
  zed: "/art/clients/zed.svg",
  anythingllm: "/art/clients/anythingllm.svg",
  ollama: "/art/clients/ollama.svg",
  lmstudio: "/art/clients/lmstudio.svg",
  boodlebox: "/art/clients/boodlebox.svg",
  claude: "/art/clients/claude.svg",
  gemini: "/art/clients/gemini.svg",
  antigravity: "/art/clients/antigravity.svg",
  openai: "/art/clients/openai.svg",
  grok: "/art/clients/grok.svg",
  devin: "/art/clients/devin.svg",
  "github-copilot": "/art/clients/github-copilot.svg",
  "m365-copilot": "/art/clients/m365-copilot.svg",
  kiro: "/art/clients/kiro.svg",
};

// Companion surface logos shown inside multi-surface workbench tabs.
export const EXTRA_CLIENT_LOGO_URLS = {
  "claude-code": "/art/clients/claude-code.svg",
  "gemini-cli": "/art/clients/gemini-cli.svg",
  codex: "/art/clients/codex.svg",
  vscode: "/art/clients/vscode.svg",
  crusoe: "/art/clients/crusoe.svg",
  other: "/art/clients/mcp.svg",
} as const;

// Official local logo marks for all 15 OAuth / OIDC login providers.
export const PROVIDER_LOGO_URLS: Readonly<Record<OAuthProviderId, string>> = {
  huggingface: "/art/providers/huggingface.svg",
  apple: "/art/providers/apple.svg",
  github: "/art/providers/github.svg",
  claude: "/art/clients/claude.svg",
  chatgpt: "/art/clients/openai.svg",
  google: "/art/providers/google.svg",
  microsoft: "/art/providers/microsoft.svg",
  civitai: "/art/providers/civitai.svg",
  gitlab: "/art/providers/gitlab.svg",
  orcid: "/art/providers/orcid.svg",
  bluesky: "/art/providers/bluesky.svg",
  discord: "/art/providers/discord.svg",
  kaggle: "/art/providers/kaggle.svg",
  linkedin: "/art/providers/linkedin.svg",
  slack: "/art/providers/slack.svg",
};
