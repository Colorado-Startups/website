// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";

import { initAgentsMcpAuthGate, initAgentsPage } from "../../../src/components/agents/agents-page.client";
import { PROJECT_AGENTS } from "../../../src/lib/agents/agents";
import {
  AGENT_COMBOS,
  AGENT_GOALS,
  ALL_IN_ONE_MCP_URL,
  HERO_AGENT_CARDS,
  PLATFORM_BOUNDARIES,
  PQ_AUTH_REPO,
  PRIMARY_MCP_KEEPERS,
  ROOT_MCP_KEEPER,
} from "../../../src/lib/agents/agents-view";

function buildFixture() {
  document.documentElement.removeAttribute("data-agents-page-ready");
  document.body.innerHTML = `
    <div data-agents-explorer>
      <input type="search" data-agents-search />
      <button type="button" data-agents-track="all" aria-pressed="true">All</button>
      <button type="button" data-agents-track="build" aria-pressed="false">Build</button>
      <button type="button" data-agents-track="growth" aria-pressed="false">Growth</button>
      <button type="button" data-agents-track="community" aria-pressed="false">Community</button>
      <button type="button" data-agent-goal="runway" aria-pressed="false">Stretch Runway</button>
      <button type="button" data-agent-goal="ship-audit" aria-pressed="false">Ship &amp; Harden</button>
      <button type="button" data-agents-motion-toggle aria-pressed="false">Pause 3D motion</button>
      <p data-agents-count aria-live="polite"></p>
      <ul data-group="project">
        <li id="webseidon" data-agent="webseidon" data-agent-track="build" data-agent-goals="ship-audit" data-search-text="webseidon astro cloudflare workers">
          <div data-character-npc="webseidon"><a data-npc-open href="#webseidon">Open</a></div>
          <h3>Webseidon</h3>
          <div data-agent-tabs>
            <button type="button" data-agent-tab="colympus" aria-pressed="true">Colympus App</button>
            <button type="button" data-agent-tab="cli" aria-pressed="false">Open Source / CLI</button>
          </div>
          <div data-agent-tab-panel="colympus">Colympus</div>
          <div data-agent-tab-panel="cli" hidden><code id="cmd-web">plugin install webseidon</code><button type="button" data-copy="cmd-web">Copy command</button></div>
        </li>
        <li id="perkules" data-agent="perkules" data-agent-track="growth" data-agent-goals="runway" data-search-text="perkules credits grants runway">
          <div data-character-npc="perkules"><a data-npc-open href="#perkules">Open</a></div>
          <h3>Perkules</h3>
        </li>
        <li id="guildalf" data-agent="guildalf" data-agent-track="community" data-agent-goals="community" data-search-text="guildalf forum slack karma">
          <div data-character-npc="guildalf"><a data-npc-open href="#guildalf">Open</a></div>
          <h3>Guildalf</h3>
        </li>
      </ul>
      <div data-agents-empty hidden><button type="button" data-agents-reset>Reset filters</button></div>
    </div>
    <button type="button" data-combo-jump="guildalf">Guildalf</button>
    <p data-agents-copy-status role="status"></p>
  `;
}

