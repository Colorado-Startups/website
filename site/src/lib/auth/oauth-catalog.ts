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
  "civitai",
  "gitlab",
  "orcid",
  "bluesky",
  "discord",
  "kaggle",
  "linkedin",
  "slack",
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
    shortNote: "Gemini, Antigravity & Google",
    iconId: "google",
  },
  microsoft: {
    id: "microsoft",
    label: "Microsoft",
    tier: "ai-app",
    shortNote: "Copilot & Entra / Outlook",
    iconId: "microsoft",
  },
  civitai: {
    id: "civitai",
    label: "CivitAI",
    tier: "community",
    shortNote: "Open image & LoRA models",
    iconId: "civitai",
  },
  gitlab: {
    id: "gitlab",
    label: "GitLab",
    tier: "community",
    shortNote: "Open-source repositories",
    iconId: "gitlab",
  },
  orcid: {
    id: "orcid",
    label: "ORCID",
    tier: "community",
    shortNote: "AI & academic research ID",
    iconId: "orcid",
  },
  bluesky: {
    id: "bluesky",
    label: "Bluesky",
    tier: "community",
    shortNote: "Open social (AT Protocol)",
    iconId: "bluesky",
  },
  discord: {
    id: "discord",
    label: "Discord",
    tier: "community",
    shortNote: "AI builder servers",
    iconId: "discord",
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
};

export const FEATURED_PROVIDER_IDS = ["huggingface", "apple", "github"] as const satisfies readonly OAuthProviderId[];

export const AI_COMMUNITY_PROVIDER_IDS = [
  "civitai",
  "gitlab",
  "orcid",
  "bluesky",
  "discord",
  "kaggle",
  "linkedin",
  "slack",
] as const satisfies readonly OAuthProviderId[];

// 23 canonical AI app families (13 open-source & open-weight first, 10 commercial & cloud).
export const AI_DESKTOP_CLIENT_IDS = [
  "hermes",
  "goose",
  "openclaw",
  "openhands",
  "opencode",
  "mistral-vibe",
  "kilo",
  "cline",
  "jan",
  "zed",
  "anythingllm",
  "ollama",
  "lmstudio",
  "boodlebox",
  "claude",
  "gemini",
  "antigravity",
  "openai",
  "grok",
  "devin",
  "github-copilot",
  "m365-copilot",
  "kiro",
] as const;

export type AiDesktopClientId = (typeof AI_DESKTOP_CLIENT_IDS)[number];

const AI_DESKTOP_CLIENT_SET: ReadonlySet<string> = new Set(AI_DESKTOP_CLIENT_IDS);

export const AI_DESKTOP_CLIENT_ALIASES: Readonly<Record<string, AiDesktopClientId>> = {
  "hermes-agent": "hermes",
  "hermes-desktop": "hermes",
  "hermes-cli": "hermes",
  "goose-desktop": "goose",
  "goose-cli": "goose",
  "openclaw-desktop": "openclaw",
  "openclaw-cli": "openclaw",
  "agent-canvas": "openhands",
  "openhands-desktop": "openhands",
  "openhands-cli": "openhands",
  "opencode-desktop": "opencode",
  "opencode-cli": "opencode",
  vibe: "mistral-vibe",
  mistral: "mistral-vibe",
  "vibe-desktop": "mistral-vibe",
  "vibe-cli": "mistral-vibe",
  "vibe-acp": "mistral-vibe",
  "kilo-code": "kilo",
  kilocode: "kilo",
  "kilo-desktop": "kilo",
  "kilo-cli": "kilo",
  "cline-desktop": "cline",
  "cline-cli": "cline",
  "jan-desktop": "jan",
  "jan-cli": "jan",
  "anythingllm-desktop": "anythingllm",
  ollmcp: "ollama",
  mcphost: "ollama",
  "claude-desktop": "claude",
  "claude-code": "claude",
  cowork: "claude",
  "gemini-desktop": "gemini",
  "gemini-cli": "gemini",
  windsurf: "antigravity",
  agy: "antigravity",
  "antigravity-cli": "antigravity",
  chatgpt: "openai",
  codex: "openai",
  "codex-desktop": "openai",
  "codex-cli": "openai",
  cursor: "grok",
  "cursor-ide": "grok",
  "grok-build": "grok",
  "grok-desktop": "grok",
  "grok-cli": "grok",
  "devin-desktop": "devin",
  "devin-cli": "devin",
  copilot: "m365-copilot",
  "microsoft-copilot": "m365-copilot",
  wiqd: "m365-copilot",
  vscode: "github-copilot",
  "copilot-vscode": "github-copilot",
  "copilot-cli": "github-copilot",
  "github-copilot-desktop": "github-copilot",
  "kiro-ide": "kiro",
  "kiro-cli": "kiro",
};

export function isValidAiClientId(value: string): value is AiDesktopClientId {
  return AI_DESKTOP_CLIENT_SET.has(value);
}

