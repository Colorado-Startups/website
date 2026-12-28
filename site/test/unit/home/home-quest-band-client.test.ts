// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { initCharacterNpcs } from "../../../src/components/colympus/npc-stage.client";
import { initHomeQuestBands } from "../../../src/components/home/home-quest-band.client";
import {
  GUEST_QUESTS_STORAGE_KEY,
  GUEST_SYNCABLE_QUEST_IDS,
  persistGuestQuest,
  readGuestQuests,
  saveGuestQuest,
  syncGuestQuestsToAccount,
} from "../../../src/lib/community/guest-quests";
import { QUEST_CATALOG } from "../../../src/lib/community/quests-catalog";
import {
  activeWebglSlotCount,
  MAX_ACTIVE_WEBGL_CONTEXTS,
  resetWebglPoolForTests,
} from "../../../src/lib/three/webgl-pool";
import { VALID_QUEST_IDS } from "../../../worker/lib/auth";

const BAND_IDS = [
  "explore_resources",
  "explore_perks",
  "explore_events",
  "join_linkedin_group",
  "explore_credit_programs",
  "connect_mcp",
] as const;

function makeBandsDom(): Document {
  const html = BAND_IDS.map(
    (id) => `<section data-home-quest-band="${id}" data-quest-state="pending">
      <dialog><a href="/example/${id}/" class="btn btn--gold npc-parchment__accept" data-home-quest-cta="${id}">Accept Quest</a></dialog>
      <span class="hall-badge" data-home-quest-status="${id}" hidden></span>
      <a href="/example/${id}/" class="btn btn--gold hq-band__cta" data-home-quest-cta="${id}">Start Quest</a>
      <p data-home-quest-note="${id}" role="status"></p>
    </section>`,
  ).join("");
  const doc = new DOMParser().parseFromString(`<div>${html}</div>`, "text/html");
  for (const a of doc.querySelectorAll<HTMLAnchorElement>("a[data-home-quest-cta]")) {
    a.addEventListener("click", (event) => event.preventDefault());
  }
  return doc;
}

function makeMemoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear() {
      data.clear();
    },
    getItem(key: string) {
      return data.get(key) ?? null;
    },
    key(index: number) {
      return [...data.keys()][index] ?? null;
    },
    removeItem(key: string) {
      data.delete(key);
    },
    setItem(key: string, value: string) {
      data.set(key, String(value));
    },
  };
}

