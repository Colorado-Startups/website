// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { initCharacterNpcs } from "../../../src/components/colympus/npc-stage.client";
import { initQuestGivers } from "../../../src/components/colympus/quest-giver.client";
import { initLeaderbeardKarma } from "../../../src/components/home/leaderbeard-karma.client";
import {
  activeWebglSlotCount,
  MAX_ACTIVE_WEBGL_CONTEXTS,
  resetWebglPoolForTests,
} from "../../../src/lib/three/webgl-pool";

function makeKarmaDom(): Document {
  return new DOMParser().parseFromString(
    `<section data-leaderbeard-karma>
      <strong data-karma-quests-progress>0 of 5 karma quests completed</strong>
      <div role="progressbar" aria-valuenow="0" data-karma-quests-bar>
        <div data-karma-quests-fill style="width: 0%;"></div>
      </div>
      <ul>
        <li data-karma-quest-card="karma_startups" data-quest-state="pending"><span class="hall-badge" data-karma-quest-status="karma_startups">Pending</span></li>
        <li data-karma-quest-card="karma_investors" data-quest-state="pending"><span class="hall-badge" data-karma-quest-status="karma_investors">Pending</span></li>
        <li data-karma-quest-card="karma_mentors" data-quest-state="pending"><span class="hall-badge" data-karma-quest-status="karma_mentors">Pending</span></li>
        <li data-karma-quest-card="karma_sponsors" data-quest-state="pending"><span class="hall-badge" data-karma-quest-status="karma_sponsors">Pending</span></li>
        <li data-karma-quest-card="karma_contributors" data-quest-state="pending"><span class="hall-badge" data-karma-quest-status="karma_contributors">Pending</span></li>
      </ul>
    </section>`,
    "text/html",
  );
}

