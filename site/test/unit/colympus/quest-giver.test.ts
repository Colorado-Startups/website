// @vitest-environment jsdom
import { existsSync } from "node:fs";
import path from "node:path";

import { describe, expect, it, vi } from "vitest";

import { initQuestGivers } from "../../../src/components/colympus/quest-giver.client";
import { HUB_QUESTS, type HubQuestId, questEntry } from "../../../src/lib/colympus/quests";

const REPO = path.resolve(__dirname, "../../../..");

describe("HUB_QUESTS data integrity", () => {
  const entries = Object.entries(HUB_QUESTS) as Array<[HubQuestId, (typeof HUB_QUESTS)[HubQuestId]]>;

  it("provides promptLine, whyDoIt, and reward with zero em dashes on all 14 hub and community quests", () => {
    expect(entries).toHaveLength(14);
    for (const [hub, q] of entries) {
      expect(q.promptLine.length, `${hub} promptLine`).toBeGreaterThan(8);
      expect(q.whyDoIt.length, `${hub} whyDoIt`).toBeGreaterThan(15);
      expect(q.reward.length, `${hub} reward`).toBeGreaterThan(4);
      const joined = [q.badge, q.questTitle, q.promptLine, q.questLine, q.whyDoIt, q.reward, q.ctaLabel].join(" ");
      expect(joined, `${hub} em/en dash`).not.toMatch(/—| – /);
      if (hub === "startups" || hub === "sponsors") {
        expect(joined.toLowerCase(), `${hub} Decision 17`).not.toContain("investor");
      }
      if (q.model3d) {
        expect(existsSync(path.join(REPO, "site/public", q.model3d)), q.model3d).toBe(true);
      }
    }
  });

  it("wires all 14 quests to the 9 unique Meshy 3D GLB models on disk and valid props", () => {
    const models = entries.map(([hub, q]) => {
      expect(q.model3d, `${hub} model3d`).toMatch(/^\/art\/(?:quests|characters)\/[a-z-]+\.glb$/);
      expect(existsSync(path.join(REPO, "site/public", q.model3d!)), q.model3d).toBe(true);
      return q.model3d!;
    });
    expect(new Set(models).size).toBe(9);
    expect(HUB_QUESTS.home.model3d).toBe("/art/quests/gameia.glb");
    expect(HUB_QUESTS["ecosystem-canvas"].model3d).toBe("/art/quests/resourzeus.glb");
    expect(HUB_QUESTS.perks).toMatchObject({
      teammateSlug: "perkules",
      model3d: "/art/quests/perkules.glb",
      prop: "coin",
      ctaHref: "/perkules-app/",
    });
    expect(HUB_QUESTS["startup-credits"]).toMatchObject({
      teammateSlug: "perkules",
      model3d: "/art/quests/perkules.glb",
      prop: "coin",
      ctaHref: "/perkules-app/",
    });
    expect(HUB_QUESTS.regions.model3d).toBe("/art/quests/webseidon.glb");
    expect(HUB_QUESTS.startups.model3d).toBe("/art/quests/leaderbeard.glb");
    expect(HUB_QUESTS.investors.model3d).toBe("/art/quests/leaderbeard.glb");
    expect(HUB_QUESTS.contributors.model3d).toBe("/art/quests/leaderbeard.glb");
    expect(HUB_QUESTS.sponsors.model3d).toBe("/art/characters/linken-ocarina.glb");
    expect(HUB_QUESTS.sponsors.modelYaw).toBe(0.08);
    expect(HUB_QUESTS["linkedin-group"]).toMatchObject({
      teammateSlug: "linken",
      model3d: "/art/characters/linken-ocarina.glb",
      modelYaw: 0.08,
      prop: "ocarina",
    });
    expect(HUB_QUESTS.mcp).toMatchObject({
      teammateSlug: "gameia",
      model3d: "/art/quests/gameia.glb",
      prop: "prism",
      ctaHref: "/connect/",
    });
    expect(HUB_QUESTS.mentors.model3d).toBe("/art/quests/assistwen.glb");
    expect(HUB_QUESTS["event-calendar"].model3d).toBe("/art/quests/calendriel.glb");
    expect(HUB_QUESTS.founders.model3d).toBe("/art/quests/guildalf.glb");
  });

  it("resolves teammates and Hero Agent portrait disclosures for perks, linkedin-group, and mcp", () => {
    for (const hub of ["perks", "linkedin-group", "mcp"] as const) {
      const entry = questEntry(hub);
      expect(entry.teammate.slug).toBe(HUB_QUESTS[hub].teammateSlug);
      expect(entry.portrait.alt, hub).toContain("Hero Agent");
    }
  });
});

