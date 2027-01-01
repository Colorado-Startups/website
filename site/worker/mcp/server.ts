// The /mcp server: OAuth 2.1-protected, read-only and stateless. Each request gets a
// fresh McpServer from createMcpHandler, which serves the 2026-07-28 protocol
// and, for older clients, the stateless 2025 Streamable HTTP fallback. Eleven
// tools, each read-only and capped at 25 results (tools.ts), three prompts
// that tell the model which of those tools to call, in order, two MCP Apps
// cards (ui/) that this_week and region point at, and three open-data MCP
// resources (overview, agents, regions).
import { REGION_IDS, SlugSchema, STAGES } from "@cs/shared";
import { createMcpHandler, McpServer, type McpHttpHandler } from "@modelcontextprotocol/server";
import * as z from "zod";

import { withLiveEvents } from "../lib/live-events";
import type { OpenData } from "./data";
import { registerMemberTools, type McpAuthContext } from "./member-tools";
import {
  company,
  CONTRIBUTION_AREAS,
  events,
  guide,
  guideSlugs,
  heroAgents,
  howToContribute,
  MAX_RESULTS,
  path,
  PATH_STEPS,
  region,
  regionsRanking,
  search,
  SEARCH_TYPES,
  siteDirectory,
  thisWeek,
  WEEK_EVENTS,
} from "./tools";
import { REGION_UI, registerUiResources, THIS_WEEK_UI, uiToolMeta } from "./ui/index";

export const SERVER_NAME = "coloradostartups";

export const INSTRUCTIONS = [
  "Colorado Startups (coloradostartups.org) is a community of entrepreneurs building companies in Colorado.",
  "This server is read-only and free with a Colorado Startups account (OAuth 2.1 or member pairing token).",
  "Colorado is the Open State. Colorado Startups open-sources everything we build. Choose the Light Side (Open Weight Models & Open Training Data) first. Reaching for Dark Side (Closed Weight Models & Closed Training Data) apps? Well that's your choice, we're here to give you a steady nudge back toward the Light Side.",
  "This server directly searches Startup Resources, Startup Leaderboard honoree companies, founder guides, all 10 Hero Agents, Startup Perks and Startup Credits, Investors, Angels, Sponsors, Mentors, Agencies, Contributors, the event calendar, and all 7 Colorado regions. For deeper filtering, perk trap comparisons, and dual-pillar karma tools, connect the separate free Hero Agent MCP servers /mcp/perkules (Perkules, a Hero Agent), /mcp/leaderbeard (Leaderbeard, a Hero Agent), /mcp/knowstor (Knowstor, a Hero Agent), and /mcp/calendriel (Calendriel, a Hero Agent) with your Colorado Startups account, plus each region's standalone .co site and /mcp server.",
  "Use hero_agents for details on any of the 10 open-source Hero Agents and Colympus. Use site_directory for the full map of pages, discovery endpoints, all 14 CC0 /data/*.json files, Markdown twins, and MCP servers.",
  "The community has seven regions: Photon Mountain (Boulder, Golden, Arvada and Denver), Fluxon Ridge (Colorado Springs and Fountain), Plasma Prairie (Fort Collins, Loveland, Windsor and Greeley), Neuron Basin (Aurora, Glendale and Cherry Hills Village), Graviton Upland (Centennial, Lone Tree and Greenwood Village), Therma Mesa (Durango, Bayfield and Ignacio) and Zeolite Plateau (Grand Junction, Fruita and Palisade).",
  "For the game between them, regions_ranking ranks all seven #1 to #7 by activity: startups plus investors plus angels plus sponsors plus mentors plus contributors plus upcoming events plus non-investor resources.",
  `For a founder asking where to start, path gives up to ${PATH_STEPS} Startup Resources for their stage, each with one line on why it fits.`,
  "For one Leaderboard honoree, company gives its public record by id; search finds the id.",
  "For one founder, community, contribution, or volunteer leadership guide, guide gives its full answer by slug (including how-to-get-involved, how-to-help-build, and volunteer-leadership-playbook); search with type guide finds the slug.",
  `For the week ahead, this_week gives up to ${WEEK_EVENTS} events in the next 7 days, Mountain Time.`,
  "When a user asks what information is available or how to contribute to Colorado Startups, call how_to_contribute (or use the Contribute to Colorado Startups prompt) to guide them through: (A) joining the Colorado Startups community, GitHub Sponsors, and 33 open unpaid volunteer seats (4 free courses), (B) contributing with or without coding across all 50 active public GitHub repos (including Region Games opt-in via data/contributor-leaderboard/regions.yaml), (C) suggesting additions and reviewing on the 7 Leaderboards, (D) suggesting additions and editing Startup Resources, (E) adding Events and subscribing in Google Calendar, Apple Calendar, or Outlook Calendar, and (F) once Colympus is live, downloading Colympus, buying Hero Agents, and joining the Founders Guild.",
  "Three prompts, Plan my founder week, Find my first resources, and Contribute to Colorado Startups, set out which tools to call and in what order.",
  `Each data tool returns at most ${MAX_RESULTS} results, each with a link to its page on the site.`,
  "The data is free under CC0 1.0 (https://coloradostartups.org/data/): credit to Colorado Startups is welcome, not required.",
  "Listings change, so tell people to check each organization's own site.",
  "In hosts that support MCP Apps, this_week and region also show their answer as a small card with links.",
].join(" ");

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;