/**
 * Resolves a canonical 23-client ID or known legacy alias (case-insensitive,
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

// Exact 1:1 mapping for all 23 canonical apps in data/ai-clients.yaml (open-source first).
export const AI_DESKTOP_CLIENT_AUTH: Readonly<Record<AiDesktopClientId, AiDesktopAuthMapping>> = {
  hermes: {
    mode: "mcp-guided",
    guidance:
      "Hermes runs locally with open-weight models and does not publish a third-party OAuth identity server. Pick a sign-in method below and we will tag Hermes as your preferred MCP app.",
    fallbackProviders: ["huggingface", "github", "google"],
  },
  goose: {
    mode: "mcp-guided",
    guidance:
      "Goose runs locally as an open-source agent and does not expose a third-party OAuth identity server. Sign in below and we will save Goose as your preferred MCP app.",
    fallbackProviders: ["huggingface", "github", "google"],
  },
  openclaw: {
    mode: "mcp-guided",
    guidance:
      "OpenClaw runs open-weight models without a public third-party OAuth identity server. Sign in below and we will save OpenClaw as your preferred MCP app.",
    fallbackProviders: ["huggingface", "github", "google"],
  },
  openhands: {
    mode: "mcp-guided",
    guidance:
      "OpenHands is an open-source engineering agent without a public third-party OAuth login. Sign in below and we will save OpenHands as your preferred MCP app.",
    fallbackProviders: ["huggingface", "github", "google"],
  },
  opencode: {
    mode: "mcp-guided",
    guidance:
      "OpenCode runs locally with open-weight or BYOK models and does not offer a public third-party OAuth login. Sign in below and we will save OpenCode as your preferred MCP app.",
    fallbackProviders: ["huggingface", "github", "google"],
  },
  "mistral-vibe": {
    mode: "mcp-guided",
    guidance:
      "Mistral Vibe runs across Desktop, CLI, and vibe-acp with open-source Apache-2.0 tooling. Sign in below and we will save Mistral Vibe as your preferred MCP app.",
    fallbackProviders: ["huggingface", "github", "google"],
  },
  kilo: {
    mode: "mcp-guided",
    guidance:
      "Kilo Code runs open-source coding agents across Desktop, IDE extensions, and CLI. Sign in below and we will save Kilo Code as your preferred MCP app.",
    fallbackProviders: ["huggingface", "github", "google"],
  },
  cline: {
    mode: "mcp-guided",
    guidance:
      "Cline runs open-source coding agents across Desktop, IDE extensions, and CLI. Sign in below and we will save Cline as your preferred MCP app.",
    fallbackProviders: ["huggingface", "github", "google"],
  },
  jan: {
    mode: "mcp-guided",
    guidance:
      "Jan runs offline-first local models across Desktop and CLI and connects via a 1-time pairing code inside your account. Sign in below and we will save Jan as your preferred MCP app.",
    fallbackProviders: ["huggingface", "github", "google"],
  },
  zed: {
    mode: "oauth",
    provider: "github",
    viaLabel: "via GitHub",
  },
  anythingllm: {
    mode: "mcp-guided",
    guidance:
      "AnythingLLM runs locally and connects via a 1-time pairing code inside your account. Sign in below and we will save AnythingLLM as your preferred MCP app.",
    fallbackProviders: ["huggingface", "github", "google"],
  },
  ollama: {
    mode: "mcp-guided",
    guidance:
      "Ollama runs local open-weight models on localhost:11434 and pairs through an MCP bridge (ollmcp, mcphost, Goose, or OpenCode). Sign in below and we will save Ollama as your preferred MCP app.",
    fallbackProviders: ["huggingface", "github", "google"],
  },
  lmstudio: {
    mode: "mcp-guided",
    guidance:
      "LM Studio runs open-weight models locally without a public third-party OAuth identity server. Sign in below and we will save LM Studio as your preferred MCP app.",
    fallbackProviders: ["huggingface", "github", "google"],
  },
  boodlebox: {
    mode: "mcp-guided",
    guidance:
      "BoodleBox (headquartered in Colorado Springs) uses institutional SSO rather than a public third-party OAuth login. Sign in below and we will save BoodleBox as your preferred MCP app.",
    fallbackProviders: ["huggingface", "github", "google"],
  },
  claude: {
    mode: "oauth",
    provider: "claude",
  },
  gemini: {
    mode: "oauth",
    provider: "google",
    viaLabel: "via Google",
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
  grok: {
    mode: "mcp-guided",
    guidance:
      "Grok Build connects via MCP and no longer uses pay-per-use X OAuth login. Sign in below and we will save Grok Build as your preferred MCP app.",
    fallbackProviders: ["huggingface", "github", "google"],
  },
  devin: {
    mode: "mcp-guided",
    guidance:
      "Devin uses enterprise SSO (SAML/OIDC) rather than a public third-party OAuth login. Sign in below and we will save Devin as your preferred MCP app.",
    fallbackProviders: ["huggingface", "github", "google"],
  },
  "github-copilot": {
    mode: "oauth",
    provider: "github",
    viaLabel: "via GitHub",
  },
  "m365-copilot": {
    mode: "oauth",
    provider: "microsoft",
    viaLabel: "via Microsoft",
  },
  kiro: {
    mode: "mcp-guided",
    guidance:
      "Kiro uses AWS Builder ID / IAM Identity Center rather than a public third-party OAuth login. Sign in below and we will save Kiro as your preferred MCP app.",
    fallbackProviders: ["github", "google", "microsoft"],
  },
};

export function getProviderLabel(id: string | null | undefined): string {
  if (!id) return "your provider";
  if (isOAuthProviderId(id)) return OAUTH_PROVIDERS[id].label;
  return id;
}
