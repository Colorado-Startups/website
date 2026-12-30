// Pure AI-agnostic MCP client configuration builder for regional sites.
// Mirrors all 23 canonical 2026 app families in data/ai-clients.yaml
// (asserted in region/test/parity.test.ts) without requiring a yaml runtime
// dependency inside @cs/region. Open-source and open-weight AI apps come first.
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
  { id: "open", title: "Light Side: Open-Weight & Open-Source AI Apps" },
  { id: "desktop", title: "Dark Side: Closed-Weight & Commercial AI Apps" },
];

export const CONNECT_CLIENT_IDS = [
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

export function buildRegionConnectCards(site: Pick<SiteFile, "id" | "name" | "domain">): ConnectClientCard[] {
  const serverId = site.id;
  const serverName = site.name;
  const endpoint = `https://${site.domain}/mcp`;

  return [
    {
      id: "hermes",
      group: "open",
      name: "Hermes",
      effort: "one-command",
      effortLabel: "One command",
      command: `hermes mcp add ${serverId} --url ${endpoint}`,
      note: "Open-source self-improving agent by Nous Research (MIT). Hermes Desktop and CLI share ~/.hermes/config.yaml.",
    },
    {
      id: "goose",
      group: "open",
      name: "Goose",
      effort: "one-prompt",
      effortLabel: "One prompt",
      promptHint: "Paste into Goose Desktop chat",
      prompt: `Add the ${serverName} remote MCP extension (${endpoint}, Streamable HTTP, no auth headers) to my Goose config (~/.config/goose/config.yaml on macOS/Linux or %APPDATA%/Block/goose/config/config.yaml on Windows) under "extensions" as "${serverId}" with name "${serverName}", type "streamable_http", uri "${endpoint}", and enabled: true, preserving my existing extensions. After saving, tell me to restart Goose or start a new session so it loads, then verify the extension tools are available.`,
      note: "Open-source agent by Block / AAIF (Apache-2.0). Both Goose Desktop and Goose CLI support Streamable HTTP MCP extensions.",
    },
    {
      id: "openclaw",
      group: "open",
      name: "OpenClaw",
      effort: "one-command",
      effortLabel: "One command",
      command: `openclaw mcp add ${serverId} --transport streamable-http --url ${endpoint}`,
      note: "Open-source desktop and CLI agent (MIT). Shares ~/.openclaw/openclaw.json and supports MCP Control UI.",
    },
    {
      id: "openhands",
      group: "open",
      name: "OpenHands",
      effort: "one-command",
      effortLabel: "One command",
      command: `openhands mcp add ${serverId} --transport http ${endpoint}`,
      note: "Open-source engineering agent (MIT). Agent Canvas Desktop and CLI share ~/.openhands/mcp.json.",
    },
    {
      id: "opencode",
      group: "open",
      name: "OpenCode",
      effort: "one-command",
      effortLabel: "One command",
      command: `opencode mcp add ${serverId} --url ${endpoint}`,
      note: "Open-source coding agent (MIT) for open-weight models. Desktop and CLI share ~/.config/opencode/opencode.json.",
    },
    {
      id: "mistral-vibe",
      group: "open",
      name: "Mistral Vibe",
      effort: "one-prompt",
      effortLabel: "One prompt",
      promptHint: "Paste into Mistral Vibe Desktop or CLI chat",
      prompt: `Add the ${serverName} remote MCP server (${endpoint}, Streamable HTTP, no OAuth, no auth headers) to ~/.vibe/config.toml under mcp_servers with name = "${serverId}", transport = "streamable-http", and url = "${endpoint}". Use [[mcp_servers]] (replacing any empty mcp_servers = [] line, or appending to an existing inline array), preserve existing servers, validate the TOML before saving, and do not configure OAuth or a keyed [mcp_servers.${serverId}] table. Then verify the connection.`,
      note: "Open-source agent by Mistral AI (Apache-2.0). Vibe Desktop, CLI, and vibe-acp share ~/.vibe/config.toml (keyless Streamable HTTP, no OAuth).",
    },
    {
      id: "kilo",
      group: "open",
      name: "Kilo Code",
      effort: "one-command",
      effortLabel: "One command",
      command: `kilo mcp add ${serverId} --url ${endpoint}`,
      note: "Open-source coding agent by Kilo / Anaconda (Apache-2.0). Desktop, IDE extensions, and CLI share ~/.config/kilo/kilo.json.",
    },
    {
      id: "cline",
      group: "open",
      name: "Cline",
      effort: "one-command",
      effortLabel: "One command",
      command: `cline mcp add --transport http ${serverId} ${endpoint}`,
      note: "Open-source coding agent (Apache-2.0). Cline Desktop, IDE extensions, and CLI share ~/.cline/data/settings/cline_mcp_settings.json.",
    },
    {
      id: "jan",
      group: "open",
      name: "Jan",
      effort: "one-prompt",
      effortLabel: "One prompt",
      promptHint: "Paste into Jan Desktop chat",
      prompt: `Add the ${serverName} remote MCP server (${endpoint}, Streamable HTTP, no auth required) to mcp_config.json inside my active Jan data folder under "mcpServers" as "${serverId}": { "type": "http", "url": "${endpoint}", "active": true }, preserving my existing servers. After saving, tell me to quit and relaunch Jan Desktop so it loads, then verify the server tools are available. If you cannot locate the active data folder or edit files directly, guide me through Settings > MCP Servers and confirm once connected.`,
      note: "Open-source local-first app by Menlo Research (Apache-2.0). Jan Desktop and Jan CLI share mcp_config.json.",
    },
    {
      id: "zed",
      group: "open",
      name: "Zed",
      effort: "one-prompt",
      effortLabel: "One prompt",
      promptHint: "Paste into Zed Agent Panel",
      prompt: `Add the ${serverName} remote MCP server (${endpoint}, no auth required) to my Zed settings.json (~/.config/zed/settings.json on macOS/Linux or %APPDATA%/Zed/settings.json on Windows) under "context_servers" as "${serverId}": { "url": "${endpoint}" }, preserving my existing settings. Then verify the connection.`,
      note: "Open-source editor built in Boulder, Colorado. Manage servers in settings.json or Settings > AI > MCP Servers.",
    },
    {
      id: "anythingllm",
      group: "open",
      name: "AnythingLLM",
      effort: "one-prompt",
      effortLabel: "One prompt",
      promptHint: "Paste into AnythingLLM Desktop chat",
      prompt: `Add the ${serverName} remote MCP server (${endpoint}, Streamable HTTP, no auth required) to my AnythingLLM MCP config (anythingllm_mcp_servers.json) under "mcpServers" as "${serverId}": { "type": "streamable", "url": "${endpoint}" }, preserving my existing servers. If you cannot edit files directly, guide me step by step and confirm once connected.`,
      note: "Open-source AI workspace by Mintplex Labs (MIT). Desktop app only; no native CLI MCP client.",
    },
    {
      id: "ollama",
      group: "open",
      name: "Ollama",
      effort: "one-command",
      effortLabel: "One command",
      command: `ollmcp mcp add --transport http ${serverId} ${endpoint}`,
      note: "Open-source local model engine (MIT). Pair localhost:11434 models via ollmcp, mcphost, Goose, OpenCode, or LM Studio.",
    },
    {
      id: "lmstudio",
      group: "open",
      name: "LM Studio",
      effort: "one-prompt",
      effortLabel: "One prompt",
      promptHint: "Paste into LM Studio chat",
      prompt: `Add the ${serverName} remote MCP server (${endpoint}, Streamable HTTP, no auth required) to my LM Studio config (~/.lmstudio/mcp.json) under "mcpServers" as "${serverId}": { "url": "${endpoint}" }, preserving my existing servers. If you cannot edit files directly, guide me step by step and confirm once connected.`,
      note: "Local desktop runner for open-weight models. The lms CLI manages models; MCP servers live in ~/.lmstudio/mcp.json.",
    },
    {
      id: "boodlebox",
      group: "desktop",
      name: "BoodleBox",
      effort: "one-prompt",
      effortLabel: "One prompt",
      promptHint: "Paste into BoodleBox chat",
      prompt: `Connect the ${serverName} remote MCP server (${endpoint}, Streamable HTTP, Authentication: None) in BoodleBox (Banks > Connectors, requires Boodle Power). If you cannot add Connectors directly, guide me step by step and confirm once connected.`,
      note: "Multi-model AI workspace headquartered in Colorado Springs, Colorado. Remote web Connectors only; no CLI.",
    },
    {
      id: "claude",
      group: "desktop",
      name: "Claude",
      effort: "one-command",
      effortLabel: "One command",
      command: `claude mcp add --transport http ${serverId} ${endpoint}`,
      note: "Claude Code CLI and Claude Desktop manage MCP servers separately. In Claude Desktop, Cowork, or claude.ai, add a custom connector with No sign in.",
    },
    {
      id: "gemini",
      group: "desktop",
      name: "Gemini",
      effort: "one-command",
      effortLabel: "One command",
      command: `gemini mcp add -t http ${serverId} ${endpoint}`,
      note: "Google Gemini CLI writes to ~/.gemini/settings.json. Add the URL as a custom MCP connector in Gemini Desktop or Workspace Enterprise.",
    },
    {
      id: "antigravity",
      group: "desktop",
      name: "Antigravity",
      effort: "one-command",
      effortLabel: "One command",
      command: `agy mcp add --type http ${serverId} ${endpoint}`,
      note: "Google's agent-first Desktop IDE and agy CLI (replaces Windsurf). Desktop and CLI share ~/.gemini/antigravity/mcp_config.json.",
    },
    {
      id: "openai",
      group: "desktop",
      name: "ChatGPT",
      effort: "one-prompt",
      effortLabel: "One prompt",
      promptHint: "Paste into ChatGPT Desktop or web",
      prompt: `Connect the ${serverName} remote MCP server (${endpoint}, Streamable HTTP, Authentication: None) in ChatGPT (Settings > Connectors). If you cannot add Connectors directly, guide me step by step and confirm once connected.`,
      note: "Add this URL as a remote MCP connector with no auth in ChatGPT Desktop or ChatGPT web (Settings > Connectors).",
    },
    {
      id: "grok",
      group: "desktop",
      name: "Grok Build",
      effort: "one-command",
      effortLabel: "One command",
      command: `grok mcp add --transport http ${serverId} ${endpoint}`,
      note: "xAI's unified coding desktop app and CLI (formerly Cursor). Both share ~/.grok/config.toml.",
    },
    {
      id: "devin",
      group: "desktop",
      name: "Devin",
      effort: "one-command",
      effortLabel: "One command",
      command: `devin mcp add -s user ${serverId} ${endpoint}`,
      note: "Works in Devin Desktop (formerly Windsurf / Cognition, Customize > MCPs) and Devin CLI. Updates ~/.config/devin/mcp_config.json automatically.",
    },
    {
      id: "github-copilot",
      group: "desktop",
      name: "GitHub Copilot",
      effort: "one-command",
      effortLabel: "One command",
      command: `copilot mcp add --transport http ${serverId} ${endpoint}`,
      note: "Works in GitHub Copilot Desktop App (Customize > MCP > Add server), VS Code IDE (code --add-mcp), and GitHub Copilot CLI.",
    },
    {
      id: "m365-copilot",
      group: "desktop",
      name: "Microsoft Copilot",
      effort: "one-prompt",
      effortLabel: "One prompt",
      promptHint: "Paste into Microsoft Copilot Desktop or Teams",
      prompt: `Connect the ${serverName} remote MCP server (${endpoint}, Streamable HTTP, read-only, no auth required) for Microsoft Copilot. If you cannot register remote MCP connectors directly, walk me through enabling it in Microsoft Copilot Studio or Teams and confirm once connected.`,
      note: "Microsoft Copilot Desktop App, Teams, and Copilot Studio. Developers can also configure MCP agents with Work IQ Dev Tools (wiqd) CLI.",
    },
    {
      id: "kiro",
      group: "desktop",
      name: "Kiro",
      effort: "one-command",
      effortLabel: "One command",
      command: `kiro-cli mcp add --name ${serverId} --url ${endpoint}`,
      note: "AWS agentic IDE and CLI. Kiro IDE and kiro-cli share ~/.kiro/settings/mcp.json.",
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
