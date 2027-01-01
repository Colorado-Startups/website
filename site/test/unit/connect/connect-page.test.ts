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
  initConnectAuthGate,
  initConnectorSwitcher,
  initConnectQuest,
  renderKeeperPrompt,
  replaceKeeperInCommand,
  replaceKeeperInPlugin,
  syncConnectGateSelection,
} from "../../../src/components/connect/connect-page";
import { KEEPER_BY_ID, KEEPER_IDS } from "../../../src/components/connect/keepers-data";
import { SERVER_CARD_TARGETS } from "../../../worker/mcp/server-cards";

describe("keeper list parity", () => {
  it("matches all 5 served MCP targets from server-cards.ts", () => {
    expect(KEEPER_IDS).toEqual(SERVER_CARD_TARGETS);
    expect(KEEPER_IDS).toHaveLength(5);
  });
});

describe("connect-page command and template rewriting", () => {
  const perkules = KEEPER_BY_ID.perkules!;
  const root = KEEPER_BY_ID.coloradostartups!;

  it("rewrites CLI commands across all one-command clients including kilo, jan, and agy", () => {
    expect(replaceKeeperInCommand("hermes mcp add coloradostartups --url https://coloradostartups.org/mcp", perkules)).toBe(
      "hermes mcp add perkules --url https://coloradostartups.org/mcp/perkules",
    );
    expect(
      replaceKeeperInCommand(
        "openclaw mcp add coloradostartups --transport streamable-http --url https://coloradostartups.org/mcp",
        perkules,
      ),
    ).toBe("openclaw mcp add perkules --transport streamable-http --url https://coloradostartups.org/mcp/perkules");
    expect(
      replaceKeeperInCommand("openhands mcp add coloradostartups --transport http https://coloradostartups.org/mcp", perkules),
    ).toBe("openhands mcp add perkules --transport http https://coloradostartups.org/mcp/perkules");
    expect(replaceKeeperInCommand("opencode mcp add coloradostartups --url https://coloradostartups.org/mcp", perkules)).toBe(
      "opencode mcp add perkules --url https://coloradostartups.org/mcp/perkules",
    );
    expect(
      replaceKeeperInCommand(
        "kilo mcp add coloradostartups --url https://coloradostartups.org/mcp",
        perkules,
      ),
    ).toBe("kilo mcp add perkules --url https://coloradostartups.org/mcp/perkules");
    expect(
      replaceKeeperInCommand(
        "jan cli mcp add coloradostartups --type http --url https://coloradostartups.org/mcp --active",
        perkules,
      ),
    ).toBe("jan cli mcp add perkules --type http --url https://coloradostartups.org/mcp/perkules --active");
    expect(
      replaceKeeperInCommand("ollmcp mcp add --transport http coloradostartups https://coloradostartups.org/mcp", perkules),
    ).toBe("ollmcp mcp add --transport http perkules https://coloradostartups.org/mcp/perkules");
    expect(replaceKeeperInCommand("devin mcp add -s user coloradostartups https://coloradostartups.org/mcp", perkules)).toBe(
      "devin mcp add -s user perkules https://coloradostartups.org/mcp/perkules",
    );
    expect(
      replaceKeeperInCommand("claude mcp add --transport http coloradostartups https://coloradostartups.org/mcp", perkules),
    ).toBe("claude mcp add --transport http perkules https://coloradostartups.org/mcp/perkules");
    expect(
      replaceKeeperInCommand("agy mcp add --type http coloradostartups https://coloradostartups.org/mcp", perkules),
    ).toBe("agy mcp add --type http perkules https://coloradostartups.org/mcp/perkules");
    expect(replaceKeeperInCommand("codex mcp add coloradostartups --url https://coloradostartups.org/mcp", perkules)).toBe(
      "codex mcp add perkules --url https://coloradostartups.org/mcp/perkules",
    );
    expect(
      replaceKeeperInCommand("grok mcp add --transport http coloradostartups https://coloradostartups.org/mcp", perkules),
    ).toBe("grok mcp add --transport http perkules https://coloradostartups.org/mcp/perkules");
    expect(
      replaceKeeperInCommand("copilot mcp add --transport http coloradostartups https://coloradostartups.org/mcp", perkules),
    ).toBe("copilot mcp add --transport http perkules https://coloradostartups.org/mcp/perkules");
    expect(
      renderKeeperPrompt("jan cli mcp add {id} --type http --url {url} --active", perkules),
    ).toBe("jan cli mcp add perkules --type http --url https://coloradostartups.org/mcp/perkules --active");
    expect(
      replaceKeeperInCommand("openhands mcp add perkules --transport http https://coloradostartups.org/mcp/perkules", root),
    ).toBe("openhands mcp add coloradostartups --transport http https://coloradostartups.org/mcp");
  });

  it("renders AI setup prompt templates with active keeper name, id, and URL", () => {
    const zedTemplate =
      'Add the {name} remote MCP server ({url}) under "context_servers" as "{id}": { "url": "{url}" }.';
    expect(renderKeeperPrompt(zedTemplate, perkules)).toBe(
      'Add the Perkules remote MCP server (https://coloradostartups.org/mcp/perkules) under "context_servers" as "perkules": { "url": "https://coloradostartups.org/mcp/perkules" }.',
    );
    expect(renderKeeperPrompt(zedTemplate, root)).toBe(
      'Add the Colorado Startups remote MCP server (https://coloradostartups.org/mcp) under "context_servers" as "coloradostartups": { "url": "https://coloradostartups.org/mcp" }.',
    );
  });

  it("rewrites Claude Code plugin commands", () => {
    const text = "claude plugin install colorado-startups@colorado-startups";
    expect(replaceKeeperInPlugin(text, "calendriel")).toBe("claude plugin install calendriel@colorado-startups");
    expect(replaceKeeperInPlugin("claude plugin install calendriel@colorado-startups", "coloradostartups")).toBe(text);
  });

  it("builds tailored prompts naming the active keeper and endpoint", () => {
    const prompt = buildKeeperPrompt(perkules, perkules.asks[0]);
    expect(prompt).toContain("Use the Perkules MCP server at https://coloradostartups.org/mcp/perkules");
    expect(prompt).toContain(perkules.asks[0]);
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
        <a data-keeper="calendriel">Calendriel</a>
      </nav>
      <div data-keeper-panel>
        <span data-keeper-avatar style='--keeper-avatar-url: url("/art/avatars/knowstor-256.webp")'></span>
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

    applyKeeperSelection(document, "calendriel");
    expect(document.querySelector('[data-keeper="calendriel"]')?.getAttribute("aria-current")).toBe("true");
    expect(document.querySelector('[data-keeper="coloradostartups"]')?.hasAttribute("aria-current")).toBe(false);
    expect(document.getElementById("mcp-url")?.textContent).toBe("https://coloradostartups.org/mcp/calendriel");
    expect(document.getElementById("cmd-openhands")?.textContent).toBe(
      "openhands mcp add calendriel --transport http https://coloradostartups.org/mcp/calendriel",
    );
    expect(document.getElementById("alt-jan-cli")?.textContent).toBe(
      "jan cli mcp add calendriel --type http --url https://coloradostartups.org/mcp/calendriel --active",
    );
    expect(document.getElementById("prompt-zed")?.textContent).toBe(
      "Add Calendriel (calendriel) at https://coloradostartups.org/mcp/calendriel",
    );
    expect(document.querySelector<HTMLElement>("[data-keeper-panel] h2")?.textContent).toBe("Calendriel MCP");
    expect(document.querySelector<HTMLElement>("[data-keeper-role]")?.textContent).toBe("Open Calendar Keeper");
    expect(document.querySelector<HTMLElement>("[data-keeper-disclosure]")?.textContent).toBe(
      "Calendriel is a Hero Agent run by Colorado Startups.",
    );
    expect(document.querySelector<HTMLElement>("[data-keeper-avatar]")?.style.getPropertyValue("--keeper-avatar-url")).toBe(
      'url("/art/avatars/calendriel-256.webp")',
    );
    expect(document.querySelector<HTMLElement>("[data-skill-row]")?.hidden).toBe(true);
    expect(document.querySelector("[data-asks] h3")?.textContent).toBe(KEEPER_BY_ID.calendriel!.asks[0]);
    expect(document.querySelector<HTMLTextAreaElement>("[data-asks] textarea")?.value).toContain(
      "https://coloradostartups.org/mcp/calendriel",
    );
  });

  it("switches cleanly to leaderbeard with its endpoint, disclosure, avatar, plugin visibility, and asks", () => {
    document.body.innerHTML = `
      <nav>
        <a data-keeper="coloradostartups" aria-current="true">CS</a>
        <a data-keeper="leaderbeard">Leaderbeard</a>
      </nav>
      <div data-keeper-panel>
        <span data-keeper-avatar style='--keeper-avatar-url: url("/art/avatars/knowstor-256.webp")'></span>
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
    expect(document.querySelector<HTMLElement>("[data-plugin-row]")?.hidden).toBe(false);
    expect(document.getElementById("plugin-claude-code")?.textContent).toBe(
      "claude plugin install leaderbeard@colorado-startups",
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
  });

  it("falls back safely to coloradostartups for prototype keys and unknown hashes", () => {
    document.body.innerHTML = `
      <nav><a data-keeper="coloradostartups">CS</a><a data-keeper="calendriel" aria-current="true">Calendriel</a></nav>
      <div data-keeper-panel><span data-keeper-avatar></span><p data-keeper-role></p><h2></h2><p data-keeper-summary></p><p data-keeper-disclosure></p><a data-keeper-repo href="#"></a><a data-keeper-board href="#"></a></div>
      <code id="mcp-url">https://coloradostartups.org/mcp/calendriel</code>
      <ol data-asks>${[1, 2, 3, 4, 5].map((n) => `<li data-ask-ai><h3>Q${n}</h3><textarea data-ask-prompt></textarea></li>`).join("")}</ol>
    `;
    for (const badId of ["toString", "constructor", "valueOf", "nonexistent-keeper", "ascendus", "eventus"]) {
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
        <div data-quest-guest><a href="/login/?next=%2Fconnect%2F">Sign in to track quest</a></div>
        <div data-quest-member hidden><a href="/account/#ai-apps">Pair an AI app to complete</a></div>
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

  it("shows server-verified member action link without any manual claim button", async () => {
    const root = makeQuestDom();
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ quests: [{ quest_id: "connect_mcp", completed: false }] }), { status: 200 }),
      );

    await initConnectQuest(root, { cookie: () => "cs_logged_in=1", fetchImpl: fetchMock as unknown as typeof fetch });
    expect(root.querySelector<HTMLElement>("[data-quest-member]")?.hidden).toBe(false);
    expect(root.querySelector<HTMLElement>("[data-quest-guest]")?.hidden).toBe(true);
    expect(root.querySelector<HTMLElement>("[data-quest-complete]")?.hidden).toBe(true);
    expect(root.querySelector("[data-quest-claim]")).toBeNull();
    expect(fetchMock).not.toHaveBeenCalledWith("/api/quests/complete", expect.anything());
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
      <div data-open-state-banner data-active-side="light"></div>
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
        <li data-client="grok" data-app-group="desktop" data-default-mode="cli" hidden>
          <img data-card-logo src="/art/clients/grok.svg" alt="" />
          <a data-docs-link href="https://docs.x.ai">Docs</a>
          <button type="button" data-variant-btn="cli" data-surface-kind="cli" data-variant-logo="/art/clients/grok.svg" data-variant-docs="https://docs.x.ai" aria-pressed="true">CLI</button>
          <button type="button" data-variant-btn="desktop" data-surface-kind="desktop" data-variant-logo="/art/clients/grok.svg" data-variant-docs="https://docs.x.ai" aria-pressed="false">Desktop</button>
          <div data-variant-panel="cli"><button type="button" data-switch-light="jan">Try Jan (Light Side)</button></div>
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
      <details id="adv"><a data-keeper="leaderbeard">Leaderbeard</a></details>
    `;
  };

  it("finds Grok Build when searching 'cursor', auto-switches dual-surface apps under CLI filter, and auto-opens enclosing <details>", () => {
    makeExplorerDom();
    initConnectorSwitcher(document);

    expect(applyExplorerFilters(document, "all", "cursor")).toBe(1);
    expect(document.querySelector<HTMLButtonElement>('[data-connector-tile="grok"]')?.hidden).toBe(false);
    expect(document.querySelector<HTMLButtonElement>('[data-connector-tile="jan"]')?.hidden).toBe(true);
    expect(document.querySelector<HTMLElement>('[data-client="grok"]')?.hidden).toBe(false);
    expect(document.querySelector<HTMLElement>("[data-open-state-banner]")?.dataset.activeSide).toBe("dark");

    document.querySelector<HTMLButtonElement>('[data-client="grok"] [data-switch-light="jan"]')?.click();
    expect(document.querySelector<HTMLElement>("[data-open-state-banner]")?.dataset.activeSide).toBe("light");
    expect(document.querySelector<HTMLElement>('[data-client="jan"]')?.hidden).toBe(false);
    expect(document.activeElement).toBe(document.querySelector<HTMLButtonElement>('[data-connector-tile="jan"]'));

    expect(applyExplorerFilters(document, "cli", "")).toBe(4);
    applyConnectorSelection(document, "jan", { preferSurfaceKind: "cli" });
    expect(document.querySelector<HTMLElement>('[data-client="jan"] [data-variant-panel="cli"]')?.hidden).toBe(false);

    // Switching back to Light Side while CLI filter is active keeps CLI surface selected.
    document.querySelector<HTMLButtonElement>('[data-surface-filter="cli"]')?.click();
    document.querySelector<HTMLButtonElement>('[data-connector-tile="grok"]')?.click();
    expect(document.querySelector<HTMLElement>('[data-client="grok"] [data-variant-panel="cli"]')?.hidden).toBe(false);
    document.querySelector<HTMLButtonElement>('[data-client="grok"] [data-switch-light="jan"]')?.click();
    expect(document.querySelector<HTMLElement>('[data-client="jan"] [data-variant-panel="cli"]')?.hidden).toBe(false);

    applyVariantSelection(document.querySelector<HTMLElement>('[data-client="jan"]')!, "desktop");
    expect(document.querySelector<HTMLElement>('[data-client="jan"] [data-variant-panel="desktop"]')?.hidden).toBe(false);

    const details = document.getElementById("adv") as HTMLDetailsElement;
    expect(details.open).toBe(false);
    applyKeeperSelection(document, "leaderbeard");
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

  it("scrolls to and focuses #any-title when deep-linking to a non-featured app with scrollToAnyOnMissing", () => {
    document.body.innerHTML = `
      <ul data-connector-stage data-show-all="false">
        <li data-client="hermes" data-default-mode="desktop"></li>
      </ul>
      <h2 id="any-title">Any other app that speaks MCP</h2>
    `;
    const anyHeading = document.getElementById("any-title")!;
    const scrollSpy = vi.fn();
    anyHeading.scrollIntoView = scrollSpy;

    window.history.replaceState(null, "", "/connect/?client=jan");
    initConnectorSwitcher(document);

    expect(scrollSpy).toHaveBeenCalledWith({ behavior: "smooth", block: "start" });
    expect(document.activeElement).toBe(anyHeading);
    expect(anyHeading.getAttribute("tabindex")).toBe("-1");
    expect(document.querySelector<HTMLElement>('[data-client="hermes"]')?.hidden).toBe(false);
  });

  it("renders non-featured deep-linked app instructions inside [data-deeplink-card] and syncs HUD side", () => {
    document.body.innerHTML = `
      <div data-open-state-banner data-active-side="light"></div>
      <ul data-connector-stage data-show-all="false">
        <li data-client="hermes" data-default-mode="desktop"></li>
      </ul>
      <div data-deeplink-card hidden></div>
      <h2 id="any-title">Any other app that speaks MCP</h2>
    `;
    const slot = document.querySelector<HTMLElement>("[data-deeplink-card]")!;
    const banner = document.querySelector<HTMLElement>("[data-open-state-banner]")!;

    window.history.replaceState(null, "", "/connect/?client=kiro&mode=cli");
    initConnectorSwitcher(document);

    expect(banner.dataset.activeSide).toBe("dark");
    expect(slot.dataset.appGroup).toBe("desktop");
    expect(slot.hidden).toBe(false);
    expect(slot.querySelector("h3")?.textContent).toBe("Kiro");

    document.body.innerHTML = `
      <div data-open-state-banner data-active-side="dark"></div>
      <ul data-connector-stage data-show-all="false">
        <li data-client="hermes" data-default-mode="desktop"></li>
      </ul>
      <div data-deeplink-card hidden></div>
      <h2 id="any-title">Any other app that speaks MCP</h2>
    `;
    const slot2 = document.querySelector<HTMLElement>("[data-deeplink-card]")!;
    const banner2 = document.querySelector<HTMLElement>("[data-open-state-banner]")!;

    window.history.replaceState(null, "", "/connect/?client=ollama&mode=cli");
    initConnectorSwitcher(document);

    expect(banner2.dataset.activeSide).toBe("light");
    expect(slot2.hidden).toBe(false);
    expect(slot2.querySelector("h3")?.textContent).toBe("Ollama");
    expect(slot2.querySelector('[data-variant-panel="cli"] code')?.textContent).toBe(
      "ollmcp mcp add --transport http coloradostartups https://coloradostartups.org/mcp",
    );
    expect(slot2.textContent).toContain("Ollama Desktop has no built-in MCP client yet");
    expect(slot2.querySelector('[data-variant-panel="desktop"] button')?.textContent).toBe("Copy prompt");
    expect(slot2.querySelector('[data-variant-panel="cli"] button')?.textContent).toBe("Copy command");
    expect(document.activeElement).toBe(slot2.querySelector("h3"));
  });

  it("maps legacy resourzeus fragment to knowstor in applyKeeperSelection", () => {
    document.body.innerHTML = `
      <nav>
        <a data-keeper="coloradostartups" aria-current="true">CS</a>
        <a data-keeper="knowstor">Knowstor</a>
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
      <code id="mcp-url"></code>
      <ol data-asks></ol>
    `;
    const picked = applyKeeperSelection(document, "resourzeus");
    expect(picked.id).toBe("knowstor");
    expect(document.getElementById("mcp-url")?.textContent).toBe("https://coloradostartups.org/mcp/knowstor");
  });
});

describe("initConnectAuthGate & syncConnectGateSelection", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  function mountGate(): void {
    document.body.innerHTML = `
      <button type="button" data-show-all-clients hidden>Show all</button>
      <div data-connect-guest-gate>
        <span data-connect-gate-app-name>OpenCode</span>
        <a data-connect-gate-signup href="/login/?mode=signup&next=%2Fconnect%2F">Sign up</a>
        <a data-connect-gate-login href="/login/?next=%2Fconnect%2F">Sign in</a>
      </div>
      <div data-connect-unverified-gate hidden>Verify</div>
      <div data-connect-auth-unlocked hidden>Unlocked</div>
    `;
  }

  it("stays gated with 0 fetch calls when cs_logged_in=1 is absent", async () => {
    mountGate();
    const fetchSessionMeFn = vi.fn();
    const state = await initConnectAuthGate(document, { cookie: "", fetchSessionMeFn, win: null });
    expect(state).toBe("guest");
    expect(fetchSessionMeFn).not.toHaveBeenCalled();
    expect(document.querySelector<HTMLElement>("[data-connect-guest-gate]")?.hidden).toBe(false);
    expect(document.querySelector<HTMLElement>("[data-connect-auth-unlocked]")?.hidden).toBe(true);
    expect(document.querySelector<HTMLButtonElement>("[data-show-all-clients]")?.hidden).toBe(true);
  });

  it("shows unverified gate for unverified members and unlocks for verified members", async () => {
    mountGate();
    const unverified = await initConnectAuthGate(document, {
      cookie: "cs_logged_in=1",
      fetchSessionMeFn: vi.fn(async () => ({ ok: true, status: 200, member: { email_verified: false } })),
      win: null,
    });
    expect(unverified).toBe("unverified");
    expect(document.querySelector<HTMLElement>("[data-connect-unverified-gate]")?.hidden).toBe(false);
    expect(document.querySelector<HTMLElement>("[data-connect-auth-unlocked]")?.hidden).toBe(true);

    const verified = await initConnectAuthGate(document, {
      cookie: "cs_logged_in=1",
      fetchSessionMeFn: vi.fn(async () => ({ ok: true, status: 200, member: { email_verified: true } })),
      win: null,
    });
    expect(verified).toBe("verified");
    expect(document.querySelector<HTMLElement>("[data-connect-guest-gate]")?.hidden).toBe(true);
    expect(document.querySelector<HTMLElement>("[data-connect-unverified-gate]")?.hidden).toBe(true);
    expect(document.querySelector<HTMLElement>("[data-connect-auth-unlocked]")?.hidden).toBe(false);
    expect(document.querySelector<HTMLButtonElement>("[data-show-all-clients]")?.hidden).toBe(false);
  });

  it("clears the hint cookie and stays gated on 401", async () => {
    mountGate();
    const clearCookieFn = vi.fn();
    const state = await initConnectAuthGate(document, {
      cookie: "cs_logged_in=1",
      fetchSessionMeFn: vi.fn(async () => ({ ok: false, status: 401, member: null })),
      clearCookieFn,
      win: null,
    });
    expect(state).toBe("guest");
    expect(clearCookieFn).toHaveBeenCalledTimes(1);
    expect(document.querySelector<HTMLElement>("[data-connect-guest-gate]")?.hidden).toBe(false);
  });

  it("updates gate app name and return links when selecting an AI app without touching #any-mcp links", () => {
    document.body.innerHTML = `
      <div data-connect-guest-gate data-connect-gate-workbench>
        <span data-connect-gate-app-name>OpenCode</span>
        <a data-connect-gate-signup href="/login/?mode=signup&next=%2Fconnect%2F">Sign up</a>
        <a data-connect-gate-login href="/login/?next=%2Fconnect%2F">Sign in</a>
      </div>
      <div data-connect-guest-gate id="any-mcp-gate">
        <a data-connect-gate-signup href="/login/?mode=signup&next=%2Fconnect%2F%23any-mcp">Sign up any</a>
        <a data-connect-gate-login href="/login/?next=%2Fconnect%2F%23any-mcp">Sign in any</a>
      </div>
    `;
    syncConnectGateSelection(document, "zed");
    expect(document.querySelector("[data-connect-gate-app-name]")?.textContent).toBe("Zed");
    expect(
      document.querySelector<HTMLAnchorElement>("[data-connect-gate-workbench] [data-connect-gate-signup]")?.getAttribute("href"),
    ).toBe("/login/?mode=signup&next=%2Fconnect%2F%3Fclient%3Dzed%23setup");
    expect(
      document.querySelector<HTMLAnchorElement>("[data-connect-gate-workbench] [data-connect-gate-login]")?.getAttribute("href"),
    ).toBe("/login/?next=%2Fconnect%2F%3Fclient%3Dzed%23setup");
    expect(
      document.querySelector<HTMLAnchorElement>("#any-mcp-gate [data-connect-gate-signup]")?.getAttribute("href"),
    ).toBe("/login/?mode=signup&next=%2Fconnect%2F%23any-mcp");
    expect(
      document.querySelector<HTMLAnchorElement>("#any-mcp-gate [data-connect-gate-login]")?.getAttribute("href"),
    ).toBe("/login/?next=%2Fconnect%2F%23any-mcp");
  });

  it("syncs workbench guest gate for non-featured deep links with mode while leaving #any-mcp intact", () => {
    document.body.innerHTML = `
      <div data-connect-guest-gate data-connect-gate-workbench>
        <span data-connect-gate-app-name>OpenCode</span>
        <a data-connect-gate-signup href="/login/?mode=signup&next=%2Fconnect%2F">Sign up</a>
        <a data-connect-gate-login href="/login/?next=%2Fconnect%2F">Sign in</a>
      </div>
      <div data-connect-guest-gate id="any-mcp-gate">
        <a data-connect-gate-signup href="/login/?mode=signup&next=%2Fconnect%2F%23any-mcp">Sign up any</a>
      </div>
      <div data-connect-auth-unlocked hidden>
        <ul data-connector-stage><li data-client="opencode" data-app-group="open"></li></ul>
        <div data-deeplink-card hidden></div>
      </div>
    `;
    const applied = applyConnectorSelection(document, "jan", { scrollToAnyOnMissing: true, mode: "cli" });
    expect(applied).toBe("jan");
    expect(document.querySelector("[data-connect-gate-app-name]")?.textContent).toBe("Jan");
    expect(
      document.querySelector<HTMLAnchorElement>("[data-connect-gate-workbench] [data-connect-gate-signup]")?.getAttribute("href"),
    ).toBe("/login/?mode=signup&next=%2Fconnect%2F%3Fclient%3Djan%26mode%3Dcli%23setup");
    expect(
      document.querySelector<HTMLAnchorElement>("[data-connect-gate-workbench] [data-connect-gate-login]")?.getAttribute("href"),
    ).toBe("/login/?next=%2Fconnect%2F%3Fclient%3Djan%26mode%3Dcli%23setup");
    expect(
      document.querySelector<HTMLAnchorElement>("#any-mcp-gate [data-connect-gate-signup]")?.getAttribute("href"),
    ).toBe("/login/?mode=signup&next=%2Fconnect%2F%23any-mcp");
  });

  it("handles cs:auth-state loggedIn=false directly without re-probing /api/auth/me", async () => {
    mountGate();
    const target = new EventTarget();
    const fetchSessionMeFn = vi.fn(async () => ({ ok: true, status: 200, member: { email_verified: true } }));
    const state = await initConnectAuthGate(document, {
      cookie: "cs_logged_in=1",
      fetchSessionMeFn,
      win: target,
    });
    expect(state).toBe("verified");
    expect(fetchSessionMeFn).toHaveBeenCalledTimes(1);

    target.dispatchEvent(new CustomEvent("cs:auth-state", { detail: { loggedIn: false } }));
    expect(fetchSessionMeFn).toHaveBeenCalledTimes(1);
    expect(document.querySelector<HTMLElement>("[data-connect-guest-gate]")?.hidden).toBe(false);
    expect(document.querySelector<HTMLElement>("[data-connect-auth-unlocked]")?.hidden).toBe(true);
  });
});
