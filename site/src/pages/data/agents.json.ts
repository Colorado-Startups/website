// GET /data/agents.json: structured open-data catalog of the 10 open-source
// Colorado Startups Hero Agents, built from lib/agents/agents-view.ts so it
// never drifts from /agents/.
import { OpenAgentSchema } from "@cs/shared";
import type { APIContext } from "astro";

import { AGENT_KEYWORDS, HERO_AGENT_CARDS } from "../../lib/agents/agents-view";

export function GET(_context: APIContext): Response {
  const agents = HERO_AGENT_CARDS.map((card) =>
    OpenAgentSchema.parse({
      id: card.id,
      name: card.name,
      title: card.title,
      role: card.role,
      track: card.track,
      summary: card.what,
      on_site_summary: card.onSiteSummary,
      note: card.note,
      disclosure: card.disclosure,
      url: `/agents/#${card.id}`,
      ...(card.appPage ? { app_url: card.appPage.href } : {}),
      repo_url: card.repoUrl,
      ...(card.mcpServerId ? { mcp_url: `/mcp/${card.mcpServerId}` } : {}),
      keywords: [...(AGENT_KEYWORDS[card.id] ?? [])],
    }),
  );

  return new Response(JSON.stringify(agents, null, 2) + "\n", {
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });
}
