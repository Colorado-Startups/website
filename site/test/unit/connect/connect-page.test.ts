// @vitest-environment jsdom
// Unit tests for /connect/ dynamic Keeper Armory rewriting and optional
// Community Account connect_mcp quest flow (split auth model).
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  applyConnectorSelection,
  applyKeeperSelection,
  applySurfaceFilter,
  applyVariantSelection,
  buildKeeperPrompt,
  hasLoggedInCookie,
  initConnectorSwitcher,
  initConnectQuest,
  renderKeeperPrompt,
  replaceKeeperInCommand,
  replaceKeeperInPlugin,
} from "../../../src/components/connect/connect-page";
import { KEEPER_BY_ID, KEEPER_IDS } from "../../../src/components/connect/keepers-data";
import { SERVER_CARD_TARGETS } from "../../../worker/mcp/server-cards";

describe("keeper list parity", () => {
  it("matches all 10 served MCP targets from server-cards.ts", () => {
    expect(KEEPER_IDS).toEqual(SERVER_CARD_TARGETS);
    expect(KEEPER_IDS).toHaveLength(10);
  });
});

describe("connect-page command and config rewriting", () => {
  const perkus = KEEPER_BY_ID.perkus!;
  const root = KEEPER_BY_ID.coloradostartups!;

  it("rewrites CLI commands across all 11 one-command clients including GitHub Copilot", () => {
    expect(replaceKeeperInCommand("hermes mcp add coloradostartups --url https://coloradostartups.org/mcp", perkus)).toBe(
      "hermes mcp add perkus --url https://coloradostartups.org/mcp/perkus",
    );
    expect(
      replaceKeeperInCommand(
        "openclaw mcp add coloradostartups --transport streamable-http --url https://coloradostartups.org/mcp",
        perkus,
      ),
    ).toBe("openclaw mcp add perkus --transport streamable-http --url https://coloradostartups.org/mcp/perkus");
    expect(
      replaceKeeperInCommand("openhands mcp add coloradostartups --transport http https://coloradostartups.org/mcp", perkus),
    ).toBe("openhands mcp add perkus --transport http https://coloradostartups.org/mcp/perkus");
    expect(replaceKeeperInCommand("opencode mcp add coloradostartups --url https://coloradostartups.org/mcp", perkus)).toBe(
      "opencode mcp add perkus --url https://coloradostartups.org/mcp/perkus",
    );
    expect(
      replaceKeeperInCommand("ollmcp mcp add --transport http coloradostartups https://coloradostartups.org/mcp", perkus),
    ).toBe("ollmcp mcp add --transport http perkus https://coloradostartups.org/mcp/perkus");
    expect(replaceKeeperInCommand("devin mcp add -s user coloradostartups https://coloradostartups.org/mcp", perkus)).toBe(
      "devin mcp add -s user perkus https://coloradostartups.org/mcp/perkus",
    );
    expect(
      replaceKeeperInCommand("claude mcp add --transport http coloradostartups https://coloradostartups.org/mcp", perkus),
    ).toBe("claude mcp add --transport http perkus https://coloradostartups.org/mcp/perkus");
    expect(
      replaceKeeperInCommand("agy mcp add --type http coloradostartups https://coloradostartups.org/mcp", perkus),
    ).toBe("agy mcp add --type http perkus https://coloradostartups.org/mcp/perkus");
    expect(replaceKeeperInCommand("codex mcp add coloradostartups --url https://coloradostartups.org/mcp", perkus)).toBe(
      "codex mcp add perkus --url https://coloradostartups.org/mcp/perkus",
    );
    expect(
      replaceKeeperInCommand("grok mcp add --transport http coloradostartups https://coloradostartups.org/mcp", perkus),
    ).toBe("grok mcp add --transport http perkus https://coloradostartups.org/mcp/perkus");
    expect(
      replaceKeeperInCommand("copilot mcp add --transport http coloradostartups https://coloradostartups.org/mcp", perkus),
    ).toBe("copilot mcp add --transport http perkus https://coloradostartups.org/mcp/perkus");
    // Switching back to root works too.
    expect(
      replaceKeeperInCommand("openhands mcp add perkus --transport http https://coloradostartups.org/mcp/perkus", root),
    ).toBe("openhands mcp add coloradostartups --transport http https://coloradostartups.org/mcp");
  });

  it("renders AI setup prompt templates with active keeper name, id, and URL", () => {
    const zedTemplate =
      'Add the {name} remote MCP server ({url}) under "context_servers" as "{id}": { "url": "{url}" }.';
    expect(renderKeeperPrompt(zedTemplate, perkus)).toBe(
      'Add the Perkus remote MCP server (https://coloradostartups.org/mcp/perkus) under "context_servers" as "perkus": { "url": "https://coloradostartups.org/mcp/perkus" }.',
    );
    expect(renderKeeperPrompt(zedTemplate, root)).toBe(
      'Add the Colorado Startups remote MCP server (https://coloradostartups.org/mcp) under "context_servers" as "coloradostartups": { "url": "https://coloradostartups.org/mcp" }.',
    );
  });

  it("rewrites Claude Code plugin commands", () => {
    const text = "claude plugin install colorado-startups@colorado-startups";
    expect(replaceKeeperInPlugin(text, "eventus")).toBe("claude plugin install eventus@colorado-startups");
    expect(replaceKeeperInPlugin("claude plugin install eventus@colorado-startups", "coloradostartups")).toBe(text);
  });

  it("builds tailored prompts naming the active keeper and endpoint", () => {
    const prompt = buildKeeperPrompt(perkus, perkus.asks[0]);
    expect(prompt).toContain("Use the Perkus MCP server at https://coloradostartups.org/mcp/perkus");
    expect(prompt).toContain(perkus.asks[0]);
  });
});

