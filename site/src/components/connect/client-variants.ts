// Canonical 2026 AI app explorer metadata and verified Desktop App / CLI MCP
// surfaces for /connect/, /login/, and /account/#ai-apps.
// 23 app families total (13 open-source & open-weight first, 10 commercial & cloud).
// One clean tile per app family; multi-surface tools switch inside the workbench.

import type { AiDesktopClientId } from "../../lib/auth/oauth-catalog";
import { CLIENT_LOGO_URLS, EXTRA_CLIENT_LOGO_URLS } from "../account/oauth-icons";

export type ConnectorSurfaceKind = "desktop" | "cli";
export type ConnectorFilter = "all" | "open" | "desktop" | "cli" | "colorado";

export interface ConnectorSurfaceTab {
  mode: string;
  surfaceKind: ConnectorSurfaceKind;
  label: string;
  shortLabel: string;
  logo: string;
  kind: "command" | "prompt" | "url";
  hint: string;
  template: string;
  copyLabel: "Copy command" | "Copy prompt" | "Copy URL";
  docsUrl: string;
  note?: string;
}

export interface ConnectorAppDef {
  id: AiDesktopClientId;
  name: string;
  tagline: string;
  formerName?: string;
  group: "open" | "desktop";
  logo: string;
  coloradoCity?: string;
  surfaceSummary: string;
  defaultMode: string;
  surfaces: readonly ConnectorSurfaceTab[];
  keywords: readonly string[];
}

