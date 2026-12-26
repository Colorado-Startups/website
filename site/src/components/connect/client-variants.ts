// Desktop App & CLI presentation metadata and connector pill definitions for
// /connect/, /login/, and /account/#ai-apps. Keeps data/ai-clients.yaml at the
// exact 20 canonical IDs while giving users 30 separate, explicitly delineated
// Desktop App/IDE (18) and CLI (12) connectors (open-source first).

import type { AiDesktopClientId } from "../../lib/auth/oauth-catalog";
import { CLIENT_LOGO_URLS, EXTRA_CLIENT_LOGO_URLS } from "../account/oauth-icons";

export type ConnectorMode = "desktop" | "cli";
export type ClientSurface = "Desktop App" | "CLI" | "Desktop & CLI" | "IDE";
export type PillModeTag = "Desktop" | "IDE" | "CLI";

export interface ConnectorPillDef {
  pillId: string;
  clientId: AiDesktopClientId;
  label: string;
  logo: string;
  group: "open" | "desktop";
  surfaceKind: ConnectorMode;
  modeTag: PillModeTag;
  defaultVariant: ConnectorMode;
}

export interface SecondaryVariantDef {
  mode: ConnectorMode;
  label: string;
  kind: "command" | "prompt" | "url";
  hint: string;
  template: string;
  copyLabel: "Copy command" | "Copy prompt" | "Copy URL";
  docsUrl?: string;
  note?: string;
}

export interface ClientVariantConfig {
  surface: ClientSurface;
  primaryMode: ConnectorMode;
  primaryLabel: string;
  primaryDocsUrl?: string;
  secondary?: SecondaryVariantDef;
}

