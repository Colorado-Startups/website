// Self-contained full-color SVG logo URLs and fallback path definitions for
// OAuth providers and AI desktop/CLI apps. Zero external requests.

import type { AiDesktopClientId, OAuthProviderId } from "../../lib/auth/oauth-catalog";

export const OAUTH_SVG_PATHS: Readonly<Record<OAuthProviderId | "goose" | "mcp", string>> = {
  huggingface:
    "M12 2.2a9.8 9.8 0 1 0 0 19.6 9.8 9.8 0 0 0 0-19.6Zm-3.1 7.2a1.3 1.3 0 1 1 0 2.6 1.3 1.3 0 0 1 0-2.6Zm6.2 0a1.3 1.3 0 1 1 0 2.6 1.3 1.3 0 0 1 0-2.6Zm-6.6 5.1c.9 1.6 2.1 2.4 3.5 2.4s2.6-.8 3.5-2.4l1.4.8c-1.2 2.1-2.9 3.2-4.9 3.2s-3.7-1.1-4.9-3.2l1.4-.8Z",
  apple:
    "M16.4 12.6c0-2.2 1.8-3.3 1.9-3.4-1-1.5-2.6-1.7-3.2-1.7-1.3-.1-2.6.8-3.3.8-.7 0-1.8-.8-2.9-.8-1.5 0-2.9.9-3.6 2.2-1.6 2.7-.4 6.8 1.1 9 .7 1.1 1.6 2.3 2.8 2.2 1.1 0 1.6-.7 2.9-.7 1.4 0 1.8.7 2.9.7 1.2 0 2-1.1 2.7-2.2.9-1.3 1.2-2.5 1.2-2.6-.1 0-2.5-.9-2.5-3.5ZM14.2 6c.6-.7 1-1.8.9-2.8-.9 0-2 .6-2.6 1.3-.6.7-1.1 1.7-.9 2.7 1 .1 2-.5 2.6-1.2Z",
  github:
    "M12 2C6.48 2 2 6.58 2 12.23c0 4.52 2.87 8.35 6.84 9.7.5.1.68-.22.68-.49v-1.73c-2.78.62-3.37-1.37-3.37-1.37-.45-1.18-1.11-1.49-1.11-1.49-.91-.64.07-.62.07-.62 1 .07 1.53 1.05 1.53 1.05.9 1.56 2.35 1.11 2.92.85.09-.66.35-1.11.63-1.37-2.22-.26-4.56-1.14-4.56-5.05 0-1.12.39-2.03 1.03-2.74-.1-.26-.45-1.3.1-2.71 0 0 .84-.28 2.75 1.05a9.35 9.35 0 0 1 5 0c1.91-1.33 2.75-1.05 2.75-1.05.55 1.41.2 2.45.1 2.71.64.71 1.03 1.62 1.03 2.74 0 3.92-2.34 4.79-4.57 5.04.36.32.68.94.68 1.9v2.82c0 .27.18.6.69.49A10.21 10.21 0 0 0 22 12.23C22 6.58 17.52 2 12 2Z",
  claude:
    "m13.2 2.8 1.3 5.7 5.1-2.9-2.9 5.1 5.7 1.3-5.7 1.3 2.9 5.1-5.1-2.9-1.3 5.7-1.3-5.7-5.1 2.9 2.9-5.1-5.7-1.3 5.7-1.3-2.9-5.1 5.1 2.9 1.3-5.7Z",
  chatgpt:
    "M12 3.2a4.6 4.6 0 0 1 4.4 3.2 4.6 4.6 0 0 1 4.1 6.1 4.6 4.6 0 0 1-2.6 6.2 4.6 4.6 0 0 1-5.9 2.1 4.6 4.6 0 0 1-5.9-2.1 4.6 4.6 0 0 1-2.6-6.2 4.6 4.6 0 0 1 4.1-6.1A4.6 4.6 0 0 1 12 3.2Zm0 4.5-3.4 2v4l3.4 2 3.4-2v-4l-3.4-2Z",
  google:
    "M21.4 12.2c0-.7-.1-1.4-.2-2H12v3.9h5.3a4.6 4.6 0 0 1-2 3v2.5h3.2c1.9-1.7 2.9-4.3 2.9-7.4ZM12 21.8c2.7 0 4.9-.9 6.5-2.4l-3.2-2.5c-.9.6-2 1-3.3 1-2.6 0-4.7-1.7-5.5-4.1H3.2v2.6a9.8 9.8 0 0 0 8.8 5.4ZM6.5 13.8a5.8 5.8 0 0 1 0-3.7V7.6H3.2a9.8 9.8 0 0 0 0 8.8l3.3-2.6ZM12 6c1.5 0 2.8.5 3.8 1.5l2.8-2.8C16.9 3.1 14.7 2.2 12 2.2a9.8 9.8 0 0 0-8.8 5.4l3.3 2.6C7.3 7.8 9.4 6 12 6Z",
  microsoft:
    "M3 3h8.5v8.5H3V3Zm9.5 0H21v8.5h-8.5V3ZM3 12.5h8.5V21H3v-8.5Zm9.5 0H21V21h-8.5v-8.5Z",
  x:
    "M17.8 3h3l-6.6 7.5L22 21h-6.1l-4.8-6.3L5.6 21h-3l7-8L2 3h6.2l4.3 5.7L17.8 3Zm-1.1 16.2h1.7L7.3 4.7H5.5l11.2 14.5Z",
  goose:
    "M14.5 3.5c2 0 3.5 1.4 3.5 3.2 0 1-.4 1.8-1 2.4l2.2 1.1-2.3.8c-.4 3.4-2.8 6.3-6.4 6.9V20h3v1.8H7.2V20h1.6v-2.1c-2.6-.7-4.5-2.6-4.8-5.2l3.8-1.1c.6 1.5 2 2.3 3.7 2.3 1.7 0 3-.9 3.4-2.5.4-1.4-.3-2.7-1.4-3.3a2.2 2.2 0 0 1-1.3-2c0-1.5 1-2.6 2.3-2.6Zm.7 2.4a.8.8 0 1 0 0 1.6.8.8 0 0 0 0-1.6Z",
  civitai:
    "M12 2.2 20.5 7v9.8L12 21.8l-8.5-5V7L12 2.2Zm0 4.3-4.7 2.7v5.6L12 17.5l4.7-2.7v-2h-2.5v.8L12 14.9l-2.2-1.3v-3.2L12 9.1l2.2 1.3v.8h2.5v-2L12 6.5Z",
  discord:
    "M19.5 5.3A16 16 0 0 0 15.5 4l-.5 1a14.4 14.4 0 0 0-6 0l-.5-1a16 16 0 0 0-4 1.3C2 9 1.3 12.6 1.7 16.2A16.2 16.2 0 0 0 6.6 18.7l1-1.6c-.6-.2-1.1-.5-1.6-.8l.4-.3a11.4 11.4 0 0 0 11.2 0l.4.3c-.5.3-1 .6-1.6.8l1 1.6a16.2 16.2 0 0 0 4.9-2.5c.5-4.2-.8-7.8-2.8-10.9ZM8.7 14c-1 0-1.8-.9-1.8-2s.8-2 1.8-2 1.8.9 1.8 2-.8 2-1.8 2Zm6.6 0c-1 0-1.8-.9-1.8-2s.8-2 1.8-2 1.8.9 1.8 2-.8 2-1.8 2Z",
  gitlab:
    "m21.5 13.4-1.1-3.4-2.2-6.6a.6.6 0 0 0-1.1 0L15 10H9L6.9 3.4a.6.6 0 0 0-1.1 0L3.6 10l-1.1 3.4a1.2 1.2 0 0 0 .4 1.3L12 21.3l9.1-6.6a1.2 1.2 0 0 0 .4-1.3Z",
  kaggle:
    "M7 3h3v7.6L16.3 3h3.6l-6.4 7.4L20.4 21h-3.7l-5.2-8.2L10 14.5V21H7V3Z",
  linkedin:
    "M19 3a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h14ZM8.3 18.3v-8.1H5.6v8.1h2.7ZM7 9a1.6 1.6 0 1 0 0-3.2 1.6 1.6 0 0 0 0 3.2Zm11.3 9.3v-4.5c0-2.4-1.3-3.5-3-3.5-1.4 0-2 .8-2.3 1.3v-1.1h-2.7v7.8H13v-4.3c0-1.1.2-2.2 1.6-2.2s1.4 1.3 1.4 2.3v4.2h2.3Z",
  slack:
    "M6.5 14.5a2 2 0 1 1-2-2h2v2Zm1 0a2 2 0 1 1 4 0v5a2 2 0 1 1-4 0v-5Zm2-8a2 2 0 1 1 2-2v2h-2Zm0 1a2 2 0 1 1 0 4h-5a2 2 0 1 1 0-4h5Zm8 2a2 2 0 1 1 2 2h-2v-2Zm-1 0a2 2 0 1 1-4 0v-5a2 2 0 1 1 4 0v5Zm-2 8a2 2 0 1 1-2 2v-2h2Zm0-1a2 2 0 1 1 0-4h5a2 2 0 1 1 0 4h-5Z",
  orcid:
    "M12 2.2a9.8 9.8 0 1 0 0 19.6 9.8 9.8 0 0 0 0-19.6ZM8.3 7.1a1.1 1.1 0 1 1 0 2.2 1.1 1.1 0 0 1 0-2.2Zm-.9 3.3h1.8v6.5H7.4v-6.5Zm3.8 0h3c2.8 0 4.1 1.7 4.1 3.3 0 1.8-1.4 3.2-4 3.2h-3.1v-6.5Zm1.8 1.5v3.5h1.2c1.6 0 2.3-.7 2.3-1.8 0-1-.7-1.7-2.3-1.7H13Z",
  mcp:
    "M7 4v5H5a2 2 0 0 0-2 2v1a6 6 0 0 0 5 5.9V21h2v-3.1A6 6 0 0 0 15 12v-1a2 2 0 0 0-2-2h-2V4H9v5H7V4Zm1 7h4a1 1 0 0 1 1 1a4 4 0 0 1-8 0a1 1 0 0 1 1-1h2Zm7-2h2v3h3v2h-3v3h-2v-3h-3v-2h3V9Z",
};

