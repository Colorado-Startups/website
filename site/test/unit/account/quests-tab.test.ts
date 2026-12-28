// @vitest-environment jsdom
import { existsSync } from "node:fs";
import path from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import {
  ACCOUNT_FOUNDERS_GUILD_QUEST,
  ACCOUNT_GENERAL_QUESTS,
  ACCOUNT_MAIN_QUESTS,
  ACCOUNT_SIDE_QUESTS,
} from "../../../src/components/account/account-quests-data";
import { initQuestsTab } from "../../../src/components/account/quests-tab.client";
import { QUEST_CATALOG } from "../../../src/lib/community/quests-catalog";

const PUBLIC_DIR = path.resolve(import.meta.dirname, "../../../public");

afterEach(() => {
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

function renderCards(items: typeof ACCOUNT_MAIN_QUESTS, track: "main" | "side"): string {
  return items
    .map(
      (item) => `
        <li id="quest-card-${item.quest.id}" data-quest-card="${item.quest.id}" data-quest-track="${track}" data-quest-state="available">
          <span class="hall-badge" data-quest-badge="${item.quest.id}">Available</span>
          <div data-quest-stage="${item.quest.id}">
            <div data-character-npc="${item.keeper.slug}" data-npc-instance="acct-quest-${item.quest.id}"></div>
          </div>
          <div data-quest-earned="${item.quest.id}" hidden></div>
          <p data-quest-date="${item.quest.id}" hidden></p>
          ${item.quest.verification === "self_report" ? `<button type="button" data-complete-quest="${item.quest.id}">Mark complete</button>` : ""}
        </li>`,
    )
    .join("");
}

function buildQuestsFixture(panelHidden = false): HTMLElement {
  const root = document.createElement("div");
  const generalShelf = ACCOUNT_GENERAL_QUESTS.map(
    (item) =>
      `<button type="button" data-shelf-badge="${item.quest.id}" data-badge-earned="false" data-badge-title="${item.badge.badgeTitle}" aria-label="${item.badge.badgeTitle}: ${item.quest.title} (Available)"></button>`,
  ).join("");
  const guild = ACCOUNT_FOUNDERS_GUILD_QUEST;

  root.innerHTML = `
    <div id="panel-preferences">
      <button type="button" data-complete-quest="connect_mcp">Mark MCP complete</button>
    </div>
    <section id="panel-quests"${panelHidden ? " hidden" : ""}>
      <strong data-quests-summary>0 of 20 general community quests completed</strong>
      <span data-main-quests-summary>Main Storyline: 0 of 10</span>
      <span data-quests-pct>0%</span>
      <div data-quests-bar aria-valuenow="0"></div>
      <div data-quests-fill style="width: 0%;"></div>
      <span data-badges-earned-count>0 of 20 badges earned</span>
      <div class="acct-badge-shelf">
        ${generalShelf}
        <button type="button" data-shelf-badge="${guild.quest.id}" data-badge-earned="false" data-optional="true" data-badge-title="${guild.badge.badgeTitle}" aria-label="${guild.badge.badgeTitle}: ${guild.quest.title} (Available)"></button>
      </div>
      <button type="button" data-quest-filter="all" aria-pressed="true">All (<span data-quest-count="all">20</span>)</button>
      <button type="button" data-quest-filter="available" aria-pressed="false">Available (<span data-quest-count="available">20</span>)</button>
      <button type="button" data-quest-filter="completed" aria-pressed="false">Completed (<span data-quest-count="completed">0</span>)</button>
      <button type="button" data-quests-motion-toggle aria-pressed="false">Pause 3D motion</button>
      <div data-quest-section="main">
        <ul class="acct-quest-grid">${renderCards(ACCOUNT_MAIN_QUESTS, "main")}</ul>
      </div>
      <div data-quest-section="side">
        <ul class="acct-quest-grid">${renderCards(ACCOUNT_SIDE_QUESTS, "side")}</ul>
      </div>
      <p data-quests-empty hidden></p>
      <div id="quest-card-${guild.quest.id}" data-quest-card="${guild.quest.id}" data-quest-state="available">
        <span class="hall-badge" data-quest-badge="${guild.quest.id}">Not completed</span>
        <div data-quest-stage="${guild.quest.id}">
          <div data-character-npc="${guild.keeper.slug}" data-npc-instance="acct-quest-${guild.quest.id}"></div>
        </div>
        <div data-quest-earned="${guild.quest.id}" hidden></div>
        <p data-quest-date="${guild.quest.id}" hidden></p>
        <button type="button" data-complete-quest="${guild.quest.id}">Mark badge complete</button>
      </div>
    </section>
  `;
  document.body.appendChild(root);
  return root;
}

describe("account-quests-data", () => {
  it("maps all 21 quests (10 main + 10 side + 1 optional) with unique badge titles, icons, and real GLB/avatar assets", () => {
    const allItems = [...ACCOUNT_GENERAL_QUESTS, ACCOUNT_FOUNDERS_GUILD_QUEST];
    expect(ACCOUNT_MAIN_QUESTS).toHaveLength(10);
    expect(ACCOUNT_SIDE_QUESTS).toHaveLength(10);
    expect(ACCOUNT_GENERAL_QUESTS).toHaveLength(20);
    expect(allItems.map((i) => i.quest.id).sort()).toEqual(QUEST_CATALOG.map((q) => q.id).sort());

    expect(new Set(allItems.map((i) => i.badge.badgeTitle)).size).toBe(21);
    expect(new Set(allItems.map((i) => i.badge.icon)).size).toBe(21);

    for (const item of allItems) {
      expect(existsSync(path.join(PUBLIC_DIR, item.keeper.modelUrl.replace(/^\//, ""))), item.keeper.modelUrl).toBe(true);
      expect(existsSync(path.join(PUBLIC_DIR, item.keeper.posterSrc.replace(/^\//, ""))), item.keeper.posterSrc).toBe(true);
      expect(existsSync(path.join(PUBLIC_DIR, item.keeper.avatarSmallSrc.replace(/^\//, ""))), item.keeper.avatarSmallSrc).toBe(true);
    }
  });
});

describe("initQuestsTab", () => {
  it("swaps completed cards to earned badges, tracks Main Storyline Next Quest, updates shelf/progress/buttons, and pauses completed NPCs", () => {
    const root = buildQuestsFixture(false);
    const pausedEvents: string[] = [];
    for (const npc of root.querySelectorAll<HTMLElement>("[data-character-npc]")) {
      npc.addEventListener("npc-stage:set-paused", (ev) => {
        if ((ev as CustomEvent<{ paused?: boolean }>).detail?.paused) {
          pausedEvents.push(npc.dataset.npcInstance ?? "");
        }
      });
    }

    const ctrl = initQuestsTab(root, { formatDate: () => "Dec 28, 2026" });
    ctrl.applyQuests([
      { quest_id: "join_community", completed: true, completed_at: "2026-12-28T12:00:00Z" },
      { quest_id: "connect_mcp", completed: true, completed_at: "2026-12-28T13:00:00Z" },
      { quest_id: "founders_guild_apply", completed: true, completed_at: "2026-12-28T14:00:00Z" },
    ]);

    expect(root.querySelector("[data-quests-summary]")?.textContent).toBe("2 of 20 general community quests completed");
    expect(root.querySelector("[data-main-quests-summary]")?.textContent).toBe("Main Storyline: 2 of 10");
    expect(root.querySelector("[data-quests-pct]")?.textContent).toBe("10%");
    expect(root.querySelector("[data-quests-bar]")?.getAttribute("aria-valuenow")).toBe("2");
    expect(root.querySelector<HTMLElement>("[data-quests-fill]")?.style.width).toBe("10%");
    expect(root.querySelector("[data-badges-earned-count]")?.textContent).toBe("2 of 20 badges earned");
    expect(root.querySelector('[data-quest-count="available"]')?.textContent).toBe("18");
    expect(root.querySelector('[data-quest-count="completed"]')?.textContent).toBe("2");

    // Next incomplete Main Quest (#2 complete_profile) gets Next Quest gold badge & data-quest-next.
    expect(root.querySelector<HTMLElement>('[data-quest-card="complete_profile"]')?.dataset.questNext).toBe("true");
    expect(root.querySelector('[data-quest-badge="complete_profile"]')?.textContent).toBe("Next Quest");
    expect(root.querySelector('[data-quest-badge="complete_profile"]')?.className).toBe("hall-badge hall-badge--gold");
    expect(root.querySelector<HTMLElement>('[data-quest-card="explore_regions"]')?.dataset.questNext).toBeUndefined();

    for (const qid of ["join_community", "connect_mcp", "founders_guild_apply"]) {
      expect(root.querySelector<HTMLElement>(`[data-quest-card="${qid}"]`)?.dataset.questState).toBe("completed");
      expect(root.querySelector<HTMLElement>(`[data-quest-stage="${qid}"]`)?.hidden).toBe(true);
      expect(root.querySelector<HTMLElement>(`[data-quest-earned="${qid}"]`)?.hidden).toBe(false);
      expect(root.querySelector(`[data-quest-badge="${qid}"]`)?.textContent).toBe("Completed");
      expect(root.querySelector(`[data-quest-badge="${qid}"]`)?.className).toBe("hall-badge hall-badge--pine");
      expect(root.querySelector<HTMLElement>(`[data-quest-date="${qid}"]`)?.textContent).toBe("Completed Dec 28, 2026");
      expect(root.querySelector<HTMLElement>(`[data-shelf-badge="${qid}"]`)?.dataset.badgeEarned).toBe("true");
      const shelfLabel = root.querySelector(`[data-shelf-badge="${qid}"]`)?.getAttribute("aria-label") ?? "";
      expect(shelfLabel.endsWith("(Earned)")).toBe(true);
      expect(shelfLabel).not.toContain("(Available)");
      expect(pausedEvents).toContain(`acct-quest-${qid}`);
    }

    // Both Preferences tab and Quests tab complete buttons update for connect_mcp.
    const mcpBtns = [...root.querySelectorAll<HTMLButtonElement>('[data-complete-quest="connect_mcp"]')];
    expect(mcpBtns).toHaveLength(2);
    for (const btn of mcpBtns) {
      expect(btn.disabled).toBe(true);
      expect(btn.textContent).toBe("Badge earned");
    }

    // Incomplete quests remain available with visible stages.
    expect(root.querySelector<HTMLElement>('[data-quest-stage="explore_regions"]')?.hidden).toBe(false);
    expect(root.querySelector<HTMLElement>('[data-quest-earned="explore_regions"]')?.hidden).toBe(true);
    ctrl.destroy();
  });

  it("filters across Main & Side sections, hides empty sections, resets filter from shelf click, and promotes Next Quest first", () => {
    const root = buildQuestsFixture(false);
    const scrollSpy = vi.fn();
    const targetCard = root.querySelector<HTMLElement>('[data-quest-card="explore_perks"]')!;
    targetCard.scrollIntoView = scrollSpy;

    const promoted: string[] = [];
    const lastPaused = new Map<string, boolean>();
    for (const npc of root.querySelectorAll<HTMLElement>("[data-character-npc]")) {
      npc.addEventListener("npc-stage:promote", () => {
        promoted.push(npc.dataset.npcInstance ?? "");
      });
      npc.addEventListener("npc-stage:set-paused", (ev) => {
        lastPaused.set(
          npc.dataset.npcInstance ?? "",
          Boolean((ev as CustomEvent<{ paused?: boolean }>).detail?.paused),
        );
      });
    }

    const ctrl = initQuestsTab(root);

    // Filter to completed when 0 are done hides both sections and shows empty state.
    root.querySelector<HTMLButtonElement>('[data-quest-filter="completed"]')?.click();
    const emptyEl = root.querySelector<HTMLElement>("[data-quests-empty]")!;
    expect(emptyEl.hidden).toBe(false);
    expect(emptyEl.textContent).toContain("No completed quests yet");
    expect(root.querySelector<HTMLElement>('[data-quest-section="main"]')?.hidden).toBe(true);
    expect(root.querySelector<HTMLElement>('[data-quest-section="side"]')?.hidden).toBe(true);
    expect(lastPaused.get("acct-quest-join_community")).toBe(true);
    expect(lastPaused.get("acct-quest-explore_perks")).toBe(true);

    // Clicking a shelf badge resets filter to All, unpauses newly visible quests,
    // scrolls & highlights target card, and promotes its NPC.
    promoted.length = 0;
    root.querySelector<HTMLButtonElement>('[data-shelf-badge="explore_perks"]')?.click();
    expect(root.querySelector('[data-quest-filter="all"]')?.getAttribute("aria-pressed")).toBe("true");
    expect(root.querySelector<HTMLElement>('[data-quest-section="main"]')?.hidden).toBe(false);
    expect(root.querySelector<HTMLElement>('[data-quest-section="side"]')?.hidden).toBe(false);
    expect(targetCard.hidden).toBe(false);
    expect(targetCard.dataset.questHighlight).toBe("true");
    expect(scrollSpy).toHaveBeenCalledTimes(1);
    expect(promoted).toContain("acct-quest-explore_perks");
    expect(lastPaused.get("acct-quest-join_community")).toBe(false);
    expect(lastPaused.get("acct-quest-explore_perks")).toBe(false);

    // Complete only Main Quest #1 (join_community) -> #2 (complete_profile) is Next Quest and promotes first.
    promoted.length = 0;
    ctrl.applyQuests([{ quest_id: "join_community", completed: true, completed_at: "2026-12-28T12:00:00Z" }]);
    expect(promoted).toEqual([
      "acct-quest-complete_profile",
      "acct-quest-connect_mcp",
      "acct-quest-explore_regions",
    ]);

    // Filter to Completed shows only Main section (Side section hidden).
    root.querySelector<HTMLButtonElement>('[data-quest-filter="completed"]')?.click();
    expect(root.querySelectorAll(".acct-quest-grid [data-quest-card]:not([hidden])")).toHaveLength(1);
    expect(root.querySelector<HTMLElement>('[data-quest-section="main"]')?.hidden).toBe(false);
    expect(root.querySelector<HTMLElement>('[data-quest-section="side"]')?.hidden).toBe(true);
    expect(emptyEl.hidden).toBe(true);
    ctrl.destroy();
  });

  it("handles motion toggle, setActive visibility (closing open dialogs), and hides toggle under prefers-reduced-motion", () => {
    const root = buildQuestsFixture(true);
    const states = new Map<string, boolean>();
    const promoted: string[] = [];
    for (const npc of root.querySelectorAll<HTMLElement>("[data-character-npc]")) {
      npc.addEventListener("npc-stage:set-paused", (ev) => {
        states.set(npc.dataset.npcInstance ?? "", Boolean((ev as CustomEvent<{ paused?: boolean }>).detail?.paused));
      });
      npc.addEventListener("npc-stage:promote", () => {
        promoted.push(npc.dataset.npcInstance ?? "");
      });
    }

    let changeHandler: ((e: { matches: boolean }) => void) | null = null;
    const ctrl = initQuestsTab(root, {
      matchMedia: () => ({
        matches: false,
        addEventListener: (_type, cb) => {
          changeHandler = cb;
        },
        removeEventListener: () => {
          changeHandler = null;
        },
      }),
    });

    const toggle = root.querySelector<HTMLButtonElement>("[data-quests-motion-toggle]")!;
    expect(toggle.hidden).toBe(false);

    ctrl.setActive(true);
    expect(promoted).toEqual([
      "acct-quest-join_community",
      "acct-quest-complete_profile",
      "acct-quest-connect_mcp",
    ]);

    toggle.click();
    expect(toggle.getAttribute("aria-pressed")).toBe("true");
    expect(toggle.textContent).toBe("Resume 3D motion");
    expect(states.get("acct-quest-join_community")).toBe(true);

    toggle.click();
    expect(toggle.getAttribute("aria-pressed")).toBe("false");
    expect(states.get("acct-quest-join_community")).toBe(false);

    const openDialog = document.createElement("dialog");
    openDialog.setAttribute("data-npc-dialog", "");
    openDialog.setAttribute("open", "");
    root.querySelector("#panel-quests")?.appendChild(openDialog);

    ctrl.setActive(false);
    expect(states.get("acct-quest-join_community")).toBe(true);
    expect(openDialog.hasAttribute("open")).toBe(false);
    expect(openDialog.hidden).toBe(true);

    changeHandler?.({ matches: true });
    expect(toggle.hidden).toBe(true);
    ctrl.destroy();
  });
});