describe("initQuestGivers", () => {
  function makeDom() {
    const doc = new DOMParser().parseFromString(
      `<aside data-colympus-quest="home" data-colympus-character="gameia">
        <button type="button" class="quest-stage" data-quest-open data-quest-model="/art/quests/gameia.glb">
          <canvas aria-hidden="true"></canvas>
        </button>
        <button type="button" data-quest-open>View Quest</button>
        <dialog data-quest-dialog hidden>
          <button type="button" data-quest-close>Decline</button>
        </dialog>
      </aside>`,
      "text/html",
    );
    const aside = doc.querySelector<HTMLElement>("[data-colympus-quest]")!;
    const stage = doc.querySelector<HTMLElement>("[data-quest-model]")!;
    const openBtn = doc.querySelectorAll<HTMLButtonElement>("[data-quest-open]")[1]!;
    const closeBtn = doc.querySelector<HTMLButtonElement>("[data-quest-close]")!;
    const dialog = doc.querySelector<HTMLDialogElement>("[data-quest-dialog]")!;
    return { document: doc, aside, stage, openBtn, closeBtn, dialog };
  }

  it("toggles dialog hidden/open state cleanly and initializes idempotently", () => {
    const { document, openBtn, closeBtn, dialog } = makeDom();
    const loadStage3D = vi.fn();

    const disposeA = initQuestGivers(document, {
      matchMedia: () => ({ matches: true }),
      hasWebGL: () => false,
      loadStage3D,
    });
    // Second call skips already-initialized containers.
    const disposeB = initQuestGivers(document, {
      matchMedia: () => ({ matches: true }),
      hasWebGL: () => false,
      loadStage3D,
    });

    expect(dialog.hidden).toBe(true);
    openBtn.click();
    expect(dialog.hidden).toBe(false);
    expect(dialog.hasAttribute("open")).toBe(true);

    closeBtn.click();
    expect(dialog.hidden).toBe(true);
    expect(dialog.hasAttribute("open")).toBe(false);
    expect(loadStage3D).not.toHaveBeenCalled();

    disposeB();
    disposeA();
  });

  it("skips 3D runtime import under prefers-reduced-motion: reduce", () => {
    const { document } = makeDom();
    const loadStage3D = vi.fn();
    const observe = vi.fn();

    const dispose = initQuestGivers(document, {
      matchMedia: () => ({ matches: true }),
      hasWebGL: () => true,
      createObserver: () => ({ observe, unobserve: vi.fn(), disconnect: vi.fn() }),
      loadStage3D,
    });

    expect(observe).not.toHaveBeenCalled();
    expect(loadStage3D).not.toHaveBeenCalled();
    dispose();
  });

  it("lazily imports and mounts the 3D stage when intersecting", async () => {
    const { document, stage } = makeDom();
    const setVisible = vi.fn();
    const dispose3d = vi.fn();
    const mountQuestStage3D = vi.fn(async () => ({
      setPointer: vi.fn(),
      greet: vi.fn(),
      setVisible,
      dispose: dispose3d,
    }));
    const loadStage3D = vi.fn(async () => ({ mountQuestStage3D }));
    let cb: ((entries: Array<{ target: Element; isIntersecting: boolean }>) => void) | null = null;

    const dispose = initQuestGivers(document, {
      matchMedia: () => ({ matches: false }),
      hasWebGL: () => true,
      createObserver: (observerCb) => {
        cb = observerCb;
        return { observe: vi.fn(), unobserve: vi.fn(), disconnect: vi.fn() };
      },
      loadStage3D,
    });

    expect(loadStage3D).not.toHaveBeenCalled();
    cb!([{ target: stage, isIntersecting: true }]);
    for (let i = 0; i < 6; i += 1) await Promise.resolve();

    expect(loadStage3D).toHaveBeenCalledTimes(1);
    expect(mountQuestStage3D).toHaveBeenCalledTimes(1);

    cb!([{ target: stage, isIntersecting: false }]);
    expect(setVisible).toHaveBeenCalledWith(false);

    dispose();
    expect(dispose3d).toHaveBeenCalledTimes(1);
  });

  it("pauses a stage if scrolled off-screen mid-load and stops retrying after error", async () => {
    const { document, stage } = makeDom();
    const setVisible = vi.fn();
    let resolveMount!: (ctrl: {
      setPointer: () => void;
      greet: () => void;
      setVisible: typeof setVisible;
      dispose: () => void;
    }) => void;
    const mountQuestStage3D = vi.fn(
      () => new Promise<{ setPointer: () => void; greet: () => void; setVisible: typeof setVisible; dispose: () => void }>((res) => {
        resolveMount = res;
      }),
    );
    const loadStage3D = vi.fn(async () => ({ mountQuestStage3D }));
    const unobserve = vi.fn();
    let cb: ((entries: Array<{ target: Element; isIntersecting: boolean }>) => void) | null = null;

    const dispose = initQuestGivers(document, {
      matchMedia: () => ({ matches: false }),
      hasWebGL: () => true,
      createObserver: (observerCb) => {
        cb = observerCb;
        return { observe: vi.fn(), unobserve, disconnect: vi.fn() };
      },
      loadStage3D,
    });

    cb!([{ target: stage, isIntersecting: true }]);
    cb!([{ target: stage, isIntersecting: false }]);
    for (let i = 0; i < 6; i += 1) await Promise.resolve();
    resolveMount({ setPointer: vi.fn(), greet: vi.fn(), setVisible, dispose: vi.fn() });
    for (let i = 0; i < 6; i += 1) await Promise.resolve();

    expect(setVisible).toHaveBeenCalledWith(false);
    dispose();

    const failDom = makeDom();
    const failUnobserve = vi.fn();
    let failCb: ((entries: Array<{ target: Element; isIntersecting: boolean }>) => void) | null = null;
    const failDispose = initQuestGivers(failDom.document, {
      matchMedia: () => ({ matches: false }),
      hasWebGL: () => true,
      createObserver: (observerCb) => {
        failCb = observerCb;
        return { observe: vi.fn(), unobserve: failUnobserve, disconnect: vi.fn() };
      },
      loadStage3D: vi.fn(async () => {
        throw new Error("boom");
      }),
    });
    failCb!([{ target: failDom.stage, isIntersecting: true }]);
    for (let i = 0; i < 6; i += 1) await Promise.resolve();
    expect(failUnobserve).toHaveBeenCalledWith(failDom.stage);
    expect(failDom.stage.dataset.quest3dError).toBe("true");
    failDispose();
  });
});