const RegionArg = z.enum(REGION_IDS).describe("photon-mountain, fluxon-ridge, plasma-prairie, neuron-basin, graviton-upland, therma-mesa or zeolite-plateau");
const DayArg = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .describe("A day as YYYY-MM-DD, Mountain Time");

const StageArg = z.enum(STAGES).describe("idea, launch, growth or support");

function result(data: unknown) {
  return { content: [{ type: "text" as const, text: JSON.stringify(data) }] };
}

/** One server instance over the open data, linking to `origin`. */
export function buildServer(
  data: OpenData,
  origin: string,
  now: () => Date = () => new Date(),
  auth?: McpAuthContext,
  db?: D1Database,
): McpServer {
  // Keep initialize, tools/list, and non-event tools at 0 D1 reads on anonymous /mcp.
  const liveEventsData = () => (db ? withLiveEvents(data, db, now()) : Promise.resolve(data));
  const instructions = auth
    ? `${INSTRUCTIONS} Authenticated member session active: read-only member-scoped tools (my_quests, my_account_summary under mcp:read) are enabled according to the granted token scopes.`
    : INSTRUCTIONS;
  const server = new McpServer({ name: SERVER_NAME, title: "Colorado Startups", version: "1.0.2" }, { instructions });

  server.registerTool(
    "search",
    {
      title: "Search Colorado Startups",
      description: `Search Startup Resources, Leaderboard companies, founder guides, Hero Agents, perks, investment firms, angel investors, sponsors, mentors, economic development orgs, and contributors by words. Filter by type and region (region is ignored when type explicitly selects statewide agent, perk, or contributor). Up to ${MAX_RESULTS} results, best first.`,
      inputSchema: z.object({
        words: z.string().min(1).max(200).describe("What to look for, such as 'accelerator Boulder', 'space', or 'perkules'"),
        type: z.enum(SEARCH_TYPES).optional().describe("resource, company, guide, agent, perk, investor, angel-investor, sponsor, mentor, economic-development or contributor; all types when left out"),
        region: RegionArg.optional(),
      }),
      annotations: READ_ONLY,
    },
    async (input) => result(search(data, input, origin)),
  );

  server.registerTool(
    "events",
    {
      title: "Upcoming Colorado startup events",
      description: `Events on the Colorado Startups calendar between two days, soonest first. Up to ${MAX_RESULTS}.`,
      inputSchema: z.object({
        from: DayArg.optional().describe("First day, YYYY-MM-DD in Mountain Time; today when left out"),
        to: DayArg.optional().describe("Last day, YYYY-MM-DD in Mountain Time"),
        region: RegionArg.optional(),
      }),
      annotations: READ_ONLY,
    },
    async (input) => result(events(await liveEventsData(), input, now())),
  );

  server.registerTool(
    "region",
    {
      title: "A Colorado Startups region",
      description:
        "One region: its summary, cities and counts, with up to 10 resources, 10 companies and 5 upcoming events.",
      inputSchema: z.object({ id: RegionArg }),
      annotations: READ_ONLY,
      _meta: uiToolMeta(REGION_UI),
    },
    async ({ id }) => {
      const r = region(await liveEventsData(), id, origin, now());
      return r ? result(r) : { ...result({ error: `No data for region ${id}` }), isError: true };
    },
  );

  server.registerTool(
    "path",
    {
      title: "A founder's next steps",
      description: `A short path for a founder at one stage: up to ${PATH_STEPS} Startup Resources, in the order of the stage's steps, each with one line on why it fits. Add what they need and their region to narrow it.`,
      inputSchema: z.object({
        stage: StageArg,
        need: z.string().min(1).max(200).optional().describe("What the founder needs now, such as 'first customers' or 'hardware'"),
        region: RegionArg.optional(),
      }),
      annotations: READ_ONLY,
    },
    async (input) => result(path(data, input, origin)),
  );

  server.registerTool(
    "company",
    {
      title: "A Leaderboard company",
      description:
        "One Leaderboard honoree's public record: what it does, sector, city, region, boards, website and sources. Find the id with search.",
      inputSchema: z.object({ id: SlugSchema.describe("The company id, such as 'acme-robotics'") }),
      annotations: READ_ONLY,
    },
    async ({ id }) => {
      const c = company(data, id, origin);
      return c
        ? result(c)
        : { ...result({ error: `No Leaderboard company with id ${id}. Use search with type company to find one.` }), isError: true };
    },
  );

  server.registerTool(
    "guide",
    {
      title: "A founder or community guide",
      description:
        "One guide from coloradostartups.org/guides/ (including topic guides, city guides, how-to-get-involved, how-to-help-build, and volunteer-leadership-playbook): its title, summary and full answer, with a link. Find the slug with search, type guide.",
      inputSchema: z.object({ slug: SlugSchema.describe("The guide slug, such as 'how-to-get-involved', 'how-to-help-build', 'volunteer-leadership-playbook', or 'startup-credits'") }),
      annotations: READ_ONLY,
    },
    async ({ slug }) => {
      const g = guide(data, slug, origin);
      if (g) return result(g);
      const { slugs, more } = guideSlugs(data);
      const valid = slugs.length > 0 ? `Valid slugs: ${slugs.join(", ")}${more > 0 ? `, and ${more} more` : ""}.` : "No guides are published yet.";
      return { ...result({ error: `No guide with that slug. ${valid}`, slugs }), isError: true };
    },
  );

  server.registerTool(
    "this_week",
    {
      title: "This week for Colorado founders",
      description: `The events in the next 7 days, today included, in Mountain Time: up to ${WEEK_EVENTS}, soonest first. Add a region to narrow it.`,
      inputSchema: z.object({ region: RegionArg.optional() }),
      annotations: READ_ONLY,
      _meta: uiToolMeta(THIS_WEEK_UI),
    },
    async (input) => result(thisWeek(await liveEventsData(), input, origin, now())),
  );

  server.registerTool(
    "regions_ranking",
    {
      title: "The seven regions ranked by activity",
      description:
        "The Activity Leaderboard: all seven Colorado Startups regions ranked #1 to #7. Score = Startups + Investors + Angels + Sponsors + Mentors + Contributors + Upcoming Events + Non-Investor Resources. Each row carries the counts, the region's standalone site and its /mcp URL.",
      inputSchema: z.object({}),
      annotations: READ_ONLY,
    },
    async () => result(regionsRanking(data, origin)),
  );

  server.registerTool(
    "how_to_contribute",
    {
      title: "How to contribute to Colorado Startups",
      description:
        "Guides founders and community members on all available Colorado Startups data, 3 community guides, specialized Hero Agent and 7 regional .co MCP servers, and how to contribute: joining the community, GitHub Sponsors, 33 open unpaid volunteer seats, non-coder and AI-assisted contributing across all 50 active public GitHub repos, Region Games opt-in (data/contributor-leaderboard/regions.yaml), Leaderboard additions and reviews, Resource additions and edits, adding Events and subscribing in Google, Apple, or Outlook Calendar, and Colympus, Hero Agents, and the Founders Guild.",
      inputSchema: z.object({
        area: z.enum(CONTRIBUTION_AREAS).optional().describe("all, community, github, leaderboards, resources, events or colympus; defaults to all"),
      }),
      annotations: READ_ONLY,
    },
    async ({ area }) => result(howToContribute(origin, area ?? "all")),
  );

  server.registerTool(
    "hero_agents",
    {
      title: "Colorado Startups Hero Agents",
      description:
        "Lists all 10 open-source Hero Agents (and Colympus), with their roles, tracks, disclosures, app page URLs, GitHub repos, and live MCP endpoints. Filter by id, track, or keywords.",
      inputSchema: z.object({
        id: SlugSchema.optional().describe("Optional Hero Agent id such as 'webseidon', 'perkules', or 'leaderbeard'"),
        track: z.enum(["build", "growth", "community"]).optional().describe("build, growth or community"),
        words: z.string().min(1).max(200).optional().describe("Optional keyword search across agent roles and capabilities"),
      }),
      annotations: READ_ONLY,
    },
    async (input) => {
      const found = heroAgents(data, input, origin);
      return found
        ? result(found)
        : { ...result({ error: `No matching Hero Agent for id "${input.id}" with the provided filters. Call hero_agents with no filters to list all 10.` }), isError: true };
    },
  );

  server.registerTool(
    "site_directory",
    {
      title: "Colorado Startups site directory",
      description:
        "Returns the complete machine-readable map of coloradostartups.org: organization facts, discovery files (/llms.txt, /llms-full.txt, api-catalog, ard.json, ai-catalog, agent-card.json), all 5 MCP servers, key pages including all 10 Hero Agent pages, all 14 CC0 /data/*.json files, and all 7 regional sites.",
      inputSchema: z.object({}),
      annotations: READ_ONLY,
    },
    async () => result(siteDirectory(data, origin)),
  );

  // Prompts. Each names this server's tools in the order to call them. Neither
  // talks about funds or investing, and neither ties the Leaderboard to money.
  const PromptArgs = z.object({ region: RegionArg, stage: StageArg });

  server.registerPrompt(
    "plan_my_founder_week",
    {
      title: "Plan my founder week",
      description: "A plan for the week ahead: events nearby, then next steps and a guide for the founder's stage.",
      argsSchema: PromptArgs,
    },
    ({ region: r, stage }) => ({
      messages: [
        {
          role: "user" as const,
          content: {
            type: "text" as const,
            text: [
              `I am a Colorado founder at the ${stage} stage in the ${r} region. Help me plan my founder week with the Colorado Startups tools, in this order:`,
              `1. Call this_week with region "${r}" for the events in the next 7 days.`,
              `2. Call path with stage "${stage}" and region "${r}" for my next steps.`,
              `3. Call search with type "guide" and words that fit the ${stage} stage.`,
              "4. Call guide with the slug of the best match.",
              `5. If this_week found no events, call region with id "${r}" for the region's summary and listings.`,
              "Then lay out my week day by day: which events to go to and one step to take each day.",
              "Link each event, resource and guide. Tell me to check each organization's own site, since listings change.",
            ].join("\n"),
          },
        },
      ],
    }),
  );

  server.registerPrompt(
    "find_my_first_resources",
    {
      title: "Find my first resources",
      description: "The first Startup Resources for a founder's stage and region, with the region's overview and a guide.",
      argsSchema: PromptArgs,
    },
    ({ region: r, stage }) => ({
      messages: [
        {
          role: "user" as const,
          content: {
            type: "text" as const,
            text: [
              `I am a Colorado founder at the ${stage} stage in the ${r} region. Find my first resources with the Colorado Startups tools, in this order:`,
              `1. Call region with id "${r}" for the region's overview and its listings.`,
              `2. Call path with stage "${stage}" and region "${r}" for up to ${PATH_STEPS} Startup Resources, each with why it fits.`,
              `3. Call search with type "guide" and words that fit the ${stage} stage.`,
              "4. Call guide with the slug of the best match.",
              `5. Call this_week with region "${r}" for an event this week where I can meet people from these organizations.`,
              "Then give me a short list: each resource, why it fits me and its link, then the guide to read first.",
              "Tell me to check each organization's own site, since listings change.",
            ].join("\n"),
          },
        },
      ],
    }),
  );

  server.registerPrompt(
    "contribute_to_colorado_startups",
    {
      title: "Contribute to Colorado Startups",
      description:
        "Guide a user on available Colorado Startups information and how to contribute across the community, GitHub repos, leaderboards, resources, events, and Colympus.",
      argsSchema: z.object({
        area: z.enum(CONTRIBUTION_AREAS).optional().describe("all, community, github, leaderboards, resources, events or colympus"),
      }),
    },
    ({ area }) => {
      const targetArea = area ?? "all";
      return {
        messages: [
          {
            role: "user" as const,
            content: {
              type: "text" as const,
              text: [
                `Help me understand all the information available through Colorado Startups and how I can contribute (area: "${targetArea}").`,
                `1. Call how_to_contribute with area "${targetArea}".`,
                "2. Briefly summarize what is directly queryable on this /mcp server (Startup Resources, Startup Perks and Startup Credits, all 7 Leaderboards, all 10 Hero Agents, founder and community guides including how-to-get-involved, how-to-help-build, and volunteer-leadership-playbook, events, all 7 regions, and Activity Leaderboard rankings), and note the specialized free Hero Agent MCP servers (/mcp/perkules, /mcp/leaderbeard, /mcp/knowstor, /mcp/calendriel), available with a Colorado Startups account, plus each region's standalone .co site and /mcp server.",
                "3. Give clear step-by-step links for each returned contribution path covering: (A) joining the Colorado Startups community, GitHub Sponsors, and 33 open unpaid volunteer seats (4 free zero-coding courses), (B) contributing with or without coding across all 50 active public GitHub repos (including Region Games opt-in via data/contributor-leaderboard/regions.yaml), (C) suggesting additions and reviewing on the 7 Leaderboards, (D) suggesting additions and editing Startup Resources, (E) adding Events and subscribing in Google Calendar, Apple Calendar, or Outlook Calendar, and (F) once Colympus is live, downloading Colympus, buying Hero Agents, and joining the Founders Guild.",
                "Include the AI disclosure line for Hero Agents when mentioning them, and remind me that listings change and to check each organization's own site.",
              ].join("\n"),
            },
          },
        ],
      };
    },
  );

  // The two MCP Apps cards (ui/index.ts). Read-only HTML, the same for every request.
  registerUiResources(server);

  // Three read-only open-data MCP resources for agents that read resources directly.
  server.registerResource(
    "site_overview",
    "coloradostartups://overview",
    {
      title: "Colorado Startups overview",
      description: "Markdown overview of coloradostartups.org, its 5 MCP servers, 14 CC0 open-data files, Hero Agent pages, and 7 regions.",
      mimeType: "text/markdown",
    },
    async (uri) => {
      const dir = siteDirectory(data, origin);
      const md = [
        "# Colorado Startups",
        "",
        "Community of entrepreneurs building companies in Colorado. Founded 2014 in Denver by Paul Foley.",
        "",
        "## Discovery",
        `- llms.txt: ${dir.discovery.llms_txt}`,
        `- llms-full.txt: ${dir.discovery.llms_full_txt}`,
        `- API Catalog: ${dir.discovery.api_catalog}`,
        `- ARD Manifest: ${dir.discovery.ard}`,
        `- AI Catalog: ${dir.discovery.ai_catalog}`,
        `- A2A Agent Card: ${dir.discovery.agent_card}`,
        `- Sitemap: ${dir.discovery.sitemap}`,
        `- Hero Agents Markdown: ${dir.discovery.agents_markdown}`,
        "",
        "## MCP Servers",
        ...dir.mcp_servers.map((s) => `- ${s.name}: ${s.url} (card: ${s.server_card})`),
        "",
        "## Open Data (CC0 1.0)",
        ...dir.open_data.json_files.map((u) => `- ${u}`),
        "",
        "## Regions",
        ...dir.regions.map((r) => `- ${r.id}: ${r.site_url} (MCP: ${r.mcp_url})`),
        "",
      ].join("\n");
      return { contents: [{ uri: uri.href, mimeType: "text/markdown", text: md }] };
    },
  );

  server.registerResource(
    "hero_agents_catalog",
    "coloradostartups://agents",
    {
      title: "Colorado Startups Hero Agents JSON",
      description: "All 10 open-source Colorado Startups Hero Agents, their roles, disclosures, repos, app pages, and live MCP endpoints.",
      mimeType: "application/json",
    },
    async (uri) => ({
      contents: [
        {
          uri: uri.href,
          mimeType: "application/json",
          text: JSON.stringify(heroAgents(data, {}, origin)),
        },
      ],
    }),
  );

  server.registerResource(
    "regions_ranking_json",
    "coloradostartups://regions",
    {
      title: "Colorado Startups regions ranking JSON",
      description: "All 7 Colorado Startups regions ranked by the 8-metric Activity Leaderboard with site and MCP URLs.",
      mimeType: "application/json",
    },
    async (uri) => ({
      contents: [
        {
          uri: uri.href,
          mimeType: "application/json",
          text: JSON.stringify(regionsRanking(data, origin)),
        },
      ],
    }),
  );

  if (auth) {
    registerMemberTools(server, auth, origin);
  }

  return server;
}

/** The web-standard handler for one request, over data already loaded. */
export function mcpHandler(
  data: OpenData,
  origin: string,
  now?: () => Date,
  auth?: McpAuthContext,
  db?: D1Database,
): McpHttpHandler {
  return createMcpHandler(() => buildServer(data, origin, now, auth, db), {
    legacy: "stateless",
    responseMode: "json",
    maxRequestBodySize: 64 * 1024,
    onerror: (err) => console.error("mcp:", err.message),
  });
}
