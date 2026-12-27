// /connect/ over the built site (run `npm run build` first):
// calm master-detail AI App Explorer with 23 canonical 2026 app families
// (13 open-source & open-weight first, 10 commercial & cloud), real official
// brand logos via <img>, verified Desktop/CLI tabs, search & filters, dynamic
// Keeper Armory, 5 Ask-your-AI rows, and the optional connect_mcp quest card.
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { SERVER_CARD_TARGETS } from "../../worker/mcp/server-cards";
import { readDist, SITE_DIR } from "./pages";

const page = new DOMParser().parseFromString(readDist("connect/index.html"), "text/html");
const MCP_URL = "https://coloradostartups.org/mcp";
const cards = [...page.querySelectorAll<HTMLElement>("[data-client]")];
const card = (id: string) => page.querySelector<HTMLElement>(`[data-client="${id}"]`)!;
const server = readFileSync(path.join(SITE_DIR, "worker", "mcp", "server.ts"), "utf8");
const count = (re: RegExp) => (server.match(re) ?? []).length;
const fact = (name: string) =>
  [...page.querySelectorAll("[data-facts] > div")].find((d) => d.querySelector("dt")?.textContent === name)?.querySelector("dd")
    ?.textContent;

describe("/connect/", () => {
  it("shows the Open State banner, compact facts, MCP URL, and real Crusoe logo", () => {
    const hero = page.querySelector<HTMLElement>(".connect-hero__copy")!;
    const banner = hero.querySelector<HTMLElement>("[data-open-state-banner]");
    expect(banner?.textContent).toContain("Colorado is the Open State.");
    expect(banner?.textContent).toContain("Open Weight Models");
    expect(banner?.textContent).toContain("Open Source Training Data");

    const modes = hero.querySelector<HTMLElement>("[data-mcp-modes-callout]");
    expect(modes).not.toBeNull();
    expect(modes?.textContent).toContain("Keyless public MCP");
    expect(modes?.querySelector('a[href="/account/#ai-apps"]')).not.toBeNull();

    const setupEl = page.getElementById("setup")!;
    const armoryEl = page.getElementById("keeper-armory")!;
    expect(setupEl.compareDocumentPosition(armoryEl) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    const crusoe = page.querySelector<HTMLElement>('[data-open-weight-host="crusoe"]');
    expect(crusoe?.textContent).toContain("Crusoe Managed Inference");
    expect(crusoe?.textContent).toContain("Denver, CO");
    const crusoeImg = crusoe?.querySelector("img");
    expect(crusoeImg?.getAttribute("src")).toBe("/art/clients/crusoe.svg");
    expect(existsSync(path.join(SITE_DIR, "public", "art", "clients", "crusoe.svg"))).toBe(true);
  });

  it("lists all 23 canonical 2026 app families, open-source first, with zero stale Cursor/Windsurf duplicates", () => {
    expect(cards.map((c) => c.dataset.client)).toEqual([
      "hermes",
      "goose",
      "openclaw",
      "openhands",
      "opencode",
      "mistral-vibe",
      "kilo",
      "cline",
      "jan",
      "zed",
      "anythingllm",
      "ollama",
      "lmstudio",
      "boodlebox",
      "claude",
      "gemini",
      "antigravity",
      "openai",
      "grok",
      "devin",
      "github-copilot",
      "m365-copilot",
      "kiro",
    ]);
    expect([...page.querySelectorAll<HTMLElement>("[data-group]")].map((g) => g.dataset.group)).toEqual([
      "open",
      "desktop",
    ]);
  });

  it("renders 23 clean explorer tiles with real local <img> logos and search/filter controls", () => {
    const tiles = [...page.querySelectorAll<HTMLButtonElement>("[data-connector-tile]")];
    expect(tiles).toHaveLength(23);
    expect(page.querySelector("[data-connector-search]")).not.toBeNull();
    expect(page.querySelector('[data-surface-filter="all"]')).not.toBeNull();
    expect(page.querySelector('[data-surface-filter="open"]')).not.toBeNull();
    expect(page.querySelector('[data-surface-filter="desktop"]')).not.toBeNull();
    expect(page.querySelector('[data-surface-filter="cli"]')).not.toBeNull();
    expect(page.querySelector('[data-surface-filter="colorado"]')).not.toBeNull();

    for (const tile of tiles) {
      const img = tile.querySelector("img");
      const src = img?.getAttribute("src") ?? "";
      expect(src, tile.dataset.connectorTile).toMatch(/^\/art\/clients\/[a-z0-9-]+\.(svg|png|webp)$/);
      expect(existsSync(path.join(SITE_DIR, "public", src)), src).toBe(true);
    }

    // Legacy names remain searchable via data-search-text.
    expect(
      page.querySelector('[data-connector-tile="grok"]')?.getAttribute("data-search-text")?.toLowerCase(),
    ).toContain("cursor");
    expect(
      page.querySelector('[data-connector-tile="antigravity"]')?.getAttribute("data-search-text")?.toLowerCase(),
    ).toContain("windsurf");

    // Multi-surface tabs reflect verified 2026 Desktop + CLI support.
    expect(card("jan").querySelectorAll("[data-variant-btn]")).toHaveLength(2);
    expect(page.getElementById("alt-jan-cli")?.textContent).toBe(
      `jan cli mcp add coloradostartups --type http --url ${MCP_URL} --active`,
    );
    expect(card("mistral-vibe").querySelectorAll("[data-variant-btn]")).toHaveLength(2);
    expect(card("kilo").querySelectorAll("[data-variant-btn]")).toHaveLength(2);
    expect(card("cline").querySelectorAll("[data-variant-btn]")).toHaveLength(2);
    expect(card("gemini").querySelectorAll("[data-variant-btn]")).toHaveLength(2);
    expect(card("openai").querySelectorAll("[data-variant-btn]")).toHaveLength(3);
    expect(card("claude").querySelectorAll("[data-variant-btn]")).toHaveLength(2);
    expect(card("antigravity").querySelectorAll("[data-variant-btn]")).toHaveLength(2);
    expect(card("grok").querySelectorAll("[data-variant-btn]")).toHaveLength(2);
    expect(card("github-copilot").querySelectorAll("[data-variant-btn]")).toHaveLength(3);
    expect(card("m365-copilot").querySelectorAll("[data-variant-btn]")).toHaveLength(2);
    expect(card("kiro").querySelectorAll("[data-variant-btn]")).toHaveLength(2);

    // Default active card is Hermes; others start hidden until chosen or Show all.
    expect(card("hermes").hasAttribute("hidden")).toBe(false);
    expect(card("claude").hasAttribute("hidden")).toBe(true);
    expect(page.querySelector("[data-show-all-clients]")?.getAttribute("aria-expanded")).toBe("false");
  });

  it("pins its tool and prompt counts to the server", () => {
    expect(fact("Tools")).toBe(String(count(/server\.registerTool\(/g)));
    expect(fact("Prompts")).toBe(String(count(/server\.registerPrompt\(/g)));
    expect(fact("Key or sign in")).toBe("None");
  });

  it("mounts the 3D Resourzeus quest giver with AI disclosure and optional quest card", () => {
    const npc = page.querySelector('[data-character-npc="resourzeus"]');
    expect(npc).not.toBeNull();
    expect(npc?.querySelector('[data-npc-model="/art/quests/resourzeus.glb"]')).not.toBeNull();
    expect(page.querySelector(".connect-hero__disclosure")).toBeNull();
    expect(page.querySelector(".connect-hero [data-disclosure]")).toBeNull();
    expect(npc?.querySelector(".npc-parchment__giver")?.textContent?.trim()).toBe("Resourzeus · Hero Agent");
    expect(page.querySelector("[data-connect-quest]")).not.toBeNull();
    expect(page.querySelector("[data-quest-claim]")).not.toBeNull();
    expect(page.querySelector("[data-keeper-avatar]")).not.toBeNull();
  });

  it("links guests to /login/?next=%2Fconnect%2F and /account/ without stale coming-soon copy", () => {
    const quest = page.querySelector<HTMLElement>("[data-connect-quest]")!;
    expect(quest.textContent).not.toMatch(/coming soon/i);
    expect(quest.querySelector('[data-quest-guest] a[href="/login/?next=%2Fconnect%2F"]')).not.toBeNull();
    expect(quest.querySelector('a[href="/account/"]')).not.toBeNull();
  });

  it("announces a copy in one status line, and its buttons wait for the script", () => {
    expect(page.querySelectorAll("[data-copy-status][role='status']").length).toBe(1);
    for (const button of page.querySelectorAll("button[data-copy]")) expect(button.hasAttribute("data-ready")).toBe(false);
  });

  it("shows the /mcp URL with a copy button", () => {
    expect(page.querySelector("[data-mcp-url]")?.textContent).toBe(MCP_URL);
    expect(page.querySelector('button[data-copy="mcp-url"]')).not.toBeNull();
    expect(page.body.textContent).toContain("io.github.Colorado-Startups/coloradostartups");
    expect(page.body.textContent).toContain("in apps that support MCP Apps");
  });

  it("lists all 5 served MCP targets in the Keeper Armory and direct endpoints", () => {
    const pickerIds = [...page.querySelectorAll<HTMLElement>("[data-keeper]")].map((el) => el.dataset.keeper);
    expect(pickerIds).toEqual([
      "coloradostartups",
      "leaderbeard",
      "resourzeus",
      "perkules",
      "calendriel",
    ]);
    expect([...pickerIds].sort()).toEqual([...SERVER_CARD_TARGETS].sort());
    expect(pickerIds).toHaveLength(5);

    const directHrefs = [...page.querySelectorAll<HTMLAnchorElement>(".direct-endpoints a")].map((a) =>
      a.getAttribute("href"),
    );
    const expectedHrefs = SERVER_CARD_TARGETS.map((id) => (id === "coloradostartups" ? "/mcp" : `/mcp/${id}`));
    expect(directHrefs).toEqual(expectedHrefs);
    expect(directHrefs).toContain("/mcp/calendriel");
    expect(directHrefs).toContain("/mcp/leaderbeard");
    expect(directHrefs).toContain("/mcp/resourzeus");
    expect(directHrefs).toContain("/mcp/perkules");
  });

  it("includes Claude Desktop skill ZIP and Claude Code plugin", () => {
    expect(card("claude").textContent).toContain("No sign in");
    expect(card("claude").querySelector('a[href="/downloads/colorado-startups-skill.zip"]')).not.toBeNull();
    expect(page.getElementById("plugin-claude")?.textContent).toBe(
      "claude plugin marketplace add Colorado-Startups/website\n" +
        "claude plugin install colorado-startups@colorado-startups",
    );
  });

  it("has one neutral block for any other MCP app, with URL and prompt", () => {
    const any = page.querySelector<HTMLElement>("[data-any-mcp]")!;
    expect(any.querySelector("h2")?.textContent).toBe("Any other app that speaks MCP");
    expect(any.querySelector("code")?.textContent).toBe(MCP_URL);
    expect(any.querySelector("#prompt-any")?.textContent).toContain(MCP_URL);
    expect(any.querySelector("#prompt-any")?.hasAttribute("data-prompt-template")).toBe(true);
    expect(any.querySelector('button[data-copy="mcp-url-any"]')).not.toBeNull();
    expect(any.querySelector('button[data-copy="prompt-any"]')?.textContent?.trim()).toBe("Copy prompt");
    expect(any.textContent).toContain("no key and no sign in");
    expect(any.textContent).toContain("remote MCP");
    expect(any.querySelectorAll("a")).toHaveLength(0);
  });

  it("lists 5 asks, each a shared row with Copy prompt only, and is linked from /ask/#connect and home", () => {
    const asks = [...page.querySelectorAll("[data-asks] > li")];
    expect(asks).toHaveLength(5);
    for (const ask of asks) {
      const row = ask.querySelector("[data-ask-ai]")!;
      const actions = [...row.querySelectorAll(".btn-row > button, .btn-row > a")].map((a) => a.textContent?.trim());
      expect(actions).toEqual(["Copy prompt"]);
      expect(row.querySelectorAll("a")).toHaveLength(0);
      expect(row.querySelector("textarea")?.textContent).toContain(MCP_URL);
      expect(row.querySelector("textarea")?.textContent).toContain(row.querySelector("h3")!.textContent!);
    }
    const ask = new DOMParser().parseFromString(readDist("ask/index.html"), "text/html");
    expect(ask.querySelector('#connect a[href="/connect/"]')).not.toBeNull();
    const home = new DOMParser().parseFromString(readDist("index.html"), "text/html");
    expect(home.querySelector('a[href="/connect/"]')).not.toBeNull();
  });
});
