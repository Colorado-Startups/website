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
      <strong data-karma-quests-progress>0 of 7 karma quests completed</strong>
      <div role="progressbar" aria-valuenow="0" data-karma-quests-bar>
        <div data-karma-quests-fill style="width: 0%;"></div>
      </div>
      <ul>
        <li data-karma-quest-card="karma_startups" data-quest-state="pending"><span class="hall-badge" data-karma-quest-status="karma_startups" hidden></span><a class="btn btn--gold karma-quest-card__cta" href="/startups/#rate-karma" data-karma-quest-rate="karma_startups" aria-label="Rate Startups"><span>Rate</span> <span aria-hidden="true">→</span></a></li>
        <li data-karma-quest-card="karma_investors" data-quest-state="pending"><span class="hall-badge" data-karma-quest-status="karma_investors" hidden></span><a class="btn btn--gold karma-quest-card__cta" href="/investors/#rate-karma" data-karma-quest-rate="karma_investors" aria-label="Rate Investors"><span>Rate</span> <span aria-hidden="true">→</span></a></li>
        <li data-karma-quest-card="karma_angel_investors" data-quest-state="pending"><span class="hall-badge" data-karma-quest-status="karma_angel_investors" hidden></span><a class="btn btn--gold karma-quest-card__cta" href="/angel-investors/#rate-karma" data-karma-quest-rate="karma_angel_investors" aria-label="Rate Angels"><span>Rate</span> <span aria-hidden="true">→</span></a></li>
        <li data-karma-quest-card="karma_mentors" data-quest-state="pending"><span class="hall-badge" data-karma-quest-status="karma_mentors" hidden></span><a class="btn btn--gold karma-quest-card__cta" href="/mentors/#rate-karma" data-karma-quest-rate="karma_mentors" aria-label="Rate Mentors"><span>Rate</span> <span aria-hidden="true">→</span></a></li>
        <li data-karma-quest-card="karma_sponsors" data-quest-state="pending"><span class="hall-badge" data-karma-quest-status="karma_sponsors" hidden></span><a class="btn btn--gold karma-quest-card__cta" href="/sponsors/#rate-karma" data-karma-quest-rate="karma_sponsors" aria-label="Rate Sponsors"><span>Rate</span> <span aria-hidden="true">→</span></a></li>
        <li data-karma-quest-card="karma_economic_development" data-quest-state="pending"><span class="hall-badge" data-karma-quest-status="karma_economic_development" hidden></span><a class="btn btn--gold karma-quest-card__cta" href="/economic-development/#rate-karma" data-karma-quest-rate="karma_economic_development" aria-label="Rate Agencies"><span>Rate</span> <span aria-hidden="true">→</span></a></li>
        <li data-karma-quest-card="karma_contributors" data-quest-state="pending"><span class="hall-badge" data-karma-quest-status="karma_contributors" hidden></span><a class="btn btn--gold karma-quest-card__cta" href="/contributors/#rate-karma" data-karma-quest-rate="karma_contributors" aria-label="Rate Contributors"><span>Rate</span> <span aria-hidden="true">→</span></a></li>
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
      method: "GET",
      credentials: "same-origin",
      headers: { Accept: "application/json" },
    });
    expect(doc.querySelector('[data-karma-quest-card="karma_startups"]')?.getAttribute("data-quest-state")).toBe("completed");
    expect(doc.querySelector<HTMLElement>('[data-karma-quest-rate="karma_startups"]')?.hidden).toBe(false);
    expect(doc.querySelector<HTMLElement>('[data-karma-quest-status="karma_startups"]')?.hidden).toBe(false);
    expect(doc.querySelector('[data-karma-quest-status="karma_startups"]')?.textContent).toBe("Completed");
    expect(doc.querySelector('[data-karma-quest-status="karma_startups"]')?.className).toBe("hall-badge hall-badge--pine");
    expect(doc.querySelector('[data-karma-quest-card="karma_investors"]')?.getAttribute("data-quest-state")).toBe("pending");
    expect(doc.querySelector<HTMLElement>('[data-karma-quest-rate="karma_investors"]')?.hidden).toBe(false);
    expect(doc.querySelector('[data-karma-quest-rate="karma_investors"]')?.textContent).toBe("Rate →");
    expect(doc.querySelector('[data-karma-quest-rate="karma_investors"]')?.getAttribute("aria-label")).toBe("Rate Investors");
    expect(doc.querySelector<HTMLElement>('[data-karma-quest-status="karma_investors"]')?.hidden).toBe(true);
    expect(doc.querySelector("[data-karma-quests-progress]")?.textContent).toBe("2 of 7 karma quests completed");
    expect(doc.querySelector("[data-karma-quests-bar]")?.getAttribute("aria-valuenow")).toBe("2");
    expect(doc.querySelector<HTMLElement>("[data-karma-quests-fill]")?.style.width).toBe("29%");
  });

  it("fails silently on 401 or network error", async () => {
    const doc = makeKarmaDom();
    const unauthorized = await initLeaderbeardKarma(doc, {
      cookie: "cs_logged_in=1",
      fetchImpl: (async () => new Response("{}", { status: 401 })) as typeof fetch,
    });
    expect(unauthorized).toBe(false);
    expect(doc.querySelector("[data-karma-quests-progress]")?.textContent).toBe("0 of 7 karma quests completed");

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

  it("caps simultaneous active WebGL contexts at 3 across Hero, Leaderbeard, Resourzeus, and QuestBanner", async () => {
    expect(MAX_ACTIVE_WEBGL_CONTEXTS).toBe(3);
    const doc = new DOMParser().parseFromString(
      `<div>
        <div data-character-npc="gameia" data-npc-instance="home-hero">
          <a data-npc-open data-npc-model="/art/quests/gameia.glb"><canvas class="npc-stage__canvas"></canvas></a>
        </div>
        <div data-character-npc="leaderbeard" data-npc-instance="home-leaderbeard">
          <a data-npc-open data-npc-model="/art/quests/leaderbeard.glb"><canvas class="npc-stage__canvas"></canvas></a>
        </div>
        <div data-character-npc="resourzeus" data-npc-instance="home-resourzeus">
          <a data-npc-open data-npc-model="/art/quests/resourzeus.glb"><canvas class="npc-stage__canvas"></canvas></a>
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

    const [heroStage, lbStage, rzStage] = [...doc.querySelectorAll<HTMLElement>("[data-npc-model]")];
    const questStage = doc.querySelector<HTMLElement>("[data-quest-model]")!;
    const flush = async () => {
      for (let i = 0; i < 12; i += 1) await Promise.resolve();
    };

    observers[0]!([{ target: heroStage!, isIntersecting: true }]);
    await flush();
    observers[0]!([{ target: lbStage!, isIntersecting: true }]);
    await flush();
    observers[0]!([{ target: rzStage!, isIntersecting: true }]);
    await flush();
    expect(active.size).toBe(3);
    expect(activeWebglSlotCount()).toBe(3);

    // Scroll Hero out of view, then intersect QuestBanner -> Hero evicted, cap stays <= 3.
    observers[0]!([{ target: heroStage!, isIntersecting: false }]);
    observers[1]!([{ target: questStage, isIntersecting: true }]);
    await flush();

    expect(maxObserved).toBeLessThanOrEqual(3);
    expect(active.size).toBe(3);
    expect(activeWebglSlotCount()).toBe(3);
    expect(active.has("npc:home-hero")).toBe(false);
    expect(active.has("npc:home-leaderbeard")).toBe(true);
    expect(active.has("npc:home-resourzeus")).toBe(true);
    expect(active.has("quest:home")).toBe(true);

    disposeNpcs();
    disposeQuests();
    expect(active.size).toBe(0);
    expect(activeWebglSlotCount()).toBe(0);
  });

  function makeFourStageDoc() {
    return new DOMParser().parseFromString(
      `<div>
        <div data-character-npc="gameia" data-npc-instance="home-hero">
          <a data-npc-open data-npc-model="/art/quests/gameia.glb"><canvas class="npc-stage__canvas"></canvas></a>
        </div>
        <div data-character-npc="leaderbeard" data-npc-instance="home-leaderbeard">
          <a data-npc-open data-npc-model="/art/quests/leaderbeard.glb"><canvas class="npc-stage__canvas"></canvas></a>
        </div>
        <div data-character-npc="resourzeus" data-npc-instance="home-resourzeus">
          <a data-npc-open data-npc-model="/art/quests/resourzeus.glb"><canvas class="npc-stage__canvas"></canvas></a>
        </div>
        <aside data-colympus-quest="home" data-colympus-character="gameia">
          <button class="quest-stage" data-quest-open data-quest-model="/art/quests/gameia.glb"><canvas class="quest-stage__canvas"></canvas></button>
        </aside>
      </div>`,
      "text/html",
    );
  }

  it("serializes concurrent cross-controller mounts so live WebGL contexts never exceed 3", async () => {
    const doc = makeFourStageDoc();
    const active = new Set<string>();
    let maxObserved = 0;
    const resolvers: Array<() => void> = [];
    const observers: Array<(entries: Array<{ target: Element; isIntersecting: boolean }>) => void> = [];
    const makeObserver = (cb: (entries: Array<{ target: Element; isIntersecting: boolean }>) => void) => {
      observers.push(cb);
      return { observe: vi.fn(), unobserve: vi.fn(), disconnect: vi.fn() };
    };
    const deferredMount = (el: HTMLElement, key: string, readyAttr: "npc3dReady" | "quest3dReady") => {
      active.add(key);
      maxObserved = Math.max(maxObserved, active.size);
      return new Promise<{
        setPointer: ReturnType<typeof vi.fn>;
        celebrate: ReturnType<typeof vi.fn>;
        greet: ReturnType<typeof vi.fn>;
        setVisible: ReturnType<typeof vi.fn>;
        dispose: () => void;
      }>((resolve) => {
        resolvers.push(() => {
          el.dataset[readyAttr] = "true";
          resolve({
            setPointer: vi.fn(),
            celebrate: vi.fn(),
            greet: vi.fn(),
            setVisible: vi.fn(),
            dispose: () => {
              active.delete(key);
            },
          });
        });
      });
    };

    const disposeNpcs = initCharacterNpcs(doc, {
      matchMedia: () => ({ matches: false }),
      hasWebGL: () => true,
      createObserver: makeObserver,
      loadStage3D: async () => ({
        mountNpcStage3D: (el) => {
          const id = el.closest("[data-npc-instance]")?.getAttribute("data-npc-instance");
          return deferredMount(el, `npc:${id}`, "npc3dReady");
        },
      }),
    });
    const disposeQuests = initQuestGivers(doc, {
      matchMedia: () => ({ matches: false }),
      hasWebGL: () => true,
      createObserver: makeObserver,
      loadStage3D: async () => ({
        mountQuestStage3D: (el) => deferredMount(el, "quest:home", "quest3dReady"),
      }),
    });

    const [heroStage, lbStage, rzStage] = [...doc.querySelectorAll<HTMLElement>("[data-npc-model]")];
    const questStage = doc.querySelector<HTMLElement>("[data-quest-model]")!;
    const flush = async () => {
      for (let i = 0; i < 12; i += 1) await Promise.resolve();
    };

    // Fire all 4 intersections at the exact same tick (concurrent load).
    observers[0]!([
      { target: heroStage!, isIntersecting: true },
      { target: lbStage!, isIntersecting: true },
      { target: rzStage!, isIntersecting: true },
    ]);
    observers[1]!([{ target: questStage, isIntersecting: true }]);
    await flush();

    // Drain serialized mounts one by one; live contexts must stay <= 3 throughout.
    while (resolvers.length > 0) {
      expect(maxObserved).toBeLessThanOrEqual(3);
      expect(active.size).toBeLessThanOrEqual(3);
      resolvers.shift()!();
      await flush();
    }

    expect(maxObserved).toBeLessThanOrEqual(3);
    expect(active.size).toBe(3);
    expect(activeWebglSlotCount()).toBe(3);

    disposeNpcs();
    disposeQuests();
    expect(active.size).toBe(0);
    expect(activeWebglSlotCount()).toBe(0);
  });

  it("does not let an offscreen quest-giver evict three visible NPC stages", async () => {
    const doc = makeFourStageDoc();
    const active = new Set<string>();
    const observers: Array<(entries: Array<{ target: Element; isIntersecting: boolean }>) => void> = [];
    const makeObserver = (cb: (entries: Array<{ target: Element; isIntersecting: boolean }>) => void) => {
      observers.push(cb);
      return { observe: vi.fn(), unobserve: vi.fn(), disconnect: vi.fn() };
    };
    let resolveQuestLoad!: () => void;

    const disposeNpcs = initCharacterNpcs(doc, {
      matchMedia: () => ({ matches: false }),
      hasWebGL: () => true,
      createObserver: makeObserver,
      loadStage3D: async () => ({
        mountNpcStage3D: async (el) => {
          const key = `npc:${el.closest("[data-npc-instance]")?.getAttribute("data-npc-instance")}`;
          active.add(key);
          return {
            setPointer: vi.fn(),
            celebrate: vi.fn(),
            setVisible: vi.fn(),
            dispose: () => active.delete(key),
          };
        },
      }),
    });
    const disposeQuests = initQuestGivers(doc, {
      matchMedia: () => ({ matches: false }),
      hasWebGL: () => true,
      createObserver: makeObserver,
      loadStage3D: () =>
        new Promise((resolve) => {
          resolveQuestLoad = () =>
            resolve({
              mountQuestStage3D: async (el) => {
                el.dataset.quest3dReady = "true";
                active.add("quest:home");
                return {
                  setPointer: vi.fn(),
                  greet: vi.fn(),
                  setVisible: vi.fn(),
                  dispose: () => active.delete("quest:home"),
                };
              },
            });
        }),
    });

    const [heroStage, lbStage, rzStage] = [...doc.querySelectorAll<HTMLElement>("[data-npc-model]")];
    const questStage = doc.querySelector<HTMLElement>("[data-quest-model]")!;
    const flush = async () => {
      for (let i = 0; i < 12; i += 1) await Promise.resolve();
    };

    // Start quest load, then scroll it out of view before it finishes while Hero + Leaderbeard + Resourzeus are visible.
    observers[1]!([{ target: questStage, isIntersecting: true }]);
    observers[0]!([
      { target: heroStage!, isIntersecting: true },
      { target: lbStage!, isIntersecting: true },
      { target: rzStage!, isIntersecting: true },
    ]);
    await flush();
    expect(active.has("npc:home-hero")).toBe(true);
    expect(active.has("npc:home-leaderbeard")).toBe(true);
    expect(active.has("npc:home-resourzeus")).toBe(true);

    observers[1]!([{ target: questStage, isIntersecting: false }]);
    resolveQuestLoad();
    await flush();

    expect(active.size).toBe(3);
    expect(active.has("npc:home-hero")).toBe(true);
    expect(active.has("npc:home-leaderbeard")).toBe(true);
    expect(active.has("npc:home-resourzeus")).toBe(true);
    expect(active.has("quest:home")).toBe(false);

    disposeNpcs();
    disposeQuests();
  });

  it("does not let an offscreen or paused NPC evict visible Leaderbeard + Resourzeus + quest-giver slots", async () => {
    const doc = makeFourStageDoc();
    const active = new Set<string>();
    const observers: Array<(entries: Array<{ target: Element; isIntersecting: boolean }>) => void> = [];
    const makeObserver = (cb: (entries: Array<{ target: Element; isIntersecting: boolean }>) => void) => {
      observers.push(cb);
      return { observe: vi.fn(), unobserve: vi.fn(), disconnect: vi.fn() };
    };
    let resolveNpcLoad!: () => void;
    let npcLoadCount = 0;

    const disposeNpcs = initCharacterNpcs(doc, {
      matchMedia: () => ({ matches: false }),
      hasWebGL: () => true,
      createObserver: makeObserver,
      loadStage3D: async () => {
        npcLoadCount += 1;
        if (npcLoadCount === 3) {
          await new Promise<void>((resolve) => {
            resolveNpcLoad = resolve;
          });
        }
        return {
          mountNpcStage3D: async (el) => {
            const key = `npc:${el.closest("[data-npc-instance]")?.getAttribute("data-npc-instance")}`;
            active.add(key);
            return {
              setPointer: vi.fn(),
              celebrate: vi.fn(),
              setVisible: vi.fn(),
              dispose: () => active.delete(key),
            };
          },
        };
      },
    });
    const disposeQuests = initQuestGivers(doc, {
      matchMedia: () => ({ matches: false }),
      hasWebGL: () => true,
      createObserver: makeObserver,
      loadStage3D: async () => ({
        mountQuestStage3D: async (el) => {
          el.dataset.quest3dReady = "true";
          active.add("quest:home");
          return {
            setPointer: vi.fn(),
            greet: vi.fn(),
            setVisible: vi.fn(),
            dispose: () => active.delete("quest:home"),
          };
        },
      }),
    });

    const [heroStage, lbStage, rzStage] = [...doc.querySelectorAll<HTMLElement>("[data-npc-model]")];
    const questStage = doc.querySelector<HTMLElement>("[data-quest-model]")!;
    const flush = async () => {
      for (let i = 0; i < 12; i += 1) await Promise.resolve();
    };

    // Mount Leaderbeard, Resourzeus, and QuestBanner (occupies all three global slots).
    observers[0]!([{ target: lbStage!, isIntersecting: true }]);
    await flush();
    observers[0]!([{ target: rzStage!, isIntersecting: true }]);
    await flush();
    observers[1]!([{ target: questStage, isIntersecting: true }]);
    await flush();
    expect(active.size).toBe(3);
    expect(active.has("npc:home-leaderbeard")).toBe(true);
    expect(active.has("npc:home-resourzeus")).toBe(true);
    expect(active.has("quest:home")).toBe(true);

    // Trigger Hero mount, then scroll Hero offscreen before its module resolves.
    observers[0]!([{ target: heroStage!, isIntersecting: true }]);
    await flush();
    observers[0]!([{ target: heroStage!, isIntersecting: false }]);
    resolveNpcLoad();
    await flush();

    // Global pool check prevents offscreen Hero from evicting Leaderbeard, Resourzeus, or QuestBanner.
    expect(active.size).toBe(3);
    expect(active.has("npc:home-leaderbeard")).toBe(true);
    expect(active.has("npc:home-resourzeus")).toBe(true);
    expect(active.has("quest:home")).toBe(true);
    expect(active.has("npc:home-hero")).toBe(false);

    disposeNpcs();
    disposeQuests();
  });
});