export const CLIENT_VARIANT_CONFIG: Readonly<Record<AiDesktopClientId, ClientVariantConfig>> = {
  hermes: {
    surface: "Desktop & CLI",
    primaryMode: "cli",
    primaryLabel: "CLI",
    secondary: {
      mode: "desktop",
      label: "Desktop App",
      kind: "prompt",
      hint: "Paste into Hermes Desktop chat so it adds the MCP server for you:",
      template:
        'Add the {name} remote MCP server ({url}, Streamable HTTP, no auth required) under "{id}", preserving my existing MCP servers. Then verify the connection.',
      copyLabel: "Copy prompt",
    },
  },
  goose: {
    surface: "Desktop & CLI",
    primaryMode: "desktop",
    primaryLabel: "Desktop App",
    secondary: {
      mode: "cli",
      label: "CLI",
      kind: "command",
      hint: "Run in your terminal to launch a Goose CLI session with this MCP extension:",
      template: "goose session --with-streamable-http-extension {url}",
      copyLabel: "Copy command",
    },
  },
  openclaw: {
    surface: "Desktop & CLI",
    primaryMode: "cli",
    primaryLabel: "CLI",
    secondary: {
      mode: "desktop",
      label: "Desktop App",
      kind: "prompt",
      hint: "Paste into OpenClaw Desktop chat so it updates ~/.openclaw/openclaw.json:",
      template:
        'Add the {name} remote MCP server ({url}, Streamable HTTP, no auth required) to ~/.openclaw/openclaw.json as "{id}", preserving my existing servers. Then verify the connection.',
      copyLabel: "Copy prompt",
    },
  },
  openhands: {
    surface: "Desktop & CLI",
    primaryMode: "cli",
    primaryLabel: "CLI",
    secondary: {
      mode: "desktop",
      label: "Desktop App",
      kind: "prompt",
      hint: "Paste into OpenHands Desktop (Agent Canvas) chat to configure ~/.openhands/mcp.json:",
      template:
        'Add the {name} remote MCP server ({url}, Streamable HTTP, no auth required) to ~/.openhands/mcp.json as "{id}", preserving my existing servers. Then verify the connection.',
      copyLabel: "Copy prompt",
    },
  },
  opencode: {
    surface: "Desktop & CLI",
    primaryMode: "cli",
    primaryLabel: "CLI",
    secondary: {
      mode: "desktop",
      label: "Desktop App",
      kind: "prompt",
      hint: "Paste into OpenCode chat so it updates ~/.config/opencode/opencode.json:",
      template:
        'Add the {name} remote MCP server ({url}, Streamable HTTP, no auth required) to ~/.config/opencode/opencode.json under "mcp" as "{id}", preserving my existing servers. Then verify the connection.',
      copyLabel: "Copy prompt",
    },
  },
  jan: {
    surface: "Desktop App",
    primaryMode: "desktop",
    primaryLabel: "Desktop App",
  },
  anythingllm: {
    surface: "Desktop App",
    primaryMode: "desktop",
    primaryLabel: "Desktop App",
  },
  ollama: {
    surface: "CLI",
    primaryMode: "cli",
    primaryLabel: "CLI (ollmcp)",
  },
  zed: {
    surface: "IDE",
    primaryMode: "desktop",
    primaryLabel: "IDE / Agent Panel",
  },
  lmstudio: {
    surface: "Desktop App",
    primaryMode: "desktop",
    primaryLabel: "Desktop App",
  },
  boodlebox: {
    surface: "Desktop App",
    primaryMode: "desktop",
    primaryLabel: "Desktop / Web",
  },
  claude: {
    surface: "Desktop & CLI",
    primaryMode: "cli",
    primaryLabel: "Claude Code CLI",
    secondary: {
      mode: "desktop",
      label: "Claude Desktop / Web",
      kind: "url",
      hint: "In Claude Desktop, Cowork, or claude.ai, open Customize > Connectors > + Add > Add custom connector (No sign in) and paste this URL:",
      template: "{url}",
      copyLabel: "Copy URL",
      docsUrl: "https://support.claude.com",
      note: "Choose No sign in when adding the custom connector URL. Or download the skill ZIP below.",
    },
  },
  antigravity: {
    surface: "Desktop & CLI",
    primaryMode: "desktop",
    primaryLabel: "Antigravity (agy)",
    secondary: {
      mode: "cli",
      label: "Gemini CLI",
      kind: "command",
      hint: "Run in your terminal to add this Keeper server to Gemini CLI:",
      template: "gemini mcp add -t http {id} {url}",
      copyLabel: "Copy command",
      docsUrl: "https://github.com/google-gemini/gemini-cli",
    },
  },
  openai: {
    surface: "Desktop & CLI",
    primaryMode: "cli",
    primaryLabel: "Codex CLI",
    secondary: {
      mode: "desktop",
      label: "ChatGPT Desktop / Web",
      kind: "url",
      hint: "In ChatGPT (Settings > Connectors / Developer mode), add a remote MCP server with Authentication: None and paste this server URL:",
      template: "{url}",
      copyLabel: "Copy URL",
      docsUrl: "https://platform.openai.com/docs/mcp",
    },
  },
  "m365-copilot": {
    surface: "Desktop App",
    primaryMode: "desktop",
    primaryLabel: "Desktop / Teams",
  },
  grok: {
    surface: "CLI",
    primaryMode: "cli",
    primaryLabel: "Grok Build CLI",
  },
  devin: {
    surface: "Desktop & CLI",
    primaryMode: "cli",
    primaryLabel: "Devin CLI",
    secondary: {
      mode: "desktop",
      label: "Devin Desktop",
      kind: "prompt",
      hint: "Paste into Devin Desktop chat so it updates ~/.config/devin/mcp_config.json:",
      template:
        'Add the {name} remote MCP server ({url}, Streamable HTTP, no auth required) to ~/.config/devin/mcp_config.json under "mcpServers" as "{id}", preserving my existing servers. Then verify the connection.',
      copyLabel: "Copy prompt",
    },
  },
  "github-copilot": {
    surface: "Desktop & CLI",
    primaryMode: "cli",
    primaryLabel: "Copilot CLI",
    primaryDocsUrl: "https://docs.github.com/copilot",
    secondary: {
      mode: "desktop",
      label: "VS Code",
      kind: "command",
      hint: "Run in your terminal to add this MCP server directly to VS Code:",
      template: 'code --add-mcp \'{"name":"{id}","type":"http","url":"{url}"}\'',
      copyLabel: "Copy command",
      docsUrl: "https://code.visualstudio.com/docs/copilot/chat/mcp-servers",
      note: "Works in VS Code with GitHub Copilot Agent mode (.vscode/mcp.json).",
    },
  },
  cursor: {
    surface: "IDE",
    primaryMode: "desktop",
    primaryLabel: "IDE Agent",
  },
  windsurf: {
    surface: "IDE",
    primaryMode: "desktop",
    primaryLabel: "IDE Cascade",
  },
};

