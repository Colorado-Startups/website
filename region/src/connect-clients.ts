// Pure AI-agnostic MCP client configuration builder for regional sites.
// Mirrors all 14 approved clients in data/ai-clients.yaml (asserted in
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
  steps?: readonly string[];
  note?: string;
}

export const CONNECT_GROUPS: readonly ConnectClientGroup[] = [
  { id: "open", title: "Open-source & open-weight AI apps" },
  { id: "desktop", title: "More AI desktop & cloud apps" },
];

export const CONNECT_CLIENT_IDS = [
  "hermes",
  "zed",
  "opencode",
  "openhands",
  "goose",
  "devin",
  "boodlebox",
  "antigravity",
  "claude",
  "claude-code",
  "chatgpt",
  "gemini",
  "copilot",
  "grok-build",
] as const;

export function buildRegionConnectCards(site: Pick<SiteFile, "id" | "domain">): ConnectClientCard[] {
  const serverId = site.id;
  const endpoint = `https://${site.domain}/mcp`;

  return [
    {
      id: "hermes",
      group: "open",
      name: "Hermes",
      effort: "one-command",
      effortLabel: "One command",
      command: `hermes mcp add ${serverId} --url ${endpoint}`,
      configYaml: `mcp_servers:\n  ${serverId}:\n    url: ${endpoint}`,
      note: "Open-source self-improving agent by Nous Research. Works with open-weight models and stores servers under mcp_servers in ~/.hermes/config.yaml.",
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
      note: "Open-source editor built in Boulder, Colorado. Stores remote servers under context_servers in settings.json.",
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
      note: "OpenCode runs open-weight models, so the server works with them too.",
    },
    {
      id: "openhands",
      group: "open",
      name: "OpenHands",
      effort: "one-command",
      effortLabel: "One command",
      command: `openhands mcp add ${serverId} --transport http ${endpoint}`,
      configJson: JSON.stringify({ mcpServers: { [serverId]: { url: endpoint, transport: "http" } } }, null, 2),
      note: "Open-source software engineering agent. Stores remote servers in ~/.openhands/mcp.json.",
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
      note: "Open-source agent that runs open-weight models. Or run goose configure in a terminal and pick Remote Extension (Streamable HTTP).",
    },
    {
      id: "devin",
      group: "desktop",
      name: "Devin",
      effort: "one-command",
      effortLabel: "One command",
      command: `devin mcp add -s user ${serverId} ${endpoint}`,
      configJson: JSON.stringify({ mcpServers: { [serverId]: { url: endpoint, transport: "http" } } }, null, 2),
      note: "Works in Devin Desktop and Devin CLI.",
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
      id: "antigravity",
      group: "desktop",
      name: "Antigravity",
      effort: "one-command",
      effortLabel: "One command",
      command: `agy mcp add --type http ${serverId} ${endpoint}`,
      configJson: JSON.stringify({ mcpServers: { [serverId]: { serverUrl: endpoint } } }, null, 2),
      note: "Antigravity reads ~/.gemini/config/mcp_config.json.",
    },
    {
      id: "claude",
      group: "desktop",
      name: "Claude on the web and desktop",
      effort: "guided",
      effortLabel: "A few steps",
      steps: [
        "Customize > Connectors > + Add > Add custom connector",
        "Name it, paste the URL, then Continue",
        "Authentication: No sign in, then Add",
      ],
      note: "Custom connectors are set up in your Claude account and work in Claude Desktop too.",
    },
    {
      id: "claude-code",
      group: "desktop",
      name: "Claude Code",
      effort: "one-command",
      effortLabel: "One command",
      command: `claude mcp add --transport http ${serverId} ${endpoint}`,
      configJson: JSON.stringify({ mcpServers: { [serverId]: { type: "http", url: endpoint } } }, null, 2),
    },
    {
      id: "chatgpt",
      group: "desktop",
      name: "ChatGPT & Codex",
      effort: "guided",
      effortLabel: "A few steps",
      steps: [
        "Open ChatGPT Plugins, choose Add custom MCP server, and paste the URL",
        "For Codex CLI, run codex mcp add with the Remote MCP URL above",
        "Or add a named mcp_servers url entry in ~/.codex/config.toml",
      ],
      note: "ChatGPT Plugins and Codex CLI both support Streamable HTTP with no key.",
    },
    {
      id: "gemini",
      group: "desktop",
      name: "Gemini CLI & App",
      effort: "one-command",
      effortLabel: "One command",
      command: `gemini mcp add -t http ${serverId} ${endpoint}`,
      configJson: JSON.stringify({ mcpServers: { [serverId]: { httpUrl: endpoint } } }, null, 2),
      note: "Gemini CLI uses httpUrl in ~/.gemini/settings.json. In the Gemini app, add a custom app with this URL.",
    },
    {
      id: "copilot",
      group: "desktop",
      name: "Copilot",
      effort: "guided",
      effortLabel: "A few steps",
      steps: [
        "Open Chat > Customizations > MCP Servers",
        "Click Add Server and choose HTTP (Streamable HTTP)",
        "Paste the URL and save to Global or workspace config",
      ],
      configJson: JSON.stringify({ mcpServers: { [serverId]: { type: "http", url: endpoint, tools: ["*"] } } }, null, 2),
      note: "Native Copilot config uses mcpServers in ~/.copilot/mcp-config.json or workspace .mcp.json.",
    },
    {
      id: "grok-build",
      group: "desktop",
      name: "Grok Build",
      effort: "guided",
      effortLabel: "A few steps",
      steps: [
        "Open Customize then MCPs in Grok Build, or edit ~/.cursor/mcp.json",
        "Add a named entry under mcpServers with url set to the URL",
        "Save ~/.cursor/mcp.json and restart Grok Build",
      ],
      note: "Listed servers install in Customize and MCPs; custom remote URLs use mcpServers in mcp.json.",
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