describe("agents-view data model", () => {
  it("joins all 10 PROJECT_AGENTS in startup-usefulness order with complete metadata", () => {
    expect(HERO_AGENT_CARDS).toHaveLength(10);
    expect(HERO_AGENT_CARDS.map((c) => c.id)).toEqual([
      "webseidon",
      "perkules",
      "knowstor",
      "linken",
      "assistwen",
      "legallas",
      "gameia",
      "guildalf",
      "calendriel",
      "leaderbeard",
    ]);
    for (const card of HERO_AGENT_CARDS) {
      const source = PROJECT_AGENTS.find((p) => p.id === card.id)!;
      expect(card.disclosure).toBe(source.disclosure);
      expect(card.repoUrl).toBe(source.repoUrl);
      expect(card.onSiteSummary.length).toBeGreaterThan(10);
      expect(card.siteLinks.length).toBeGreaterThan(0);
      expect(card.setupTabs).toHaveLength(2);
      expect(card.setupTabs[0].hint).not.toContain("$0");
      expect(card.setupTabs[0].hint).toContain("v1.3.0");
      expect(card.setupTabs[1].code).toBeTruthy();
      expect(card.goals.length).toBeGreaterThan(0);
    }
    const leaderbeard = HERO_AGENT_CARDS.find((c) => c.id === "leaderbeard")!;
    for (const term of ["investors", "investment firms", "angels", "angel investors", "agencies", "econ dev", "sbdc"]) {
      expect(leaderbeard.searchText, term).toContain(term);
    }
  });

  it("organizes MCP servers into root plus 4 canonical Hero Agent topic servers", () => {
    expect(ROOT_MCP_KEEPER.id).toBe("coloradostartups");
    expect(ALL_IN_ONE_MCP_URL).toBe("https://coloradostartups.org/mcp");
    expect(PRIMARY_MCP_KEEPERS.map((k) => k.id)).toEqual([
      "leaderbeard",
      "knowstor",
      "perkules",
      "calendriel",
    ]);
    expect(AGENT_GOALS).toHaveLength(5);
    expect(AGENT_COMBOS).toHaveLength(4);
    expect(PQ_AUTH_REPO).toBe("https://github.com/Colorado-Startups/post-quantum-encrypted-logins");
    expect(PLATFORM_BOUNDARIES).toHaveLength(4);
    expect(PLATFORM_BOUNDARIES.map((r) => r.id)).toEqual([
      "pq-auth",
      "split-mcp",
      "site-quests",
      "character-boundaries",
    ]);
  });
});

