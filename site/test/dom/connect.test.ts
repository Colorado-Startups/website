// /connect/ over the built site (run `npm run build` first; test:content does):
// names all 14 allowed MCP clients in Open-Source-first order (Paul, 2026-12-23),
// hosts the 3D Resourzeus quest giver, dynamic Keeper Armory, neutral "Any other
// app that speaks MCP" block, 5 Ask-your-AI rows, and the optional connect_mcp
// quest claim card. Pins tool and prompt counts to worker/mcp/server.ts.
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
  it("shows the Open State banner at the top, compact facts, MCP URL, and Crusoe host", () => {
    const hero = page.querySelector<HTMLElement>(".connect-hero__copy")!;
    const heroText = hero.textContent?.replace(/\s+/g, " ").trim() ?? "";
    const banner = hero.querySelector<HTMLElement>("[data-open-state-banner]");
    expect(banner).not.toBeNull();
    expect(banner?.textContent?.replace(/\s+/g, " ").trim()).toContain("Colorado is the Open State.");
    expect(banner?.textContent).toContain("Open Weight Models");
    expect(banner?.textContent).toContain("Open Source Training Data");
    expect(heroText).toContain("Even though this connector can be connected with all AIs");

    // Setup section sits directly above the optional Keeper Armory section.
    const setupEl = page.getElementById("setup")!;
    const armoryEl = page.getElementById("keeper-armory")!;
    expect(setupEl.compareDocumentPosition(armoryEl) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    const crusoe = page.querySelector<HTMLElement>('[data-open-weight-host="crusoe"]');
    expect(crusoe).not.toBeNull();
    expect(crusoe?.textContent).toContain("Crusoe Managed Inference");
    expect(crusoe?.textContent).toContain("Denver, CO");
    expect(crusoe?.querySelector(".connect-hero__platform-icon")?.getAttribute("style")).toContain(
      '--platform-icon: url("/art/clients/crusoe.svg")',
    );
    expect(existsSync(path.join(SITE_DIR, "public", "art", "clients", "crusoe.svg"))).toBe(true);
  });

  it("names all twenty clients, open-source first, in two groups", () => {
    expect(cards.map((c) => c.dataset.client)).toEqual([
      "hermes",
      "goose",
      "openclaw",
      "openhands",
      "opencode",
      "jan",
      "anythingllm",
      "ollama",
      "zed",
      "lmstudio",
      "boodlebox",
      "claude",
      "antigravity",
      "openai",
      "m365-copilot",
      "grok",
      "devin",
      "github-copilot",
      "cursor",
      "windsurf",
    ]);
    expect([...page.querySelectorAll<HTMLElement>("[data-group]")].map((g) => g.dataset.group)).toEqual([
      "open",
      "desktop",
    ]);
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

  it("lists all 10 served MCP targets in the Keeper Armory and direct endpoints", () => {
    const pickerIds = [...page.querySelectorAll<HTMLElement>("[data-keeper]")].map((el) => el.dataset.keeper);
    expect(pickerIds).toEqual([
      "coloradostartups",
      "leaderbeard",
      "resourcus",
      "eventus",
      "perkus",
      "calendriel",
      "ascendus",
      "venturus",
      "sponsorus",
      "mentorus",
    ]);
    expect([...pickerIds].sort()).toEqual([...SERVER_CARD_TARGETS].sort());
    expect(pickerIds).toHaveLength(10);

    const directHrefs = [...page.querySelectorAll<HTMLAnchorElement>(".direct-endpoints a")].map((a) =>
      a.getAttribute("href"),
    );
    const expectedHrefs = SERVER_CARD_TARGETS.map((id) => (id === "coloradostartups" ? "/mcp" : `/mcp/${id}`));
    expect(directHrefs).toEqual(expectedHrefs);
    expect(directHrefs).toContain("/mcp/calendriel");
    expect(directHrefs).toContain("/mcp/leaderbeard");
  });

  it("gives each of the 11 one-command clients its CLI command, with zero raw config blocks", () => {
    expect(page.getElementById("cmd-hermes")?.textContent).toBe(`hermes mcp add coloradostartups --url ${MCP_URL}`);
    expect(page.getElementById("cmd-openclaw")?.textContent).toBe(
      `openclaw mcp add coloradostartups --transport streamable-http --url ${MCP_URL}`,
    );
    expect(page.getElementById("cmd-openhands")?.textContent).toBe(
      `openhands mcp add coloradostartups --transport http ${MCP_URL}`,
    );
    expect(page.getElementById("cmd-opencode")?.textContent).toBe(`opencode mcp add coloradostartups --url ${MCP_URL}`);
    expect(page.getElementById("cmd-ollama")?.textContent).toBe(
      `ollmcp mcp add --transport http coloradostartups ${MCP_URL}`,
    );
    expect(page.getElementById("cmd-claude")?.textContent).toBe(
      `claude mcp add --transport http coloradostartups ${MCP_URL}`,
    );
    expect(page.getElementById("cmd-antigravity")?.textContent).toBe(`agy mcp add --type http coloradostartups ${MCP_URL}`);
    expect(page.getElementById("cmd-openai")?.textContent).toBe(`codex mcp add coloradostartups --url ${MCP_URL}`);
    expect(page.getElementById("cmd-grok")?.textContent).toBe(`grok mcp add --transport http coloradostartups ${MCP_URL}`);
    expect(page.getElementById("cmd-devin")?.textContent).toBe(`devin mcp add -s user coloradostartups ${MCP_URL}`);
    expect(page.getElementById("cmd-github-copilot")?.textContent).toBe(
      `copilot mcp add --transport http coloradostartups ${MCP_URL}`,
    );

    const oneCommandIds = [
      "hermes",
      "openclaw",
      "openhands",
      "opencode",
      "ollama",
      "claude",
      "antigravity",
      "openai",
      "grok",
      "devin",
      "github-copilot",
    ];
    for (const id of oneCommandIds) {
      expect(card(id).dataset.effort).toBe("one-command");
      expect(card(id).querySelector('button[data-copy^="cmd-"]')?.textContent?.trim()).toBe("Copy command");
    }

    expect(page.querySelectorAll('[id^="cfg-"]')).toHaveLength(0);
    expect(page.body.textContent).not.toContain("Copy config");
    expect(page.body.textContent).not.toContain("Or edit the config file");
    expect(card("antigravity").textContent).toContain("~/.gemini/config/mcp_config.json");
    expect(card("opencode").textContent).toContain("open-weight models");
    expect(card("github-copilot").textContent).toContain(".vscode/mcp.json");
  });

  it("gives claude.ai note with no sign in, the skill and the Claude Code plugin", () => {
    expect(card("claude").textContent).toContain("No sign in");
    expect(card("claude").querySelector('a[href="/downloads/colorado-startups-skill.zip"]')).not.toBeNull();
    expect(page.getElementById("plugin-claude")?.textContent).toBe(
      "claude plugin marketplace add Colorado-Startups/website\n" +
        "claude plugin install colorado-startups@colorado-startups",
    );
  });

  it("gives all 9 prompt-based clients a copyable AI setup prompt with zero manual steps", () => {
    for (const id of [
      "goose",
      "jan",
      "anythingllm",
      "zed",
      "lmstudio",
      "boodlebox",
      "m365-copilot",
      "cursor",
      "windsurf",
    ]) {
      expect(card(id).dataset.effort).toBe("one-prompt");
      expect(card(id).querySelectorAll("ol li")).toHaveLength(0);
      const promptCode = page.getElementById(`prompt-${id}`);
      expect(promptCode?.textContent, id).toContain(MCP_URL);
      expect(promptCode?.hasAttribute("data-prompt-template"), id).toBe(true);
      expect(card(id).querySelector(`button[data-copy="prompt-${id}"]`)?.textContent?.trim(), id).toBe("Copy prompt");
    }
    expect(card("zed").textContent).toContain("Boulder, Colorado");
    expect(card("zed").textContent).toContain("context_servers");
    expect(card("boodlebox").textContent).toContain("Colorado Springs, Colorado");
    expect(card("boodlebox").textContent).toContain("Connectors");
    expect(card("goose").textContent).toContain("Streamable HTTP");
  });

  it("renders 30 separate, delineated Desktop & CLI connector pills with surface filters and zero missing logos", () => {
    const pills = [...page.querySelectorAll<HTMLButtonElement>("[data-connector-pill]")];
    expect(pills).toHaveLength(30);
    expect(pills.filter((p) => p.dataset.surfaceKind === "desktop")).toHaveLength(18);
    expect(pills.filter((p) => p.dataset.surfaceKind === "cli")).toHaveLength(12);

    const pillIds = pills.map((b) => b.dataset.connectorPill);
    for (const expected of [
      "hermes-desktop",
      "hermes-cli",
      "goose-desktop",
      "goose-cli",
      "openclaw-desktop",
      "openclaw-cli",
      "openhands-desktop",
      "openhands-cli",
      "opencode-desktop",
      "opencode-cli",
      "claude-desktop",
      "claude-code",
      "antigravity",
      "gemini-cli",
      "chatgpt",
      "codex",
      "vscode",
      "github-copilot",
      "devin-desktop",
      "devin-cli",
    ]) {
      expect(pillIds, expected).toContain(expected);
    }

    for (const pill of pills) {
      const logo = pill.querySelector<HTMLElement>(".connector-pill__logo");
      const style = logo?.getAttribute("style") ?? "";
      expect(style, pill.dataset.connectorPill).toContain('--client-logo: url("/art/clients/');
    }

    // Surface filter buttons exist.
    expect(page.querySelector('[data-surface-filter="all"]')).not.toBeNull();
    expect(page.querySelector('[data-surface-filter="desktop"]')).not.toBeNull();
    expect(page.querySelector('[data-surface-filter="cli"]')).not.toBeNull();

    // Default active panel is Hermes; inactive panels start hidden until selected or "Show all 20".
    expect(card("hermes").hasAttribute("hidden")).toBe(false);
    expect(card("claude").hasAttribute("hidden")).toBe(true);
    expect(page.querySelector("[data-connector-other]")).not.toBeNull();
    expect(page.querySelector("[data-show-all-clients]")?.getAttribute("aria-expanded")).toBe("false");

    // Dual-mode apps provide both Desktop App and CLI buttons.
    for (const id of ["hermes", "goose", "openclaw", "openhands", "opencode", "claude", "antigravity", "openai", "devin", "github-copilot"]) {
      expect(card(id).querySelectorAll("[data-variant-btn]").length, id).toBe(2);
    }
  });

  it("has one neutral block for any other MCP app, with the URL, AI setup prompt, and copy buttons", () => {
    const any = page.querySelector<HTMLElement>("[data-any-mcp]")!;
    expect(any.querySelector("h2")?.textContent).toBe("Any other app that speaks MCP");
    expect(any.querySelector("code")?.textContent).toBe(MCP_URL);
    expect(any.querySelector("#prompt-any")?.textContent).toContain(MCP_URL);
    expect(any.querySelector("#prompt-any")?.hasAttribute("data-prompt-template")).toBe(true);
    expect(any.querySelector('button[data-copy="mcp-url-any"]')).not.toBeNull();
    expect(any.querySelector('button[data-copy="prompt-any"]')?.textContent?.trim()).toBe("Copy prompt");
    expect(any.textContent).toContain("no key and no sign in");
    expect(any.textContent).toContain("remote MCP");
    // It names no product: no links out, and only the generic words.
    expect(any.querySelectorAll("a")).toHaveLength(0);
  });

  it("lists 5 asks, each a shared row with Copy prompt only", () => {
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
  });

  it("is linked from /ask/#connect and the home page", () => {
    const ask = new DOMParser().parseFromString(readDist("ask/index.html"), "text/html");
    expect(ask.querySelector('#connect a[href="/connect/"]')).not.toBeNull();
    const home = new DOMParser().parseFromString(readDist("index.html"), "text/html");
    expect(home.querySelector('a[href="/connect/"]')).not.toBeNull();
  });
});
