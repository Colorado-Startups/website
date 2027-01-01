// P4 GEO, discovery and programmatic entity pages over the built site.
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { builtPages, DIST_DIR, readDist, SITE_DIR } from "./pages";

const doc = (file: string) => new DOMParser().parseFromString(readDist(file), "text/html");
const links = (page: Document, label: string) =>
  [...page.querySelectorAll<HTMLAnchorElement>("a")].filter((a) => (a.textContent ?? "").trim() === label).map((a) => a.getAttribute("href") ?? "");

describe("P4 GEO and programmatic SEO", () => {
  it("ships Content-Signal and discovery CORS headers in the generated headers file", () => {
    const headers = readFileSync(path.join(SITE_DIR, "public", "_headers"), "utf8");
    expect(headers).toContain("Content-Signal: search=yes, ai-input=yes, ai-train=yes");
    expect(headers).not.toContain("/.well-known/mcp/*");
    expect(headers).toContain('</.well-known/ard.json>; rel="ard"');
    expect(headers).toContain("/.well-known/ai-catalog.json\n  Content-Type: application/ai-catalog+json; charset=utf-8");
    expect(headers).toContain("/.well-known/ard.json\n  Content-Type: application/json; charset=utf-8");
    expect(headers).toContain("/.well-known/agent-card.json\n  Content-Type: application/json; charset=utf-8");
    expect(headers).toContain("Access-Control-Allow-Origin: *");
    expect(headers).toContain("Access-Control-Allow-Methods: GET");
    expect(headers).toContain("Access-Control-Expose-Headers: ETag");
    expect(headers).toContain("Cache-Control: public, max-age=3600");
  });

  it("ships upgraded llms.txt with hubs, apps, all seven regions and all five keeper endpoints", () => {
    const llms = readDist("llms.txt");
    for (const needle of [
      "/perks/",
      "/startup-credits/",
      "/directory/",
      "/.well-known/ard.json",
      "/.well-known/agent-card.json",
      "/startups/",
      "/investors/",
      "/angel-investors/",
      "/sponsor-leaderboard/",
      "/mentors/",
      "/calendar.ics",
      "/llms-full.txt",
      "/connect/",
      "/mcp/leaderbeard",
      "/mcp/knowstor",
      "/mcp/perkules",
      "/mcp/calendriel",
      "Photon Mountain",
      "Fluxon Ridge",
      "Plasma Prairie",
      "Neuron Basin",
      "Graviton Upland",
      "Therma Mesa",
      "Zeolite Plateau",
    ]) {
      expect(llms).toContain(needle);
    }
    for (const app of ["OpenCode", "Zed", "DeepSeek Harness", "Cline", "Open WebUI", "Goose", "Hermes", "ChatGPT", "Gemini", "Claude", "Codex", "GitHub Copilot", "Microsoft Copilot", "Grok"]) expect(llms).toContain(app);
  });

  it("ships a machine-readable llms-full.txt digest without contact addresses", () => {
    const full = readDist("llms-full.txt");
    expect(full).toContain("Startup perks");
    expect(full).toContain("Colorado Investors");
    expect(full).toContain("Colorado Angels");
    expect(full).toContain("Leaderboard honorees");
    expect(full).toContain("Resource type counts");
    expect(full).toContain("Upcoming events");
    for (const place of ["Photon Mountain", "Fluxon Ridge", "Plasma Prairie", "Neuron Basin", "Graviton Upland", "Therma Mesa"]) {
      expect(full).toContain(place);
    }
    expect(full).toContain("/startups/");
    expect(full).toContain("/investors/");
    expect(full).toContain("/angel-investors/");
    expect(full).toContain("/directory/");
    expect(full).toContain("https://coloradostartups.org/.well-known/ard.json");
    expect(full).toContain("https://coloradostartups.org/.well-known/agent-card.json");
    for (const keeper of ["Leaderbeard", "Knowstor", "Perkules", "Calendriel"]) {
      expect(full).toContain(`${keeper} is a Hero Agent powered by AI and run by Colorado Startups`);
    }
    expect(full).not.toMatch(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/);
  });

  it("does not duplicate static .well-known/mcp files and ships a conforming AI Catalog 0.9", () => {
    expect(existsSync(path.join(DIST_DIR, ".well-known", "mcp"))).toBe(false);
    const catalog = JSON.parse(readDist(".well-known/ai-catalog.json"));
    expect(catalog.specVersion).toBe("0.9");
    expect(catalog.entries).toHaveLength(5);
    const expectedUrls = new Map([
      ["urn:air:coloradostartups.org:mcp:coloradostartups", "https://coloradostartups.org/mcp/server-card"],
      ["urn:air:coloradostartups.org:mcp:leaderbeard", "https://coloradostartups.org/mcp/leaderbeard/server-card"],
      ["urn:air:coloradostartups.org:mcp:knowstor", "https://coloradostartups.org/mcp/knowstor/server-card"],
      ["urn:air:coloradostartups.org:mcp:perkules", "https://coloradostartups.org/mcp/perkules/server-card"],
      ["urn:air:coloradostartups.org:mcp:calendriel", "https://coloradostartups.org/mcp/calendriel/server-card"],
    ]);
    for (const entry of catalog.entries) {
      expect(entry.type).toBe("application/mcp-server-card+json");
      expect(expectedUrls.get(entry.identifier)).toBe(entry.url);
      expectedUrls.delete(entry.identifier);
    }
    expect(expectedUrls.size).toBe(0);
    const apiCatalog = JSON.parse(readDist(".well-known/api-catalog"));
    expect(Array.isArray(apiCatalog.linkset)).toBe(true);
    expect(apiCatalog.linkset[0].anchor).toBe("https://coloradostartups.org/");
    const serviceDescs = apiCatalog.linkset[0]["service-desc"].map((entry: { href: string }) => entry.href);
    expect(serviceDescs).toContain("https://coloradostartups.org/.well-known/ard.json");
    expect(serviceDescs).toContain("https://coloradostartups.org/.well-known/agent-card.json");
    const headers = readFileSync(path.join(SITE_DIR, "public", "_headers"), "utf8");
    expect(headers).toContain("/.well-known/api-catalog");
    expect(headers).toContain('application/linkset+json; profile="https://www.rfc-editor.org/info/rfc9727"');
  });

  it("ships valid A2A v1.0 agent-card.json and ARD v0.91 ard.json with rel=ard links", () => {
    const rawAgentCard = readDist(".well-known/agent-card.json");
    expect(rawAgentCard).not.toMatch(/—|\s–\s/);
    expect(rawAgentCard).not.toMatch(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/);
    const agentCard = JSON.parse(rawAgentCard);
    expect(agentCard.schemaVersion).toBe("a2a/1.0");
    expect(agentCard.url).toBe("https://coloradostartups.org/mcp");
    expect(agentCard.mcpUrl).toBe("https://coloradostartups.org/mcp");
    const oauth2Scheme = agentCard.securitySchemes?.oauth2?.oauth2SecurityScheme;
    expect(oauth2Scheme?.oauth2MetadataUrl).toBe(
      "https://coloradostartups.org/.well-known/oauth-authorization-server",
    );
    expect(oauth2Scheme?.flows?.authorizationCode?.pkceRequired).toBe(true);
    expect(agentCard.securitySchemes?.none).toBeUndefined();
    expect(agentCard.securityRequirements?.[0]?.schemes?.oauth2?.list).toContain("mcp:read");
    expect(agentCard.skills.length).toBeGreaterThanOrEqual(5);
    expect(agentCard.handoffTargets).toEqual(["leaderbeard", "knowstor", "perkules", "calendriel"]);
    expect(agentCard.mcpServers).toHaveLength(5);

    const catalog = JSON.parse(readDist(".well-known/ai-catalog.json"));
    const ard = JSON.parse(readDist(".well-known/ard.json"));
    expect(ard.specVersion).toBe("0.91");
    expect(ard.entries).toHaveLength(6);
    for (const entry of ard.entries) {
      expect(entry.identifier).toMatch(/^urn:air:coloradostartups\.org:/);
      expect(typeof entry.displayName).toBe("string");
      expect(entry.displayName.trim().length).toBeGreaterThan(0);
      expect(entry.type).toMatch(/^application\//);
      expect(entry.url).toMatch(/^https:\/\/coloradostartups\.org\//);
      expect(entry.data).toBeUndefined();
      expect(Array.isArray(entry.representativeQueries)).toBe(true);
      expect(entry.representativeQueries.length).toBeGreaterThanOrEqual(2);
      expect(entry.representativeQueries.length).toBeLessThanOrEqual(5);
    }
    const ardById = new Map(ard.entries.map((entry: { identifier: string; url: string }) => [entry.identifier, entry.url]));
    for (const legacy of catalog.entries) {
      expect(ardById.get(legacy.identifier)).toBe(legacy.url);
    }
    expect(ardById.get("urn:air:coloradostartups.org:a2a:coloradostartups")).toBe(
      "https://coloradostartups.org/.well-known/agent-card.json",
    );

    for (const file of ["index.html", "webseidon-app/index.html"]) {
      const page = doc(file);
      expect(page.querySelector('link[rel="ard"][href="/.well-known/ard.json"]'), file).not.toBeNull();
      expect(page.querySelector('link[rel="sitemap"][href="/sitemap-index.xml"]'), file).not.toBeNull();
      expect(page.querySelector('link[rel="alternate"][href="/llms-full.txt"]'), file).not.toBeNull();
      expect(page.querySelector('meta[name="robots"]')?.getAttribute("content"), file).toBe(
        "index, follow, max-snippet:-1, max-image-preview:large, max-video-preview:-1",
      );
    }
  });

  it("links every listing card to its detail page across all four hubs", () => {
    const perksPage = doc("perks/index.html");
    expect(links(perksPage, "Details").filter((href) => /^\/perks\/[a-z0-9-]+\/$/.test(href))).toHaveLength(perksPage.querySelectorAll(".perk-card").length);
    const creditsPage = doc("startup-credits/index.html");
    expect(links(creditsPage, "Details").filter((href) => /^\/perks\/[a-z0-9-]+\/$/.test(href))).toHaveLength(creditsPage.querySelectorAll(".perk-card").length);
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
    expect(leaderboardPage.querySelectorAll("[data-sortable-table] tbody th[scope=row] a")).toHaveLength(companyRows.length);
  });

  it("renders sample startup, investor, perk and resource entity pages", () => {
    const samples = [
      ["leaderboard/acudocx/index.html", "/leaderboard/rate/", "/connect/#leaderbeard", "Leaderbeard is an AI-powered Hero Agent run by Colorado Startups"],
      ["investors/access-venture-partners/index.html", "/investors/rate/", "/connect/#leaderbeard", "Leaderbeard is an AI-powered Hero Agent run by Colorado Startups"],
      ["perks/aws-activate/index.html", "/startup-credits/#p-aws-activate", "/connect/#perkules", "Perkules is a Colorado Startups Hero Agent"],
      ["perks/notion-startups/index.html", "/perks/#p-notion-startups", "/connect/#perkules", "Perkules is a Colorado Startups Hero Agent"],
      ["ecosystem-canvas/access-mode/index.html", "/ecosystem-canvas/#r-access-mode", "/connect/#knowstor", "Knowstor is a Colorado Startups Hero Agent"],
    ] as const;
    for (const [file, action, connect, disclosure] of samples) {
      const page = doc(file);
      expect(page.querySelector(`a[href="${action}"]`), `${file} ${action}`).not.toBeNull();
      expect(page.querySelector(`a[href="${connect}"]`), `${file} ${connect}`).not.toBeNull();
      expect(page.body.textContent).toContain(disclosure);
      expect(page.querySelector('script[type="application/ld+json"]')).not.toBeNull();
    }
    const perkPages = builtPages().filter((p) => /^\/perks\/[a-z0-9-]+\/$/.test(p.route));
    expect(perkPages.length).toBeGreaterThan(0);
    for (const perkPage of perkPages) {
      const cells = [...new DOMParser().parseFromString(perkPage.html, "text/html").querySelectorAll("table td")].map((td) => (td.textContent ?? "").trim());
      expect(cells.length, perkPage.route).toBeGreaterThan(0);
      for (const cell of cells) {
        expect(cell, perkPage.route).not.toBe("null");
        expect(cell, perkPage.route).not.toBe("undefined");
      }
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