export const CONNECTOR_APPS: readonly ConnectorAppDef[] = [
  // Open-source & open-weight (13)
  {
    id: "hermes",
    name: "Hermes",
    tagline: "Self-improving AI agent",
    group: "open",
    logo: CLIENT_LOGO_URLS.hermes,
    surfaceSummary: "Desktop · CLI",
    defaultMode: "desktop",
    surfaces: [
      {
        mode: "desktop",
        surfaceKind: "desktop",
        label: "Desktop App",
        shortLabel: "Desktop",
        logo: CLIENT_LOGO_URLS.hermes,
        kind: "prompt",
        hint: "Paste into Hermes Desktop chat so it updates shared ~/.hermes/config.yaml:",
        template:
          'Add the {name} remote MCP server ({url}, Streamable HTTP, no auth required) under "mcp_servers" as "{id}" in ~/.hermes/config.yaml, preserving existing servers. Then verify the connection.',
        copyLabel: "Copy prompt",
        docsUrl: "https://hermes-agent.org/docs",
      },
      {
        mode: "cli",
        surfaceKind: "cli",
        label: "CLI",
        shortLabel: "CLI",
        logo: CLIENT_LOGO_URLS.hermes,
        kind: "command",
        hint: "Run in your terminal to add this MCP server to ~/.hermes/config.yaml:",
        template: "hermes mcp add {id} --url {url}",
        copyLabel: "Copy command",
        docsUrl: "https://hermes-agent.org/docs",
      },
    ],
    keywords: ["hermes", "nous", "research", "open source", "open weight", "local", "mit", "agent", "desktop", "cli"],
  },
  {
    id: "goose",
    name: "Goose",
    tagline: "Extensible MCP desktop agent",
    group: "open",
    logo: CLIENT_LOGO_URLS.goose,
    surfaceSummary: "Desktop · CLI",
    defaultMode: "desktop",
    surfaces: [
      {
        mode: "desktop",
        surfaceKind: "desktop",
        label: "Desktop App",
        shortLabel: "Desktop",
        logo: CLIENT_LOGO_URLS.goose,
        kind: "prompt",
        hint: "Paste into Goose Desktop chat to add the Streamable HTTP extension:",
        template:
          'Add the {name} remote MCP extension ({url}, Streamable HTTP, no auth headers) to my Goose config (~/.config/goose/config.yaml on macOS/Linux or %APPDATA%/Block/goose/config/config.yaml on Windows) under "extensions" as "{id}" with name "{name}", type "streamable_http", uri "{url}", and enabled: true, preserving my existing extensions. After saving, tell me to restart Goose or start a new session so it loads, then verify the extension tools are available.',
        copyLabel: "Copy prompt",
        docsUrl: "https://goose-docs.ai",
      },
      {
        mode: "cli",
        surfaceKind: "cli",
        label: "CLI",
        shortLabel: "CLI",
        logo: CLIENT_LOGO_URLS.goose,
        kind: "command",
        hint: "Run in your terminal to launch a Goose CLI session with this MCP extension:",
        template: "goose session --with-streamable-http-extension {url}",
        copyLabel: "Copy command",
        docsUrl: "https://goose-docs.ai",
      },
    ],
    keywords: ["goose", "block", "aaif", "open source", "open weight", "local", "apache", "extension", "desktop", "cli"],
  },
  {
    id: "openclaw",
    name: "OpenClaw",
    tagline: "Personal AI gateway & agent",
    group: "open",
    logo: CLIENT_LOGO_URLS.openclaw,
    surfaceSummary: "Desktop · CLI",
    defaultMode: "desktop",
    surfaces: [
      {
        mode: "desktop",
        surfaceKind: "desktop",
        label: "Desktop App",
        shortLabel: "Desktop",
        logo: CLIENT_LOGO_URLS.openclaw,
        kind: "prompt",
        hint: "Paste into OpenClaw Desktop chat so it updates ~/.openclaw/openclaw.json:",
        template:
          'Add the {name} remote MCP server ({url}, Streamable HTTP, no auth required) to ~/.openclaw/openclaw.json as "{id}", preserving existing servers. Then verify the connection.',
        copyLabel: "Copy prompt",
        docsUrl: "https://openclaw.ai/docs/mcp",
      },
      {
        mode: "cli",
        surfaceKind: "cli",
        label: "CLI",
        shortLabel: "CLI",
        logo: CLIENT_LOGO_URLS.openclaw,
        kind: "command",
        hint: "Run in your terminal to update ~/.openclaw/openclaw.json:",
        template: "openclaw mcp add {id} --transport streamable-http --url {url}",
        copyLabel: "Copy command",
        docsUrl: "https://openclaw.ai/docs/mcp",
      },
    ],
    keywords: ["openclaw", "claw", "open source", "open weight", "local", "mit", "gateway", "desktop", "cli"],
  },
  {
    id: "openhands",
    name: "OpenHands",
    tagline: "Autonomous engineering workspace",
    group: "open",
    logo: CLIENT_LOGO_URLS.openhands,
    surfaceSummary: "Desktop · CLI",
    defaultMode: "desktop",
    surfaces: [
      {
        mode: "desktop",
        surfaceKind: "desktop",
        label: "Agent Canvas",
        shortLabel: "Desktop",
        logo: CLIENT_LOGO_URLS.openhands,
        kind: "prompt",
        hint: "Paste into OpenHands Agent Canvas (Desktop) chat:",
        template:
          'Connect the {name} remote MCP server ({url}, Streamable HTTP, Authentication: None) in OpenHands (Customize > MCP Servers > Add custom server) or ~/.openhands/mcp.json as "{id}", preserving existing servers. Then verify the connection.',
        copyLabel: "Copy prompt",
        docsUrl: "https://docs.openhands.dev",
      },
      {
        mode: "cli",
        surfaceKind: "cli",
        label: "CLI",
        shortLabel: "CLI",
        logo: CLIENT_LOGO_URLS.openhands,
        kind: "command",
        hint: "Run in your terminal to update ~/.openhands/mcp.json:",
        template: "openhands mcp add {id} --transport http {url}",
        copyLabel: "Copy command",
        docsUrl: "https://docs.openhands.dev",
      },
    ],
    keywords: ["openhands", "agent canvas", "all hands", "open source", "open weight", "local", "mit", "desktop", "cli"],
  },
  {
    id: "opencode",
    name: "OpenCode",
    tagline: "Open-source coding agent",
    group: "open",
    logo: CLIENT_LOGO_URLS.opencode,
    surfaceSummary: "Desktop · CLI",
    defaultMode: "desktop",
    surfaces: [
      {
        mode: "desktop",
        surfaceKind: "desktop",
        label: "Desktop App",
        shortLabel: "Desktop",
        logo: CLIENT_LOGO_URLS.opencode,
        kind: "prompt",
        hint: "Paste into OpenCode Desktop chat so it updates ~/.config/opencode/opencode.json:",
        template:
          'Add the {name} remote MCP server ({url}, Streamable HTTP, oauth: false) to ~/.config/opencode/opencode.json under "mcp" as "{id}", preserving existing servers. Then verify the connection.',
        copyLabel: "Copy prompt",
        docsUrl: "https://opencode.ai/docs/mcp-servers",
      },
      {
        mode: "cli",
        surfaceKind: "cli",
        label: "CLI",
        shortLabel: "CLI",
        logo: CLIENT_LOGO_URLS.opencode,
        kind: "command",
        hint: "Run in your terminal to update ~/.config/opencode/opencode.json:",
        template: "opencode mcp add {id} --url {url}",
        copyLabel: "Copy command",
        docsUrl: "https://opencode.ai/docs/mcp-servers",
      },
    ],
    keywords: ["opencode", "open source", "open weight", "local", "mit", "coding", "terminal", "desktop", "cli"],
  },
  {
    id: "mistral-vibe",
    name: "Mistral Vibe",
    tagline: "Open-source coding assistant",
    group: "open",
    logo: CLIENT_LOGO_URLS["mistral-vibe"],
    surfaceSummary: "Desktop · CLI",
    defaultMode: "desktop",
    surfaces: [
      {
        mode: "desktop",
        surfaceKind: "desktop",
        label: "Desktop & CLI",
        shortLabel: "Desktop",
        logo: CLIENT_LOGO_URLS["mistral-vibe"],
        kind: "prompt",
        hint: "Paste into Mistral Vibe Desktop or CLI chat to write keyless Streamable HTTP to ~/.vibe/config.toml:",
        template:
          'Add the {name} remote MCP server ({url}, Streamable HTTP, no OAuth, no auth headers) to ~/.vibe/config.toml under mcp_servers with name = "{id}", transport = "streamable-http", and url = "{url}". Use [[mcp_servers]] (replacing any empty mcp_servers = [] line, or appending to an existing inline array), preserve existing servers, validate the TOML before saving, and do not configure OAuth or a keyed [mcp_servers.{id}] table. Then verify the connection.',
        copyLabel: "Copy prompt",
        docsUrl: "https://docs.mistral.ai/vibe/code/cli/mcp-servers",
      },
      {
        mode: "cli",
        surfaceKind: "cli",
        label: "CLI (vibe-acp)",
        shortLabel: "CLI",
        logo: CLIENT_LOGO_URLS["mistral-vibe"],
        kind: "prompt",
        hint: "Avoid vibe mcp add (it triggers OAuth). Add keyless Streamable HTTP directly to ~/.vibe/config.toml:",
        template:
          'Add the {name} remote MCP server ({url}, Streamable HTTP, no OAuth, no auth headers) to ~/.vibe/config.toml under mcp_servers with name = "{id}", transport = "streamable-http", and url = "{url}". Use [[mcp_servers]] (replacing any empty mcp_servers = [] line, or appending to an existing inline array), preserve existing servers, validate the TOML before saving, and do not configure OAuth or a keyed [mcp_servers.{id}] table. Then verify the connection.',
        copyLabel: "Copy prompt",
        docsUrl: "https://docs.mistral.ai/vibe/code/cli/mcp-servers",
      },
    ],
    keywords: ["mistral", "mistral vibe", "vibe", "vibe-acp", "le chat", "apache", "open source", "open weight", "desktop", "cli"],
  },
  {
    id: "kilo",
    name: "Kilo Code",
    tagline: "Multi-model coding assistant",
    group: "open",
    logo: CLIENT_LOGO_URLS.kilo,
    surfaceSummary: "Desktop · CLI",
    defaultMode: "desktop",
    surfaces: [
      {
        mode: "desktop",
        surfaceKind: "desktop",
        label: "Desktop",
        shortLabel: "Desktop",
        logo: CLIENT_LOGO_URLS.kilo,
        kind: "prompt",
        hint: "Paste into Kilo Code Desktop chat (shared ~/.config/kilo/kilo.json):",
        template:
          'Add the {name} remote MCP server ({url}, Streamable HTTP, no auth required) to ~/.config/kilo/kilo.json as "{id}", preserving existing servers. Then verify the connection.',
        copyLabel: "Copy prompt",
        docsUrl: "https://kilo.ai/docs/features/mcp/using-mcp-in-kilo",
      },
      {
        mode: "cli",
        surfaceKind: "cli",
        label: "CLI",
        shortLabel: "CLI",
        logo: CLIENT_LOGO_URLS.kilo,
        kind: "command",
        hint: "Run in your terminal (writes to ~/.config/kilo/kilo.json):",
        template: "kilo mcp add {id} --url {url}",
        copyLabel: "Copy command",
        docsUrl: "https://kilo.ai/docs/features/mcp/using-mcp-in-kilo",
        note: "You can also run `kilo mcp add` interactively to configure ~/.config/kilo/kilo.json.",
      },
    ],
    keywords: ["kilo", "kilo code", "kilocode", "anaconda", "apache", "open source", "open weight", "desktop", "ide", "cli"],
  },
  {
    id: "cline",
    name: "Cline",
    tagline: "Autonomous coding assistant",
    group: "open",
    logo: CLIENT_LOGO_URLS.cline,
    surfaceSummary: "Desktop · CLI",
    defaultMode: "desktop",
    surfaces: [
      {
        mode: "desktop",
        surfaceKind: "desktop",
        label: "Desktop",
        shortLabel: "Desktop",
        logo: CLIENT_LOGO_URLS.cline,
        kind: "prompt",
        hint: "Paste into Cline Desktop chat:",
        template:
          'Add the {name} remote MCP server ({url}, Streamable HTTP, no auth required) to ~/.cline/data/settings/cline_mcp_settings.json under "mcpServers" as "{id}", preserving existing servers. Then verify the connection.',
        copyLabel: "Copy prompt",
        docsUrl: "https://docs.cline.bot/mcp/configuring-mcp-servers",
      },
      {
        mode: "cli",
        surfaceKind: "cli",
        label: "CLI",
        shortLabel: "CLI",
        logo: CLIENT_LOGO_URLS.cline,
        kind: "command",
        hint: "Run in your terminal to update ~/.cline/data/settings/cline_mcp_settings.json:",
        template: "cline mcp add --transport http {id} {url}",
        copyLabel: "Copy command",
        docsUrl: "https://docs.cline.bot/mcp/configuring-mcp-servers",
      },
    ],
    keywords: ["cline", "apache", "open source", "open weight", "desktop", "ide", "vscode", "jetbrains", "cli"],
  },
  {
    id: "jan",
    name: "Jan",
    tagline: "Offline-first local AI chat",
    group: "open",
    logo: CLIENT_LOGO_URLS.jan,
    surfaceSummary: "Desktop · CLI",
    defaultMode: "desktop",
    surfaces: [
      {
        mode: "desktop",
        surfaceKind: "desktop",
        label: "Desktop App",
        shortLabel: "Desktop",
        logo: CLIENT_LOGO_URLS.jan,
        kind: "prompt",
        hint: "Paste into Jan Desktop chat to update shared mcp_config.json:",
        template:
          'Add the {name} remote MCP server ({url}, Streamable HTTP, no auth required) to mcp_config.json inside my active Jan data folder under "mcpServers" as "{id}": { "type": "http", "url": "{url}", "active": true }, preserving my existing servers. After saving, tell me to quit and relaunch Jan Desktop so it loads, then verify the server tools are available. If you cannot locate the active data folder or edit files directly, guide me through Settings > MCP Servers and confirm once connected.',
        copyLabel: "Copy prompt",
        docsUrl: "https://jan.ai/docs",
      },
      {
        mode: "cli",
        surfaceKind: "cli",
        label: "Jan CLI",
        shortLabel: "CLI",
        logo: CLIENT_LOGO_URLS.jan,
        kind: "command",
        hint: "Run in your terminal (shared with Jan Desktop and Jan Agent via mcp_config.json):",
        template: "jan cli mcp add {id} --type http --url {url} --active",
        copyLabel: "Copy command",
        docsUrl: "https://jan.ai/docs",
        note: "Jan CLI writes directly to the same mcp_config.json file used by Jan Desktop and Jan Agent.",
      },
    ],
    keywords: ["jan", "menlo", "open source", "open weight", "local", "offline", "apache", "desktop", "cli", "jan agent"],
  },
  {
    id: "zed",
    name: "Zed",
    tagline: "Fast collaborative AI editor",
    group: "open",
    logo: CLIENT_LOGO_URLS.zed,
    coloradoCity: "Boulder, CO",
    surfaceSummary: "Desktop",
    defaultMode: "desktop",
    surfaces: [
      {
        mode: "desktop",
        surfaceKind: "desktop",
        label: "Desktop App",
        shortLabel: "Desktop",
        logo: CLIENT_LOGO_URLS.zed,
        kind: "prompt",
        hint: "Paste into Zed Agent Panel to add context_servers in settings.json:",
        template:
          'Add the {name} remote MCP server ({url}, no auth required) to my Zed settings.json (~/.config/zed/settings.json on macOS/Linux or %APPDATA%/Zed/settings.json on Windows) under "context_servers" as "{id}": { "url": "{url}" }, preserving my existing settings. Then verify the connection.',
        copyLabel: "Copy prompt",
        docsUrl: "https://zed.dev/docs/ai/mcp",
      },
    ],
    keywords: ["zed", "boulder", "colorado", "ide", "editor", "rust", "open source", "context_servers", "acp"],
  },
  {
    id: "anythingllm",
    name: "AnythingLLM",
    tagline: "Private AI document workspace",
    group: "open",
    logo: CLIENT_LOGO_URLS.anythingllm,
    surfaceSummary: "Desktop",
    defaultMode: "desktop",
    surfaces: [
      {
        mode: "desktop",
        surfaceKind: "desktop",
        label: "Desktop App",
        shortLabel: "Desktop",
        logo: CLIENT_LOGO_URLS.anythingllm,
        kind: "prompt",
        hint: "Paste into AnythingLLM Desktop chat:",
        template:
          'Add the {name} remote MCP server ({url}, Streamable HTTP, no auth required) to my AnythingLLM MCP config (anythingllm_mcp_servers.json) under "mcpServers" as "{id}": { "type": "streamable", "url": "{url}" }, preserving my existing servers. If you cannot edit files directly, guide me step by step and confirm once connected.',
        copyLabel: "Copy prompt",
        docsUrl: "https://docs.anythingllm.com/mcp-compatibility/overview",
      },
    ],
    keywords: ["anythingllm", "mintplex", "open source", "open weight", "local", "rag", "workspace", "desktop"],
  },
  {
    id: "ollama",
    name: "Ollama",
    tagline: "Local open-weight model engine",
    group: "open",
    logo: CLIENT_LOGO_URLS.ollama,
    surfaceSummary: "CLI bridge",
    defaultMode: "cli",
    surfaces: [
      {
        mode: "cli",
        surfaceKind: "cli",
        label: "CLI Bridge (ollmcp)",
        shortLabel: "CLI",
        logo: CLIENT_LOGO_URLS.ollama,
        kind: "command",
        hint: "Ollama Desktop has no native MCP client yet. Connect via ollmcp, mcphost, Goose, or OpenCode:",
        template: "ollmcp mcp add --transport http {id} {url}",
        copyLabel: "Copy command",
        docsUrl: "https://ollama.com",
        note: "Pairs localhost:11434 local models with remote MCP servers.",
      },
    ],
    keywords: ["ollama", "ollmcp", "mcphost", "open source", "open weight", "local", "llama", "cli", "bridge"],
  },
  {
    id: "lmstudio",
    name: "LM Studio",
    tagline: "Local open-weight model runner",
    group: "open",
    logo: CLIENT_LOGO_URLS.lmstudio,
    surfaceSummary: "Desktop",
    defaultMode: "desktop",
    surfaces: [
      {
        mode: "desktop",
        surfaceKind: "desktop",
        label: "Desktop App",
        shortLabel: "Desktop",
        logo: CLIENT_LOGO_URLS.lmstudio,
        kind: "prompt",
        hint: "Paste into LM Studio chat (Program tab > ~/.lmstudio/mcp.json):",
        template:
          'Add the {name} remote MCP server ({url}, Streamable HTTP, no auth required) to my LM Studio config (~/.lmstudio/mcp.json) under "mcpServers" as "{id}": { "url": "{url}" }, preserving my existing servers. If you cannot edit files directly, guide me step by step and confirm once connected.',
        copyLabel: "Copy prompt",
        docsUrl: "https://lmstudio.ai/docs/app/plugins/mcp",
        note: "The lms CLI manages models and local inference servers; MCP servers are configured in ~/.lmstudio/mcp.json.",
      },
    ],
    keywords: ["lm studio", "lmstudio", "lms", "open weight", "local", "gguf", "desktop"],
  },

  // Commercial & cloud (10)
  {
    id: "boodlebox",
    name: "BoodleBox",
    tagline: "Multi-model team AI workspace",
    group: "desktop",
    logo: CLIENT_LOGO_URLS.boodlebox,
    coloradoCity: "Colorado Springs, CO",
    surfaceSummary: "Desktop · Web",
    defaultMode: "desktop",
    surfaces: [
      {
        mode: "desktop",
        surfaceKind: "desktop",
        label: "Desktop & Web",
        shortLabel: "Desktop",
        logo: CLIENT_LOGO_URLS.boodlebox,
        kind: "prompt",
        hint: "Paste into BoodleBox chat (requires Boodle Power for custom Connectors):",
        template:
          'Connect the {name} remote MCP server ({url}, Streamable HTTP, Authentication: None) in BoodleBox (Banks > Connectors, requires Boodle Power). If you cannot add Connectors directly, guide me step by step and confirm once connected.',
        copyLabel: "Copy prompt",
        docsUrl: "https://boodlebox.ai/kb/how-to-connect-an-mcp-server",
      },
    ],
    keywords: ["boodlebox", "colorado springs", "colorado", "connectors", "desktop", "web", "team"],
  },
  {
    id: "claude",
    name: "Claude",
    tagline: "Reasoning & coding assistant",
    group: "desktop",
    logo: CLIENT_LOGO_URLS.claude,
    surfaceSummary: "Desktop · CLI",
    defaultMode: "desktop",
    surfaces: [
      {
        mode: "desktop",
        surfaceKind: "desktop",
        label: "Claude Desktop / Web",
        shortLabel: "Desktop",
        logo: CLIENT_LOGO_URLS.claude,
        kind: "url",
        hint: "Open Customize > Connectors > + Add > Add custom connector (choose No sign in) and paste:",
        template: "{url}",
        copyLabel: "Copy URL",
        docsUrl: "https://support.claude.com",
        note: "Works in Claude Desktop chat, Cowork, and claude.ai. Or download the skill ZIP below.",
      },
      {
        mode: "cli",
        surfaceKind: "cli",
        label: "Claude Code CLI",
        shortLabel: "CLI",
        logo: EXTRA_CLIENT_LOGO_URLS["claude-code"],
        kind: "command",
        hint: "Run in your terminal to add this server to Claude Code:",
        template: "claude mcp add --transport http {id} {url}",
        copyLabel: "Copy command",
        docsUrl: "https://code.claude.com/docs/mcp",
      },
    ],
    keywords: ["claude", "anthropic", "claude code", "cowork", "claude.ai", "desktop", "cli", "web"],
  },
  {
    id: "gemini",
    name: "Gemini",
    tagline: "Multimodal & Workspace assistant",
    group: "desktop",
    logo: CLIENT_LOGO_URLS.gemini,
    surfaceSummary: "Desktop · CLI",
    defaultMode: "desktop",
    surfaces: [
      {
        mode: "desktop",
        surfaceKind: "desktop",
        label: "Gemini Desktop / Web",
        shortLabel: "Desktop",
        logo: CLIENT_LOGO_URLS.gemini,
        kind: "url",
        hint: "Add this URL as a custom MCP connector in Gemini Desktop / Workspace Enterprise (or sync via ~/.gemini/settings.json):",
        template: "{url}",
        copyLabel: "Copy URL",
        docsUrl: "https://ai.google.dev/gemini-api/docs",
      },
      {
        mode: "cli",
        surfaceKind: "cli",
        label: "Gemini CLI",
        shortLabel: "CLI",
        logo: EXTRA_CLIENT_LOGO_URLS["gemini-cli"],
        kind: "command",
        hint: "Run in your terminal to register in ~/.gemini/settings.json:",
        template: "gemini mcp add -t http {id} {url}",
        copyLabel: "Copy command",
        docsUrl: "https://geminicli.com/docs/tools/mcp-server/",
      },
    ],
    keywords: ["gemini", "google", "gemini cli", "gemini desktop", "workspace", "web", "desktop", "cli"],
  },
  {
    id: "antigravity",
    name: "Antigravity",
    tagline: "Agent-first desktop workspace",
    formerName: "Formerly Windsurf",
    group: "desktop",
    logo: CLIENT_LOGO_URLS.antigravity,
    surfaceSummary: "Desktop · CLI",
    defaultMode: "desktop",
    surfaces: [
      {
        mode: "desktop",
        surfaceKind: "desktop",
        label: "Antigravity Desktop",
        shortLabel: "Desktop",
        logo: CLIENT_LOGO_URLS.antigravity,
        kind: "prompt",
        hint: "Paste into Antigravity Desktop chat to update shared ~/.gemini/antigravity/mcp_config.json:",
        template:
          'Add the {name} remote MCP server ({url}, Streamable HTTP, no auth required) to ~/.gemini/antigravity/mcp_config.json under "mcpServers" as "{id}": { "serverUrl": "{url}" }, preserving existing servers. Then verify the connection.',
        copyLabel: "Copy prompt",
        docsUrl: "https://antigravity.google/docs",
      },
      {
        mode: "cli",
        surfaceKind: "cli",
        label: "Antigravity CLI (agy)",
        shortLabel: "CLI",
        logo: CLIENT_LOGO_URLS.antigravity,
        kind: "command",
        hint: "Run in your terminal (shares MCP config with Antigravity Desktop):",
        template: "agy mcp add --type http {id} {url}",
        copyLabel: "Copy command",
        docsUrl: "https://antigravity.google/docs",
      },
    ],
    keywords: ["antigravity", "agy", "google", "windsurf", "codeium", "cascade", "ide", "desktop", "cli"],
  },
  {
    id: "openai",
    name: "ChatGPT & Codex",
    tagline: "General AI & coding assistant",
    group: "desktop",
    logo: CLIENT_LOGO_URLS.openai,
    surfaceSummary: "Desktop · CLI",
    defaultMode: "desktop",
    surfaces: [
      {
        mode: "desktop",
        surfaceKind: "desktop",
        label: "ChatGPT Desktop / Web",
        shortLabel: "ChatGPT",
        logo: CLIENT_LOGO_URLS.openai,
        kind: "url",
        hint: "In ChatGPT (Settings > Connectors), add a remote MCP server with Authentication: None and paste:",
        template: "{url}",
        copyLabel: "Copy URL",
        docsUrl: "https://platform.openai.com/docs/mcp",
      },
      {
        mode: "codex-desktop",
        surfaceKind: "desktop",
        label: "Codex Desktop",
        shortLabel: "Codex App",
        logo: EXTRA_CLIENT_LOGO_URLS.codex,
        kind: "prompt",
        hint: "Paste into Codex Desktop (Settings > MCP Servers, shared ~/.codex/config.toml):",
        template:
          'Add the {name} remote MCP server ({url}, Streamable HTTP, no auth required) to ~/.codex/config.toml under [mcp_servers.{id}] with url = "{url}", preserving existing servers. Then verify the connection.',
        copyLabel: "Copy prompt",
        docsUrl: "https://developers.openai.com/codex/mcp",
      },
      {
        mode: "cli",
        surfaceKind: "cli",
        label: "Codex CLI",
        shortLabel: "CLI",
        logo: EXTRA_CLIENT_LOGO_URLS.codex,
        kind: "command",
        hint: "Run in your terminal (updates ~/.codex/config.toml shared with Codex Desktop):",
        template: "codex mcp add {id} --url {url}",
        copyLabel: "Copy command",
        docsUrl: "https://developers.openai.com/codex/mcp",
      },
    ],
    keywords: ["openai", "chatgpt", "codex", "desktop", "cli", "web", "toml"],
  },
  {
    id: "grok",
    name: "Grok Build",
    tagline: "Real-time AI & coding desktop app",
    formerName: "Formerly Cursor",
    group: "desktop",
    logo: CLIENT_LOGO_URLS.grok,
    surfaceSummary: "Desktop · CLI",
    defaultMode: "desktop",
    surfaces: [
      {
        mode: "desktop",
        surfaceKind: "desktop",
        label: "Grok Build Desktop",
        shortLabel: "Desktop",
        logo: CLIENT_LOGO_URLS.grok,
        kind: "prompt",
        hint: "Paste into Grok Build Desktop (shares ~/.grok/config.toml):",
        template:
          'Add the {name} remote MCP server ({url}, Streamable HTTP, no auth required) to ~/.grok/config.toml under [mcp_servers.{id}] with url = "{url}", preserving existing servers. Then verify the connection.',
        copyLabel: "Copy prompt",
        docsUrl: "https://docs.x.ai",
      },
      {
        mode: "cli",
        surfaceKind: "cli",
        label: "Grok Build CLI",
        shortLabel: "CLI",
        logo: CLIENT_LOGO_URLS.grok,
        kind: "command",
        hint: "Run in your terminal (shares ~/.grok/config.toml with Grok Build Desktop):",
        template: "grok mcp add --transport http {id} {url}",
        copyLabel: "Copy command",
        docsUrl: "https://docs.x.ai",
      },
    ],
    keywords: ["grok", "grok build", "grokbuild", "xai", "cursor", "ide", "desktop", "cli", "tui"],
  },
  {
    id: "devin",
    name: "Devin",
    tagline: "Autonomous engineering agent",
    group: "desktop",
    logo: CLIENT_LOGO_URLS.devin,
    surfaceSummary: "Desktop · CLI",
    defaultMode: "desktop",
    surfaces: [
      {
        mode: "desktop",
        surfaceKind: "desktop",
        label: "Devin Desktop",
        shortLabel: "Desktop",
        logo: CLIENT_LOGO_URLS.devin,
        kind: "prompt",
        hint: "Paste into Devin Desktop chat (Customize > MCPs):",
        template:
          'Add the {name} remote MCP server ({url}, Streamable HTTP, no auth required) to ~/.config/devin/mcp_config.json under "mcpServers" as "{id}", preserving my existing servers. Then verify the connection.',
        copyLabel: "Copy prompt",
        docsUrl: "https://docs.devin.ai",
      },
      {
        mode: "cli",
        surfaceKind: "cli",
        label: "Devin CLI",
        shortLabel: "CLI",
        logo: CLIENT_LOGO_URLS.devin,
        kind: "command",
        hint: "Run in your terminal to update ~/.config/devin/mcp_config.json:",
        template: "devin mcp add -s user {id} {url}",
        copyLabel: "Copy command",
        docsUrl: "https://docs.devin.ai",
      },
    ],
    keywords: ["devin", "cognition", "desktop", "cli", "ide", "autonomous"],
  },
  {
    id: "github-copilot",
    name: "GitHub Copilot",
    tagline: "Developer AI coding assistant",
    group: "desktop",
    logo: CLIENT_LOGO_URLS["github-copilot"],
    surfaceSummary: "Desktop · CLI",
    defaultMode: "desktop",
    surfaces: [
      {
        mode: "desktop",
        surfaceKind: "desktop",
        label: "GitHub Copilot Desktop App",
        shortLabel: "Desktop",
        logo: CLIENT_LOGO_URLS["github-copilot"],
        kind: "prompt",
        hint: "Open GitHub Copilot Desktop (Customize > MCP > Add server, Streamable HTTP, no auth) or paste:",
        template:
          'Add the {name} remote MCP server ({url}, Streamable HTTP, no auth required) in GitHub Copilot Desktop under Customize > MCP as "{id}". Then verify the connection.',
        copyLabel: "Copy prompt",
        docsUrl: "https://docs.github.com/en/copilot/how-tos/provide-context/use-mcp",
      },
      {
        mode: "vscode",
        surfaceKind: "desktop",
        label: "VS Code",
        shortLabel: "VS Code",
        logo: EXTRA_CLIENT_LOGO_URLS.vscode,
        kind: "command",
        hint: "Run in your terminal to register this MCP server directly inside VS Code (.vscode/mcp.json):",
        template: 'code --add-mcp \'{"name":"{id}","type":"http","url":"{url}"}\'',
        copyLabel: "Copy command",
        docsUrl: "https://code.visualstudio.com/docs/copilot/chat/mcp-servers",
      },
      {
        mode: "cli",
        surfaceKind: "cli",
        label: "GitHub Copilot CLI",
        shortLabel: "CLI",
        logo: CLIENT_LOGO_URLS["github-copilot"],
        kind: "command",
        hint: "Run in your terminal (inside an interactive session, /mcp add also opens the form):",
        template: "copilot mcp add --transport http {id} {url}",
        copyLabel: "Copy command",
        docsUrl: "https://docs.github.com/copilot",
      },
    ],
    keywords: ["vscode", "vs code", "github copilot", "github copilot desktop", "copilot", "github", "ide", "desktop", "cli"],
  },
  {
    id: "m365-copilot",
    name: "Microsoft Copilot",
    tagline: "Windows & Microsoft 365 assistant",
    group: "desktop",
    logo: CLIENT_LOGO_URLS["m365-copilot"],
    surfaceSummary: "Desktop · CLI",
    defaultMode: "desktop",
    surfaces: [
      {
        mode: "desktop",
        surfaceKind: "desktop",
        label: "Desktop App / Teams",
        shortLabel: "Desktop",
        logo: CLIENT_LOGO_URLS["m365-copilot"],
        kind: "url",
        hint: "In Microsoft Copilot Desktop or Copilot Studio (Tools > Add a tool > Model Context Protocol), paste:",
        template: "{url}",
        copyLabel: "Copy URL",
        docsUrl: "https://learn.microsoft.com/en-us/microsoft-copilot-studio/agent-extend-action-mcp",
      },
      {
        mode: "cli",
        surfaceKind: "cli",
        label: "Copilot CLI (wiqd)",
        shortLabel: "CLI",
        logo: CLIENT_LOGO_URLS["m365-copilot"],
        kind: "prompt",
        hint: "Use Work IQ Dev Tools (wiqd) or Power Platform CLI to attach this remote MCP server:",
        template:
          'Configure the {name} remote MCP server ({url}, Streamable HTTP, read-only, no auth required) using Microsoft Copilot Work IQ Dev Tools (wiqd) or Power Platform CLI, then verify the declarative agent connection.',
        copyLabel: "Copy prompt",
        docsUrl: "https://learn.microsoft.com/en-us/microsoft-365-copilot/extensibility/",
      },
    ],
    keywords: ["microsoft", "microsoft copilot", "m365", "copilot", "teams", "enterprise", "copilot studio", "wiqd", "work iq", "desktop", "cli"],
  },
  {
    id: "kiro",
    name: "Kiro",
    tagline: "Spec-driven coding desktop app",
    group: "desktop",
    logo: CLIENT_LOGO_URLS.kiro,
    surfaceSummary: "Desktop · CLI",
    defaultMode: "desktop",
    surfaces: [
      {
        mode: "desktop",
        surfaceKind: "desktop",
        label: "Kiro Desktop",
        shortLabel: "Desktop",
        logo: CLIENT_LOGO_URLS.kiro,
        kind: "prompt",
        hint: "Paste into Kiro Desktop chat to update shared ~/.kiro/settings/mcp.json:",
        template:
          'Add the {name} remote MCP server ({url}, Streamable HTTP, no auth required) under "mcpServers" as "{id}" in ~/.kiro/settings/mcp.json, preserving existing servers. Then verify the connection.',
        copyLabel: "Copy prompt",
        docsUrl: "https://kiro.dev/docs/mcp/configuration/",
      },
      {
        mode: "cli",
        surfaceKind: "cli",
        label: "Kiro CLI",
        shortLabel: "CLI",
        logo: CLIENT_LOGO_URLS.kiro,
        kind: "command",
        hint: "Run in your terminal to write to shared ~/.kiro/settings/mcp.json:",
        template: "kiro-cli mcp add --name {id} --url {url}",
        copyLabel: "Copy command",
        docsUrl: "https://kiro.dev/docs/cli/mcp/",
      },
    ],
    keywords: ["kiro", "kiro-cli", "aws", "amazon", "ide", "desktop", "cli"],
  },
];

