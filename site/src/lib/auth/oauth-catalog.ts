// Shared catalog of external OAuth 2.0 / OIDC community login providers and
// canonical 37-app AI desktop/CLI IDs (21 Light Side + 16 Dark Side, ranked by
// Q4 2026 usage). Zero Workers/Node/Zod dependencies so Astro pages, client
// scripts, Worker routes, and unit tests can share it.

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
// impact on Open Weight Models and Open Training Data.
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

// 37 canonical AI app families ranked by Q4 2026 usage (21 Light Side first,
// then 16 Dark Side). Zero "&" or "/" combined names; BoodleBox is retired.
export const AI_DESKTOP_CLIENT_IDS = [
  // Light Side (21)
  "opencode",
  "zed",
  "deepseek-harness",
  "cline",
  "open-webui",
  "goose",
  "hermes",
  "lmstudio",
  "openclaw",
  "mistral-vibe",
  "jan",
  "qwen-code",
  "kimi-code",
  "continue",
  "kilo",
  "openhands",
  "cherry-studio",
  "paperclip",
  "librechat",
  "anythingllm",
  "ollama",
  // Dark Side (16)
  "openai",
  "gemini",
  "claude",
  "codex",
  "github-copilot",
  "m365-copilot",
  "grok-chat",
  "perplexity",
  "antigravity",
  "grok",
  "jetbrains-ai",
  "trae",
  "raycast",
  "warp",
  "kiro",
  "devin",
] as const;

export type AiDesktopClientId = (typeof AI_DESKTOP_CLIENT_IDS)[number];

const AI_DESKTOP_CLIENT_SET: ReadonlySet<string> = new Set(AI_DESKTOP_CLIENT_IDS);

export const AI_DESKTOP_CLIENT_ALIASES: Readonly<Record<string, AiDesktopClientId>> = {
  "opencode-desktop": "opencode",
  "opencode-cli": "opencode",
  "zed-desktop": "zed",
  dsh: "deepseek-harness",
  "dsh-cli": "deepseek-harness",
  "cline-desktop": "cline",
  "cline-cli": "cline",
  openwebui: "open-webui",
  "goose-desktop": "goose",
  "goose-cli": "goose",
  "hermes-agent": "hermes",
  "hermes-desktop": "hermes",
  "hermes-cli": "hermes",
  "lm-studio": "lmstudio",
  "openclaw-desktop": "openclaw",
  "openclaw-cli": "openclaw",
  vibe: "mistral-vibe",
  mistral: "mistral-vibe",
  "vibe-desktop": "mistral-vibe",
  "vibe-cli": "mistral-vibe",
  "vibe-acp": "mistral-vibe",
  "jan-desktop": "jan",
  "jan-cli": "jan",
  qwen: "qwen-code",
  "qwen-cli": "qwen-code",
  kimi: "kimi-code",
  "kimi-cli": "kimi-code",
  continuedev: "continue",
  "kilo-code": "kilo",
  kilocode: "kilo",
  "kilo-desktop": "kilo",
  "kilo-cli": "kilo",
  "agent-canvas": "openhands",
  "openhands-desktop": "openhands",
  "openhands-cli": "openhands",
  cherrystudio: "cherry-studio",
  paperclipai: "paperclip",
  "libre-chat": "librechat",
  "anythingllm-desktop": "anythingllm",
  ollmcp: "ollama",
  mcphost: "ollama",
  chatgpt: "openai",
  "chatgpt-desktop": "openai",
  "gemini-desktop": "gemini",
  "gemini-cli": "gemini",
  "claude-desktop": "claude",
  "claude-code": "claude",
  cowork: "claude",
  "codex-desktop": "codex",
  "codex-cli": "codex",
  vscode: "github-copilot",
  "copilot-vscode": "github-copilot",
  "copilot-cli": "github-copilot",
  "github-copilot-desktop": "github-copilot",
  copilot: "m365-copilot",
  "microsoft-copilot": "m365-copilot",
  wiqd: "m365-copilot",
  "grok-web": "grok-chat",
  "grok-desktop": "grok-chat",
  "perplexity-ai": "perplexity",
  comet: "perplexity",
  windsurf: "antigravity",
  agy: "antigravity",
  "antigravity-cli": "antigravity",
  "grok-build": "grok",
  cursor: "grok",
  "cursor-ide": "grok",
  "grok-cli": "grok",
  jetbrains: "jetbrains-ai",
  junie: "jetbrains-ai",
  intellij: "jetbrains-ai",
  pycharm: "jetbrains-ai",
  "trae-ide": "trae",
  "raycast-ai": "raycast",
  "warp-terminal": "warp",
  "kiro-ide": "kiro",
  "kiro-cli": "kiro",
  "devin-desktop": "devin",
  "devin-cli": "devin",
};

export function isValidAiClientId(value: string): value is AiDesktopClientId {
  return AI_DESKTOP_CLIENT_SET.has(value);
}

/**
 * Resolves a canonical 37-client ID or known legacy alias (case-insensitive,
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
