// Shared catalog of external OAuth 2.0 / OIDC login providers and MCP AI
// desktop application auth mappings. Zero Workers/Node/Zod dependencies so
// Astro pages, client scripts, Worker routes, and unit tests can share it.

export const OAUTH_PROVIDER_IDS = [
  "huggingface",
  "apple",
  "github",
  "claude",
  "chatgpt",
  "google",
  "microsoft",
  "x",
  "civitai",
  "discord",
  "gitlab",
  "kaggle",
  "linkedin",
  "slack",
  "orcid",
] as const;

export type OAuthProviderId = (typeof OAUTH_PROVIDER_IDS)[number];

const OAUTH_PROVIDER_SET: ReadonlySet<string> = new Set(OAUTH_PROVIDER_IDS);

export function isOAuthProviderId(value: string): value is OAuthProviderId {
  return OAUTH_PROVIDER_SET.has(value);
}

export type OAuthProviderTier = "featured" | "ai-app" | "community";

export interface OAuthProviderMeta {
  id: OAuthProviderId;
  label: string;
  tier: OAuthProviderTier;
  shortNote: string;
  iconId: OAuthProviderId;
}

export const OAUTH_PROVIDERS: Readonly<Record<OAuthProviderId, OAuthProviderMeta>> = {
  huggingface: {
    id: "huggingface",
    label: "Hugging Face",
    tier: "featured",
    shortNote: "Open models, datasets & Spaces",
    iconId: "huggingface",
  },
  apple: {
    id: "apple",
    label: "Apple",
    tier: "featured",
    shortNote: "Sign in with Apple",
    iconId: "apple",
  },
  github: {
    id: "github",
    label: "GitHub",
    tier: "featured",
    shortNote: "Code, open source & Zed",
    iconId: "github",
  },
  claude: {
    id: "claude",
    label: "Claude",
    tier: "ai-app",
    shortNote: "Sign in with Claude (OIDC)",
    iconId: "claude",
  },
  chatgpt: {
    id: "chatgpt",
    label: "ChatGPT",
    tier: "ai-app",
    shortNote: "Sign in with ChatGPT (OIDC)",
    iconId: "chatgpt",
  },
  google: {
    id: "google",
    label: "Google",
    tier: "ai-app",
    shortNote: "Antigravity & Gemini",
    iconId: "google",
  },
  microsoft: {
    id: "microsoft",
    label: "Microsoft",
    tier: "ai-app",
    shortNote: "Copilot & Entra / Outlook",
    iconId: "microsoft",
  },
  x: {
    id: "x",
    label: "X",
    tier: "ai-app",
    shortNote: "Grok Build / X OAuth 2.0",
    iconId: "x",
  },
  civitai: {
    id: "civitai",
    label: "CivitAI",
    tier: "community",
    shortNote: "Open image & LoRA models",
    iconId: "civitai",
  },
  discord: {
    id: "discord",
    label: "Discord",
    tier: "community",
    shortNote: "AI builder servers",
    iconId: "discord",
  },
  gitlab: {
    id: "gitlab",
    label: "GitLab",
    tier: "community",
    shortNote: "Open-source repositories",
    iconId: "gitlab",
  },
  kaggle: {
    id: "kaggle",
    label: "Kaggle",
    tier: "community",
    shortNote: "Competitions & datasets",
    iconId: "kaggle",
  },
  linkedin: {
    id: "linkedin",
    label: "LinkedIn",
    tier: "community",
    shortNote: "Founder & builder profile",
    iconId: "linkedin",
  },
  slack: {
    id: "slack",
    label: "Slack",
    tier: "community",
    shortNote: "Workspace OpenID Connect",
    iconId: "slack",
  },
  orcid: {
    id: "orcid",
    label: "ORCID",
    tier: "community",
    shortNote: "AI & academic research ID",
    iconId: "orcid",
  },
};

export const FEATURED_PROVIDER_IDS = ["huggingface", "apple", "github"] as const satisfies readonly OAuthProviderId[];