describe("initAgentsPage", () => {
  it("filters by track pills, goal chips, search query, empty state, and reset", () => {
    buildFixture();
    const dispose = initAgentsPage(document, { matchMedia: () => ({ matches: false }), search: "" });

    const count = document.querySelector("[data-agents-count]")!;
    const empty = document.querySelector<HTMLElement>("[data-agents-empty]")!;
    const cards = [...document.querySelectorAll<HTMLElement>("[data-group='project'] [data-agent]")];
    const promoted: string[] = [];
    for (const c of cards) {
      c.querySelector("[data-character-npc]")!.addEventListener("npc-stage:promote", () => promoted.push(c.id));
    }

    expect(count.textContent).toBe("Showing all 3 Hero Agents");

    // Track filter
    document.querySelector<HTMLButtonElement>('[data-agents-track="growth"]')!.click();
    expect(cards.filter((c) => !c.hidden).map((c) => c.id)).toEqual(["perkules"]);
    expect(count.textContent).toBe("Showing 1 of 3 Hero Agents");
    expect(promoted).toEqual(["perkules"]);

    // Goal chip resets track to all
    document.querySelector<HTMLButtonElement>('[data-agent-goal="ship-audit"]')!.click();
    expect(cards.filter((c) => !c.hidden).map((c) => c.id)).toEqual(["webseidon"]);
    expect(document.querySelector('[data-agents-track="all"]')!.getAttribute("aria-pressed")).toBe("true");
    expect(document.querySelector('[data-agent-goal="ship-audit"]')!.getAttribute("aria-pressed")).toBe("true");

    // Toggle active goal off
    document.querySelector<HTMLButtonElement>('[data-agent-goal="ship-audit"]')!.click();
    expect(cards.filter((c) => !c.hidden)).toHaveLength(3);

    // Instant search -> empty state
    const search = document.querySelector<HTMLInputElement>("[data-agents-search]")!;
    search.value = "nonexistent-xyz";
    search.dispatchEvent(new Event("input"));
    expect(cards.filter((c) => !c.hidden)).toHaveLength(0);
    expect(empty.hidden).toBe(false);
    expect(count.textContent).toBe("No Hero Agents match (0 of 3)");

    // Reset button restores everything
    document.querySelector<HTMLButtonElement>("[data-agents-reset]")!.click();
    expect(cards.filter((c) => !c.hidden)).toHaveLength(3);
    expect(empty.hidden).toBe(true);
    expect(search.value).toBe("");

    dispose();
  });

  it("handles global motion pause and replays pending promotion on unpause", () => {
    buildFixture();
    const dispose = initAgentsPage(document, { matchMedia: () => ({ matches: false }), search: "" });
    const pauseBtn = document.querySelector<HTMLButtonElement>("[data-agents-motion-toggle]")!;
    const npcs = [...document.querySelectorAll<HTMLElement>("[data-character-npc]")];
    const pauseEvents: boolean[] = [];
    const promotions: string[] = [];
    for (const npc of npcs) {
      npc.addEventListener("npc-stage:set-paused", (e) => {
        pauseEvents.push((e as CustomEvent<{ paused: boolean }>).detail.paused);
      });
      npc.addEventListener("npc-stage:promote", () => promotions.push(npc.dataset.characterNpc!));
    }

    pauseBtn.click();
    expect(pauseBtn.getAttribute("aria-pressed")).toBe("true");
    expect(pauseEvents).toEqual([true, true, true]);

    // Filter while paused defers promotion
    document.querySelector<HTMLButtonElement>('[data-agents-track="community"]')!.click();
    expect(promotions).toEqual([]);

    // Unpause replays deferred promotion
    pauseBtn.click();
    expect(pauseBtn.getAttribute("aria-pressed")).toBe("false");
    expect(promotions).toEqual(["guildalf"]);

    dispose();
  });

  it("switches per-card setup tabs and handles copy buttons with status announcement", async () => {
    buildFixture();
    const writeText = vi.fn(async () => undefined);
    const dispose = initAgentsPage(document, {
      matchMedia: () => ({ matches: false }),
      search: "",
      clipboard: { writeText },
    });

    const cliTab = document.querySelector<HTMLButtonElement>('[data-agent-tab="cli"]')!;
    const colympusPanel = document.querySelector<HTMLElement>('[data-agent-tab-panel="colympus"]')!;
    const cliPanel = document.querySelector<HTMLElement>('[data-agent-tab-panel="cli"]')!;
    expect(colympusPanel.hidden).toBe(false);
    expect(cliPanel.hidden).toBe(true);

    cliTab.click();
    expect(cliTab.getAttribute("aria-pressed")).toBe("true");
    expect(colympusPanel.hidden).toBe(true);
    expect(cliPanel.hidden).toBe(false);

    const copyBtn = document.querySelector<HTMLButtonElement>('[data-copy="cmd-web"]')!;
    expect(copyBtn.dataset.ready).toBe("true");
    copyBtn.click();
    await vi.waitFor(() => {
      expect(copyBtn.textContent).toBe("Copied!");
    });
    expect(writeText).toHaveBeenCalledWith("plugin install webseidon");
    expect(document.querySelector("[data-agents-copy-status]")?.textContent).toBe("Copied command to clipboard.");

    dispose();
    expect(document.documentElement.dataset.agentsPageReady).toBeUndefined();
  });

  it("un-filters, scrolls, promotes, and focuses target card on combo jump click", () => {
    buildFixture();
    const dispose = initAgentsPage(document, { matchMedia: () => ({ matches: false }), search: "?track=build" });
    const guildalf = document.getElementById("guildalf")!;
    expect(guildalf.hidden).toBe(true);

    const scrollIntoView = vi.fn();
    guildalf.scrollIntoView = scrollIntoView;
    const npc = guildalf.querySelector<HTMLElement>("[data-character-npc]")!;
    let promoted = false;
    npc.addEventListener("npc-stage:promote", () => {
      promoted = true;
    });

    document.querySelector<HTMLButtonElement>('[data-combo-jump="guildalf"]')!.click();
    expect(guildalf.hidden).toBe(false);
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
    expect(promoted).toBe(true);
    expect(guildalf.dataset.agentHighlight).toBe("true");
    expect(document.activeElement).toBe(guildalf.querySelector("[data-npc-open]"));

    dispose();
  });
});