describe("quest catalog enforces server-verified completion only", () => {
  it("disables guest self-report syncing for every quest in QUEST_CATALOG", () => {
    expect(GUEST_SYNCABLE_QUEST_IDS).toEqual([]);
    const catalogIds = QUEST_CATALOG.map((q) => q.id).sort();
    expect(catalogIds).toEqual([...VALID_QUEST_IDS].sort());
    expect(QUEST_CATALOG.every((q) => q.verification === "server_action")).toBe(true);
    expect(QUEST_CATALOG.every((q) => q.guestSyncable === false)).toBe(true);
  });

  it("refuses to persist or sync forged guest quest IDs in localStorage", async () => {
    const store = makeMemoryStorage();
    expect(persistGuestQuest("explore_perks", store)).toEqual({ quests: [], persisted: false });
    expect(saveGuestQuest("join_linkedin_group", store)).toEqual([]);
    expect(readGuestQuests(store)).toEqual([]);

    store.setItem(GUEST_QUESTS_STORAGE_KEY, JSON.stringify(["explore_perks", "explore_events"]));
    expect(readGuestQuests(store)).toEqual([]);

    const fetchImpl = vi.fn();
    expect(
      await syncGuestQuestsToAccount({
        storage: store,
        ignoreCookieHint: true,
        fetchImpl: fetchImpl as typeof fetch,
      }),
    ).toEqual({ synced: [], failed: [] });
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});

describe("initHomeQuestBands", () => {
  it("makes zero network calls and writes zero localStorage entries for guests clicking CTAs", async () => {
    const store = makeMemoryStorage();
    const fetchImpl = vi.fn();
    const doc = makeBandsDom();
    const cleanup = await initHomeQuestBands(doc, {
      cookie: "",
      storage: store,
      fetchImpl: fetchImpl as typeof fetch,
    });

    for (const id of BAND_IDS) {
      doc.querySelector<HTMLAnchorElement>(`[data-home-quest-cta="${id}"]`)!.click();
    }
    await Promise.resolve();

    expect(fetchImpl).not.toHaveBeenCalled();
    expect(store.getItem(GUEST_QUESTS_STORAGE_KEY)).toBeNull();
    for (const id of BAND_IDS) {
      expect(doc.querySelector(`[data-home-quest-band="${id}"]`)?.getAttribute("data-quest-state")).toBe("pending");
    }
    cleanup();
  });

  it("hydrates completed badges strictly from /api/quests/list and never posts /api/quests/complete", async () => {
    const completed = new Set<string>(["explore_resources", "connect_mcp"]);
    const fetchImpl = vi.fn(async (url: string) => {
      if (url === "/api/quests/list") {
        return new Response(
          JSON.stringify({
            quests: BAND_IDS.map((id) => ({
              quest_id: id,
              completed: completed.has(id),
              completed_at: completed.has(id) ? "2026-12-28T00:00:00Z" : null,
            })),
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      throw new Error(`Unexpected fetch: ${url}`);
    });

    const doc = makeBandsDom();
    const cleanup = await initHomeQuestBands(doc, {
      cookie: "cs_logged_in=1",
      fetchImpl: fetchImpl as typeof fetch,
    });

    expect(fetchImpl.mock.calls.filter(([u]) => u === "/api/quests/list")).toHaveLength(1);
    expect(doc.querySelector('[data-home-quest-band="explore_resources"]')?.getAttribute("data-quest-state")).toBe("completed");
    expect(doc.querySelector('[data-home-quest-band="connect_mcp"]')?.getAttribute("data-quest-state")).toBe("completed");
    expect(doc.querySelector('[data-home-quest-status="connect_mcp"]')?.textContent).toBe("Completed");
    expect(doc.querySelector('[data-home-quest-band="explore_events"]')?.getAttribute("data-quest-state")).toBe("pending");

    doc.querySelector<HTMLAnchorElement>('[data-home-quest-cta="explore_events"]')!.click();
    await new Promise((r) => setTimeout(r, 0));
    expect(fetchImpl.mock.calls.filter(([u]) => u === "/api/quests/complete")).toHaveLength(0);
    expect(doc.querySelector('[data-home-quest-band="explore_events"]')?.getAttribute("data-quest-state")).toBe("pending");
    cleanup();
  });
});

describe("shared WebGL pool cap across all 9 homepage NPCs (including both Perkules, both Gameia, and Webseidon MCP)", () => {
  beforeEach(() => resetWebglPoolForTests());
  afterEach(() => resetWebglPoolForTests());

  it("never exceeds MAX_ACTIVE_WEBGL_CONTEXTS = 3 when scrolling through all 9 stages", async () => {
    expect(MAX_ACTIVE_WEBGL_CONTEXTS).toBe(3);
    const npcInstances = [
      ["gameia", "home-hero"],
      ["leaderbeard", "home-leaderbeard"],
      ["resourzeus", "home-resourzeus"],
      ["perkules", "home-perkules-perks"],
      ["calendriel", "home-calendriel"],
      ["linken", "home-linken"],
      ["perkules", "home-perkules-programs"],
      ["webseidon", "home-mcp"],
      ["gameia", "home-colympus"],
    ] as const;

    const doc = new DOMParser().parseFromString(
      `<div>
        ${npcInstances
          .map(
            ([slug, inst]) => `<div data-character-npc="${slug}" data-npc-instance="${inst}">
              <a data-npc-open data-npc-model="/art/quests/${slug}.glb"><canvas class="npc-stage__canvas"></canvas></a>
            </div>`,
          )
          .join("")}
      </div>`,
      "text/html",
    );

    const active = new Set<string>();
    let maxObserved = 0;
    const observers: Array<(entries: Array<{ target: Element; isIntersecting: boolean }>) => void> = [];
    const makeObserver = (cb: (entries: Array<{ target: Element; isIntersecting: boolean }>) => void) => {
      observers.push(cb);
      return { observe: vi.fn(), unobserve: vi.fn(), disconnect: vi.fn() };
    };

    const disposeNpcs = initCharacterNpcs(doc, {
      matchMedia: () => ({ matches: false }),
      hasWebGL: () => true,
      createObserver: makeObserver,
      loadStage3D: async () => ({
        mountNpcStage3D: async (el: HTMLElement) => {
          const key = `npc:${el.closest("[data-npc-instance]")?.getAttribute("data-npc-instance")}`;
          el.dataset.npc3dReady = "true";
          active.add(key);
          maxObserved = Math.max(maxObserved, active.size);
          return {
            setPointer: vi.fn(),
            celebrate: vi.fn(),
            setVisible: vi.fn(),
            dispose: () => active.delete(key),
          };
        },
      }),
    });

    const stages = [...doc.querySelectorAll<HTMLElement>("[data-npc-model]")];
    const flush = async () => {
      for (let i = 0; i < 12; i += 1) await Promise.resolve();
    };

    for (let i = 0; i < stages.length; i += 1) {
      if (i > 0) {
        observers[0]!([{ target: stages[i - 1]!, isIntersecting: false }]);
      }
      observers[0]!([{ target: stages[i]!, isIntersecting: true }]);
      await flush();
      expect(maxObserved).toBeLessThanOrEqual(3);
      expect(activeWebglSlotCount()).toBeLessThanOrEqual(3);
    }

    observers[0]!([{ target: stages[7]!, isIntersecting: true }]);
    observers[0]!([{ target: stages[0]!, isIntersecting: true }]);
    await flush();
    expect(maxObserved).toBeLessThanOrEqual(3);
    expect(active.size).toBe(3);
    expect(activeWebglSlotCount()).toBe(3);
    expect(active.has("npc:home-hero")).toBe(true);
    expect(active.has("npc:home-mcp")).toBe(true);
    expect(active.has("npc:home-colympus")).toBe(true);

    disposeNpcs();
    expect(active.size).toBe(0);
    expect(activeWebglSlotCount()).toBe(0);
  });
});
