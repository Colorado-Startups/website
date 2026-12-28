// Client controller for /account/#quests:
// - Syncs Main Storyline (1 to 10) Next Quest highlight, progress bar, percentage,
//   top badge shelf, filter pills, and section visibility across Main & Side grids.
// - Swaps completed cards from dancing Hero Agent (!) stage to custom earned badge
//   and pauses completed/hidden NPC stages so the <= 3 WebGL LRU pool serves active quests.
// - Zero Zod and zero Three.js imports so /account/ stays lean and Zod-free.
import {
  FOUNDERS_GUILD_QUEST,
  GENERAL_QUESTS,
  isValidQuestId,
  MAIN_QUESTS,
} from "../../lib/community/quests-catalog";

export interface QuestEntry {
  quest_id: string;
  completed: boolean;
  completed_at: string | null;
}

export type QuestFilter = "all" | "available" | "completed";

interface MotionQueryLike {
  matches: boolean;
  addEventListener?: (type: "change", listener: (e: { matches: boolean }) => void) => void;
  removeEventListener?: (type: "change", listener: (e: { matches: boolean }) => void) => void;
}

export interface QuestsTabDeps {
  formatDate?: (iso: string | null | undefined) => string;
  matchMedia?: (query: string) => MotionQueryLike;
}

export interface QuestsTabController {
  applyQuests(quests: QuestEntry[]): void;
  setActive(active: boolean): void;
  destroy(): void;
}

const GENERAL_QUEST_TOTAL = GENERAL_QUESTS.length;
const MAIN_QUEST_TOTAL = MAIN_QUESTS.length;
const MAX_PROMOTED_STAGES = 3;
const HIGHLIGHT_MS = 1400;
const STATUS_SUFFIX_RE = /\s*\((?:Available|Earned)\)$/;

function defaultFormatDate(iso: string | null | undefined): string {
  if (!iso) return "None";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  try {
    return d.toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" });
  } catch {
    return iso.slice(0, 10);
  }
}

function asHtml(node: unknown): HTMLElement | null {
  return node instanceof HTMLElement ? node : null;
}

function asButton(node: unknown): HTMLButtonElement | null {
  return node instanceof HTMLButtonElement ? node : null;
}

function dispatchNpcEvent(npc: HTMLElement | null, name: string, detail?: Record<string, unknown>): void {
  if (!npc) return;
  npc.dispatchEvent(new CustomEvent(name, detail ? { detail } : undefined));
}