// Full-color local SVG marks for all 20 canonical AI desktop & CLI apps.
export const CLIENT_LOGO_URLS: Readonly<Record<AiDesktopClientId, string>> = {
  hermes: "/art/clients/hermes.svg",
  goose: "/art/clients/goose.svg",
  openclaw: "/art/clients/openclaw.svg",
  openhands: "/art/clients/openhands.svg",
  opencode: "/art/clients/opencode.svg",
  jan: "/art/clients/jan.svg",
  anythingllm: "/art/clients/anythingllm.svg",
  ollama: "/art/clients/ollama.svg",
  zed: "/art/clients/zed.svg",
  lmstudio: "/art/clients/lmstudio.svg",
  boodlebox: "/art/clients/boodlebox.svg",
  claude: "/art/clients/claude.svg",
  antigravity: "/art/clients/antigravity.svg",
  openai: "/art/clients/openai.svg",
  "m365-copilot": "/art/clients/m365-copilot.svg",
  grok: "/art/clients/grok.svg",
  devin: "/art/clients/devin.svg",
  "github-copilot": "/art/clients/github-copilot.svg",
  cursor: "/art/clients/cursor.svg",
  windsurf: "/art/clients/windsurf.svg",
};

// Backwards-compatible alias for any callers importing CLIENT_MASK_ICONS.
export const CLIENT_MASK_ICONS: Readonly<Record<AiDesktopClientId, string>> = CLIENT_LOGO_URLS;

// Companion Desktop/CLI logos used on split Hugging Face-style connector pills.
export const EXTRA_CLIENT_LOGO_URLS = {
  "gemini-cli": "/art/clients/gemini-cli.svg",
  codex: "/art/clients/codex.svg",
  vscode: "/art/clients/vscode.svg",
  other: "/art/clients/mcp.svg",
} as const;

// Full-color local SVG marks for all 15 OAuth / OIDC login providers.
export const PROVIDER_LOGO_URLS: Readonly<Record<OAuthProviderId, string>> = {
  huggingface: "/art/providers/huggingface.svg",
  apple: "/art/providers/apple.svg",
  github: "/art/providers/github.svg",
  claude: "/art/clients/claude.svg",
  chatgpt: "/art/clients/openai.svg",
  google: "/art/providers/google.svg",
  microsoft: "/art/providers/microsoft.svg",
  x: "/art/providers/x.svg",
  civitai: "/art/providers/civitai.svg",
  discord: "/art/providers/discord.svg",
  gitlab: "/art/providers/gitlab.svg",
  kaggle: "/art/providers/kaggle.svg",
  linkedin: "/art/providers/linkedin.svg",
  slack: "/art/providers/slack.svg",
  orcid: "/art/providers/orcid.svg",
};
