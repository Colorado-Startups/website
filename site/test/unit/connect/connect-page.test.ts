// @vitest-environment jsdom
// Unit tests for /connect/ master-detail AI Explorer, search & category filters,
// legacy alias deep-linking, dynamic Keeper Armory rewriting, and optional
// Community Account connect_mcp quest flow.
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  applyConnectorSelection,
  applyExplorerFilters,
  applyKeeperSelection,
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

describe("connect-page command and template rewriting", () => {
  const perkus = KEEPER_BY_ID.perkus!;
  const root = KEEPER_BY_ID.coloradostartups!;

  it("rewrites CLI commands across all one-command clients including kilo, jan, and agy", () => {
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
      replaceKeeperInCommand(
        "kilo mcp add --name coloradostartups --type remote --url https://coloradostartups.org/mcp",
        perkus,
      ),
    ).toBe("kilo mcp add --name perkus --type remote --url https://coloradostartups.org/mcp/perkus");
    expect(
      replaceKeeperInCommand(
        "jan cli mcp add coloradostartups --type http --url https://coloradostartups.org/mcp --active",
        perkus,
      ),
    ).toBe("jan cli mcp add perkus --type http --url https://coloradostartups.org/mcp/perkus --active");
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
    expect(
      renderKeeperPrompt("jan cli mcp add {id} --type http --url {url} --active", perkus),
    ).toBe("jan cli mcp add perkus --type http --url https://coloradostartups.org/mcp/perkus --active");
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
      <code id="alt-jan-cli" data-variant-template="jan cli mcp add {id} --type http --url {url} --active"></code>
      <code id="prompt-zed" data-prompt-template="Add {name} ({id}) at {url}"></code>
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
    expect(document.getElementById("alt-jan-cli")?.textContent).toBe(
      "jan cli mcp add eventus --type http --url https://coloradostartups.org/mcp/eventus --active",
    );
    expect(document.getElementById("prompt-zed")?.textContent).toBe(
      "Add Eventus (eventus) at https://coloradostartups.org/mcp/eventus",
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
    expect(document.querySelector("[data-asks] h3")?.textContent).toBe(KEEPER_BY_ID.eventus!.asks[0]);
    expect(document.querySelector<HTMLTextAreaElement>("[data-asks] textarea")?.value).toContain(
      "https://coloradostartups.org/mcp/eventus",
    );
  });

  it("switches cleanly to leaderbeard with its endpoint, disclosure, avatar, plugin visibility, and asks", () => {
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
  });

  it("falls back safely to coloradostartups for prototype keys and unknown hashes", () => {
    document.body.innerHTML = `
      <nav><a data-keeper="coloradostartups">CS</a><a data-keeper="eventus" aria-current="true">Eventus</a></nav>
      <div data-keeper-panel><span data-keeper-avatar></span><p data-keeper-role></p><h2></h2><p data-keeper-summary></p><p data-keeper-disclosure></p><a data-keeper-repo href="#"></a><a data-keeper-board href="#"></a></div>
      <code id="mcp-url">https://coloradostartups.org/mcp/eventus</code>
      <ol data-asks>${[1, 2, 3, 4, 5].map((n) => `<li data-ask-ai><h3>Q${n}</h3><textarea data-ask-prompt></textarea></li>`).join("")}</ol>
    `;
    for (const badId of ["toString", "constructor", "valueOf", "nonexistent-keeper"]) {
      expect(applyKeeperSelection(document, badId).id).toBe("coloradostartups");
      expect(document.getElementById("mcp-url")?.textContent).toBe("https://coloradostartups.org/mcp");
      expect(document.querySelector<HTMLElement>("[data-keeper-panel] h2")?.textContent).toBe("Colorado Startups MCP");
    }
  });
});

