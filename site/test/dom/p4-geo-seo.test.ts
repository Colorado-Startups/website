// P4 GEO, discovery and programmatic entity pages over the built site.
import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { builtPages, readDist, SITE_DIR } from "./pages";

const doc = (file: string) => new DOMParser().parseFromString(readDist(file), "text/html");

describe("P4 GEO and programmatic SEO", () => {
  it("ships Content-Signal in the generated headers file", () => {
    const headers = readFileSync(path.join(SITE_DIR, "public", "_headers"), "utf8");
    expect(headers).toContain("Content-Signal: search=yes, ai-input=yes, ai-train=yes");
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

  it("ships SEP-2127 MCP server card metadata", () => {
    const card = JSON.parse(readDist(".well-known/mcp/server-card.json"));
    expect(card.license).toBe("CC-BY-4.0");
    expect(card.servers).toHaveLength(6);
    for (const server of card.servers) {
      expect(server.authentication).toBe("keyless");
      expect(server.access).toBe("read-only");
      expect(server.disclosure).toContain("AI agent");
    }
    expect(card.servers.map((server: { endpoint: string }) => server.endpoint)).toEqual(expect.arrayContaining(["https://coloradostartups.org/mcp", "https://coloradostartups.org/mcp/eventus", "https://coloradostartups.org/mcp/resourcus", "https://coloradostartups.org/mcp/perkus", "https://coloradostartups.org/mcp/ascendus", "https://coloradostartups.org/mcp/venturus"]));
  });

  it("ships a complete AI catalog", () => {
    const catalog = JSON.parse(readDist(".well-known/ai-catalog.json"));
    expect(catalog.mcp_servers).toHaveLength(6);
    expect(catalog.data_files).toHaveLength(8);
    expect(catalog.feeds.map((feed: { path: string }) => feed.path)).toEqual(expect.arrayContaining(["/calendar.ics", "/llms.txt", "/llms-full.txt"]));
    expect(catalog.repositories).toHaveLength(5);
    expect(catalog.repositories.map((repo: { project_board: string }) => repo.project_board)).toEqual(expect.arrayContaining([16, 20, 21, 22, 23].map((n) => `https://github.com/orgs/Colorado-Startups/projects/${n}`)));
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

  it("builds at least 700 crawlable HTML routes", () => {
    expect(builtPages().length).toBeGreaterThanOrEqual(700);
  });
});