export function initQuestsTab(
  root: HTMLElement,
  deps: QuestsTabDeps = {},
): QuestsTabController {
  const formatDate = deps.formatDate ?? defaultFormatDate;
  const panel = asHtml(root.querySelector("#panel-quests"));
  const emptyEl = asHtml(panel?.querySelector("[data-quests-empty]"));
  const motionToggle = asButton(panel?.querySelector("[data-quests-motion-toggle]"));

  const sections = [...(panel?.querySelectorAll<HTMLElement>("[data-quest-section]") ?? [])];
  const filterButtons = [...(panel?.querySelectorAll<HTMLButtonElement>("button[data-quest-filter]") ?? [])];
  const shelfButtons = [...(panel?.querySelectorAll<HTMLButtonElement>("button[data-shelf-badge]") ?? [])];
  const generalCards = [...(panel?.querySelectorAll<HTMLElement>(".acct-quest-grid [data-quest-card]") ?? [])];
  const allCards = [...(panel?.querySelectorAll<HTMLElement>("[data-quest-card]") ?? [])];

  // Index quest DOM elements by dataset value to avoid unescaped selector interpolation.
  const cardById = new Map<string, HTMLElement>();
  const stageById = new Map<string, HTMLElement>();
  const earnedById = new Map<string, HTMLElement>();
  const badgeById = new Map<string, HTMLElement>();
  const dateById = new Map<string, HTMLElement>();
  const shelfById = new Map<string, HTMLButtonElement>();
  const completeBtnsById = new Map<string, HTMLButtonElement[]>();
  const baseShelfLabels = new Map<string, string>();
  const baseCompleteLabels = new WeakMap<HTMLButtonElement, string>();

  for (const el of root.querySelectorAll<HTMLElement>("[data-quest-card]")) {
    const qid = el.dataset.questCard;
    if (qid) cardById.set(qid, el);
  }
  for (const el of root.querySelectorAll<HTMLElement>("[data-quest-stage]")) {
    const qid = el.dataset.questStage;
    if (qid) stageById.set(qid, el);
  }
  for (const el of root.querySelectorAll<HTMLElement>("[data-quest-earned]")) {
    const qid = el.dataset.questEarned;
    if (qid) earnedById.set(qid, el);
  }
  for (const el of root.querySelectorAll<HTMLElement>("[data-quest-badge]")) {
    const qid = el.dataset.questBadge;
    if (qid) badgeById.set(qid, el);
  }
  for (const el of root.querySelectorAll<HTMLElement>("[data-quest-date]")) {
    const qid = el.dataset.questDate;
    if (qid) dateById.set(qid, el);
  }
  for (const btn of shelfButtons) {
    const qid = btn.dataset.shelfBadge;
    if (qid) {
      shelfById.set(qid, btn);
      const rawLabel = btn.getAttribute("aria-label") ?? btn.dataset.badgeTitle ?? qid;
      baseShelfLabels.set(qid, rawLabel.replace(STATUS_SUFFIX_RE, ""));
    }
  }
  for (const btn of root.querySelectorAll<HTMLButtonElement>("[data-complete-quest]")) {
    const qid = btn.dataset.completeQuest;
    if (qid) {
      const list = completeBtnsById.get(qid) ?? [];
      list.push(btn);
      completeBtnsById.set(qid, list);
    }
    baseCompleteLabels.set(btn, (btn.textContent ?? "Mark complete").trim());
  }

  const mm: (query: string) => MotionQueryLike =
    deps.matchMedia ??
    (typeof window !== "undefined" && typeof window.matchMedia === "function"
      ? (q: string) => window.matchMedia(q)
      : () => ({ matches: false }));
  const motionQuery = mm("(prefers-reduced-motion: reduce)");

  let reduceMotion = motionQuery.matches;
  let userPaused = false;
  let panelActive = Boolean(panel && !panel.hidden);
  let activeFilter: QuestFilter = "all";
  const completedIds = new Set<string>();
  const highlightTimers = new Map<HTMLElement, number>();

  const syncMotionToggleUi = () => {
    if (!motionToggle) return;
    motionToggle.hidden = reduceMotion;
    motionToggle.setAttribute("aria-pressed", userPaused ? "true" : "false");
    motionToggle.textContent = userPaused ? "Resume 3D motion" : "Pause 3D motion";
  };

  const pauseAllPanelNpcs = () => {
    if (!panel) return;
    for (const npc of panel.querySelectorAll<HTMLElement>("[data-character-npc]")) {
      dispatchNpcEvent(npc, "npc-stage:set-paused", { paused: true });
    }
    if (!panelActive) {
      for (const dialog of panel.querySelectorAll<HTMLDialogElement>("dialog[data-npc-dialog]")) {
        if (typeof dialog.close === "function" && dialog.open) {
          dialog.close();
        } else {
          dialog.removeAttribute("open");
        }
        dialog.hidden = true;
      }
    }
  };

  const syncNpcStatesAndPromote = () => {
    if (!panel) return;
    if (!panelActive || userPaused || reduceMotion) {
      pauseAllPanelNpcs();
      return;
    }

    const candidates: HTMLElement[] = [];
    let nextCandidate: HTMLElement | null = null;
    for (const card of allCards) {
      const questId = card.dataset.questCard ?? "";
      const npc = asHtml(card.querySelector("[data-character-npc]"));
      if (!npc) continue;
      const isCompleted = completedIds.has(questId);
      const isVisible = !card.hidden;
      if (isCompleted || !isVisible) {
        dispatchNpcEvent(npc, "npc-stage:set-paused", { paused: true });
        continue;
      }
      dispatchNpcEvent(npc, "npc-stage:set-paused", { paused: false });
      if (card.dataset.questNext === "true" && !nextCandidate) {
        nextCandidate = npc;
      } else {
        candidates.push(npc);
      }
    }

    const promoteList = nextCandidate ? [nextCandidate, ...candidates] : candidates;
    for (let i = 0; i < Math.min(MAX_PROMOTED_STAGES, promoteList.length); i += 1) {
      dispatchNpcEvent(promoteList[i]!, "npc-stage:promote");
    }
  };

  const applyFilter = (nextFilter: QuestFilter, shouldSyncNpcs = true) => {
    activeFilter = nextFilter;
    for (const btn of filterButtons) {
      const matches = btn.dataset.questFilter === activeFilter;
      btn.setAttribute("aria-pressed", matches ? "true" : "false");
    }

    let visibleCount = 0;
    for (const card of generalCards) {
      const questId = card.dataset.questCard ?? "";
      const isDone = completedIds.has(questId);
      const show =
        activeFilter === "all" ||
        (activeFilter === "completed" && isDone) ||
        (activeFilter === "available" && !isDone);
      card.hidden = !show;
      if (show) visibleCount += 1;
    }

    for (const section of sections) {
      const sectionVisible = [...section.querySelectorAll<HTMLElement>(".acct-quest-grid [data-quest-card]")]
        .some((card) => !card.hidden);
      section.hidden = !sectionVisible;
    }

    if (emptyEl) {
      if (visibleCount === 0) {
        emptyEl.hidden = false;
        emptyEl.textContent =
          activeFilter === "completed"
            ? "No completed quests yet. Pick any Hero Agent quest above to earn your first badge."
            : `Every general community quest is completed. All ${GENERAL_QUEST_TOTAL} badges earned.`;
      } else {
        emptyEl.hidden = true;
        emptyEl.textContent = "";
      }
    }

    if (shouldSyncNpcs) syncNpcStatesAndPromote();
  };

  const updateCounts = (generalDone: number, mainDone: number) => {
    const remaining = Math.max(0, GENERAL_QUEST_TOTAL - generalDone);
    const pct = Math.round((generalDone / GENERAL_QUEST_TOTAL) * 100);

    const summary = asHtml(root.querySelector("[data-quests-summary]"));
    const mainSummary = asHtml(root.querySelector("[data-main-quests-summary]"));
    const pctEl = asHtml(root.querySelector("[data-quests-pct]"));
    const bar = asHtml(root.querySelector("[data-quests-bar]"));
    const fill = asHtml(root.querySelector("[data-quests-fill]"));
    const earnedCount = asHtml(root.querySelector("[data-badges-earned-count]"));

    if (summary) summary.textContent = `${generalDone} of ${GENERAL_QUEST_TOTAL} general community quests completed`;
    if (mainSummary) mainSummary.textContent = `Main Storyline: ${mainDone} of ${MAIN_QUEST_TOTAL}`;
    if (pctEl) pctEl.textContent = `${pct}%`;
    if (bar) bar.setAttribute("aria-valuenow", String(generalDone));
    if (fill) fill.style.width = `${pct}%`;
    if (earnedCount) earnedCount.textContent = `${generalDone} of ${GENERAL_QUEST_TOTAL} badges earned`;

    const allCount = asHtml(root.querySelector('[data-quest-count="all"]'));
    const availCount = asHtml(root.querySelector('[data-quest-count="available"]'));
    const doneCount = asHtml(root.querySelector('[data-quest-count="completed"]'));
    if (allCount) allCount.textContent = String(GENERAL_QUEST_TOTAL);
    if (availCount) availCount.textContent = String(remaining);
    if (doneCount) doneCount.textContent = String(generalDone);
  };

  const applyQuests = (quests: QuestEntry[]) => {
    completedIds.clear();
    const seen = new Map<string, QuestEntry>();
    for (const q of quests) {
      if (!isValidQuestId(q.quest_id)) continue;
      seen.set(q.quest_id, q);
      if (q.completed) completedIds.add(q.quest_id);
    }

    const mainDone = MAIN_QUESTS.filter((q) => completedIds.has(q.id)).length;
    const nextMainQuestId = MAIN_QUESTS.find((q) => !completedIds.has(q.id))?.id ?? null;

    let generalDone = 0;
    for (const id of completedIds) {
      if (id !== FOUNDERS_GUILD_QUEST.id) generalDone += 1;
    }

    for (const card of allCards) {
      delete card.dataset.questNext;
    }

    for (const [questId, card] of cardById.entries()) {
      const q = seen.get(questId);
      const done = Boolean(q?.completed);
      const isNextMain = !done && questId === nextMainQuestId;

      card.dataset.questState = done ? "completed" : "available";
      if (isNextMain) card.dataset.questNext = "true";
      else delete card.dataset.questNext;

      const stageWrap = stageById.get(questId) ?? null;
      const earnedWrap = earnedById.get(questId) ?? null;
      const badge = badgeById.get(questId) ?? null;
      const dateEl = dateById.get(questId) ?? null;
      const shelfBtn = shelfById.get(questId) ?? null;

      if (stageWrap) {
        stageWrap.hidden = done;
        if (done) {
          dispatchNpcEvent(asHtml(stageWrap.querySelector("[data-character-npc]")), "npc-stage:set-paused", {
            paused: true,
          });
        }
      }
      if (earnedWrap) {
        earnedWrap.hidden = !done;
      }

      if (badge) {
        if (done) {
          badge.textContent = "Completed";
          badge.className = "hall-badge hall-badge--pine";
        } else if (isNextMain) {
          badge.textContent = "Next Quest";
          badge.className = "hall-badge hall-badge--gold";
        } else {
          badge.textContent = questId === FOUNDERS_GUILD_QUEST.id ? "Not completed" : "Available";
          badge.className = "hall-badge";
        }
      }
      if (dateEl) {
        if (done && q?.completed_at) {
          dateEl.textContent = `Completed ${formatDate(q.completed_at)}`;
          dateEl.hidden = false;
        } else {
          dateEl.hidden = true;
        }
      }

      for (const btn of completeBtnsById.get(questId) ?? []) {
        if (done) {
          btn.disabled = true;
          btn.textContent = "Badge earned";
        } else {
          btn.disabled = false;
          btn.textContent = baseCompleteLabels.get(btn) ?? "Mark complete";
        }
      }

      if (shelfBtn) {
        shelfBtn.dataset.badgeEarned = String(done);
        const baseLabel = baseShelfLabels.get(questId) ?? questId;
        shelfBtn.setAttribute("aria-label", `${baseLabel} (${done ? "Earned" : "Available"})`);
      }
    }

    updateCounts(generalDone, mainDone);
    applyFilter(activeFilter, true);
  };

  const setActive = (active: boolean) => {
    panelActive = active;
    syncNpcStatesAndPromote();
  };

  const filterListeners: Array<{ btn: HTMLButtonElement; handler: () => void }> = [];
  for (const btn of filterButtons) {
    const handler = () => {
      const value = btn.dataset.questFilter;
      if (value === "all" || value === "available" || value === "completed") {
        applyFilter(value, true);
      }
    };
    btn.addEventListener("click", handler);
    filterListeners.push({ btn, handler });
  }

  const shelfListeners: Array<{ btn: HTMLButtonElement; handler: () => void }> = [];
  for (const btn of shelfButtons) {
    const handler = () => {
      const questId = btn.dataset.shelfBadge;
      if (!questId || !isValidQuestId(questId)) return;
      const card = cardById.get(questId);
      if (!card) return;
      if (card.hidden && questId !== FOUNDERS_GUILD_QUEST.id) {
        applyFilter("all", true);
      }
      card.scrollIntoView?.({ behavior: reduceMotion ? "auto" : "smooth", block: "center" });
      card.dataset.questHighlight = "true";
      const prevTimer = highlightTimers.get(card);
      if (prevTimer !== undefined) window.clearTimeout(prevTimer);
      const timer = window.setTimeout(() => {
        delete card.dataset.questHighlight;
        highlightTimers.delete(card);
      }, HIGHLIGHT_MS);
      highlightTimers.set(card, timer);

      if (!completedIds.has(questId) && panelActive && !userPaused && !reduceMotion) {
        const npc = asHtml(card.querySelector("[data-character-npc]"));
        dispatchNpcEvent(npc, "npc-stage:set-paused", { paused: false });
        dispatchNpcEvent(npc, "npc-stage:promote");
      }
    };
    btn.addEventListener("click", handler);
    shelfListeners.push({ btn, handler });
  }

  const handleMotionToggle = () => {
    if (reduceMotion) return;
    userPaused = !userPaused;
    syncMotionToggleUi();
    syncNpcStatesAndPromote();
  };
  motionToggle?.addEventListener("click", handleMotionToggle);

  const handleMotionChange = (event: { matches: boolean }) => {
    reduceMotion = event.matches;
    syncMotionToggleUi();
    syncNpcStatesAndPromote();
  };
  motionQuery.addEventListener?.("change", handleMotionChange);

  syncMotionToggleUi();
  updateCounts(0, 0);

  return {
    applyQuests,
    setActive,
    destroy() {
      for (const { btn, handler } of filterListeners) btn.removeEventListener("click", handler);
      for (const { btn, handler } of shelfListeners) btn.removeEventListener("click", handler);
      motionToggle?.removeEventListener("click", handleMotionToggle);
      motionQuery.removeEventListener?.("change", handleMotionChange);
      for (const [card, timer] of highlightTimers.entries()) {
        window.clearTimeout(timer);
        delete card.dataset.questHighlight;
      }
      highlightTimers.clear();
    },
  };
}