describe("initLeaderbeardKarma", () => {
  it("makes zero network calls when cs_logged_in cookie is absent", async () => {
    const doc = makeKarmaDom();
    const fetchImpl = vi.fn();
    const ok = await initLeaderbeardKarma(doc, { cookie: "", fetchImpl: fetchImpl as unknown as typeof fetch });
    expect(ok).toBe(false);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("hydrates pending and completed status from /api/quests/list when cs_logged_in=1", async () => {
    const doc = makeKarmaDom();
    const fetchImpl = vi.fn(async () =>
      new Response(
        JSON.stringify({
          quests: [
            { quest_id: "karma_startups", completed: true, completed_at: "2026-12-24T00:00:00Z" },
            { quest_id: "karma_sponsors", completed: true, completed_at: "2026-12-24T00:00:00Z" },
            { quest_id: "karma_investors", completed: false, completed_at: null },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
    const ok = await initLeaderbeardKarma(doc, {
      cookie: "cs_logged_in=1",
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(ok).toBe(true);
    expect(fetchImpl).toHaveBeenCalledWith("/api/quests/list", {
      credentials: "same-origin",
      headers: { Accept: "application/json" },
    });
    expect(doc.querySelector('[data-karma-quest-card="karma_startups"]')?.getAttribute("data-quest-state")).toBe("completed");
    expect(doc.querySelector('[data-karma-quest-status="karma_startups"]')?.textContent).toBe("Completed");
    expect(doc.querySelector('[data-karma-quest-status="karma_startups"]')?.className).toBe("hall-badge hall-badge--pine");
    expect(doc.querySelector('[data-karma-quest-card="karma_investors"]')?.getAttribute("data-quest-state")).toBe("pending");
    expect(doc.querySelector('[data-karma-quest-status="karma_investors"]')?.textContent).toBe("Pending");
    expect(doc.querySelector("[data-karma-quests-progress]")?.textContent).toBe("2 of 5 karma quests completed");
    expect(doc.querySelector("[data-karma-quests-bar]")?.getAttribute("aria-valuenow")).toBe("2");
    expect(doc.querySelector<HTMLElement>("[data-karma-quests-fill]")?.style.width).toBe("40%");
  });

  it("fails silently on 401 or network error", async () => {
    const doc = makeKarmaDom();
    const unauthorized = await initLeaderbeardKarma(doc, {
      cookie: "cs_logged_in=1",
      fetchImpl: (async () => new Response("{}", { status: 401 })) as typeof fetch,
    });
    expect(unauthorized).toBe(false);
    expect(doc.querySelector("[data-karma-quests-progress]")?.textContent).toBe("0 of 5 karma quests completed");

    const networkErr = await initLeaderbeardKarma(doc, {
      cookie: "cs_logged_in=1",
      fetchImpl: (async () => {
        throw new Error("offline");
      }) as typeof fetch,
    });
    expect(networkErr).toBe(false);
  });
});

describe("shared WebGL context pool across CharacterNpcStage and ColympusQuestBanner", () => {
  beforeEach(() => resetWebglPoolForTests());
  afterEach(() => resetWebglPoolForTests());

  it("caps simultaneous active WebGL contexts at 2 across Hero, Leaderbeard, and QuestBanner", async () => {
    expect(MAX_ACTIVE_WEBGL_CONTEXTS).toBe(2);
    const doc = new DOMParser().parseFromString(
      `<div>
        <div data-character-npc="gameia" data-npc-instance="home-hero">
          <a data-npc-open data-npc-model="/art/quests/gameia.glb"><canvas class="npc-stage__canvas"></canvas></a>
        </div>
        <div data-character-npc="leaderbeard" data-npc-instance="home-leaderbeard">
          <a data-npc-open data-npc-model="/art/quests/leaderbeard.glb"><canvas class="npc-stage__canvas"></canvas></a>
        </div>
        <aside data-colympus-quest="home" data-colympus-character="gameia">
          <button class="quest-stage" data-quest-open data-quest-model="/art/quests/gameia.glb"><canvas class="quest-stage__canvas"></canvas></button>
        </aside>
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
            dispose: () => {
              active.delete(key);
            },
          };
        },
      }),
    });

    const disposeQuests = initQuestGivers(doc, {
      matchMedia: () => ({ matches: false }),
      hasWebGL: () => true,
      createObserver: makeObserver,
      loadStage3D: async () => ({
        mountQuestStage3D: async (el: HTMLElement) => {
          const key = "quest:home";
          el.dataset.quest3dReady = "true";
          active.add(key);
          maxObserved = Math.max(maxObserved, active.size);
          return {
            setPointer: vi.fn(),
            greet: vi.fn(),
            setVisible: vi.fn(),
            dispose: () => {
              active.delete(key);
            },
          };
        },
      }),
    });

    const [heroStage, lbStage] = [...doc.querySelectorAll<HTMLElement>("[data-npc-model]")];
    const questStage = doc.querySelector<HTMLElement>("[data-quest-model]")!;
    const flush = async () => {
      for (let i = 0; i < 12; i += 1) await Promise.resolve();
    };

    observers[0]!([{ target: heroStage!, isIntersecting: true }]);
    await flush();
    observers[0]!([{ target: lbStage!, isIntersecting: true }]);
    await flush();
    expect(active.size).toBe(2);
    expect(activeWebglSlotCount()).toBe(2);

    // Scroll Hero out of view, then intersect QuestBanner -> Hero evicted, cap stays <= 2.
    observers[0]!([{ target: heroStage!, isIntersecting: false }]);
    observers[1]!([{ target: questStage, isIntersecting: true }]);
    await flush();

    expect(maxObserved).toBeLessThanOrEqual(2);
    expect(active.size).toBe(2);
    expect(activeWebglSlotCount()).toBe(2);
    expect(active.has("npc:home-hero")).toBe(false);
    expect(active.has("npc:home-leaderbeard")).toBe(true);
    expect(active.has("quest:home")).toBe(true);

    disposeNpcs();
    disposeQuests();
    expect(active.size).toBe(0);
    expect(activeWebglSlotCount()).toBe(0);
  });
});