export const AI_COMMUNITY_PROVIDER_IDS = [
  "civitai",
  "discord",
  "gitlab",
  "kaggle",
  "linkedin",
  "slack",
  "orcid",
] as const satisfies readonly OAuthProviderId[];

export const AI_DESKTOP_CLIENT_IDS = [
  "hermes",
  "goose",
  "openclaw",
  "openhands",
  "opencode",
  "jan",
  "anythingllm",
  "ollama",
  "zed",
  "lmstudio",
  "boodlebox",
  "claude",
  "antigravity",
  "openai",
  "m365-copilot",
  "grok",
  "devin",
  "github-copilot",
  "cursor",
  "windsurf",
] as const;

export type AiDesktopClientId = (typeof AI_DESKTOP_CLIENT_IDS)[number];

const AI_DESKTOP_CLIENT_SET: ReadonlySet<string> = new Set(AI_DESKTOP_CLIENT_IDS);

export const AI_DESKTOP_CLIENT_ALIASES: Readonly<Record<string, AiDesktopClientId>> = {
  "hermes-agent": "hermes",
  "hermes-desktop": "hermes",
  "openclaw-desktop": "openclaw",
  "agent-canvas": "openhands",
  "jan-desktop": "jan",
  "anythingllm-desktop": "anythingllm",
  ollmcp: "ollama",
  "claude-desktop": "claude",
  "claude-code": "claude",
  cowork: "claude",
  gemini: "antigravity",
  "gemini-cli": "antigravity",
  agy: "antigravity",
  chatgpt: "openai",
  codex: "openai",
  copilot: "m365-copilot",
  "grok-build": "grok",
  vscode: "github-copilot",
  "copilot-vscode": "github-copilot",
};

export function isValidAiClientId(value: string): value is AiDesktopClientId {
  return AI_DESKTOP_CLIENT_SET.has(value);
}

/**
 * Resolves a canonical 20-client ID or known legacy alias (case-insensitive,
 * trimmed) to its canonical `AiDesktopClientId`, or returns `null`.
 */
export function resolveAiClientId(value: string | null | undefined): AiDesktopClientId | null {
  if (!value) return null;
  const normalized = value.trim().toLowerCase();
  if (!normalized || normalized.length > 64) return null;
  if (AI_DESKTOP_CLIENT_SET.has(normalized)) return normalized as AiDesktopClientId;
  return Object.hasOwn(AI_DESKTOP_CLIENT_ALIASES, normalized)
    ? AI_DESKTOP_CLIENT_ALIASES[normalized]!
    : null;
}

export interface AiDesktopOAuthMapping {
  mode: "oauth";
  provider: OAuthProviderId;
  viaLabel?: string;
}

export interface AiDesktopMcpGuidedMapping {
  mode: "mcp-guided";
  guidance: string;
  fallbackProviders: readonly OAuthProviderId[];
}

export type AiDesktopAuthMapping = AiDesktopOAuthMapping | AiDesktopMcpGuidedMapping;

