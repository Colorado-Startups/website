// P4 GEO, discovery and programmatic entity pages over the built site.
import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { builtPages, readDist, SITE_DIR } from "./pages";

const doc = (file: string) => new DOMParser().parseFromString(readDist(file), "text/html");
const links = (page: Document, label: string) =>
  [...page.querySelectorAll<HTMLAnchorElement>("a")].filter((a) => (a.textContent ?? "").trim() === label).map((a) => a.getAttribute("href") ?? "");

describe("P4 GEO and programmatic SEO", () => {
  it("ships Content-Signal and discovery CORS headers in the generated headers file", () => {
    const headers = readFileSync(path.join(SITE_DIR, "public", "_headers"), "utf8");
    expect(headers).toContain("Content-Signal: search=yes, ai-input=yes, ai-train=yes");
    expect(headers).toContain("/.well-known/mcp/*\n  Content-Type: application/mcp-server-card+json; charset=utf-8");
    expect(headers).toContain("/.well-known/ai-catalog.json\n  Content-Type: application/json; charset=utf-8");
    expect(headers.match(/Access-Control-Allow-Origin: \*/g)?.length).toBeGreaterThanOrEqual(2);
  });

  it("ships upgraded llms.txt with hubs, apps and all five keeper endpoints", () => {
    const llms = readDist("llms.txt");
    for (const needle of ["/perks/", "/investors/", "/calendar.ics", "/llms-full.txt", "/connect/", "/mcp/eventus", "/mcp/resourcus", "/mcp/perkus", "/mcp/ascendus", "/mcp/venturus"]) {
      expect(llms).toContain(needle);
    }
    for (const app of ["Claude", "OpenCode", "Devin", "Zed", "Goose", "Copilot", "Gemini"]) expect(llms).toContain(app);
  });

  it("ships a machine-readable llms-full.txt digest without contact addresses", () => {
    const full = readDist("llms-full.txt");
    expect(full).toContain("Startup perks");
    expect(full).toContain("Colorado investors");
    expect(full).toContain("Leaderboard honorees");
    expect(full).toContain("Resource type counts");
    expect(full).toContain("Upcoming events");
    for (const keeper of ["Eventus", "Resourcus", "Perkus", "Ascendus", "Venturus"]) {
      expect(full).toContain(`${keeper} is an AI agent run by Colorado Startups`);
    }
    expect(full).not.toMatch(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/);
  });

  it("ships six conforming SEP-2127 MCP Server Cards", () => {
    const expected = [
      ["server-card", "coloradostartups", "https://coloradostartups.org/mcp"],
      ["eventus", "eventus", "https://coloradostartups.org/mcp/eventus"],
      ["resourcus", "resourcus", "https://coloradostartups.org/mcp/resourcus"],
      ["perkus", "perkus", "https://coloradostartups.org/mcp/perkus"],
      ["ascendus", "ascendus", "https://coloradostartups.org/mcp/ascendus"],
      ["venturus", "venturus", "https://coloradostartups.org/mcp/venturus"],
    ] as const;
    for (const [file, id, endpoint] of expected) {
      const card = JSON.parse(readDist(`.well-known/mcp/${file}.json`));
      expect(card.$schema).toBe("https://static.modelcontextprotocol.io/schemas/2025-12-11/server.schema.json");
      expect(card.name).toBe(`io.github.Colorado-Startups/${id}`);
      expect(card.title).toContain("MCP");
      expect(card.description.length).toBeLessThanOrEqual(100);
      expect(card.description).toContain("AI agent run by Colorado Startups");
      expect(card.version).toBe("1.0.0");
      expect(card.remotes).toEqual([{ type: "streamable-http", url: endpoint }]);
    }
  });

  it("ships a conforming AI catalog with six server-card entries", () => {
    const catalog = JSON.parse(readDist(".well-known/ai-catalog.json"));
    expect(catalog.specVersion).toBe("1.0");
    expect(catalog.entries).toHaveLength(6);
    const identifiers = new Set(["coloradostartups", "eventus", "resourcus", "perkus", "ascendus", "venturus"].map((id) => `io.github.Colorado-Startups/${id}`));
    for (const entry of catalog.entries) {
      expect(identifiers.delete(entry.identifier)).toBe(true);
      expect(entry.type).toBe("application/mcp-server-card+json");
      expect(entry.url).toMatch(/^https:\/\/coloradostartups\.org\/\.well-known\/mcp\/[a-z-]+\.json$/);
    }
    expect(identifiers.size).toBe(0);
  });

  it("links every listing card to its detail page across all four hubs", () => {
    const perksPage = doc("perks/index.html");
    expect(links(perksPage, "Details").filter((href) => /^\/perks\/[a-z0-9-]+\/$/.test(href))).toHaveLength(perksPage.querySelectorAll(".perk-card").length);
    const investorsPage = doc("investors/index.html");
    expect(investorsPage.querySelectorAll(".investor-card").length).toBeGreaterThan(0);
    expect(links(investorsPage, "Profile").filter((href) => /^\/investors\/[a-z0-9-]+\/$/.test(href))).toHaveLength(investorsPage.querySelectorAll(".investor-card").length);
    const resourcesPage = doc("ecosystem-canvas/category/funding/index.html");
    const resourceLinks = links(resourcesPage, "Details").filter((href) => /^\/ecosystem-canvas\/[a-z0-9-]+\/$/.test(href));
    expect(resourceLinks).toHaveLength(resourcesPage.querySelectorAll(".resource-card").length);
    const leaderboardPage = doc("leaderboard/index.html");
    const companyRows = leaderboardPage.querySelectorAll('tr[id^="company-"]');
    const profileLinks = [...leaderboardPage.querySelectorAll<HTMLAnchorElement>('a.profile-link[href^="/leaderboard/"]')].map((a) => a.getAttribute("href") ?? "");
    expect(profileLinks.filter((href) => /^\/leaderboard\/[a-z0-9-]+\/$/.test(href))).toHaveLength(companyRows.length);
    expect(leaderboardPage.querySelectorAll("tbody th[scope=row] a")).toHaveLength(companyRows.length);
  });

  it("renders sample startup, investor, perk and resource entity pages", () => {
    const samples = [
      ["leaderboard/acudocx/index.html", "/leaderboard/rate/", "/connect/#ascendus", "Ascendus is an AI agent run by Colorado Startups"],
      ["investors/access-venture-partners/index.html", "/investors/rate/", "/connect/#venturus", "Venturus is an AI agent run by Colorado Startups"],
      ["perks/aws-activate/index.html", "/perks/#p-aws-activate", "/connect/#perkus", "Perkus is an AI agent run by Colorado Startups"],
      ["ecosystem-canvas/access-mode/index.html", "/ecosystem-canvas/#r-access-mode", "/connect/#resourcus", "Resourcus is an AI agent run by Colorado Startups"],
    ] as const;
    for (const [file, action, connect, disclosure] of samples) {
      const page = doc(file);
      expect(page.querySelector(`a[href="${action}"]`), `${file} ${action}`).not.toBeNull();
      expect(page.querySelector(`a[href="${connect}"]`), `${file} ${connect}`).not.toBeNull();
      expect(page.body.textContent).toContain(disclosure);
      expect(page.querySelector('script[type="application/ld+json"]')).not.toBeNull();
    }
  });

  it("does not label Buoyant Ventures' Chicago headquarters as Colorado in JSON-LD", () => {
    const page = doc("investors/buoyant-ventures/index.html");
    const jsonLd = JSON.parse(page.querySelector('script[type="application/ld+json"]')?.textContent ?? "{}");
    expect(jsonLd["@type"]).toBe("FinancialService");
    expect(jsonLd.address.addressLocality).toBe("Chicago");
    expect(jsonLd.address.addressRegion).toBeUndefined();
    expect(jsonLd.address.addressRegion).not.toBe("Colorado");
  });

  it("builds at least 700 crawlable HTML routes", () => {
    expect(builtPages().length).toBeGreaterThanOrEqual(700);
  });
});