describe("applyKeeperSelection", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("swaps spotlight metadata, avatar CSS var, disclosure, snippets, skill visibility, and 5 tailored asks", () => {
    document.body.innerHTML = `
      <nav>
        <a data-keeper="coloradostartups" aria-current="true">CS</a>
        <a data-keeper="eventus">Eventus</a>
      </nav>
      <div data-keeper-panel>
        <span data-keeper-avatar style='--keeper-avatar-url: url("/art/avatars/resourzeus-256.webp")'></span>
        <p data-keeper-role>All Colorado Startups Tools</p>
        <h2>Colorado Startups MCP</h2>
        <p data-keeper-summary></p>
        <p data-keeper-disclosure></p>
        <a data-keeper-repo href="#">Repo</a>
        <a data-keeper-board href="#">Board</a>
      </div>
      <code id="mcp-url">https://coloradostartups.org/mcp</code>
      <code id="mcp-url-any">https://coloradostartups.org/mcp</code>
      <code id="cmd-openhands">openhands mcp add coloradostartups --transport http https://coloradostartups.org/mcp</code>
      <code id="prompt-zed" data-prompt-template="Add {name} ({id}) at {url}">Add Colorado Startups (coloradostartups) at https://coloradostartups.org/mcp</code>
      <code id="prompt-goose" data-prompt-template="Goose: {name} ({id}) {url}">Goose: Colorado Startups (coloradostartups) https://coloradostartups.org/mcp</code>
      <p data-skill-row>Skill</p>
      <ol data-asks>
        ${[1, 2, 3, 4, 5].map((n) => `<li data-ask-ai><h3>Q${n}</h3><textarea data-ask-prompt></textarea></li>`).join("")}
      </ol>
    `;

    applyKeeperSelection(document, "eventus");
    expect(document.querySelector('[data-keeper="eventus"]')?.getAttribute("aria-current")).toBe("true");
    expect(document.querySelector('[data-keeper="coloradostartups"]')?.hasAttribute("aria-current")).toBe(false);
    expect(document.getElementById("mcp-url")?.textContent).toBe("https://coloradostartups.org/mcp/eventus");
    expect(document.getElementById("cmd-openhands")?.textContent).toBe(
      "openhands mcp add eventus --transport http https://coloradostartups.org/mcp/eventus",
    );
    expect(document.getElementById("prompt-zed")?.textContent).toBe(
      "Add Eventus (eventus) at https://coloradostartups.org/mcp/eventus",
    );
    expect(document.getElementById("prompt-goose")?.textContent).toBe(
      "Goose: Eventus (eventus) https://coloradostartups.org/mcp/eventus",
    );
    expect(document.querySelector<HTMLElement>("[data-keeper-panel] h2")?.textContent).toBe("Eventus MCP");
    expect(document.querySelector<HTMLElement>("[data-keeper-role]")?.textContent).toBe("Events Keeper");
    expect(document.querySelector<HTMLElement>("[data-keeper-disclosure]")?.textContent).toBe(
      "Eventus is a Hero Agent run by Colorado Startups.",
    );
    expect(document.querySelector<HTMLElement>("[data-keeper-avatar]")?.style.getPropertyValue("--keeper-avatar-url")).toBe(
      'url("/art/avatars/calendriel-256.webp")',
    );
    expect(document.querySelector<HTMLElement>("[data-skill-row]")?.hidden).toBe(true);
    const firstAskTitle = document.querySelector("[data-asks] h3")?.textContent;
    const firstAskPrompt = document.querySelector<HTMLTextAreaElement>("[data-asks] textarea")?.value;
    expect(firstAskTitle).toBe(KEEPER_BY_ID.eventus!.asks[0]);
    expect(firstAskPrompt).toContain("https://coloradostartups.org/mcp/eventus");
    expect(firstAskPrompt).toContain(KEEPER_BY_ID.eventus!.asks[0]);
  });

  it("switches cleanly to leaderbeard with its endpoint, disclosure, avatar, and asks", () => {
    document.body.innerHTML = `
      <nav>
        <a data-keeper="coloradostartups" aria-current="true">CS</a>
        <a data-keeper="leaderbeard">Leaderbeard</a>
      </nav>
      <div data-keeper-panel>
        <span data-keeper-avatar style='--keeper-avatar-url: url("/art/avatars/resourzeus-256.webp")'></span>
        <p data-keeper-role>All Colorado Startups Tools</p>
        <h2>Colorado Startups MCP</h2>
        <p data-keeper-summary></p>
        <p data-keeper-disclosure></p>
        <a data-keeper-repo href="#">Repo</a>
        <a data-keeper-board href="#">Board</a>
      </div>
      <code id="mcp-url">https://coloradostartups.org/mcp</code>
      <code id="cmd-hermes">hermes mcp add coloradostartups --url https://coloradostartups.org/mcp</code>
      <code id="prompt-zed" data-prompt-template="Add {name} ({id}) at {url}">Add Colorado Startups (coloradostartups) at https://coloradostartups.org/mcp</code>
      <details data-plugin-row><code id="plugin-claude-code">claude plugin install colorado-startups@colorado-startups</code></details>
      <ol data-asks>
        ${[1, 2, 3, 4, 5].map((n) => `<li data-ask-ai><h3>Q${n}</h3><textarea data-ask-prompt></textarea></li>`).join("")}
      </ol>
    `;

    applyKeeperSelection(document, "calendriel");
    expect(document.querySelector<HTMLElement>("[data-plugin-row]")?.hidden).toBe(false);
    expect(document.getElementById("plugin-claude-code")?.textContent).toBe(
      "claude plugin install calendriel@colorado-startups",
    );

    applyKeeperSelection(document, "leaderbeard");
    expect(document.getElementById("mcp-url")?.textContent).toBe("https://coloradostartups.org/mcp/leaderbeard");
    expect(document.getElementById("cmd-hermes")?.textContent).toBe(
      "hermes mcp add leaderbeard --url https://coloradostartups.org/mcp/leaderbeard",
    );
    expect(document.getElementById("prompt-zed")?.textContent).toBe(
      "Add Leaderbeard (leaderbeard) at https://coloradostartups.org/mcp/leaderbeard",
    );
    expect(document.querySelector<HTMLElement>("[data-plugin-row]")?.hidden).toBe(true);
    expect(document.getElementById("plugin-claude-code")?.textContent).toBe(
      "claude plugin install calendriel@colorado-startups",
    );
    expect(document.querySelector<HTMLElement>("[data-keeper-panel] h2")?.textContent).toBe("Leaderbeard MCP");
    expect(document.querySelector<HTMLElement>("[data-keeper-disclosure]")?.textContent).toBe(
      "Leaderbeard is a Hero Agent run by Colorado Startups.",
    );
    expect(document.querySelector<HTMLElement>("[data-keeper-avatar]")?.style.getPropertyValue("--keeper-avatar-url")).toBe(
      'url("/art/avatars/leaderbeard-256.webp")',
    );
    expect(document.querySelector("[data-asks] h3")?.textContent).toBe(KEEPER_BY_ID.leaderbeard!.asks[0]);
    expect(document.querySelector<HTMLTextAreaElement>("[data-asks] textarea")?.value).toContain(
      "https://coloradostartups.org/mcp/leaderbeard",
    );

    applyKeeperSelection(document, "eventus");
    expect(document.querySelector<HTMLElement>("[data-plugin-row]")?.hidden).toBe(false);
    expect(document.getElementById("plugin-claude-code")?.textContent).toBe(
      "claude plugin install eventus@colorado-startups",
    );
  });

  it("falls back safely to coloradostartups for prototype keys and unknown hashes", () => {
    document.body.innerHTML = `
      <nav>
        <a data-keeper="coloradostartups">CS</a>
        <a data-keeper="eventus" aria-current="true">Eventus</a>
      </nav>
      <div data-keeper-panel>
        <span data-keeper-avatar></span>
        <p data-keeper-role></p>
        <h2></h2>
        <p data-keeper-summary></p>
        <p data-keeper-disclosure></p>
        <a data-keeper-repo href="#">Repo</a>
        <a data-keeper-board href="#">Board</a>
      </div>
      <code id="mcp-url">https://coloradostartups.org/mcp/eventus</code>
      <ol data-asks>
        ${[1, 2, 3, 4, 5].map((n) => `<li data-ask-ai><h3>Q${n}</h3><textarea data-ask-prompt></textarea></li>`).join("")}
      </ol>
    `;

    for (const badId of ["toString", "constructor", "valueOf", "nonexistent-keeper"]) {
      const picked = applyKeeperSelection(document, badId);
      expect(picked.id).toBe("coloradostartups");
      expect(document.getElementById("mcp-url")?.textContent).toBe("https://coloradostartups.org/mcp");
      expect(document.querySelector<HTMLElement>("[data-keeper-panel] h2")?.textContent).toBe("Colorado Startups MCP");
      expect(document.querySelector<HTMLElement>("[data-keeper-avatar]")?.style.getPropertyValue("--keeper-avatar-url")).toBe(
        'url("/art/avatars/resourzeus-256.webp")',
      );
      expect(document.querySelector("[data-asks] h3")?.textContent).toBe(KEEPER_BY_ID.coloradostartups!.asks[0]);
    }
  });
});