// 30 separate, explicitly delineated Desktop App/IDE (18) & CLI (12) connectors.
// Open-source & open-weight apps come first (15 connectors), followed by
// commercial & cloud apps (15 connectors).
export const CONNECTOR_PILLS: readonly ConnectorPillDef[] = [
  // Open-source & open-weight (15: 9 Desktop/IDE + 6 CLI)
  {
    pillId: "hermes-desktop",
    clientId: "hermes",
    label: "Hermes",
    logo: CLIENT_LOGO_URLS.hermes,
    group: "open",
    surfaceKind: "desktop",
    modeTag: "Desktop",
    defaultVariant: "desktop",
  },
  {
    pillId: "hermes-cli",
    clientId: "hermes",
    label: "Hermes",
    logo: CLIENT_LOGO_URLS.hermes,
    group: "open",
    surfaceKind: "cli",
    modeTag: "CLI",
    defaultVariant: "cli",
  },
  {
    pillId: "goose-desktop",
    clientId: "goose",
    label: "Goose",
    logo: CLIENT_LOGO_URLS.goose,
    group: "open",
    surfaceKind: "desktop",
    modeTag: "Desktop",
    defaultVariant: "desktop",
  },
  {
    pillId: "goose-cli",
    clientId: "goose",
    label: "Goose",
    logo: CLIENT_LOGO_URLS.goose,
    group: "open",
    surfaceKind: "cli",
    modeTag: "CLI",
    defaultVariant: "cli",
  },
  {
    pillId: "openclaw-desktop",
    clientId: "openclaw",
    label: "OpenClaw",
    logo: CLIENT_LOGO_URLS.openclaw,
    group: "open",
    surfaceKind: "desktop",
    modeTag: "Desktop",
    defaultVariant: "desktop",
  },
  {
    pillId: "openclaw-cli",
    clientId: "openclaw",
    label: "OpenClaw",
    logo: CLIENT_LOGO_URLS.openclaw,
    group: "open",
    surfaceKind: "cli",
    modeTag: "CLI",
    defaultVariant: "cli",
  },
  {
    pillId: "openhands-desktop",
    clientId: "openhands",
    label: "OpenHands",
    logo: CLIENT_LOGO_URLS.openhands,
    group: "open",
    surfaceKind: "desktop",
    modeTag: "Desktop",
    defaultVariant: "desktop",
  },
  {
    pillId: "openhands-cli",
    clientId: "openhands",
    label: "OpenHands",
    logo: CLIENT_LOGO_URLS.openhands,
    group: "open",
    surfaceKind: "cli",
    modeTag: "CLI",
    defaultVariant: "cli",
  },
  {
    pillId: "opencode-desktop",
    clientId: "opencode",
    label: "OpenCode",
    logo: CLIENT_LOGO_URLS.opencode,
    group: "open",
    surfaceKind: "desktop",
    modeTag: "Desktop",
    defaultVariant: "desktop",
  },
  {
    pillId: "opencode-cli",
    clientId: "opencode",
    label: "OpenCode",
    logo: CLIENT_LOGO_URLS.opencode,
    group: "open",
    surfaceKind: "cli",
    modeTag: "CLI",
    defaultVariant: "cli",
  },
  {
    pillId: "jan",
    clientId: "jan",
    label: "Jan",
    logo: CLIENT_LOGO_URLS.jan,
    group: "open",
    surfaceKind: "desktop",
    modeTag: "Desktop",
    defaultVariant: "desktop",
  },
  {
    pillId: "anythingllm",
    clientId: "anythingllm",
    label: "AnythingLLM",
    logo: CLIENT_LOGO_URLS.anythingllm,
    group: "open",
    surfaceKind: "desktop",
    modeTag: "Desktop",
    defaultVariant: "desktop",
  },
  {
    pillId: "ollama",
    clientId: "ollama",
    label: "Ollama",
    logo: CLIENT_LOGO_URLS.ollama,
    group: "open",
    surfaceKind: "cli",
    modeTag: "CLI",
    defaultVariant: "cli",
  },
  {
    pillId: "zed",
    clientId: "zed",
    label: "Zed",
    logo: CLIENT_LOGO_URLS.zed,
    group: "open",
    surfaceKind: "desktop",
    modeTag: "IDE",
    defaultVariant: "desktop",
  },
  {
    pillId: "lmstudio",
    clientId: "lmstudio",
    label: "LM Studio",
    logo: CLIENT_LOGO_URLS.lmstudio,
    group: "open",
    surfaceKind: "desktop",
    modeTag: "Desktop",
    defaultVariant: "desktop",
  },

  // Commercial & cloud Desktop Apps, IDEs & CLIs (15: 9 Desktop/IDE + 6 CLI)
  {
    pillId: "boodlebox",
    clientId: "boodlebox",
    label: "BoodleBox",
    logo: CLIENT_LOGO_URLS.boodlebox,
    group: "desktop",
    surfaceKind: "desktop",
    modeTag: "Desktop",
    defaultVariant: "desktop",
  },
  {
    pillId: "claude-desktop",
    clientId: "claude",
    label: "Claude",
    logo: CLIENT_LOGO_URLS.claude,
    group: "desktop",
    surfaceKind: "desktop",
    modeTag: "Desktop",
    defaultVariant: "desktop",
  },
  {
    pillId: "claude-code",
    clientId: "claude",
    label: "Claude Code",
    logo: CLIENT_LOGO_URLS.claude,
    group: "desktop",
    surfaceKind: "cli",
    modeTag: "CLI",
    defaultVariant: "cli",
  },
  {
    pillId: "antigravity",
    clientId: "antigravity",
    label: "Antigravity",
    logo: CLIENT_LOGO_URLS.antigravity,
    group: "desktop",
    surfaceKind: "desktop",
    modeTag: "Desktop",
    defaultVariant: "desktop",
  },
  {
    pillId: "gemini-cli",
    clientId: "antigravity",
    label: "Gemini",
    logo: EXTRA_CLIENT_LOGO_URLS["gemini-cli"],
    group: "desktop",
    surfaceKind: "cli",
    modeTag: "CLI",
    defaultVariant: "cli",
  },
  {
    pillId: "chatgpt",
    clientId: "openai",
    label: "ChatGPT",
    logo: CLIENT_LOGO_URLS.openai,
    group: "desktop",
    surfaceKind: "desktop",
    modeTag: "Desktop",
    defaultVariant: "desktop",
  },
  {
    pillId: "codex",
    clientId: "openai",
    label: "Codex",
    logo: EXTRA_CLIENT_LOGO_URLS.codex,
    group: "desktop",
    surfaceKind: "cli",
    modeTag: "CLI",
    defaultVariant: "cli",
  },
  {
    pillId: "vscode",
    clientId: "github-copilot",
    label: "VS Code",
    logo: EXTRA_CLIENT_LOGO_URLS.vscode,
    group: "desktop",
    surfaceKind: "desktop",
    modeTag: "IDE",
    defaultVariant: "desktop",
  },
  {
    pillId: "github-copilot",
    clientId: "github-copilot",
    label: "Copilot",
    logo: CLIENT_LOGO_URLS["github-copilot"],
    group: "desktop",
    surfaceKind: "cli",
    modeTag: "CLI",
    defaultVariant: "cli",
  },
  {
    pillId: "m365-copilot",
    clientId: "m365-copilot",
    label: "M365 Copilot",
    logo: CLIENT_LOGO_URLS["m365-copilot"],
    group: "desktop",
    surfaceKind: "desktop",
    modeTag: "Desktop",
    defaultVariant: "desktop",
  },
  {
    pillId: "grok",
    clientId: "grok",
    label: "Grok Build",
    logo: CLIENT_LOGO_URLS.grok,
    group: "desktop",
    surfaceKind: "cli",
    modeTag: "CLI",
    defaultVariant: "cli",
  },
  {
    pillId: "devin-desktop",
    clientId: "devin",
    label: "Devin",
    logo: CLIENT_LOGO_URLS.devin,
    group: "desktop",
    surfaceKind: "desktop",
    modeTag: "Desktop",
    defaultVariant: "desktop",
  },
  {
    pillId: "devin-cli",
    clientId: "devin",
    label: "Devin",
    logo: CLIENT_LOGO_URLS.devin,
    group: "desktop",
    surfaceKind: "cli",
    modeTag: "CLI",
    defaultVariant: "cli",
  },
  {
    pillId: "cursor",
    clientId: "cursor",
    label: "Cursor",
    logo: CLIENT_LOGO_URLS.cursor,
    group: "desktop",
    surfaceKind: "desktop",
    modeTag: "IDE",
    defaultVariant: "desktop",
  },
  {
    pillId: "windsurf",
    clientId: "windsurf",
    label: "Windsurf",
    logo: CLIENT_LOGO_URLS.windsurf,
    group: "desktop",
    surfaceKind: "desktop",
    modeTag: "IDE",
    defaultVariant: "desktop",
  },
];

export const DESKTOP_PILL_COUNT = CONNECTOR_PILLS.filter((p) => p.surfaceKind === "desktop").length;
export const CLI_PILL_COUNT = CONNECTOR_PILLS.filter((p) => p.surfaceKind === "cli").length;

export function getClientSurfacePills(clientId: AiDesktopClientId): {
  desktop?: ConnectorPillDef;
  cli?: ConnectorPillDef;
} {
  const matches = CONNECTOR_PILLS.filter((p) => p.clientId === clientId);
  return {
    desktop: matches.find((p) => p.surfaceKind === "desktop"),
    cli: matches.find((p) => p.surfaceKind === "cli"),
  };
}
