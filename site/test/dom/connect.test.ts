// /connect/ over the built site (run `npm run build` first):
// quest-first hero with Knowstor, curated Q4 2026 Top 7 Light Side apps
// (OpenCode #1 .. Hermes #7) and Top 7 Dark Side apps (ChatGPT #1 .. Grok #7),
// prompt-first Desktop setup and secondary CLI tabs, Q4 2026 AI rankings link,
// unified "Any other app that speaks MCP" block, Keeper Armory, and 5 Ask rows.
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
  it("leads with the concise Connect your AI hero, Quest card, and Knowstor NPC before #setup", () => {
    const hero = page.querySelector<HTMLElement>(".connect-hero")!;
    const heroCopy = hero.querySelector<HTMLElement>(".connect-hero__copy")!;
    expect(heroCopy.querySelector("h1")?.textContent?.trim()).toBe("Connect your AI");
    expect(heroCopy.querySelector("[data-connect-quest] h2")?.textContent?.trim()).toBe("Connect your AI Quest");
    expect(hero.querySelector(".connect-hero__stage [data-character-npc='knowstor']")).not.toBeNull();
    expect(hero.querySelector("[data-mcp-url]")).toBeNull();
    expect(hero.querySelector("[data-facts]")).toBeNull();
    expect(hero.querySelector("[data-mcp-modes-callout]")).toBeNull();
    expect(hero.querySelector("[data-open-state-banner]")).toBeNull();

    const setupEl = page.getElementById("setup")!;
    const anyEl = page.querySelector<HTMLElement>("[data-any-mcp]")!;
    const armoryEl = page.getElementById("keeper-armory")!;
    expect(hero.compareDocumentPosition(setupEl) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(setupEl.compareDocumentPosition(anyEl) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(anyEl.compareDocumentPosition(armoryEl) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    const banner = setupEl.querySelector<HTMLElement>("[data-open-state-banner]");
    expect(banner?.textContent).toContain("Colorado is the Open State.");
    expect(banner?.textContent).toContain("Colorado Startups open-sources everything we build.");
    expect(banner?.textContent).toContain("Light Side");
    expect(banner?.textContent).toContain("Dark Side");
    expect(banner?.textContent).toContain("Open Weight Models");
    expect(banner?.textContent).toContain("Open Training Data");
    expect(banner?.textContent).toContain("Closed Weight Models");
    expect(banner?.textContent).toContain("Closed Training Data");
    expect(banner?.textContent).not.toContain("steady nudge");
    expect(banner?.getAttribute("data-active-side")).toBe("light");

    const duelArena = banner?.querySelector<HTMLElement>("[data-duel-arena]");
    expect(duelArena).not.toBeNull();
    expect(duelArena?.dataset.lightModel).toBe("/art/characters/ray-sunwalker.glb");
    expect(duelArena?.dataset.darkModel).toBe("/art/characters/emperor-pimpletine.glb");
    expect(existsSync(path.join(SITE_DIR, "public/art/characters/ray-sunwalker.glb"))).toBe(true);
    expect(existsSync(path.join(SITE_DIR, "public/art/characters/emperor-pimpletine.glb"))).toBe(true);
    expect(duelArena?.querySelector("[data-duel-pause]")?.textContent?.trim()).toBe("Pause motion");

    expect(
      (setupEl.querySelector(".explorer-group--closed .explorer-group__sub")?.textContent ?? "")
        .replace(/\s+/g, " ")
        .trim(),
    ).toBe("Using closed models? Well that's your choice, but one day we hope you join the Light Side.");

    expect(setupEl.querySelector("#group-open")?.textContent).toContain("Light Side · Open Models & Open Data");
    expect(setupEl.querySelector("#group-desktop")?.textContent).toContain("Dark Side · Closed Models & Closed Data");
    expect(setupEl.querySelector('[data-surface-filter="open"]')?.textContent?.trim()).toBe("Light Side (7)");

    expect(page.querySelector('[data-open-weight-host="crusoe"]')).toBeNull();
    expect(page.querySelector("[data-connector-other]")).toBeNull();
  });

  it("lists the Q4 2026 Top 7 Light Side and Top 7 Dark Side apps in exact usage order", () => {
    expect(cards.map((c) => c.dataset.client)).toEqual([
      "opencode",
      "zed",
      "deepseek-harness",
      "cline",
      "open-webui",
      "goose",
      "hermes",
      "openai",
      "gemini",
      "claude",
      "codex",
      "github-copilot",
      "m365-copilot",
      "grok-chat",
    ]);
    expect([...page.querySelectorAll<HTMLElement>("[data-group]")].map((g) => g.dataset.group)).toEqual([
      "open",
      "desktop",
    ]);

    const zedTile = page.querySelector('[data-connector-tile="zed"]')!;
    expect(zedTile.querySelector(".app-tile__co")?.textContent?.trim()).toBe("Boulder");
    expect(page.querySelector('[data-connector-tile="boodlebox"]')).toBeNull();
    const chatgptTile = page.querySelector('[data-connector-tile="openai"]')!;
    expect(chatgptTile.querySelector(".app-tile__name")?.textContent?.trim()).toBe("ChatGPT");
    expect(chatgptTile.querySelector(".app-tile__surfaces")?.textContent?.trim()).toBe("Desktop · Web");
    const codexTile = page.querySelector('[data-connector-tile="codex"]')!;
    expect(codexTile.querySelector(".app-tile__name")?.textContent?.trim()).toBe("Codex");
    expect(page.querySelector('a[href="/connect/ai-rankings/"]')).not.toBeNull();
  });

  it("renders 14 clean explorer tiles with local logos, zero IDE labels, zero & names, and prompt-first tabs", () => {
    const tiles = [...page.querySelectorAll<HTMLButtonElement>("[data-connector-tile]")];
    expect(tiles).toHaveLength(14);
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
      expect(tile.querySelector(".app-tile__surfaces")?.textContent ?? "").not.toMatch(/\bIDE\b/i);
      expect(tile.querySelector(".app-tile__name")?.textContent ?? "").not.toContain("&");
    }
    for (const btn of page.querySelectorAll(".explorer-filter-btn, .workbench-tab")) {
      expect(btn.textContent ?? "").not.toMatch(/\bIDE\b/i);
    }

    // Every featured card defaults to Desktop with a Copy prompt action.
    for (const c of cards) {
      expect(c.dataset.defaultMode, c.dataset.client).toBe("desktop");
      const defaultPanel = c.querySelector<HTMLElement>('[data-variant-panel="desktop"]')!;
      expect(defaultPanel.querySelector("button[data-copy]")?.textContent?.trim(), c.dataset.client).toBe(
        "Copy prompt",
      );
      const tabs = [...c.querySelectorAll<HTMLButtonElement>("[data-variant-btn]")];
      if (tabs.length > 1) {
        expect(tabs[0]?.dataset.surfaceKind, c.dataset.client).toBe("desktop");
        expect(tabs[0]?.getAttribute("aria-pressed"), c.dataset.client).toBe("true");
        expect(tabs[tabs.length - 1]?.dataset.surfaceKind, c.dataset.client).toBe("cli");
      }
    }

    // Default active card is OpenCode; others start hidden until chosen or Show all.
    expect(card("opencode").hasAttribute("hidden")).toBe(false);
    expect(card("claude").hasAttribute("hidden")).toBe(true);
    expect(page.querySelector("[data-show-all-clients]")?.getAttribute("aria-expanded")).toBe("false");

    expect(page.querySelector("[data-connect-guest-gate]")?.hasAttribute("hidden")).toBe(false);
    expect(page.querySelector("[data-connect-auth-unlocked]")?.hasAttribute("hidden")).toBe(true);
    // No-JS fallback keeps guest gate visible and hides JS tabs.
    const noscriptCss = page.querySelector(".workbench-pane noscript")?.innerHTML ?? "";
    expect(noscriptCss).toContain(".workbench-tabs");
    expect(noscriptCss).not.toContain("[data-connect-auth-unlocked]");
  });

  it("pins its tool and prompt counts to the server", () => {
    expect(fact("Tools")).toBe(String(count(/server\.registerTool\(/g)));
    expect(fact("Prompts")).toBe(String(count(/server\.registerPrompt\(/g)));
    expect(fact("Account")).toBe("Free sign-in (OAuth 2.1)");
  });

  it("mounts the 3D Knowstor quest giver with AI disclosure and optional quest card", () => {
    const npc = page.querySelector('[data-character-npc="knowstor"]');
    expect(npc).not.toBeNull();
    expect(npc?.querySelector('[data-npc-model="/art/quests/knowstor.glb"]')).not.toBeNull();
    expect(page.querySelector(".connect-hero__disclosure")).toBeNull();
    expect(page.querySelector(".connect-hero [data-disclosure]")).toBeNull();
    expect(npc?.querySelector(".npc-parchment__giver")?.textContent?.trim()).toBe("Knowstor · Hero Agent");
    expect(page.querySelector("[data-connect-quest]")).not.toBeNull();
    expect(page.querySelector("[data-quest-claim]")).toBeNull();
    expect(page.querySelector("[data-keeper-avatar]")).not.toBeNull();
  });

  it("links guests to /login/?next=%2Fconnect%2F and members to /account/#ai-apps with a single CTA per state", () => {
    const quest = page.querySelector<HTMLElement>("[data-connect-quest]")!;
    expect(quest.textContent).not.toMatch(/coming soon/i);
    const guestLinks = quest.querySelectorAll('[data-quest-guest] a');
    expect(guestLinks).toHaveLength(1);
    expect(guestLinks[0]?.getAttribute("href")).toBe("/login/?next=%2Fconnect%2F");
    const memberLinks = quest.querySelectorAll('[data-quest-member] a');
    expect(memberLinks).toHaveLength(1);
    expect(memberLinks[0]?.getAttribute("href")).toBe("/account/#ai-apps");
    expect(quest.querySelector('a[href="/account/#ai-apps"]')).not.toBeNull();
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
      "knowstor",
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
    expect(directHrefs).toContain("/mcp/knowstor");
    expect(directHrefs).toContain("/mcp/perkules");
  });

  it("includes Claude Desktop skill ZIP and Claude Code plugin without keyless claims", () => {
    expect(card("claude").textContent).not.toContain("No sign in");
    expect(card("claude").textContent).toContain("OAuth 2.1");
    expect(card("claude").querySelector('a[href="/downloads/colorado-startups-skill.zip"]')).not.toBeNull();
    expect(page.getElementById("plugin-claude")?.textContent).toBe(
      "claude plugin marketplace add Colorado-Startups/website\n" +
        "claude plugin install colorado-startups@colorado-startups",
    );
  });

  it("has one unified neutral block for any other MCP app, with URL, facts, prompt, modes callout, and deep-link slot", () => {
    const any = page.querySelector<HTMLElement>("[data-any-mcp]")!;
    expect(any.querySelector("[data-deeplink-card]")?.hasAttribute("hidden")).toBe(true);
    expect(any.querySelector("h2")?.textContent).toBe("Any other app that speaks MCP");
    expect(any.querySelector("[data-mcp-url]")?.textContent).toBe(MCP_URL);
    expect(any.querySelector("[data-facts]")).not.toBeNull();
    expect(any.querySelector("#prompt-any")?.textContent).toContain(MCP_URL);
    expect(any.querySelector("#prompt-any")?.hasAttribute("data-prompt-template")).toBe(true);
    expect(any.querySelector('button[data-copy="mcp-url"]')).not.toBeNull();
    expect(any.querySelector('button[data-copy="prompt-any"]')?.textContent?.trim()).toBe("Copy prompt");
    expect(any.textContent).toContain("free Colorado Startups account");
    expect(any.textContent).toContain("remote MCP");
    const modes = any.querySelector<HTMLElement>("[data-mcp-modes-callout]");
    expect(modes).not.toBeNull();
    expect(modes?.textContent).toContain("OAuth 2.1 sign-in");
    expect(modes?.querySelector('a[href="/account/#ai-apps"]')).not.toBeNull();
    expect(any.querySelectorAll("a[href='/account/#ai-apps']")).toHaveLength(1);
    const jsonLd = JSON.parse(page.querySelector('script[type="application/ld+json"]')?.textContent ?? "{}");
    const faq = jsonLd["@graph"].find((n: { "@type": string }) => n["@type"] === "FAQPage");
    expect(faq).toBeDefined();
    expect(faq.mainEntity.length).toBeGreaterThanOrEqual(4);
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

  it("syncs header ConnectMcpDialog pills with the locked Top 7 lists and includes a hidden /account/#ai-apps link", () => {
    const home = new DOMParser().parseFromString(readDist("index.html"), "text/html");
    const template = home.querySelector<HTMLTemplateElement>("template[data-connect-mcp-template]");
    expect(template).not.toBeNull();
    const dialog = template!.content.querySelector<HTMLDialogElement>("dialog.connect-mcp-dialog")!;
    expect(dialog).not.toBeNull();

    const openPills = [...dialog.querySelectorAll<HTMLButtonElement>('[data-mcp-pill-group="open"] [data-mcp-client]')];
    const closedPills = [
      ...dialog.querySelectorAll<HTMLButtonElement>('[data-mcp-pill-group="desktop"] [data-mcp-client]'),
    ];
    expect(openPills.map((p) => p.dataset.mcpClient)).toEqual([
      "opencode",
      "zed",
      "deepseek-harness",
      "cline",
      "open-webui",
      "goose",
      "hermes",
    ]);
    expect(closedPills.map((p) => p.dataset.mcpClient)).toEqual([
      "openai",
      "gemini",
      "claude",
      "codex",
      "github-copilot",
      "m365-copilot",
      "grok-chat",
    ]);
    expect(openPills.map((p) => p.dataset.mcpClient).concat(closedPills.map((p) => p.dataset.mcpClient))).toEqual(
      cards.map((c) => c.dataset.client),
    );

    const panels = [...dialog.querySelectorAll<HTMLElement>("[data-mcp-panel]")];
    expect(panels).toHaveLength(14);
    for (const panel of panels) {
      expect(panel.querySelector("[data-mcp-copy]")?.textContent?.trim()).toBe("Copy prompt");
    }
    expect(dialog.querySelector<HTMLElement>('[data-mcp-panel="opencode"]')?.hidden).toBe(false);
    expect(dialog.querySelectorAll("[data-mcp-panel]:not([hidden])")).toHaveLength(1);

    const manageLink = dialog.querySelector<HTMLAnchorElement>("[data-mcp-account-link]");
    expect(manageLink).not.toBeNull();
    expect(manageLink?.getAttribute("href")).toBe("/account/#ai-apps");
    expect(manageLink?.hasAttribute("hidden")).toBe(true);
    expect(dialog.querySelector<HTMLElement>("[data-mcp-auth-gate]")?.hasAttribute("hidden")).toBe(false);
    expect(dialog.querySelector<HTMLElement>("[data-mcp-auth-content]")?.hasAttribute("hidden")).toBe(true);

    expect(dialog.querySelectorAll('[data-mcp-side="light"]')).toHaveLength(7);
    expect(dialog.querySelectorAll('[data-mcp-side="dark"]')).toHaveLength(7);
    expect(dialog.querySelector(".connect-mcp-dialog__open-state")?.textContent).not.toContain("steady nudge");
    expect(dialog.querySelector("[data-alignment-meter]")?.getAttribute("data-active-side")).toBe("light");
    expect(dialog.querySelector('[data-mcp-panel="opencode"] [data-mcp-switch-light]')).toBeNull();
    expect(dialog.querySelector('[data-mcp-panel="claude"] [data-mcp-switch-light="opencode"]')).not.toBeNull();
    expect(dialog.querySelector('a[href="/connect/ai-rankings/"]')).not.toBeNull();
    expect(dialog.querySelector("[data-dark-side-note]")?.textContent).toContain(
      "Using closed models? Well that's your choice, we're here to give you a steady nudge back toward the Light Side.",
    );
    expect(dialog.textContent).toContain("Light Side");
    expect(dialog.textContent).toContain("Dark Side");
  });

  it("renders /connect/ai-rankings/ with all 37 ranked apps, velocity charts, and watchlist", () => {
    const rankings = new DOMParser().parseFromString(readDist("connect/ai-rankings/index.html"), "text/html");
    expect(rankings.querySelector("h1")?.textContent?.trim()).toBe("Q4 2026 AI App Usage & Rankings");
    expect(rankings.querySelectorAll('[data-ranking-list="light"] [data-ranking-row]')).toHaveLength(21);
    expect(rankings.querySelectorAll('[data-ranking-list="dark"] [data-ranking-row]')).toHaveLength(16);
    expect(rankings.querySelectorAll("[data-velocity-risers] [data-velocity-card]")).toHaveLength(6);
    expect(rankings.querySelectorAll("[data-velocity-cooling] [data-velocity-card]")).toHaveLength(3);
    expect(rankings.querySelectorAll("[data-watchlist-table] tbody tr")).toHaveLength(8);
    expect(rankings.body.textContent).not.toContain("—");
    for (const strong of rankings.querySelectorAll("[data-ranking-row] .rank-row__badges > strong")) {
      expect(strong.textContent ?? "").not.toContain("&");
    }
  });
});