export const CONNECTOR_APP_BY_ID: Readonly<Record<AiDesktopClientId, ConnectorAppDef>> = Object.fromEntries(
  CONNECTOR_APPS.map((app) => [app.id, app]),
) as Record<AiDesktopClientId, ConnectorAppDef>;

export const TOTAL_APP_COUNT = CONNECTOR_APPS.length;
export const OPEN_APP_COUNT = CONNECTOR_APPS.filter((a) => a.group === "open").length;
export const DESKTOP_APP_COUNT = CONNECTOR_APPS.filter((a) =>
  a.surfaces.some((s) => s.surfaceKind === "desktop"),
).length;
export const CLI_APP_COUNT = CONNECTOR_APPS.filter((a) =>
  a.surfaces.some((s) => s.surfaceKind === "cli"),
).length;
export const COLORADO_APP_COUNT = CONNECTOR_APPS.filter((a) => Boolean(a.coloradoCity)).length;

// Curated /connect/ Top 7 Open + Top 7 Closed (14 featured desktop apps).
// All 23 canonical IDs remain available above for /account/#ai-apps and auth.
export const CONNECT_FEATURED_OPEN_IDS = [
  "hermes",
  "lmstudio",
  "openclaw",
  "opencode",
  "anythingllm",
  "goose",
  "zed",
] as const satisfies readonly AiDesktopClientId[];