describe("initConnectQuest", () => {
  const makeQuestDom = () => {
    document.body.innerHTML = `
      <div data-connect-quest>
        <div data-quest-guest></div>
        <div data-quest-member hidden>
          <button type="button" data-quest-claim>Claim Connect your AI Quest</button>
        </div>
        <div data-quest-complete hidden></div>
        <p data-quest-status></p>
      </div>
    `;
    return document.querySelector<HTMLElement>("[data-connect-quest]")!;
  };

  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("detects cs_logged_in=1 accurately", () => {
    expect(hasLoggedInCookie("")).toBe(false);
    expect(hasLoggedInCookie("foo=bar; cs_logged_in=0")).toBe(false);
    expect(hasLoggedInCookie("foo=bar; cs_logged_in=1; baz=qux")).toBe(true);
  });

  it("makes zero API calls for guests", async () => {
    const root = makeQuestDom();
    const fetchMock = vi.fn();
    await initConnectQuest(root, { cookie: () => "", fetchImpl: fetchMock as unknown as typeof fetch });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(root.querySelector<HTMLElement>("[data-quest-guest]")?.hidden).toBe(false);
    expect(root.querySelector<HTMLElement>("[data-quest-member]")?.hidden).toBe(true);
  });

  it("lets signed-in members claim connect_mcp and shows completed state", async () => {
    const root = makeQuestDom();
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ quests: [{ quest_id: "connect_mcp", completed: false }] }), { status: 200 }),
      )
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: true, quest_id: "connect_mcp" }), { status: 200 }));

    await initConnectQuest(root, { cookie: () => "cs_logged_in=1", fetchImpl: fetchMock as unknown as typeof fetch });
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/quests/list",
      expect.objectContaining({ method: "GET", credentials: "same-origin" }),
    );
    expect(root.querySelector<HTMLElement>("[data-quest-member]")?.hidden).toBe(false);

    root.querySelector<HTMLButtonElement>("[data-quest-claim]")!.click();
    await vi.waitFor(() => {
      expect(root.querySelector<HTMLElement>("[data-quest-complete]")?.hidden).toBe(false);
    });
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/quests/complete",
      expect.objectContaining({
        method: "POST",
        credentials: "same-origin",
        body: JSON.stringify({ quest_id: "connect_mcp" }),
      }),
    );
  });

  it("handles 429 rate-limit and server errors on claim without losing the button", async () => {
    const root = makeQuestDom();
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ quests: [{ quest_id: "connect_mcp", completed: false }] }), { status: 200 }),
      )
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: "rate_limited" }), { status: 429 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: "server_error" }), { status: 500 }));

    await initConnectQuest(root, { cookie: () => "cs_logged_in=1", fetchImpl: fetchMock as unknown as typeof fetch });
    const btn = root.querySelector<HTMLButtonElement>("[data-quest-claim]")!;
    const status = root.querySelector<HTMLElement>("[data-quest-status]")!;

    btn.click();
    await vi.waitFor(() => {
      expect(status.textContent).toBe("Too many attempts. Try again in a minute.");
    });
    expect(btn.disabled).toBe(false);
    expect(root.querySelector<HTMLElement>("[data-quest-member]")?.hidden).toBe(false);

    btn.click();
    await vi.waitFor(() => {
      expect(status.textContent).toBe("Could not record quest right now. Try again shortly.");
    });
    expect(btn.disabled).toBe(false);
  });

  it("falls back to guest view on non-401 list failure", async () => {
    const root = makeQuestDom();
    const fetchMock = vi.fn().mockResolvedValueOnce(new Response("boom", { status: 503 }));
    await initConnectQuest(root, { cookie: () => "cs_logged_in=1", fetchImpl: fetchMock as unknown as typeof fetch });
    expect(root.querySelector<HTMLElement>("[data-quest-guest]")?.hidden).toBe(false);
    expect(root.querySelector<HTMLElement>("[data-quest-member]")?.hidden).toBe(true);
  });

  it("shows completed state immediately when quest is already complete", async () => {
    const root = makeQuestDom();
    const fetchMock = vi.fn().mockResolvedValueOnce(
      new Response(JSON.stringify({ quests: [{ quest_id: "connect_mcp", completed: true }] }), { status: 200 }),
    );
    await initConnectQuest(root, { cookie: () => "cs_logged_in=1", fetchImpl: fetchMock as unknown as typeof fetch });
    expect(root.querySelector<HTMLElement>("[data-quest-complete]")?.hidden).toBe(false);
  });

  it("falls back to guest view on 401", async () => {
    const root = makeQuestDom();
    const fetchMock = vi.fn().mockResolvedValueOnce(new Response(JSON.stringify({ error: "unauthorized" }), { status: 401 }));
    await initConnectQuest(root, { cookie: () => "cs_logged_in=1", fetchImpl: fetchMock as unknown as typeof fetch });
    expect(root.querySelector<HTMLElement>("[data-quest-guest]")?.hidden).toBe(false);
    expect(root.querySelector<HTMLElement>("[data-quest-member]")?.hidden).toBe(true);
  });
});

