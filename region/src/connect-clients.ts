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
  effort: "one-command" | "guided";
  effortLabel: string;
  command?: string;
  configJson?: string;
  configYaml?: string;
  configToml?: string;
  steps?: readonly string[];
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

export function buildRegionConnectCards(site: Pick<SiteFile, "id" | "domain">): ConnectClientCard[] {
  const serverId = site.id;
  const endpoint = `https://${site.domain}/mcp`;

  return [
    {
      id: "hermes",
      group: "open",
      name: "Hermes Desktop",
      effort: "one-command",
      effortLabel: "One command",
      command: `hermes mcp add ${serverId} --url ${endpoint}`,
      configYaml: `mcp_servers:\n  ${serverId}:\n    url: ${endpoint}`,
      note: "Open-source self-improving agent by Nous Research (MIT). Works with open-weight models and stores servers under mcp_servers in ~/.hermes/config.yaml.",
    },
    {
      id: "goose",
      group: "open",
      name: "Goose",
      effort: "guided",
      effortLabel: "A few steps",
      steps: [
        "Open the sidebar and select Extensions",
        "Click Add custom extension and choose Streamable HTTP",
        "Name it, paste the URL with no auth headers, then click Add",
      ],
      configYaml: `extensions:\n  ${serverId}:\n    name: ${serverId}\n    type: streamable_http\n    uri: ${endpoint}\n    enabled: true`,
      note: "Open-source agent by Block / AAIF (Apache-2.0) that runs open-weight models. Stores extensions in ~/.config/goose/config.yaml.",
    },
    {
      id: "openclaw",
      group: "open",
      name: "OpenClaw Desktop",
      effort: "one-command",
      effortLabel: "One command",
      command: `openclaw mcp add ${serverId} --transport streamable-http --url ${endpoint}`,
      configJson: JSON.stringify(
        { mcp: { servers: { [serverId]: { url: endpoint, transport: "streamable-http" } } } },
        null,
        2,
      ),
      note: "Open-source desktop agent (MIT) for open-weight and local models. Stores remote servers under mcp.servers in ~/.openclaw/openclaw.json.",
    },
    {
      id: "openhands",
      group: "open",
      name: "OpenHands Desktop (Agent Canvas)",
      effort: "one-command",
      effortLabel: "One command",
      command: `openhands mcp add ${serverId} --transport http ${endpoint}`,
      configJson: JSON.stringify({ mcpServers: { [serverId]: { url: endpoint, transport: "http" } } }, null, 2),
      note: "Open-source software engineering agent (MIT). Stores remote servers in ~/.openhands/mcp.json or Settings > MCP Servers.",
    },
    {
      id: "opencode",
      group: "open",
      name: "OpenCode",
      effort: "one-command",
      effortLabel: "One command",
      command: `opencode mcp add ${serverId} --url ${endpoint}`,
      configJson: JSON.stringify(
        {
          $schema: "https://opencode.ai/config.json",
          mcp: { servers: { [serverId]: { type: "remote", url: endpoint, oauth: false } } },
        },
        null,
        2,
      ),
      note: "Open-source coding agent (MIT) that runs open-weight models. Stores remote servers in ~/.config/opencode/opencode.json.",
    },
    {
      id: "jan",
      group: "open",
      name: "Jan Desktop",
      effort: "guided",
      effortLabel: "A few steps",
      steps: [
        "Open Settings > MCP Servers in Jan Desktop",
        `Add a server named ${serverId} with ${endpoint}`,
        "Save and enable it for offline-first local models",
      ],
      configJson: JSON.stringify({ mcpServers: { [serverId]: { url: endpoint } } }, null, 2),
      note: "Open-source local-first desktop app by Menlo Research (Apache-2.0). Stores servers in ~/jan/settings/mcp_config.json.",
    },
    {
      id: "anythingllm",
      group: "open",
      name: "AnythingLLM",
      effort: "guided",
      effortLabel: "A few steps",
      steps: [
        "Open Agent Skills > MCP Servers in AnythingLLM Desktop",
        `Add mcpServers.${serverId} with type set to streamable`,
        "Paste the Remote MCP URL and save",
      ],
      configJson: JSON.stringify({ mcpServers: { [serverId]: { type: "streamable", url: endpoint } } }, null, 2),
      note: "Open-source AI workspace by Mintplex Labs (MIT). Stores servers in anythingllm_mcp_servers.json.",
    },
    {
      id: "ollama",
      group: "open",
      name: "Ollama",
      effort: "one-command",
      effortLabel: "One command",
      command: `ollmcp mcp add --transport http ${serverId} ${endpoint}`,
      configJson: JSON.stringify({ mcpServers: { [serverId]: { url: endpoint, transport: "http" } } }, null, 2),
      note: "Open-source local model engine (MIT). Run models on localhost:11434 and pair via ollmcp, OpenCode, Goose, or LM Studio.",
    },
    {
      id: "zed",
      group: "open",
      name: "Zed",
      effort: "guided",
      effortLabel: "A few steps",
      steps: [
        "Settings > AI > MCP Servers",
        "Click Add Server > Add Remote Server",
        "Name it and paste the URL, then save",
      ],
      configJson: JSON.stringify({ context_servers: { [serverId]: { url: endpoint } } }, null, 2),
      note: "Open-source editor built in Boulder, Colorado. Stores remote servers under context_servers in ~/.config/zed/settings.json.",
    },
    {
      id: "lmstudio",
      group: "open",
      name: "LM Studio",
      effort: "guided",
      effortLabel: "A few steps",
      steps: [
        "Open ~/.lmstudio/mcp.json in LM Studio",
        "Add a named entry under mcpServers with url set to the Remote MCP URL",
        "Save and enable the server for native Streamable HTTP",
      ],
      configJson: JSON.stringify({ mcpServers: { [serverId]: { url: endpoint } } }, null, 2),
      note: "Local desktop runner for open-weight models. Stores remote servers in ~/.lmstudio/mcp.json.",
    },
    {
      id: "boodlebox",
      group: "desktop",
      name: "BoodleBox",
      effort: "guided",
      effortLabel: "A few steps",
      steps: [
        "Open Banks > Connectors (requires Boodle Power)",
        `Click Add connection, name it ${serverId}, and paste ${endpoint}`,
        "Authentication: None, then click Add connection",
      ],
      note: "Multi-model AI workspace headquartered in Colorado Springs, Colorado. Read-only MCP tools run automatically in chat.",
    },
    {
      id: "claude",
      group: "desktop",
      name: "Claude Desktop / Cowork / Code",
      effort: "one-command",
      effortLabel: "One command",
      command: `claude mcp add --transport http ${serverId} ${endpoint}`,
      configJson: JSON.stringify({ mcpServers: { [serverId]: { type: "http", url: endpoint } } }, null, 2),
      note: "For Claude on the web and desktop, open Customize > Connectors > + Add > Add custom connector, paste the URL, and choose No sign in.",
    },
    {
      id: "antigravity",
      group: "desktop",
      name: "Antigravity / Gemini",
      effort: "one-command",
      effortLabel: "One command",
      command: `agy mcp add --type http ${serverId} ${endpoint}`,
      configJson: JSON.stringify({ mcpServers: { [serverId]: { serverUrl: endpoint } } }, null, 2),
      note: `Antigravity reads ~/.gemini/config/mcp_config.json. For Gemini CLI, run gemini mcp add -t http ${serverId} ${endpoint}.`,
    },
    {
      id: "openai",
      group: "desktop",
      name: "OpenAI ChatGPT / Codex CLI",
      effort: "one-command",
      effortLabel: "One command",
      command: `codex mcp add ${serverId} --url ${endpoint}`,
      configToml: `[mcp_servers.${serverId}]\nurl = "${endpoint}"`,
      note: "In ChatGPT Settings > Connectors, add a custom MCP server with the URL above. Codex CLI stores mcp_servers entries in ~/.codex/config.toml.",
    },
    {
      id: "m365-copilot",
      group: "desktop",
      name: "Microsoft 365 Copilot",
      effort: "guided",
      effortLabel: "A few steps",
      steps: [
        "Open Teams Developer Portal and register a remote MCP connector",
        "Paste the Remote MCP URL and keep read-only access enabled",
        "Upload or enable the Microsoft 365 Copilot agent package",
      ],
      note: "Enterprise assistant integration for Microsoft 365 and Teams.",
    },
    {
      id: "grok",
      group: "desktop",
      name: "xAI Grok Build",
      effort: "one-command",
      effortLabel: "One command",
      command: `grok mcp add --transport http ${serverId} ${endpoint}`,
      configToml: `[mcp_servers.${serverId}]\nurl = "${endpoint}"`,
      note: "For the Grok Build Terminal UI, stores remote servers under mcp_servers in ~/.grok/config.toml. For the Agents Window, add mcpServers with url in mcp.json.",
    },
    {
      id: "devin",
      group: "desktop",
      name: "Devin Desktop",
      effort: "one-command",
      effortLabel: "One command",
      command: `devin mcp add -s user ${serverId} ${endpoint}`,
      configJson: JSON.stringify({ mcpServers: { [serverId]: { url: endpoint, transport: "http" } } }, null, 2),
      note: "Works in Devin Desktop and Devin CLI. Stores user-scope config in ~/.config/devin/mcp_config.json.",
    },
    {
      id: "github-copilot",
      group: "desktop",
      name: "GitHub Copilot",
      effort: "guided",
      effortLabel: "A few steps",
      steps: [
        "Open Chat > Customizations > MCP Servers in VS Code",
        "Click Add Server and choose HTTP (Streamable HTTP)",
        "Paste the URL and save to .vscode/mcp.json or Global config",
      ],
      configJson: JSON.stringify({ servers: { [serverId]: { type: "http", url: endpoint } } }, null, 2),
      note: "VS Code and GitHub Copilot store HTTP servers under servers in .vscode/mcp.json.",
    },
    {
      id: "cursor",
      group: "desktop",
      name: "Cursor",
      effort: "guided",
      effortLabel: "A few steps",
      steps: [
        "Open Cursor Settings > MCP",
        "Edit ~/.cursor/mcp.json and add a named entry under mcpServers",
        "Paste the Remote MCP URL and save",
      ],
      configJson: JSON.stringify({ mcpServers: { [serverId]: { url: endpoint } } }, null, 2),
      note: "AI code editor storing remote MCP servers in ~/.cursor/mcp.json.",
    },
    {
      id: "windsurf",
      group: "desktop",
      name: "Windsurf",
      effort: "guided",
      effortLabel: "A few steps",
      steps: [
        "Open ~/.codeium/windsurf/mcp_config.json in Windsurf",
        "Add a named entry under mcpServers with serverUrl set to the URL",
        "Save and reload Windsurf MCP tools",
      ],
      configJson: JSON.stringify({ mcpServers: { [serverId]: { serverUrl: endpoint } } }, null, 2),
      note: "AI IDE storing remote MCP servers in ~/.codeium/windsurf/mcp_config.json.",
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