export const CONNECT_FEATURED_CLOSED_IDS = [
  "devin",
  "openai",
  "gemini",
  "claude",
  "m365-copilot",
  "grok",
  "boodlebox",
] as const satisfies readonly AiDesktopClientId[];

export const CONNECT_FEATURED_OPEN_APPS: readonly ConnectorAppDef[] = CONNECT_FEATURED_OPEN_IDS.map(
  (id) => CONNECTOR_APP_BY_ID[id],
);
export const CONNECT_FEATURED_CLOSED_APPS: readonly ConnectorAppDef[] = CONNECT_FEATURED_CLOSED_IDS.map(
  (id) => CONNECTOR_APP_BY_ID[id],
);
export const CONNECT_FEATURED_APPS: readonly ConnectorAppDef[] = [
  ...CONNECT_FEATURED_OPEN_APPS,
  ...CONNECT_FEATURED_CLOSED_APPS,
];

export const CONNECT_TOTAL_COUNT = CONNECT_FEATURED_APPS.length;
export const CONNECT_OPEN_COUNT = CONNECT_FEATURED_OPEN_APPS.length;
export const CONNECT_CLOSED_COUNT = CONNECT_FEATURED_CLOSED_APPS.length;
export const CONNECT_DESKTOP_COUNT = CONNECT_FEATURED_APPS.filter((a) =>
  a.surfaces.some((s) => s.surfaceKind === "desktop"),
).length;
export const CONNECT_CLI_COUNT = CONNECT_FEATURED_APPS.filter((a) =>
  a.surfaces.some((s) => s.surfaceKind === "cli"),
).length;
export const CONNECT_COLORADO_COUNT = CONNECT_FEATURED_APPS.filter((a) => Boolean(a.coloradoCity)).length;

export function getAppSurfaceLinks(clientId: AiDesktopClientId): {
  desktop?: ConnectorSurfaceTab;
  cli?: ConnectorSurfaceTab;
} {
  const app = CONNECTOR_APP_BY_ID[clientId];
  if (!app) return {};
  return {
    desktop: app.surfaces.find((s) => s.surfaceKind === "desktop"),
    cli: app.surfaces.find((s) => s.surfaceKind === "cli"),
  };
}