// Exact 1:1 mapping for all 20 clients in data/ai-clients.yaml (open-source first).
export const AI_DESKTOP_CLIENT_AUTH: Readonly<Record<AiDesktopClientId, AiDesktopAuthMapping>> = {
  hermes: {
    mode: "mcp-guided",
    guidance:
      "Hermes runs locally with open-weight models and does not publish a third-party OAuth identity server. Pick a sign-in method below and we will tag Hermes as your preferred MCP app.",
    fallbackProviders: ["github", "huggingface", "google"],
  },
  goose: {
    mode: "mcp-guided",
    guidance:
      "Goose runs locally as an open-source agent and does not expose a third-party OAuth identity server. Sign in below and we will save Goose as your preferred MCP app.",
    fallbackProviders: ["github", "huggingface", "google"],
  },
  openclaw: {
    mode: "mcp-guided",
    guidance:
      "OpenClaw Desktop runs open-weight models without a public third-party OAuth identity server. Sign in below and we will save OpenClaw as your preferred MCP app.",
    fallbackProviders: ["github", "huggingface", "google"],
  },
  openhands: {
    mode: "mcp-guided",
    guidance:
      "OpenHands is an open-source engineering agent without a public third-party OAuth login. Sign in below and we will save OpenHands as your preferred MCP app.",
    fallbackProviders: ["github", "huggingface", "google"],
  },
  opencode: {
    mode: "mcp-guided",
    guidance:
      "OpenCode runs locally with open-weight or BYOK models and does not offer a public third-party OAuth login. Sign in below and we will save OpenCode as your preferred MCP app.",
    fallbackProviders: ["github", "huggingface", "google"],
  },
  jan: {
    mode: "mcp-guided",
    guidance:
      "Jan Desktop runs offline-first local models and connects via a 1-time pairing code inside your account. Sign in below and we will save Jan as your preferred MCP app.",
    fallbackProviders: ["github", "huggingface", "google"],
  },
  anythingllm: {
    mode: "mcp-guided",
    guidance:
      "AnythingLLM runs locally and connects via a 1-time pairing code inside your account. Sign in below and we will save AnythingLLM as your preferred MCP app.",
    fallbackProviders: ["github", "huggingface", "google"],
  },
  ollama: {
    mode: "mcp-guided",
    guidance:
      "Ollama runs local open-weight models on localhost:11434 and pairs through any MCP host using a 1-time pairing code. Sign in below and we will save Ollama as your preferred MCP app.",
    fallbackProviders: ["github", "huggingface", "google"],
  },
  zed: {
    mode: "oauth",
    provider: "github",
    viaLabel: "via GitHub",
  },
  lmstudio: {
    mode: "mcp-guided",
    guidance:
      "LM Studio runs open-weight models locally without a public third-party OAuth identity server. Sign in below and we will save LM Studio as your preferred MCP app.",
    fallbackProviders: ["github", "huggingface", "google"],
  },
  boodlebox: {
    mode: "mcp-guided",
    guidance:
      "BoodleBox (headquartered in Colorado Springs) uses institutional SSO rather than a public third-party OAuth login. Sign in below and we will save BoodleBox as your preferred MCP app.",
    fallbackProviders: ["github", "huggingface", "google"],
  },
  claude: {
    mode: "oauth",
    provider: "claude",
  },
  antigravity: {
    mode: "oauth",
    provider: "google",
    viaLabel: "via Google",
  },
  openai: {
    mode: "oauth",
    provider: "chatgpt",
  },
  "m365-copilot": {
    mode: "oauth",
    provider: "microsoft",
    viaLabel: "via Microsoft",
  },
  grok: {
    mode: "oauth",
    provider: "x",
    viaLabel: "via X",
  },
  devin: {
    mode: "mcp-guided",
    guidance:
      "Devin uses enterprise SSO (SAML/OIDC) rather than a public third-party OAuth login. Sign in below and we will save Devin as your preferred MCP app.",
    fallbackProviders: ["github", "huggingface", "google"],
  },
  "github-copilot": {
    mode: "oauth",
    provider: "github",
    viaLabel: "via GitHub",
  },
  cursor: {
    mode: "mcp-guided",
    guidance:
      "Cursor does not publish a public third-party OAuth login for community portals. Sign in below and we will save Cursor as your preferred MCP app.",
    fallbackProviders: ["github", "huggingface", "google"],
  },
  windsurf: {
    mode: "mcp-guided",
    guidance:
      "Windsurf does not publish a public third-party OAuth login for community portals. Sign in below and we will save Windsurf as your preferred MCP app.",
    fallbackProviders: ["github", "huggingface", "google"],
  },
};

export function getProviderLabel(id: string | null | undefined): string {
  if (!id) return "your provider";
  if (isOAuthProviderId(id)) return OAUTH_PROVIDERS[id].label;
  return id;
}
