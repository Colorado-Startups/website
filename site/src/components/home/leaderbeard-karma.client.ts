// Client hydration for Leaderbeard's 7 Karma Quests on homepage Band 3.
// Strictly gated on cs_logged_in=1 so anonymous visitors trigger 0 Worker calls.
// Zero external imports so up-front JS stays minimal.

import { hasLoggedInCookie } from "../ui/header/account-slot";
import { KARMA_QUESTS } from "./leaderbeard-karma";

interface QuestListEntry {
  quest_id: string;
  completed: boolean;
  completed_at: string | null;
}

export interface LeaderbeardKarmaDeps {
  cookie?: string;
  fetchImpl?: typeof fetch;
}

const KARMA_IDS: ReadonlySet<string> = new Set(KARMA_QUESTS.map((q) => q.id));

export async function initLeaderbeardKarma(
  root: ParentNode = document,
  deps: LeaderbeardKarmaDeps = {},
): Promise<boolean> {
  const section = root.querySelector("[data-leaderbeard-karma]");
  if (!(section instanceof HTMLElement)) return false;
  if (!hasLoggedInCookie(deps.cookie)) return false;

  const fetchFn = deps.fetchImpl ?? (typeof fetch === "function" ? fetch : undefined);
  if (!fetchFn) return false;

  let res: Response;
  try {
    res = await fetchFn("/api/quests/list", {
      credentials: "same-origin",
      headers: { Accept: "application/json" },
    });
  } catch {
    return false;
  }
  if (!res.ok) return false;

  let payload: { quests?: QuestListEntry[] };
  try {
    payload = (await res.json()) as { quests?: QuestListEntry[] };
  } catch {
    return false;
  }
  if (!Array.isArray(payload.quests)) return false;

  const completed = new Set<string>();
  for (const entry of payload.quests) {
    if (entry && entry.completed === true && KARMA_IDS.has(entry.quest_id)) {
      completed.add(entry.quest_id);
    }
  }

  for (const q of KARMA_QUESTS) {
    const done = completed.has(q.id);
    const card = section.querySelector(`[data-karma-quest-card="${q.id}"]`);
    const badge = section.querySelector(`[data-karma-quest-status="${q.id}"]`);
    if (card instanceof HTMLElement) {
      card.dataset.questState = done ? "completed" : "pending";
    }
    if (badge instanceof HTMLElement) {
      badge.textContent = done ? "Completed" : "Start Quest";
      badge.className = done
        ? "hall-badge hall-badge--pine"
        : "btn btn--gold karma-quest-card__quest-btn";
      if (done) {
        badge.setAttribute("aria-label", `${q.label} quest completed`);
      } else {
        badge.setAttribute("aria-label", badge.dataset.startLabel ?? `Start ${q.label} quest`);
      }
    }
  }

  const total = KARMA_QUESTS.length;
  const doneCount = completed.size;
  const pct = Math.round((doneCount / total) * 100);
  const progress = section.querySelector("[data-karma-quests-progress]");
  const bar = section.querySelector("[data-karma-quests-bar]");
  const fill = section.querySelector("[data-karma-quests-fill]");
  if (progress instanceof HTMLElement) {
    progress.textContent = `${doneCount} of ${total} karma quests completed`;
  }
  if (bar instanceof HTMLElement) {
    bar.setAttribute("aria-valuenow", String(doneCount));
  }
  if (fill instanceof HTMLElement) {
    fill.style.width = `${pct}%`;
  }
  return true;
}

export function autoInitLeaderbeardKarma(): void {
  if (typeof document === "undefined") return;
  void initLeaderbeardKarma(document);
}