describe("connector pill switcher and Desktop/CLI variants", () => {
  afterEach(() => {
    document.body.innerHTML = "";
    window.history.replaceState(null, "", "/");
  });

  const makeSwitcherDom = () => {
    document.body.innerHTML = `
      <div class="connector-hub">
        <button type="button" data-connector-pill="hermes" data-connector-client="hermes" aria-pressed="true">Hermes</button>
        <button type="button" data-connector-pill="claude-desktop" data-connector-client="claude" data-connector-mode="desktop" aria-pressed="false">Claude</button>
        <button type="button" data-connector-pill="claude-code" data-connector-client="claude" data-connector-mode="cli" aria-pressed="false">Claude Code</button>
        <button type="button" data-connector-pill="gemini-cli" data-connector-client="antigravity" data-connector-mode="cli" aria-pressed="false">Gemini CLI</button>
        <button type="button" data-show-all-clients aria-expanded="false">Show all 20 setup cards</button>
        <ul data-connector-stage data-show-all="false">
          <li data-client="hermes">
            <div data-variant-panel="cli"><code id="cmd-hermes">hermes mcp add coloradostartups --url https://coloradostartups.org/mcp</code></div>
          </li>
          <li data-client="claude" hidden>
            <button type="button" data-variant-btn="cli" aria-pressed="true">Claude Code CLI</button>
            <button type="button" data-variant-btn="desktop" aria-pressed="false">Claude Desktop / Web</button>
            <div data-variant-panel="cli"><code id="cmd-claude">claude mcp add --transport http coloradostartups https://coloradostartups.org/mcp</code></div>
            <div data-variant-panel="desktop" hidden><code id="alt-claude-desktop" data-variant-template="{url}">https://coloradostartups.org/mcp</code></div>
          </li>
          <li data-client="antigravity" hidden>
            <button type="button" data-variant-btn="desktop" aria-pressed="true">Antigravity (agy)</button>
            <button type="button" data-variant-btn="cli" aria-pressed="false">Gemini CLI</button>
            <div data-variant-panel="desktop"><code id="cmd-antigravity">agy mcp add --type http coloradostartups https://coloradostartups.org/mcp</code></div>
            <div data-variant-panel="cli" hidden><code id="alt-antigravity-cli" data-variant-template="gemini mcp add -t http {id} {url}">gemini mcp add -t http coloradostartups https://coloradostartups.org/mcp</code></div>
          </li>
        </ul>
      </div>
    `;
  };

  it("switches pills, toggles Desktop/CLI variants, and rewrites variant templates on Keeper change", () => {
    makeSwitcherDom();
    initConnectorSwitcher(document);

    const claudeDesktopPill = document.querySelector<HTMLButtonElement>('[data-connector-pill="claude-desktop"]')!;
    claudeDesktopPill.click();
    expect(document.querySelector<HTMLElement>('[data-client="hermes"]')?.hidden).toBe(true);
    expect(document.querySelector<HTMLElement>('[data-client="claude"]')?.hidden).toBe(false);
    expect(document.querySelector<HTMLElement>('[data-client="claude"] [data-variant-panel="desktop"]')?.hidden).toBe(false);
    expect(document.querySelector<HTMLElement>('[data-client="claude"] [data-variant-panel="cli"]')?.hidden).toBe(true);
    expect(claudeDesktopPill.getAttribute("aria-pressed")).toBe("true");

    // Switching Keeper rewrites both primary and secondary Desktop/CLI commands/prompts.
    applyKeeperSelection(document, "eventus");
    expect(document.getElementById("alt-claude-desktop")?.textContent).toBe("https://coloradostartups.org/mcp/eventus");
    expect(document.getElementById("alt-antigravity-cli")?.textContent).toBe(
      "gemini mcp add -t http eventus https://coloradostartups.org/mcp/eventus",
    );

    // Direct variant toggle updates pill aria-pressed.
    applyVariantSelection(document.querySelector<HTMLElement>('[data-client="claude"]')!, "cli");
    expect(document.querySelector<HTMLElement>('[data-client="claude"] [data-variant-panel="cli"]')?.hidden).toBe(false);
    document.querySelector<HTMLButtonElement>('[data-client="claude"] [data-variant-btn="desktop"]')?.click();
    expect(claudeDesktopPill.getAttribute("aria-pressed")).toBe("true");

    // Show all toggle reveals every card.
    const showAll = document.querySelector<HTMLButtonElement>("[data-show-all-clients]")!;
    showAll.click();
    expect(showAll.getAttribute("aria-expanded")).toBe("true");
    expect(document.querySelector<HTMLElement>('[data-client="hermes"]')?.hidden).toBe(false);
    expect(document.querySelector<HTMLElement>('[data-client="antigravity"]')?.hidden).toBe(false);

    // Explicit selection resets Show all mode.
    applyConnectorSelection(document, "antigravity", { mode: "cli" });
    expect(document.querySelector<HTMLElement>('[data-client="hermes"]')?.hidden).toBe(true);
    expect(document.querySelector<HTMLElement>('[data-client="antigravity"]')?.hidden).toBe(false);
    expect(document.querySelector<HTMLElement>('[data-client="antigravity"] [data-variant-panel="cli"]')?.hidden).toBe(false);
  });

  it("deep-links to ?client=gemini-cli on init", () => {
    window.history.replaceState(null, "", "/connect/?client=gemini-cli");
    makeSwitcherDom();
    initConnectorSwitcher(document);

    expect(document.querySelector<HTMLElement>('[data-client="antigravity"]')?.hidden).toBe(false);
    expect(document.querySelector<HTMLElement>('[data-client="antigravity"] [data-variant-panel="cli"]')?.hidden).toBe(false);
    expect(document.querySelector<HTMLButtonElement>('[data-connector-pill="gemini-cli"]')?.getAttribute("aria-pressed")).toBe("true");
  });

  it("filters Desktop vs CLI pills cleanly and auto-opens alias <details> when selected", () => {
    document.body.innerHTML = `
      <div class="connector-hub">
        <button type="button" data-surface-filter="all" aria-pressed="true">All</button>
        <button type="button" data-surface-filter="desktop" aria-pressed="false">Desktop</button>
        <button type="button" data-surface-filter="cli" aria-pressed="false">CLI</button>
        <button type="button" data-connector-pill="hermes-desktop" data-connector-client="hermes" data-connector-mode="desktop" data-surface-kind="desktop" aria-pressed="false">Hermes Desktop</button>
        <button type="button" data-connector-pill="hermes-cli" data-connector-client="hermes" data-connector-mode="cli" data-surface-kind="cli" aria-pressed="true">Hermes CLI</button>
        <ul data-connector-stage data-show-all="false">
          <li data-client="hermes">
            <div data-variant-panel="cli"></div>
            <div data-variant-panel="desktop" hidden></div>
          </li>
        </ul>
      </div>
      <details id="adv"><a data-keeper="ascendus">Ascendus</a></details>
    `;
    applySurfaceFilter(document, "desktop");
    expect(document.querySelector<HTMLButtonElement>('[data-connector-pill="hermes-cli"]')?.hidden).toBe(true);
    expect(document.querySelector<HTMLButtonElement>('[data-connector-pill="hermes-desktop"]')?.hidden).toBe(false);
    expect(document.querySelector<HTMLButtonElement>('[data-connector-pill="hermes-desktop"]')?.getAttribute("aria-pressed")).toBe("true");

    const details = document.getElementById("adv") as HTMLDetailsElement;
    expect(details.open).toBe(false);
    applyKeeperSelection(document, "ascendus");
    expect(details.open).toBe(true);
  });
});
