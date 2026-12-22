// Pure AI-agnostic MCP client configuration builder for regional sites.
// Mirrors all 10 approved clients in data/ai-clients.yaml (asserted in
// region/test/parity.test.ts) without requiring a yaml runtime dependency
// inside @cs/region.
import type { SiteFile } from "./site.ts";

export type ConnectClientGroupId = "claude" | "opencode" | "desktop";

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
  steps?: readonly string[];
  note?: string;
  antigravity?: {
    command: string;
    configJson: string;
  };
}

export const CONNECT_GROUPS: readonly ConnectClientGroup[] = [
  { id: "claude", title: "Claude" },
  { id: "opencode", title: "OpenCode" },
  { id: "desktop", title: "More AI desktop apps" },
];

export const CONNECT_CLIENT_IDS = [
  "claude",
  "claude-code",
  "opencode",
  "devin",
  "zed",
  "goose",
  "copilot",
  "gemini",
  "chatgpt",
  "grok-build",
] as const;

export function buildRegionConnectCards(site: Pick<SiteFile, "id" | "domain">): ConnectClientCard[] {
  const serverId = site.id;
  const endpoint = `https://${site.domain}/mcp`;

  return [
    {
      id: "claude",
      group: "claude",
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
      group: "claude",
      name: "Claude Code",
      effort: "one-command",
      effortLabel: "One command",
      command: `claude mcp add --transport http ${serverId} ${endpoint}`,
    },
    {
      id: "opencode",
      group: "opencode",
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
      id: "devin",
      group: "desktop",
      name: "Devin Desktop",
      effort: "one-command",
      effortLabel: "One command",
      command: `devin mcp add -s user ${serverId} ${endpoint}`,
      configJson: JSON.stringify({ mcpServers: { [serverId]: { url: endpoint, transport: "http" } } }, null, 2),
      note: "Works in Devin Desktop and Devin CLI.",
    },
    {
      id: "zed",
      group: "desktop",
      name: "Zed Desktop",
      effort: "guided",
      effortLabel: "A few steps",
      steps: [
        "Settings > AI > MCP Servers",
        "Click Add Server > Add Remote Server",
        "Name it and paste the URL, then save",
      ],
      configJson: JSON.stringify({ context_servers: { [serverId]: { url: endpoint } } }, null, 2),
      note: "Zed stores remote servers under context_servers in settings.json.",
    },
    {
      id: "goose",
      group: "desktop",
      name: "Goose Desktop",
      effort: "guided",
      effortLabel: "A few steps",
      steps: [
        "Open the sidebar and select Extensions",
        "Click Add custom extension and choose Streamable HTTP",
        "Name it, paste the URL with no auth headers, then click Add",
      ],
      note: "Or run goose configure in a terminal and pick Remote Extension (Streamable HTTP).",
    },
    {
      id: "copilot",
      group: "desktop",
      name: "Copilot Desktop",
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
      id: "gemini",
      group: "desktop",
      name: "Gemini Desktop",
      effort: "one-command",
      effortLabel: "One command",
      command: `gemini mcp add -t http ${serverId} ${endpoint}`,
      configJson: JSON.stringify({ mcpServers: { [serverId]: { httpUrl: endpoint } } }, null, 2),
      note: "Gemini CLI uses httpUrl in ~/.gemini/settings.json. In the Gemini app, add a custom app with this URL.",
      antigravity: {
        command: `agy mcp add --type http ${serverId} ${endpoint}`,
        configJson: JSON.stringify({ mcpServers: { [serverId]: { serverUrl: endpoint } } }, null, 2),
      },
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
    `Find active investors, sponsors, and mentor programs supporting founders in ${site.name}.`,
  ];
}
