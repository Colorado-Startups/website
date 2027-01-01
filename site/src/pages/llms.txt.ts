// GET /llms.txt: the site summary for AI assistants (llmstxt.org shape), built
// at build time from the data the pages read, so it cannot drift from them.
// It replaced the hand-written site/public/llms.txt (step A2a, 2026-11-15),
// which had listed Greeley as a Plasma Prairie city and described Fluxon Ridge
// as "Colorado Springs and the Pikes Peak region".
//
// Sources: data/regions/*.yaml (REGIONS), data/team/dwarves.yaml (each
// keeper's role and exact disclosure), lib/guides/core.ts (guide titles),
// lib/data/license.ts (the /data/ files and license) and worker/mcp/tools.ts
// (the per-tool result cap). Pages without a data source keep a line here.
//
// buildLlmsTxt() is pure, so test/unit/l29/keeper-disclosure.test.ts checks
// the same text the build writes; test/dom/l13/info-pages.test.ts checks
// dist/llms.txt.
import { DwarfSchema, type Region, REGION_META, RESOURCES_JSON_PATH } from "@cs/shared";
import type { APIContext } from "astro";
import { parse } from "yaml";

import { CONTACT_EMAIL } from "../components/info/links";
import { HERO_AGENT_CARDS, type HeroAgentCard } from "../lib/agents/agents-view";
import { CARD_FIELDS, DATA_FILES, DATA_PAGE_PATH, LICENSE } from "../lib/data/license";
import { COMMUNITY_GUIDES } from "../lib/guides/community-guides";
import { GUIDE_GROUPS, GUIDES, GUIDES_INDEX, guidePath } from "../lib/guides/core";
import { ACTIVITY_FORMULA } from "../lib/regions/activity";
import { REGIONS } from "../lib/regions/match";
import { andList } from "../lib/text";
import { MAX_RESULTS } from "../../worker/mcp/tools";

/** The parts of a keeper llms.txt says: its name, what it does, and its disclosure line. */
export interface LlmsKeeper {
  name: string;
  role: string;
  disclosure: string;
}

const dwarvesFile = import.meta.glob<string>("../../../data/team/dwarves.yaml", {
  query: "?raw",
  import: "default",
  eager: true,
});

/** The keepers from data/team/dwarves.yaml, in file order, validated with DwarfSchema. */
export const KEEPERS: readonly LlmsKeeper[] = Object.values(dwarvesFile).flatMap((text) =>
  (parse(text) as unknown[]).map((doc) => DwarfSchema.parse(doc)),
);

const lowerFirst = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** One keeper as two or more sentences, each naming it with "Hero Agent" in the same sentence. */
function keeperLines(k: LlmsKeeper): string {
  return `${k.name}, a Hero Agent, ${lowerFirst(k.role.trim())} ${k.disclosure.trim()}`;
}

function regionLine(r: Region, link: (path: string) => string): string {
  const nearby = r.nearby.length > 0 ? ` Nearby towns: ${andList(r.nearby)}.` : "";
  const meta = REGION_META[r.id];
  return `- [${r.name}](${link(`/regions/${r.id}/`)}): The region for ${andList(r.cities)}.${nearby} Standalone site: https://${meta.domain}. Its MCP server: https://${meta.domain}/mcp.`;
}

function dataFileLine(f: (typeof DATA_FILES)[number], link: (path: string) => string): string {
  const what =
    f.path === RESOURCES_JSON_PATH
      ? `Every active Startup Resources listing, each with its ${andList(CARD_FIELDS.map((c) => c.key))}`
      : capitalize(f.what);
  return `- [${f.path.split("/").at(-1)}](${link(f.path)}): ${what}. Free to reuse under ${LICENSE.name}; credit to Colorado Startups is welcome, not required.`;
}

const noDash = (s: string) => s.replace(/—/g, ", ").replace(/\s–\s/g, ", ").replace(/\s+/g, " ").trim();

function heroAgentLine(a: HeroAgentCard, link: (path: string) => string): string {
  const target = a.appPage?.href ?? `/agents/#${a.id}`;
  const mcpNote = a.mcpServerId ? ` Live MCP: ${link(`/mcp/${a.mcpServerId}`)}.` : "";
  const extraDisclosure = a.onSiteDisclosure ? ` ${a.onSiteDisclosure}` : "";
  return noDash(
    `- [${a.name}](${link(target)}): ${a.name}, a Hero Agent (${a.title}), ${lowerFirst(a.what)} ${a.disclosure}${extraDisclosure} Source: ${a.repoUrl}.${mcpNote}`,
  );
}

