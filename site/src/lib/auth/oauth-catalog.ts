// Shared catalog of external OAuth 2.0 / OIDC community login providers and
// canonical 23-app AI desktop/CLI IDs. Zero Workers/Node/Zod dependencies so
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

export type OAuthProviderTier = "open-core" | "standard" | "ai-app";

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
    tier: "open-core",
    shortNote: "Open models, datasets & Spaces",
    iconId: "huggingface",
  },
  apple: {
    id: "apple",
    label: "Apple",
    tier: "standard",
    shortNote: "Sign in with Apple",
    iconId: "apple",
  },
  github: {
    id: "github",
    label: "GitHub",
    tier: "open-core",
    shortNote: "Open-source code & repositories",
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
    tier: "standard",
    shortNote: "Google & Workspace",
    iconId: "google",
  },
  microsoft: {
    id: "microsoft",
    label: "Microsoft",
    tier: "standard",
    shortNote: "Microsoft & Entra",
    iconId: "microsoft",
  },
  civitai: {
    id: "civitai",
    label: "CivitAI",
    tier: "open-core",
    shortNote: "Open-weight models & LoRAs",
    iconId: "civitai",
  },
  gitlab: {
    id: "gitlab",
    label: "GitLab",
    tier: "open-core",
    shortNote: "Open-source repositories",
    iconId: "gitlab",
  },
  orcid: {
    id: "orcid",
    label: "ORCID",
    tier: "open-core",
    shortNote: "Open AI & academic research ID",
    iconId: "orcid",
  },
  bluesky: {
    id: "bluesky",
    label: "Bluesky",
    tier: "open-core",
    shortNote: "Open social (AT Protocol)",
    iconId: "bluesky",
  },
  discord: {
    id: "discord",
    label: "Discord",
    tier: "open-core",
    shortNote: "AI builder servers",
    iconId: "discord",
  },
  kaggle: {
    id: "kaggle",
    label: "Kaggle",
    tier: "standard",
    shortNote: "Competitions & datasets",
    iconId: "kaggle",
  },
  linkedin: {
    id: "linkedin",
    label: "LinkedIn",
    tier: "standard",
    shortNote: "Founder & builder profile",
    iconId: "linkedin",
  },
  slack: {
    id: "slack",
    label: "Slack",
    tier: "standard",
    shortNote: "Workspace OpenID Connect",
    iconId: "slack",
  },
};

// Plane A (Human Community Login): Open Core 7 displayed first, ranked by
// impact on Open Weight Models and Open Source Training Data.
export const OPEN_CORE_PROVIDER_IDS = [
  "huggingface",
  "github",
  "civitai",
  "gitlab",
  "orcid",
  "bluesky",
  "discord",
] as const satisfies readonly OAuthProviderId[];

// Standard human identity providers shown below the Open Core 7,
// ordered from most to least privacy-respecting.
export const STANDARD_IDENTITY_PROVIDER_IDS = [
  "apple",
  "slack",
  "microsoft",
  "kaggle",
  "google",
  "linkedin",
] as const satisfies readonly OAuthProviderId[];

export const COMMUNITY_LOGIN_PROVIDER_IDS = [
  ...OPEN_CORE_PROVIDER_IDS,
  ...STANDARD_IDENTITY_PROVIDER_IDS,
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

export function getProviderLabel(id: string | null | undefined): string {
  if (!id) return "your provider";
  if (isOAuthProviderId(id)) return OAUTH_PROVIDERS[id].label;
  return id;
}