describe("initAgentsMcpAuthGate", () => {
  function mountGate() {
    document.body.innerHTML = `
      <div data-agents-mcp-guest-gate>Guest</div>
      <div data-agents-mcp-unverified-gate hidden>Unverified</div>
      <div data-agents-mcp-unlocked hidden>Unlocked</div>
    `;
  }

  it("keeps MCP endpoints gated with 0 fetch calls when logged out", async () => {
    mountGate();
    const fetchFn = vi.fn();
    const state = await initAgentsMcpAuthGate(document, { cookie: "", fetchFn: fetchFn as unknown as typeof fetch });
    expect(state).toBe("guest");
    expect(fetchFn).not.toHaveBeenCalled();
    expect(document.querySelector<HTMLElement>("[data-agents-mcp-guest-gate]")?.hidden).toBe(false);
    expect(document.querySelector<HTMLElement>("[data-agents-mcp-unlocked]")?.hidden).toBe(true);
  });

  it("unlocks for verified members and clears cookie on 401", async () => {
    mountGate();
    const verified = await initAgentsMcpAuthGate(document, {
      cookie: "cs_logged_in=1",
      fetchFn: vi.fn(async () => new Response(JSON.stringify({ member: { email_verified: true } }), { status: 200 })) as unknown as typeof fetch,
    });
    expect(verified).toBe("verified");
    expect(document.querySelector<HTMLElement>("[data-agents-mcp-unlocked]")?.hidden).toBe(false);

    const clearCookieFn = vi.fn();
    const expired = await initAgentsMcpAuthGate(document, {
      cookie: "cs_logged_in=1",
      fetchFn: vi.fn(async () => new Response("{}", { status: 401 })) as unknown as typeof fetch,
      clearCookieFn,
    });
    expect(expired).toBe("guest");
    expect(clearCookieFn).toHaveBeenCalledTimes(1);
    expect(document.querySelector<HTMLElement>("[data-agents-mcp-guest-gate]")?.hidden).toBe(false);
  });

  it("handles cs:auth-state loggedIn=false directly and guards updates after dispose", async () => {
    mountGate();
    const target = new EventTarget();
    const fetchSessionMeFn = vi.fn(async () => ({ ok: true, status: 200, member: { email_verified: true } }));
    const state = await initAgentsMcpAuthGate(document, {
      cookie: "cs_logged_in=1",
      fetchSessionMeFn,
      win: target,
    });
    expect(state).toBe("verified");
    expect(fetchSessionMeFn).toHaveBeenCalledTimes(1);

    target.dispatchEvent(new CustomEvent("cs:auth-state", { detail: { loggedIn: false } }));
    expect(fetchSessionMeFn).toHaveBeenCalledTimes(1);
    expect(document.querySelector<HTMLElement>("[data-agents-mcp-guest-gate]")?.hidden).toBe(false);

    let disposed = false;
    let resolveProbe!: (value: { ok: boolean; status: number; member: { email_verified?: boolean } | null }) => void;
    const pending = initAgentsMcpAuthGate(document, {
      cookie: "cs_logged_in=1",
      fetchSessionMeFn: () =>
        new Promise((resolve) => {
          resolveProbe = resolve;
        }),
      isDisposed: () => disposed,
      win: null,
    });
    disposed = true;
    resolveProbe({ ok: true, status: 200, member: { email_verified: true } });
    expect(await pending).toBe("guest");
    expect(document.querySelector<HTMLElement>("[data-agents-mcp-unlocked]")?.hidden).toBe(true);
  });
});
