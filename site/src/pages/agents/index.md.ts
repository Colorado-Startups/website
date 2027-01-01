// GET /agents/index.md: clean Markdown twin of /agents/ for AI agents,
// crawlers, and developers. Built from the same sources as /agents/.
import type { APIContext } from "astro";

import {
  ALL_IN_ONE_MCP_URL,
  HERO_AGENT_CARDS,
  PLATFORM_BOUNDARIES,
  PQ_AUTH_REPO,
  PRIMARY_MCP_KEEPERS,
  ROOT_MCP_KEEPER,
} from "../../lib/agents/agents-view";

export function GET({ site }: APIContext): Response {
  const abs = (path: string) => new URL(path, site!).href;
  const lines = [
    "# Colorado Startups Hero Agents",
    "",
    "> Ten Light Side open-source Hero Agents powering features across coloradostartups.org, Colympus, and live read-only Colorado open-data MCP servers. Built for Light Side (Open Weight Models & Open Training Data) over Dark Side (Closed Weight Models & Closed Training Data). Using closed models? Well that's your choice, we're here to give you a steady nudge back toward the Light Side.",
    "",
    `Canonical page: ${abs("/agents/")}`,
    `Structured JSON: ${abs("/data/agents.json")}`,
    `Colympus overview: ${abs("/colympus/")}`,
    `Colympus app guide: ${abs("/colympus/app/")}`,
    "",
    "## Live Open-Data MCP Servers (Free, Read-Only, OAuth 2.1 Account Required)",
    "",
    `- **${ROOT_MCP_KEEPER.name} (All-in-one)**: ${ALL_IN_ONE_MCP_URL} (server card: ${abs("/mcp/server-card")})`,
    `  ${ROOT_MCP_KEEPER.summary} ${ROOT_MCP_KEEPER.disclosure}`,
    ...PRIMARY_MCP_KEEPERS.map((keeper) =>
      [
        `- **${keeper.name}** (${keeper.role}): ${abs(keeper.path)} (server card: ${abs(`${keeper.path}/server-card`)})`,
        `  ${keeper.summary} ${keeper.disclosure}`,
      ].join("\n"),
    ),
    "",
    "## Post-Quantum Auth, Quests & Character Boundaries",
    "",
    `Post-Quantum Logins SDK: ${PQ_AUTH_REPO}`,
    "",
    ...PLATFORM_BOUNDARIES.map(
      (row) => `- **${row.scope}**: ${row.live} Boundary: ${row.boundary}`,
    ),
    "",
    "## All 10 Open-Source Hero Agents",
    "",
    ...HERO_AGENT_CARDS.flatMap((agent) => {
      const cliTab = agent.setupTabs[1];
      const installLines = (cliTab.installPaths ?? []).flatMap((p) =>
        p.commands.length === 1
          ? [`  - ${p.app}: \`${p.commands[0]}\` (docs: ${p.steps})`]
          : [`  - ${p.app} (docs: ${p.steps}):`, ...p.commands.map((cmd) => `    - \`${cmd}\``)],
      );
      const siteLinks = agent.siteLinks.map((l) => `[${l.label}](${abs(l.href)})`).join(", ");
      return [
        `### ${agent.name} (${agent.title})`,
        "",
        `- Role: ${agent.role} (Track: ${agent.trackLabel})`,
        `- Summary: ${agent.what}`,
        `- On coloradostartups.org: ${agent.onSiteSummary} (${siteLinks})`,
        ...(agent.appPage ? [`- App page: ${abs(agent.appPage.href)}`] : []),
        `- GitHub repo: ${agent.repoUrl}`,
        ...(agent.mcpServerId ? [`- Live MCP endpoint: ${abs(`/mcp/${agent.mcpServerId}`)}`] : []),
        `- Platform note: ${agent.note}`,
        `- Disclosure: ${agent.disclosure}`,
        ...(agent.onSiteDisclosure ? [`- On-site disclosure: ${agent.onSiteDisclosure}`] : []),
        ...(installLines.length > 0 ? ["- Setup:", ...installLines] : []),
        "",
      ];
    }),
  ];

  return new Response(lines.join("\n"), {
    headers: { "Content-Type": "text/markdown; charset=utf-8" },
  });
}
