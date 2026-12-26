// Pure AI-agnostic MCP client configuration builder for regional sites.
// Mirrors all 20 approved clients in data/ai-clients.yaml (asserted in
// region/test/parity.test.ts) without requiring a yaml runtime dependency
// inside @cs/region. Open-source and open-weight AI apps come first.
import type { SiteFile } from "./site.ts";

export type ConnectClientGroupId = "open" | "desktop";

export interface ConnectClientGroup {
  id: ConnectClientGroupId;
  title: string;
}

export interface ConnectClientCard {
  id: string;
  group: ConnectClientGroupId;
  name: string;
  effort: "one-command" | "one-prompt";
  effortLabel: "One command" | "One prompt";
  command?: string;
  prompt?: string;
  promptHint?: string;
  note?: string;
}

export const CONNECT_GROUPS: readonly ConnectClientGroup[] = [
  { id: "open", title: "Open-source & open-weight AI apps" },
  { id: "desktop", title: "More AI desktop & cloud apps" },
];

export const CONNECT_CLIENT_IDS = [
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

export function buildRegionConnectCards(site: Pick<SiteFile, "id" | "name" | "domain">): ConnectClientCard[] {
  const serverId = site.id;
  const serverName = site.name;
  const endpoint = `https://${site.domain}/mcp`;

  return [
    {
      id: "hermes",
      group: "open",
      name: "Hermes Desktop",
      effort: "one-command",
      effortLabel: "One command",
      command: `hermes mcp add ${serverId} --url ${endpoint}`,
      note: "Open-source self-improving agent by Nous Research (MIT). Works with open-weight models; run in terminal or paste into Hermes.",
    },
    {
      id: "goose",
      group: "open",
      name: "Goose",
      effort: "one-prompt",
      effortLabel: "One prompt",
      promptHint: "Paste into Goose Desktop or CLI chat",
      prompt: `Add the ${serverName} remote MCP extension (${endpoint}, Streamable HTTP, no auth headers) to my Goose config (~/.config/goose/config.yaml on macOS/Linux or %APPDATA%/Block/goose/config/config.yaml on Windows) under "extensions" as "${serverId}" with name "${serverName}", type "streamable_http", uri "${endpoint}", and enabled: true, preserving my existing extensions. After saving, tell me to restart Goose or start a new session so it loads, then verify the extension tools are available.`,
      note: "Open-source agent by Block / AAIF (Apache-2.0) that runs open-weight models. Goose updates config.yaml automatically, or launch a session with goose session --with-streamable-http-extension.",
    },
    {
      id: "openclaw",
      group: "open",
      name: "OpenClaw Desktop",
      effort: "one-command",
      effortLabel: "One command",
      command: `openclaw mcp add ${serverId} --transport streamable-http --url ${endpoint}`,
      note: "Open-source desktop agent (MIT) for open-weight and local models. Updates ~/.openclaw/openclaw.json automatically.",
    },
    {
      id: "openhands",
      group: "open",
      name: "OpenHands Desktop (Agent Canvas)",
      effort: "one-command",
      effortLabel: "One command",
      command: `openhands mcp add ${serverId} --transport http ${endpoint}`,
      note: "Open-source software engineering agent (MIT). Updates ~/.openhands/mcp.json automatically.",
    },
    {
      id: "opencode",
      group: "open",
      name: "OpenCode",
      effort: "one-command",
      effortLabel: "One command",
      command: `opencode mcp add ${serverId} --url ${endpoint}`,
      note: "Open-source coding agent (MIT) that runs open-weight models. Updates ~/.config/opencode/opencode.json automatically.",
    },
    {
      id: "jan",
      group: "open",
      name: "Jan Desktop",
      effort: "one-prompt",
      effortLabel: "One prompt",
      promptHint: "Paste into Jan Desktop chat",
      prompt: `Add the ${serverName} remote MCP server (${endpoint}, Streamable HTTP, no auth required) to mcp_config.json inside my active Jan data folder under "mcpServers" as "${serverId}": { "type": "http", "url": "${endpoint}", "active": true }, preserving my existing servers. After saving, tell me to quit and relaunch Jan Desktop so it loads, then verify the server tools are available. If you cannot locate the active data folder or edit files directly, guide me through Settings > MCP Servers and confirm once connected.`,
      note: "Open-source local-first desktop app by Menlo Research (Apache-2.0). Stores servers in mcp_config.json inside Jan's active data folder.",
    },
    {
      id: "anythingllm",
      group: "open",
      name: "AnythingLLM",
      effort: "one-prompt",
      effortLabel: "One prompt",
      promptHint: "Paste into AnythingLLM chat",
      prompt: `Add the ${serverName} remote MCP server (${endpoint}, Streamable HTTP, no auth required) to my AnythingLLM MCP config (anythingllm_mcp_servers.json) under "mcpServers" as "${serverId}": { "type": "streamable", "url": "${endpoint}" }, preserving my existing servers. If you cannot edit files directly, guide me step by step and confirm once connected.`,
      note: "Open-source AI workspace by Mintplex Labs (MIT). Stores servers in anythingllm_mcp_servers.json.",
    },
    {
      id: "ollama",
      group: "open",
      name: "Ollama",
      effort: "one-command",
      effortLabel: "One command",
      command: `ollmcp mcp add --transport http ${serverId} ${endpoint}`,
      note: "Open-source local model engine (MIT). Run models on localhost:11434 and pair via ollmcp, OpenCode, Goose, or LM Studio.",
    },
    {
      id: "zed",
      group: "open",
      name: "Zed",
      effort: "one-prompt",
      effortLabel: "One prompt",
      promptHint: "Paste into Zed Agent Panel",
      prompt: `Add the ${serverName} remote MCP server (${endpoint}, no auth required) to my Zed settings.json (~/.config/zed/settings.json on macOS/Linux or %APPDATA%/Zed/settings.json on Windows) under "context_servers" as "${serverId}": { "url": "${endpoint}" }, preserving my existing settings. Then verify the connection.`,
      note: "Open-source editor built in Boulder, Colorado. Zed's Agent Panel updates your settings.json automatically.",
    },
    {
      id: "lmstudio",
      group: "open",
      name: "LM Studio",
      effort: "one-prompt",
      effortLabel: "One prompt",
      promptHint: "Paste into LM Studio chat",
      prompt: `Add the ${serverName} remote MCP server (${endpoint}, Streamable HTTP, no auth required) to my LM Studio config (~/.lmstudio/mcp.json) under "mcpServers" as "${serverId}": { "url": "${endpoint}" }, preserving my existing servers. If you cannot edit files directly, guide me step by step and confirm once connected.`,
      note: "Local desktop runner for open-weight models. Stores remote servers in ~/.lmstudio/mcp.json.",
    },
    {
      id: "boodlebox",
      group: "desktop",
      name: "BoodleBox",
      effort: "one-prompt",
      effortLabel: "One prompt",
      promptHint: "Paste into BoodleBox chat",
      prompt: `Connect the ${serverName} remote MCP server (${endpoint}, Streamable HTTP, Authentication: None) in BoodleBox (Banks > Connectors, requires Boodle Power). If you cannot add Connectors directly, guide me step by step and confirm once connected.`,
      note: "Multi-model AI workspace headquartered in Colorado Springs, Colorado. Read-only MCP tools run automatically in chat.",
    },
    {
      id: "claude",
      group: "desktop",
      name: "Claude Desktop / Cowork / Code",
      effort: "one-command",
      effortLabel: "One command",
      command: `claude mcp add --transport http ${serverId} ${endpoint}`,
      note: "The command configures Claude Code. For Claude Desktop chat, Cowork, and Claude on the web, add a custom connector using this URL and choose No sign in (Customize > Connectors > + Add > Add custom connector).",
    },
    {
      id: "antigravity",
      group: "desktop",
      name: "Antigravity / Gemini",
      effort: "one-command",
      effortLabel: "One command",
      command: `agy mcp add --type http ${serverId} ${endpoint}`,
      note: `Updates ~/.gemini/config/mcp_config.json automatically. For Gemini CLI, run gemini mcp add -t http NAME URL, replacing URL with ${endpoint} and using a distinct NAME for each server.`,
    },
    {
      id: "openai",
      group: "desktop",
      name: "OpenAI ChatGPT / Codex CLI",
      effort: "one-command",
      effortLabel: "One command",
      command: `codex mcp add ${serverId} --url ${endpoint}`,
      note: "Shared across Codex CLI, IDE extensions, and the Codex desktop app (~/.codex/config.toml). ChatGPT Plugins also accepts this URL with no auth.",
    },
    {
      id: "m365-copilot",
      group: "desktop",
      name: "Microsoft 365 Copilot",
      effort: "one-prompt",
      effortLabel: "One prompt",
      promptHint: "Paste into Microsoft 365 Copilot chat",
      prompt: `Connect the ${serverName} remote MCP server (${endpoint}, Streamable HTTP, read-only, no auth required) for Microsoft 365 Copilot. If you cannot register remote MCP connectors directly, walk me through enabling it in Microsoft 365 and Teams and confirm once connected.`,
      note: "Enterprise assistant integration for Microsoft 365 and Teams.",
    },
    {
      id: "grok",
      group: "desktop",
      name: "xAI Grok Build",
      effort: "one-command",
      effortLabel: "One command",
      command: `grok mcp add --transport http ${serverId} ${endpoint}`,
      note: "Updates ~/.grok/config.toml automatically for Grok Build.",
    },
    {
      id: "devin",
      group: "desktop",
      name: "Devin Desktop",
      effort: "one-command",
      effortLabel: "One command",
      command: `devin mcp add -s user ${serverId} ${endpoint}`,
      note: "Works in Devin Desktop and Devin CLI. Updates ~/.config/devin/mcp_config.json automatically.",
    },
    {
      id: "github-copilot",
      group: "desktop",
      name: "GitHub Copilot",
      effort: "one-command",
      effortLabel: "One command",
      command: `copilot mcp add --transport http ${serverId} ${endpoint}`,
      note: "Updates ~/.copilot/mcp-config.json automatically for GitHub Copilot CLI; in VS Code you can also run code --add-mcp or ask Copilot Chat to add it to .vscode/mcp.json.",
    },
    {
      id: "cursor",
      group: "desktop",
      name: "Cursor",
      effort: "one-prompt",
      effortLabel: "One prompt",
      promptHint: "Paste into Cursor Agent chat",
      prompt: `Add the ${serverName} remote MCP server (${endpoint}, Streamable HTTP, no auth required) to my Cursor config (~/.cursor/mcp.json on macOS/Linux or %USERPROFILE%\\.cursor\\mcp.json on Windows) under "mcpServers" as "${serverId}": { "url": "${endpoint}" }, preserving my existing servers. Then verify the connection.`,
      note: "AI code editor. Cursor's Agent updates ~/.cursor/mcp.json automatically.",
    },
    {
      id: "windsurf",
      group: "desktop",
      name: "Windsurf",
      effort: "one-prompt",
      effortLabel: "One prompt",
      promptHint: "Paste into Windsurf Cascade chat",
      prompt: `Add the ${serverName} remote MCP server (${endpoint}, Streamable HTTP, no auth required) to my Windsurf config (~/.codeium/windsurf/mcp_config.json on macOS/Linux or %USERPROFILE%\\.codeium\\windsurf\\mcp_config.json on Windows) under "mcpServers" as "${serverId}": { "serverUrl": "${endpoint}" }, preserving my existing servers. Then verify the connection.`,
      note: "AI IDE. Windsurf Cascade updates ~/.codeium/windsurf/mcp_config.json automatically.",
    },
  ];
}

export function buildRegionPrompts(site: Pick<SiteFile, "name" | "region">): string[] {
  return [
    `Summarize the ${site.name} startup ecosystem and counts across all six datasets.`,
    `List startups in ${site.name} (region "${site.region}") with their sectors and cities.`,
    `Show upcoming startup events in ${site.name} and any statewide events worth watching.`,
    `Which verified ecosystem anchors sit inside ${site.name}?`,
    `Find active investment firms, angel investors, sponsors, and mentor programs supporting founders in ${site.name}.`,
  ];
}