/** The whole llms.txt. Pure: the data comes in as arguments, with the site's own as defaults. */
export function buildLlmsTxt(
  site: URL,
  {
    regions = REGIONS,
    keepers = KEEPERS,
    heroAgents = HERO_AGENT_CARDS,
  }: { regions?: readonly Region[]; keepers?: readonly LlmsKeeper[]; heroAgents?: readonly HeroAgentCard[] } = {},
): string {
  const link = (path: string) => new URL(path, site).href;
  const guideSlugs = GUIDE_GROUPS.flatMap((g) => g.slugs);

  const lines = [
    "# Colorado Startups",
    "",
    "> Colorado Startups is a community of entrepreneurs building companies in Colorado. Founders come first. People who join startups, back them or serve them are welcome too.",
    "",
    "Colorado Startups, Ltd. runs the community and this website from Denver. Paul Foley founded it in 2014 and leads it as Founder & President. The community meets in a Slack workspace and a LinkedIn Group. Its newsletter is called Startupers.",
    "",
    "Colorado is the Open State. Colorado Startups open-sources everything we build. Choose the Light Side (Open Weight Models & Open Training Data) first, classified strictly by model and data openness rather than geography (Boulder-built Zed and Denver's Crusoe are Light Side). Using closed models? Well that's your choice, we're here to give you a steady nudge back toward the Light Side. Every open-data feed and MCP server connects with both Light Side and Dark Side (Closed Weight Models & Closed Training Data) apps.",
    "",
    [
      "Hero Agents (powered by AI) help on this site, and each one is disclosed as a Hero Agent wherever it appears.",
      ...keepers.map(keeperLines),
    ].join(" "),
    "",
    "## For founders",
    "",
    `- [Home](${link("/")}): The ways into the community, and a welcome desk that points each visitor to the right place.`,
    `- [Startup Resources](${link("/ecosystem-canvas/")}): A directory of Colorado programs, events, investors and services for founders, sorted by company stage. Resourcus, a Hero Agent, answers questions about it.`,
    `- [Community](${link("/community/")}): Pick a way in (the Slack, the LinkedIn Group, the LinkedIn Page or the Startupers newsletter), the house rules, and a welcome desk that points each visitor to the right place.`,
    `- [Join the Slack](${link("/join/slack/")}): The one public way to join the Colorado Startups Slack. Requires a verified Colorado Startups Community account, Turnstile, and Code of Conduct consent.`,
    `- [Startupers Directory](${link("/directory/")}): Opt-in member directory for signed-in, email-verified Colorado Startups community members. Every account defaults to Private until a member opts in to Community visibility; zero raw email addresses are ever exposed.`,
    `- [Leaderboards](${link("/leaderboards/")}): Unified hub comparing all seven dual-pillar Colorado Startups leaderboards (Startups, Investors, Angels, Sponsors, Mentors, Agencies, and Contributors), powered by canonical /mcp/leaderbeard.`,
    `- [Leaderboard](${link("/leaderboard/")}): Colorado companies that Colorado Startups recognizes, and the form to nominate one.`,
    `- [Startups](${link("/startups/")}): The Leaderboard's honoree startups in one directory, filterable by region.`,
    `- [Startup perks](${link("/perks/")}): Verified dev-tool, design, and finance perk programs, with eligibility rules and traps from first-party sources.`,
    `- [Startup credits](${link("/startup-credits/")}): Verified cloud, GPU, and AI inference credit programs, with eligibility rules, traps, and an interactive calculator.`,
    `- [Colorado Investors](${link("/investors/")}): Verified venture capital firms and funds active in Colorado, filterable by region, with stages, sectors and community rating tracks.`,
    `- [Colorado Angels](${link("/angel-investors/")}): Publicly self-disclosed individual Colorado angel investors writing personal checks, filterable by region, stage, and check size.`,
    `- [Sponsor Leaderboard](${link("/sponsor-leaderboard/")}): Unranked directory of Colorado community sponsors backing startup programs and events, with Past-Year Verified Amount Sponsored and World Impact Karma.`,
    `- [Mentors Leaderboard](${link("/mentors/")}): Unranked directory of Colorado mentor programs, tracked by Past-Year Verified Time Mentored (Hours) and World Impact Karma.`,
    `- [Agencies](${link("/economic-development/")}): Colorado SBDC centers, state programs, and economic development agencies supporting founders statewide.`,
    `- [Contributor Leaderboard](${link("/contributors/")}): Open-source contributors across Colorado Startups public repositories, tracked by |additions| + |deletions| and World Impact Karma.`,
    `- [3D Map](${link("/map/")}): Interactive 3D map of Colorado's 7 startup regions, companies, investors, resources, and events.`,
    `- [Search](${link("/search/")}): Search across coloradostartups.org and all 7 regional .co websites.`,
    `- [How the Leaderboard works](${link("/leaderboard/#method")}): How each edition is chosen and checked. The first verified edition will rank companies by past-year employees paid over $220,000/yr in pre-tax cash (salary, bonuses, and cash-sold stock; no paper equity) and World Impact Karma.`,
    `- [Founders Guild](${link("/founders/")}): A private guild for Colorado founders on guild.coloradostartups.org. Acceptance required; apply on this page.`,
    "",
    "## Guides",
    "",
    `- [${GUIDES_INDEX.title}](${link(GUIDES_INDEX.path)}): ${GUIDES_INDEX.description}`,
    ...guideSlugs.map((slug) => `- [${GUIDES[slug].title}](${link(guidePath(slug))}): ${GUIDES[slug].description}`),
    ...COMMUNITY_GUIDES.map((g) => `- [${g.title}](${link(g.path)}): ${g.description}`),
    `- [Startup credits for founders](${link("/startup-credits/")}): Cloud, GPU and AI credit programs a founder can claim, grouped by what each one asks. Amounts come from each provider's own page, and computed totals are labeled. Colorado Startups is not affiliated with these programs.`,
    "",
    "## Hero Agents",
    "",
    `- [Hero Agents directory](${link("/agents/")}): Interactive roster of all 10 open-source Hero Agents powering features across coloradostartups.org, Colympus, and live read-only MCP servers.`,
    ...heroAgents.map((a) => heroAgentLine(a, link)),
    "",
    "## Regions",
    "",
    `- [Regions](${link("/regions/")}): The founder communities of ${andList(regions.map((r) => r.name))}. The Activity Leaderboard on the same page ranks all seven #1 to #7: ${ACTIVITY_FORMULA}.`,
    ...regions.map((r) => regionLine(r, link)),
    "",
    "## Stay in touch",
    "",
    `- [Startupers newsletter](${link("/newsletter/")}): Colorado wins, a builder lesson and upcoming events, every other Tuesday from Nov 17, 2026.`,
    `- [Event calendar](${link("/event-calendar/")}): Startup events across Colorado in one calendar, plus Colorado Startups events on Luma and our Meetup chapters (Boulder Startups, Louisville Startups, and Denver Startups).`,
    `- [Calendar ICS](${link("/calendar.ics")}): The same public event calendar in iCalendar format.`,
    `- [Connect your AI](${link("/connect/")}): Prompt-first setup for Light Side (Open Weight Models & Open Training Data: OpenCode, Zed, DeepSeek Harness, Cline, Open WebUI, Goose, Hermes) and Dark Side (Closed Weight Models & Closed Training Data: ChatGPT, Gemini, Claude, Codex, GitHub Copilot, Microsoft Copilot, Grok) AI apps, or any MCP app.`,
    `- [Q4 2026 AI App Usage & Rankings](${link("/connect/ai-rankings/")}): Visual benchmark of all 37 Light Side and Dark Side MCP AI apps ranked by Q4 2026 downloads and active usage.`,
    `- [Contribute](${link("/contribute/")}): How to contribute to the website, all 7 regional sites, leaderboards, resources, events, and community open-source repos.`,
    `- [Get involved](${link("/get-involved/")}): Open moderator, organizer and project roles for people in the community.`,
    `- [Team](${link("/team/")}): The people who run Colorado Startups, and the Hero Agents that help them.`,
    `- [Hero Agents](${link("/agents/")}): The Hero Agents on this site and the open-source Hero Agents for your own AI tool, each with its disclosure line.`,
    `- [Code of Conduct](${link("/code-of-conduct/")}): How we post and treat each other in the Slack and the LinkedIn Group.`,
    `- [Contact](${link("/contact/")}): Email ${CONTACT_EMAIL}, or write to the mailing address in Denver.`,
    `- [Support](${link("/support/")}): Email ${CONTACT_EMAIL}, report bugs or security issues, and get help with coloradostartups.org and Colympus.`,
    `- [Colympus](${link("/colympus/")}): Sunlit Lore & Cast showcase where Colorado's 7 startup regions meet 10 open-source Hero Agents in a free ($0) desktop coworking space with the Founders Guild (plus a separate guild for founders anywhere).`,
    `- [Colympus App Guide](${link("/colympus/app/")}): Technical download and setup guide for Colympus ($0 app, $99.99 single teammate, $499.99 Full Team Pack, StoreKit 2, WinRT StoreContext, Linux v1.3.0 AlwaysUnlocked, Restore Purchases), Cloudflare Workers AI, local Ollama on 127.0.0.1, write-only OS Keychain BYOK, Wax Seal approve-* SHA-256 checks, and MCP setup.`,
    `- [Sponsors](${link("/sponsors/")}): The people and companies who sponsor Colorado Startups through GitHub Sponsors.`,
    "",
    "## Data and feeds",
    "",
    `- [Open data](${link(DATA_PAGE_PATH)}): Every /data/ file, the ${LICENSE.name} dedication, the fields and an optional credit line to copy.`,
    ...DATA_FILES.map((f) => dataFileLine(f, link)),
    `- [Ask](${link("/ask/")}): Search the whole site by type, ask Resourcus, a Hero Agent, or connect any MCP-compatible AI app.`,
    `- [MCP server](${link("/mcp")}): A free, read-only MCP server (Streamable HTTP, returning \`X-Open-State: light-side\`). Connecting requires a free Colorado Startups account via OAuth 2.1 (\`/.well-known/oauth-protected-resource\`, \`/.well-known/oauth-authorization-server\`) or a member pairing token (\`/account/#ai-apps\`). Public web pages, 14 CC0 \`/data/*.json\` files, \`/llms.txt\`, \`/llms-full.txt\`, feeds, and Markdown twins remain 100% open for search engines (Google, Bing, DuckDuckGo, Brave) and AI search tools without login. Its tools search, events, this_week, region, regions_ranking, path, company, guide, how_to_contribute, hero_agents and site_directory expose all /data/ files, Hero Agents and contribution guides (at most ${MAX_RESULTS} results per data query), plus open-data MCP resources coloradostartups://overview, coloradostartups://agents and coloradostartups://regions.`,
    `- [Leaderbeard MCP](${link("/mcp/leaderbeard")}): Leaderbeard is a Hero Agent powered by AI and run by Colorado Startups covering all 7 leaderboards (Startups, Investors, Angels, Sponsors, Mentors, Agencies, and Contributors).`,
    `- [Knowstor MCP](${link("/mcp/knowstor")}): Knowstor is a Hero Agent powered by AI and run by Colorado Startups for Colorado startup resources.`,
    `- [Perkules MCP](${link("/mcp/perkules")}): Perkules is a Hero Agent powered by AI and run by Colorado Startups for startup credits and perk traps.`,
    `- [Calendriel MCP](${link("/mcp/calendriel")}): Calendriel is a Hero Agent powered by AI and run by Colorado Startups for Colorado startup events and calendar links.`,
    `- [Hero Agents Markdown](${link("/agents/index.md")}): Clean Markdown digest of all 10 open-source Hero Agents and all 5 live MCP servers.`,
    `- [API Catalog](${link("/.well-known/api-catalog")}): RFC 9727 linkset listing all 5 MCP endpoints, server cards, ARD manifest, A2A agent card, and 14 CC0 JSON data files.`,
    `- [Agentic Resource Discovery](${link("/.well-known/ard.json")}): ARD v0.91 manifest indexing all 5 canonical MCP server cards and the read-only A2A agent card with representative queries.`,
    `- [AI Catalog](${link("/.well-known/ai-catalog.json")}): AI Catalog 0.9 index pointing to all 5 SEP-2127 MCP server cards.`,
    `- [A2A Agent Card](${link("/.well-known/agent-card.json")}): Public read-only A2A v1.0 discovery card for Colorado Startups open-data interfaces and Hero Agent handoff targets. Calling \`/mcp/message:send\` requires a free Colorado Startups account via OAuth 2.1 (\`securitySchemes.oauth2\`).`,
    `- [Full machine digest](${link("/llms-full.txt")}): A compact digest of the MCP servers, Hero Agents, guides, startups, investors, angels, sponsors, mentors, economic development orgs, contributors, perks, resources and events.`,
    `- [Markdown content negotiation](${link("/")}): Send Accept: text/markdown on any HTML page to receive clean Markdown instead of HTML.`,
    `- [Dispatches JSON Feed](${link("/feed.json")}): News from Colorado Startups as a JSON Feed.`,
    `- [Dispatches RSS](${link("/rss.xml")}): The same news as an RSS feed.`,
    "",
    "## Optional",
    "",
    `- [Dispatches](${link("/dispatches/")}): News from Colorado Startups, newest first.`,
    `- [Privacy Policy](${link("/privacy/")}): What the site collects, who helps run it, and how to ask us to delete your information.`,
    `- [Terms of Use](${link("/terms/")}): Plain-English terms for using coloradostartups.org, its open data, its AI connectors, and Colorado Startups apps.`,
    "",
  ];
  return lines.join("\n");
}

export function GET({ site }: APIContext) {
  return new Response(buildLlmsTxt(site!), {
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
}
