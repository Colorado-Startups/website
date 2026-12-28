// Client controller for the 6 homepage quest bands (Resourzeus, Perkules for
// Perks, Calendriel, Linken, Perkules for Credit Programs, and Webseidon MCP).
// Hydrates server-verified quest completion badges only when signed in; zero
// client-side self-reporting or localStorage quest persistence.
import { fetchSessionQuests } from "../../lib/auth/session-client";
import { clearLoggedInCookie, hasLoggedInCookie } from "../ui/header/account-slot";

export interface HomeQuestBandDeps {
  cookie?: string;
  fetchImpl?: typeof fetch;
  storage?: Storage | null;
}

type BandVisualState = "pending" | "completed";

function applyBandState(band: HTMLElement, state: BandVisualState, noteText?: string): void {
  const questId = band.dataset.homeQuestBand ?? "";
  band.dataset.questState = state;

  const badge = band.querySelector(`[data-home-quest-status="${questId}"]`);
  const note = band.querySelector(`[data-home-quest-note="${questId}"]`);

  if (badge instanceof HTMLElement) {
    if (state === "completed") {
      badge.hidden = false;
      badge.textContent = "Completed";
      badge.className = "hall-badge hall-badge--pine";
    } else {
      badge.hidden = true;
      badge.textContent = "";
      badge.className = "hall-badge";
    }
  }

  if (note instanceof HTMLElement) {
    if (noteText !== undefined) {
      note.textContent = noteText;
    } else if (state === "completed") {
      note.textContent = "Quest verified on your account.";
    } else {
      note.textContent = "";
    }
  }
}

export async function initHomeQuestBands(
  root: ParentNode = document,
  deps: HomeQuestBandDeps = {},
): Promise<() => void> {
  const allBands: HTMLElement[] = [];
  for (const node of root.querySelectorAll("[data-home-quest-band]")) {
    if (node instanceof HTMLElement && node.dataset.homeQuestInit !== "true") {
      allBands.push(node);
    }
  }
  if (allBands.length === 0) return () => undefined;

  const bandById = new Map<string, HTMLElement>();
  const cleanups: Array<() => void> = [];

  for (const band of allBands) {
    band.dataset.homeQuestInit = "true";
    const questId = band.dataset.homeQuestBand ?? "";
    if (questId) bandById.set(questId, band);
    cleanups.push(() => {
      delete band.dataset.homeQuestInit;
    });
  }

  if (hasLoggedInCookie(deps.cookie)) {
    const questsRes = await fetchSessionQuests({
      cookie: deps.cookie,
      fetchImpl: deps.fetchImpl,
    });
    if (questsRes.status === 401) {
      if (deps.cookie === undefined) clearLoggedInCookie();
    } else if (questsRes.ok) {
      const completed = new Set<string>();
      for (const entry of questsRes.quests) {
        if (entry && entry.completed === true && bandById.has(entry.quest_id)) {
          completed.add(entry.quest_id);
        }
      }
      for (const [questId, band] of bandById.entries()) {
        applyBandState(band, completed.has(questId) ? "completed" : "pending");
      }
    }
  }

  return () => {
    for (const fn of cleanups) fn();
  };
}

export function autoInitHomeQuestBands(): void {
  if (typeof document === "undefined") return;
  void initHomeQuestBands(document);
}
