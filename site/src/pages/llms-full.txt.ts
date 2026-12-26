// GET /llms-full.txt: a compact machine-readable digest of the public data.
// Names and public facts only: no email addresses, private figures or secrets.
import type { APIContext } from "astro";
import { getCollection } from "astro:content";

import { REGION_META } from "@cs/shared";

import perks from "../../../data/perks/open-perks.json";
import { SNAPSHOT, upcomingEvents } from "../components/events/events";
import { REGIONS } from "../lib/regions/match";

const clean = (value: unknown) => String(value ?? "").replace(/[\r\n]+/g, " ").replace(/\s+/g, " ").trim();
const yn = (value: unknown) => (value === true ? "yes" : value === false ? "no" : "unknown");

export async function GET(_context: APIContext): Promise<Response> {
  const [companies, investors, angels, sponsors, mentors, resources, editions] = await Promise.all([
    getCollection("companies"),
    getCollection("investors"),
    getCollection("angelInvestors"),
    getCollection("sponsorLeaderboard"),
    getCollection("mentorLeaderboard"),
    getCollection("resources", (entry) => entry.data.status === "active"),
    getCollection("editions"),
  ]);
  const typeCounts = new Map<string, number>();
  for (const resource of resources) typeCounts.set(resource.data.type, (typeCounts.get(resource.data.type) ?? 0) + 1);
  const editionByCompany = new Map<string, string[]>();
  for (const edition of editions) {
    for (const entry of edition.data.entries) {
      editionByCompany.set(entry.company, [...(editionByCompany.get(entry.company) ?? []), `${edition.data.title}: ${entry.group}`]);
    }
  }
  const lines = [
    "# Colorado Startups full machine digest",
    "",
    "license: CC0 1.0 (https://creativecommons.org/publicdomain/zero/1.0/); credit to Colorado Startups is welcome, not required",
    "canonical: https://coloradostartups.org/llms-full.txt",
    "",
    "## MCP servers",
    "Leaderbeard is a Hero Agent powered by AI and run by Colorado Startups. Canonical endpoint https://coloradostartups.org/mcp/leaderbeard. Read-only keyless Streamable HTTP covering all 7 leaderboards (Startups, Investment Firms, Angel Investors, Sponsors, Mentors, Economic Development & SBDC, and Contributors).",
    "Eventus is a Hero Agent powered by AI and run by Colorado Startups. Endpoint https://coloradostartups.org/mcp/eventus. Read-only keyless Streamable HTTP. Tools cover events, regions, details and calendar links.",
    "Resourcus is a Hero Agent powered by AI and run by Colorado Startups. Endpoint https://coloradostartups.org/mcp/resourcus. Read-only keyless Streamable HTTP. Tools cover resources, categories, regions and founder paths.",
    "Perkus is a Hero Agent powered by AI and run by Colorado Startups. Endpoint https://coloradostartups.org/mcp/perkus. Read-only keyless Streamable HTTP. Tools cover perk matching, comparisons, details and trap checks.",
    "Ascendus is a Hero Agent powered by AI and run by Colorado Startups. Endpoint https://coloradostartups.org/mcp/ascendus. Single-board compatibility alias covered by Leaderbeard (/mcp/leaderbeard). Read-only keyless Streamable HTTP.",
    "Venturus is a Hero Agent powered by AI and run by Colorado Startups. Endpoint https://coloradostartups.org/mcp/venturus. Single-board compatibility alias covered by Leaderbeard (/mcp/leaderbeard). Read-only keyless Streamable HTTP.",
    "Sponsorus is a Hero Agent powered by AI and run by Colorado Startups. Endpoint https://coloradostartups.org/mcp/sponsorus. Single-board compatibility alias covered by Leaderbeard (/mcp/leaderbeard). Read-only keyless Streamable HTTP.",
    "Mentorus is a Hero Agent powered by AI and run by Colorado Startups. Endpoint https://coloradostartups.org/mcp/mentorus. Single-board compatibility alias covered by Leaderbeard (/mcp/leaderbeard). Read-only keyless Streamable HTTP.",
    "",
    "## Regions",
    ...REGIONS.map((r) => {
      const meta = REGION_META[r.id];
      return clean(`${r.id} | ${r.name} | ${r.cities.join(", ")} | https://coloradostartups.org/regions/${r.id}/ | https://${meta.domain} | https://${meta.domain}/mcp`);
    }),
    "",
    "## Directories",
    "Startups directory: https://coloradostartups.org/startups/ (filterable by all seven regions).",
    "Investment Firms directory: https://coloradostartups.org/investors/ (filterable by all seven regions).",
    "Angel Investors directory: https://coloradostartups.org/angel-investors/ (individual Colorado angel investors writing personal checks).",
    "Sponsor directory: https://coloradostartups.org/sponsor-leaderboard/ (unranked alphabetical community sponsor directory).",
    "Mentors directory: https://coloradostartups.org/mentors/ (unranked alphabetical Colorado mentor program directory).",
    "Contributor leaderboard: https://coloradostartups.org/contributors/ (open-source contributors tracked by |additions| + |deletions| and World Impact Karma).",
    "",
    "## Startup perks",
    ...perks.map((p) => clean(`${p.id} | ${p.program} | provider ${p.provider} | category ${p.category} | eligibility ${p.bucket} | maximum ${p.credit_max ?? "varies"} | card required ${yn(p.traps.card_required)} | overage ${p.traps.overage} | trains on data ${yn(p.traps.trains_on_data)} | checked ${p.checked} | ${p.link}`)),
    "",
    "## Colorado Investment Firms",
    ...investors.map((entry) => {
      const firm = entry.data;
      return clean(`${firm.id} | ${firm.name} | ${firm.investor_type} | ${firm.hq_city} | stages ${firm.stages.join(", ")} | sectors ${firm.sectors.join(", ")} | ${firm.description} | ${firm.website}`);
    }).sort(),
    "",
    "## Colorado Angel Investors",
    ...angels.map((entry) => {
      const angel = entry.data;
      return clean(`${angel.id} | ${angel.name} | ${angel.hq_city} | stages ${angel.stages.join(", ")} | sectors ${angel.sectors.join(", ")} | ${angel.description} | ${angel.website}`);
    }).sort(),
    "",
    "## Leaderboard honorees",
    ...companies.map((entry) => {
      const company = entry.data;
      return clean(`${company.id} | ${company.name} | ${company.sector} | ${company.hq_city} | founded ${company.founded_year ?? "not stated"} | editions ${(editionByCompany.get(company.id) ?? ["directory listing"]).join("; ")} | ${company.description} | ${company.website}`);
    }).sort(),
    "",
    "## Community sponsors",
    ...sponsors.map((entry) => {
      const sp = entry.data;
      return clean(`${sp.id} | ${sp.name} | ${sp.sponsor_type} | ${sp.hq_city} | ${sp.description} | ${sp.website}`);
    }).sort(),
    "",
    "## Colorado mentor programs",
    ...mentors.map((entry) => {
      const m = entry.data;
      return clean(`${m.id} | ${m.name} | ${m.mentor_type} | ${m.hq_city} | focus ${m.focus_areas.join(", ")} | ${m.description} | ${m.website}`);
    }).sort(),
    "",
    "## Resource type counts",
    ...[...typeCounts.entries()].sort().map(([type, count]) => `${type}: ${count}`),
    "",
    "## Upcoming events",
    ...upcomingEvents(SNAPSHOT, new Date()).slice(0, 40).map((event) => clean(`${event.start} | ${event.title} | ${event.url ?? "https://coloradostartups.org/event-calendar/"}`)),
    "",
  ];
  return new Response(lines.join("\n"), { headers: { "Content-Type": "text/plain; charset=utf-8" } });
}
