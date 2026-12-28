// Client controller for the 6 homepage quest bands (Resourzeus, Perkules for
// Perks, Calendriel, Linken, Perkules for Credit Programs, and Webseidon MCP).
// Clicking the single primary CTA naturally navigates while recording quest
// completion automatically: localStorage for guests (zero Worker calls) and a
// keepalive POST to /api/quests/complete when signed in. Zero third-party imports.
import {
  persistGuestQuest,
  readGuestQuests,
  removeGuestQuests,
  syncGuestQuestsToAccount,
} from "../../lib/community/guest-quests";
import { clearLoggedInCookie, hasLoggedInCookie } from "../ui/header/account-slot";

interface QuestListEntry {
  quest_id: string;
  completed: boolean;
  completed_at: string | null;
}

export interface HomeQuestBandDeps {
  cookie?: string;
  fetchImpl?: typeof fetch;
  storage?: Storage | null;
}

type BandVisualState = "pending" | "saved-local" | "completed";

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
    } else if (state === "saved-local") {
      badge.hidden = false;
      badge.textContent = "Saved on device";
      badge.className = "hall-badge hall-badge--gold";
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
      note.textContent = "Quest synced to your account.";
    } else if (state === "saved-local") {
      note.textContent = "Saved on this device. Sign in to sync this quest to your account.";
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
  const fetchFn = deps.fetchImpl ?? (typeof fetch === "function" ? fetch : undefined);

  const hydrateFromGuestStorage = () => {
    const saved = new Set(readGuestQuests(deps.storage));
    for (const band of allBands) {
      const questId = band.dataset.homeQuestBand ?? "";
      if (saved.has(questId)) {
        applyBandState(band, "saved-local");
      }
    }
  };

  for (const band of allBands) {
    band.dataset.homeQuestInit = "true";
    const questId = band.dataset.homeQuestBand ?? "";
    if (!questId) continue;
    bandById.set(questId, band);

    const ctas: HTMLElement[] = [];
    for (const node of band.querySelectorAll(`[data-home-quest-cta="${questId}"]`)) {
      if (node instanceof HTMLElement) ctas.push(node);
    }

    if (ctas.length > 0) {
      let inFlight = false;

      const onActivate = () => {
        if (band.dataset.questState === "completed" || inFlight) return;
        const loggedIn = hasLoggedInCookie(deps.cookie);

        if (!loggedIn || !fetchFn) {
          const saved = persistGuestQuest(questId, deps.storage);
          if (saved.persisted) {
            applyBandState(band, "saved-local");
          } else {
            applyBandState(
              band,
              "pending",
              "Browser storage is unavailable, so this quest was not saved on this device.",
            );
          }
          return;
        }

        inFlight = true;
        const note = band.querySelector(`[data-home-quest-note="${questId}"]`);
        if (note instanceof HTMLElement) {
          note.textContent = "Recording quest...";
        }

        void (async () => {
          let res: Response;
          try {
            res = await fetchFn("/api/quests/complete", {
              method: "POST",
              credentials: "same-origin",
              keepalive: true,
              headers: { "Content-Type": "application/json", Accept: "application/json" },
              body: JSON.stringify({ quest_id: questId }),
            });
          } catch {
            if (note instanceof HTMLElement) {
              note.textContent = "Could not record quest right now. Try again shortly.";
            }
            return;
          } finally {
            inFlight = false;
          }

          if (res.ok) {
            removeGuestQuests([questId], deps.storage);
            applyBandState(band, "completed", "Quest completed and synced to your account.");
            return;
          }

          if (res.status === 401) {
            if (deps.cookie === undefined) clearLoggedInCookie();
            const saved = persistGuestQuest(questId, deps.storage);
            if (saved.persisted) {
              applyBandState(band, "saved-local", "Session expired. Saved on this device; sign in to sync.");
            } else {
              applyBandState(
                band,
                "pending",
                "Session expired and browser storage is unavailable, so this quest was not saved.",
              );
            }
            return;
          }

          if (note instanceof HTMLElement) {
            note.textContent =
              res.status === 429
                ? "Too many attempts. Try again in a minute."
                : "Could not record quest right now. Try again shortly.";
          }
        })();
      };

      const onAuxClick = (event: Event) => {
        if ((event as MouseEvent).button === 1) {
          onActivate();
        }
      };

      for (const cta of ctas) {
        cta.addEventListener("click", onActivate);
        cta.addEventListener("auxclick", onAuxClick);
      }
      cleanups.push(() => {
        for (const cta of ctas) {
          cta.removeEventListener("click", onActivate);
          cta.removeEventListener("auxclick", onAuxClick);
        }
        delete band.dataset.homeQuestInit;
      });
    } else {
      cleanups.push(() => {
        delete band.dataset.homeQuestInit;
      });
    }
  }

  if (!hasLoggedInCookie(deps.cookie)) {
    hydrateFromGuestStorage();
  } else if (fetchFn) {
    const syncRes = await syncGuestQuestsToAccount({
      storage: deps.storage,
      fetchImpl: fetchFn,
      cookie: deps.cookie,
    });
    if (syncRes.unauthorized) {
      if (deps.cookie === undefined) clearLoggedInCookie();
      hydrateFromGuestStorage();
      return () => {
        for (const fn of cleanups) fn();
      };
    }

    let res: Response | null = null;
    try {
      res = await fetchFn("/api/quests/list", {
        credentials: "same-origin",
        headers: { Accept: "application/json" },
      });
    } catch {
      hydrateFromGuestStorage();
    }

    if (res) {
      if (res.status === 401) {
        if (deps.cookie === undefined) clearLoggedInCookie();
        hydrateFromGuestStorage();
      } else if (res.ok) {
        let payload: { quests?: QuestListEntry[] } | null = null;
        try {
          payload = (await res.json()) as { quests?: QuestListEntry[] };
        } catch {
          payload = null;
        }
        if (payload && Array.isArray(payload.quests)) {
          const completed = new Set<string>();
          for (const entry of payload.quests) {
            if (entry && entry.completed === true && bandById.has(entry.quest_id)) {
              completed.add(entry.quest_id);
            }
          }
          const saved = new Set(readGuestQuests(deps.storage));
          for (const [questId, band] of bandById.entries()) {
            if (completed.has(questId)) {
              applyBandState(band, "completed");
            } else if (saved.has(questId)) {
              applyBandState(band, "saved-local");
            }
          }
        } else {
          hydrateFromGuestStorage();
        }
      } else {
        hydrateFromGuestStorage();
      }
    }
  } else {
    hydrateFromGuestStorage();
  }

  return () => {
    for (const fn of cleanups) fn();
  };
}

export function autoInitHomeQuestBands(): void {
  if (typeof document === "undefined") return;
  void initHomeQuestBands(document);
}