describe("initConnectQuest", () => {
  const makeQuestDom = () => {
    document.body.innerHTML = `
      <div data-connect-quest>
        <div data-quest-guest></div>
        <div data-quest-member hidden><button type="button" data-quest-claim>Claim Connect your AI Quest</button></div>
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
    root.querySelector<HTMLButtonElement>("[data-quest-claim]")!.click();
    await vi.waitFor(() => {
      expect(root.querySelector<HTMLElement>("[data-quest-complete]")?.hidden).toBe(false);
    });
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

    btn.click();
    await vi.waitFor(() => {
      expect(status.textContent).toBe("Could not record quest right now. Try again shortly.");
    });
    expect(btn.disabled).toBe(false);
  });

  it("falls back to guest view on 503 and 401, and shows completed when already done", async () => {
    const root1 = makeQuestDom();
    await initConnectQuest(root1, {
      cookie: () => "cs_logged_in=1",
      fetchImpl: vi.fn().mockResolvedValueOnce(new Response("boom", { status: 503 })) as unknown as typeof fetch,
    });
    expect(root1.querySelector<HTMLElement>("[data-quest-guest]")?.hidden).toBe(false);

    const root2 = makeQuestDom();
    await initConnectQuest(root2, {
      cookie: () => "cs_logged_in=1",
      fetchImpl: vi
        .fn()
        .mockResolvedValueOnce(new Response(JSON.stringify({ error: "unauthorized" }), { status: 401 })) as unknown as typeof fetch,
    });
    expect(root2.querySelector<HTMLElement>("[data-quest-guest]")?.hidden).toBe(false);

    const root3 = makeQuestDom();
    await initConnectQuest(root3, {
      cookie: () => "cs_logged_in=1",
      fetchImpl: vi
        .fn()
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ quests: [{ quest_id: "connect_mcp", completed: true }] }), { status: 200 }),
        ) as unknown as typeof fetch,
    });
    expect(root3.querySelector<HTMLElement>("[data-quest-complete]")?.hidden).toBe(false);
  });
});

describe("master-detail explorer switcher, search, filters, and legacy deep links", () => {
  afterEach(() => {
    document.body.innerHTML = "";
    window.history.replaceState(null, "", "/");
  });

  const makeExplorerDom = () => {
    document.body.innerHTML = `
      <div class="explorer-toolbar">
        <input type="search" data-connector-search />
        <p data-connector-search-status></p>
        <button type="button" data-surface-filter="all" aria-pressed="true">All</button>
        <button type="button" data-surface-filter="open" aria-pressed="false">Open</button>
        <button type="button" data-surface-filter="cli" aria-pressed="false">CLI</button>
        <button type="button" data-surface-filter="colorado" aria-pressed="false">CO</button>
      </div>
      <div data-explorer-group="open">
        <button type="button" data-connector-tile="jan" data-app-group="open" data-surface-kinds="desktop,cli" data-colorado="false" data-search-text="jan menlo local desktop cli" aria-pressed="true">Jan</button>
      </div>
      <div data-explorer-group="desktop">
        <button type="button" data-connector-tile="grok" data-app-group="desktop" data-surface-kinds="desktop,cli" data-colorado="false" data-search-text="grok build cursor xai ide" aria-pressed="false">Grok Build</button>
        <button type="button" data-connector-tile="gemini" data-app-group="desktop" data-surface-kinds="desktop,cli" data-colorado="false" data-search-text="gemini google desktop cli" aria-pressed="false">Gemini</button>
        <button type="button" data-connector-tile="antigravity" data-app-group="desktop" data-surface-kinds="desktop,cli" data-colorado="false" data-search-text="antigravity windsurf agy" aria-pressed="false">Antigravity</button>
      </div>
      <div data-explorer-empty hidden><button type="button" data-explorer-reset>Reset</button></div>
      <button type="button" data-show-all-clients aria-expanded="false">Show all 4 setup cards</button>
      <ul data-connector-stage data-show-all="false">
        <li data-client="jan" data-default-mode="desktop">
          <img data-card-logo src="/art/clients/jan.webp" alt="" />
          <a data-docs-link href="https://jan.ai/docs">Docs</a>
          <button type="button" data-variant-btn="desktop" data-surface-kind="desktop" data-variant-logo="/art/clients/jan.webp" data-variant-docs="https://jan.ai/docs" aria-pressed="true">Desktop</button>
          <button type="button" data-variant-btn="cli" data-surface-kind="cli" data-variant-logo="/art/clients/jan.webp" data-variant-docs="https://jan.ai/docs" aria-pressed="false">CLI</button>
          <div data-variant-panel="desktop"></div>
          <div data-variant-panel="cli" hidden></div>
        </li>
        <li data-client="grok" data-default-mode="cli" hidden>
          <img data-card-logo src="/art/clients/grok.svg" alt="" />
          <a data-docs-link href="https://docs.x.ai">Docs</a>
          <button type="button" data-variant-btn="cli" data-surface-kind="cli" data-variant-logo="/art/clients/grok.svg" data-variant-docs="https://docs.x.ai" aria-pressed="true">CLI</button>
          <button type="button" data-variant-btn="desktop" data-surface-kind="desktop" data-variant-logo="/art/clients/grok.svg" data-variant-docs="https://docs.x.ai" aria-pressed="false">Desktop</button>
          <div data-variant-panel="cli"></div>
          <div data-variant-panel="desktop" hidden></div>
        </li>
        <li data-client="gemini" data-default-mode="cli" hidden>
          <img data-card-logo src="/art/clients/gemini.svg" alt="" />
          <a data-docs-link href="https://geminicli.com/docs/tools/mcp-server/">Docs</a>
          <button type="button" data-variant-btn="cli" data-surface-kind="cli" data-variant-logo="/art/clients/gemini-cli.svg" data-variant-docs="https://geminicli.com/docs/tools/mcp-server/" aria-pressed="true">CLI</button>
          <button type="button" data-variant-btn="desktop" data-surface-kind="desktop" data-variant-logo="/art/clients/gemini.svg" data-variant-docs="https://ai.google.dev/gemini-api/docs" aria-pressed="false">Desktop</button>
          <div data-variant-panel="cli"></div>
          <div data-variant-panel="desktop" hidden></div>
        </li>
        <li data-client="antigravity" data-default-mode="desktop" hidden>
          <img data-card-logo src="/art/clients/antigravity.svg" alt="" />
          <a data-docs-link href="https://antigravity.google/docs">Docs</a>
          <button type="button" data-variant-btn="desktop" data-surface-kind="desktop" data-variant-logo="/art/clients/antigravity.svg" data-variant-docs="https://antigravity.google/docs" aria-pressed="true">Desktop</button>
          <button type="button" data-variant-btn="cli" data-surface-kind="cli" data-variant-logo="/art/clients/antigravity.svg" data-variant-docs="https://antigravity.google/docs" aria-pressed="false">CLI</button>
          <div data-variant-panel="desktop"></div>
          <div data-variant-panel="cli" hidden></div>
        </li>
      </ul>
      <details id="adv"><a data-keeper="ascendus">Ascendus</a></details>
    `;
  };

  it("finds Grok Build when searching 'cursor', auto-switches dual-surface apps under CLI filter, and auto-opens alias <details>", () => {
    makeExplorerDom();
    initConnectorSwitcher(document);

    expect(applyExplorerFilters(document, "all", "cursor")).toBe(1);
    expect(document.querySelector<HTMLButtonElement>('[data-connector-tile="grok"]')?.hidden).toBe(false);
    expect(document.querySelector<HTMLButtonElement>('[data-connector-tile="jan"]')?.hidden).toBe(true);
    expect(document.querySelector<HTMLElement>('[data-client="grok"]')?.hidden).toBe(false);

    expect(applyExplorerFilters(document, "cli", "")).toBe(4);
    applyConnectorSelection(document, "jan", { preferSurfaceKind: "cli" });
    expect(document.querySelector<HTMLElement>('[data-client="jan"] [data-variant-panel="cli"]')?.hidden).toBe(false);

    applyVariantSelection(document.querySelector<HTMLElement>('[data-client="jan"]')!, "desktop");
    expect(document.querySelector<HTMLElement>('[data-client="jan"] [data-variant-panel="desktop"]')?.hidden).toBe(false);

    const details = document.getElementById("adv") as HTMLDetailsElement;
    expect(details.open).toBe(false);
    applyKeeperSelection(document, "ascendus");
    expect(details.open).toBe(true);
  });

  it("deep-links legacy ?client=windsurf to Antigravity, ?client=gemini-cli to Gemini CLI, and ?client=vscode / ?client=github-copilot accurately", () => {
    window.history.replaceState(null, "", "/connect/?client=windsurf");
    makeExplorerDom();
    initConnectorSwitcher(document);
    expect(document.querySelector<HTMLElement>('[data-client="antigravity"]')?.hidden).toBe(false);
    expect(document.querySelector<HTMLElement>('[data-client="antigravity"] [data-variant-panel="desktop"]')?.hidden).toBe(false);

    document.body.innerHTML = "";
    window.history.replaceState(null, "", "/connect/?client=gemini-cli");
    makeExplorerDom();
    initConnectorSwitcher(document);
    expect(document.querySelector<HTMLElement>('[data-client="gemini"]')?.hidden).toBe(false);
    expect(document.querySelector<HTMLElement>('[data-client="gemini"] [data-variant-panel="cli"]')?.hidden).toBe(false);

    const makeCopilotDom = () => {
      document.body.innerHTML = `
        <button type="button" data-connector-tile="github-copilot" aria-pressed="true">GitHub Copilot</button>
        <ul data-connector-stage data-show-all="false">
          <li data-client="github-copilot" data-default-mode="desktop">
            <button type="button" data-variant-btn="desktop" data-surface-kind="desktop" aria-pressed="true">Desktop</button>
            <button type="button" data-variant-btn="vscode" data-surface-kind="desktop" aria-pressed="false">VS Code</button>
            <button type="button" data-variant-btn="cli" data-surface-kind="cli" aria-pressed="false">CLI</button>
            <div data-variant-panel="desktop"></div>
            <div data-variant-panel="vscode" hidden></div>
            <div data-variant-panel="cli" hidden></div>
          </li>
        </ul>
      `;
    };

    window.history.replaceState(null, "", "/connect/?client=vscode");
    makeCopilotDom();
    initConnectorSwitcher(document);
    expect(document.querySelector<HTMLElement>('[data-client="github-copilot"] [data-variant-panel="vscode"]')?.hidden).toBe(false);

    window.history.replaceState(null, "", "/connect/?client=github-copilot");
    makeCopilotDom();
    initConnectorSwitcher(document);
    expect(document.querySelector<HTMLElement>('[data-client="github-copilot"] [data-variant-panel="cli"]')?.hidden).toBe(false);
  });
});
