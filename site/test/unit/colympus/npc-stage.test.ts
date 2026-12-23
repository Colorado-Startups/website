// @vitest-environment jsdom
import { existsSync } from "node:fs";
import path from "node:path";

import { describe, expect, it, vi } from "vitest";

import { initCharacterNpcs } from "../../../src/components/colympus/npc-stage.client";

const REPO = path.resolve(__dirname, "../../../..");

describe("character NPC assets", () => {
  it("ships Linken's full-body ocarina GLB and preview image on disk", () => {
    expect(existsSync(path.join(REPO, "site/public/art/characters/linken-ocarina.glb"))).toBe(true);
    expect(existsSync(path.join(REPO, "site/public/art/characters/linken-preview.webp"))).toBe(true);
  });
});

describe("initCharacterNpcs", () => {
  function makeDom() {
    const doc = new DOMParser().parseFromString(
      `<section class="lp-hero">
        <div data-character-npc="linken" role="group" aria-label="Interactive 3D scene of Linken, LinkedIn Hero">
          <a href="/colympus/" class="npc-stage__actor" aria-haspopup="dialog" aria-controls="npc-quest-dialog-linken" data-npc-open data-npc-model="/art/characters/linken-ocarina.glb" data-npc-prop="ocarina">
            <canvas aria-hidden="true"></canvas>
            <span>Linken Quest: Download Colympus</span>
          </a>
          <button type="button" data-npc-pause aria-pressed="false">Pause motion</button>
          <dialog id="npc-quest-dialog-linken" data-npc-dialog hidden>
            <button type="button" data-npc-close>Decline</button>
          </dialog>
        </div>
      </section>`,
      "text/html",
    );
    const npc = doc.querySelector<HTMLElement>("[data-character-npc]")!;
    const stage = doc.querySelector<HTMLElement>("[data-npc-model]")!;
    const openBtn = doc.querySelector<HTMLAnchorElement>("[data-npc-open]")!;
    const closeBtn = doc.querySelector<HTMLButtonElement>("[data-npc-close]")!;
    const pauseBtn = doc.querySelector<HTMLButtonElement>("[data-npc-pause]")!;
    const dialog = doc.querySelector<HTMLDialogElement>("[data-npc-dialog]")!;
    return { document: doc, npc, stage, openBtn, closeBtn, pauseBtn, dialog };
  }

  it("toggles quest dialog cleanly, handles Escape, and initializes idempotently", () => {
    const { document, openBtn, closeBtn, dialog } = makeDom();
    const loadStage3D = vi.fn();

    const disposeA = initCharacterNpcs(document, {
      matchMedia: () => ({ matches: true }),
      hasWebGL: () => false,
      loadStage3D,
    });
    const disposeB = initCharacterNpcs(document, {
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

    openBtn.click();
    dialog.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(dialog.hidden).toBe(true);
    expect(loadStage3D).not.toHaveBeenCalled();

    disposeB();
    disposeA();
  });

  it("skips 3D runtime import under prefers-reduced-motion: reduce", () => {
    const { document } = makeDom();
    const loadStage3D = vi.fn();
    const observe = vi.fn();

    const dispose = initCharacterNpcs(document, {
      matchMedia: () => ({ matches: true }),
      hasWebGL: () => true,
      createObserver: () => ({ observe, unobserve: vi.fn(), disconnect: vi.fn() }),
      loadStage3D,
    });

    expect(observe).not.toHaveBeenCalled();
    expect(loadStage3D).not.toHaveBeenCalled();
    dispose();
  });

  it("lazily imports npc-stage-3d when intersecting, pauses off-screen, and disposes cleanly", async () => {
    const { document, stage } = makeDom();
    const setVisible = vi.fn();
    const setPointer = vi.fn();
    const celebrate = vi.fn();
    const dispose3d = vi.fn();
    const mountNpcStage3D = vi.fn(async () => ({
      setPointer,
      celebrate,
      setVisible,
      dispose: dispose3d,
    }));
    const loadStage3D = vi.fn(async () => ({ mountNpcStage3D }));
    let cb: ((entries: Array<{ target: Element; isIntersecting: boolean }>) => void) | null = null;

    const dispose = initCharacterNpcs(document, {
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
    expect(mountNpcStage3D).toHaveBeenCalledTimes(1);
    expect(setVisible).toHaveBeenCalledWith(true);

    cb!([{ target: stage, isIntersecting: false }]);
    expect(setVisible).toHaveBeenCalledWith(false);

    dispose();
    expect(dispose3d).toHaveBeenCalledTimes(1);
  });

  it("unobserves and marks error state without retrying when 3D load fails", async () => {
    const { document, stage } = makeDom();
    const unobserve = vi.fn();
    let cb: ((entries: Array<{ target: Element; isIntersecting: boolean }>) => void) | null = null;

    const dispose = initCharacterNpcs(document, {
      matchMedia: () => ({ matches: false }),
      hasWebGL: () => true,
      createObserver: (observerCb) => {
        cb = observerCb;
        return { observe: vi.fn(), unobserve, disconnect: vi.fn() };
      },
      loadStage3D: vi.fn(async () => {
        throw new Error("webgl load failed");
      }),
    });

    cb!([{ target: stage, isIntersecting: true }]);
    for (let i = 0; i < 6; i += 1) await Promise.resolve();

    expect(unobserve).toHaveBeenCalledWith(stage);
    expect(stage.dataset.npc3dError).toBe("true");
    expect(stage.dataset.npc3dReady).toBeUndefined();
    dispose();
  });

  it("disposes mounted 3D stage and disconnects observer when prefers-reduced-motion switches to reduce", async () => {
    const { document, stage } = makeDom();
    const dispose3d = vi.fn();
    const disconnect = vi.fn();
    let motionListener: ((e: { matches: boolean }) => void) | null = null;
    let observerCb: ((entries: Array<{ target: Element; isIntersecting: boolean }>) => void) | null = null;

    const dispose = initCharacterNpcs(document, {
      matchMedia: () => ({
        matches: false,
        addEventListener: (_type, listener) => {
          motionListener = listener;
        },
        removeEventListener: vi.fn(),
      }),
      hasWebGL: () => true,
      createObserver: (cb) => {
        observerCb = cb;
        return { observe: vi.fn(), unobserve: vi.fn(), disconnect };
      },
      loadStage3D: vi.fn(async () => ({
        mountNpcStage3D: async (el) => {
          el.dataset.npc3dReady = "true";
          return { setPointer: vi.fn(), celebrate: vi.fn(), setVisible: vi.fn(), dispose: dispose3d };
        },
      })),
    });

    observerCb!([{ target: stage, isIntersecting: true }]);
    for (let i = 0; i < 6; i += 1) await Promise.resolve();
    expect(stage.dataset.npc3dReady).toBe("true");

    motionListener!({ matches: true });
    expect(disconnect).toHaveBeenCalledTimes(1);
    expect(dispose3d).toHaveBeenCalledTimes(1);
    expect(stage.dataset.npc3dReady).toBeUndefined();
    dispose();
  });

  it("toggles motion pause cleanly while keeping the quest dialog functional", async () => {
    const { document, npc, stage, openBtn, closeBtn, pauseBtn, dialog } = makeDom();
    const setVisible = vi.fn();
    const setPointer = vi.fn();
    const celebrate = vi.fn();
    const dispose3d = vi.fn();
    const hero = document.querySelector<HTMLElement>(".lp-hero")!;
    hero.getBoundingClientRect = () => ({ left: 0, top: 0, width: 200, height: 200 } as DOMRect);

    let observerCb: ((entries: Array<{ target: Element; isIntersecting: boolean }>) => void) | null = null;
    const dispose = initCharacterNpcs(document, {
      matchMedia: () => ({ matches: false }),
      hasWebGL: () => true,
      createObserver: (cb) => {
        observerCb = cb;
        return { observe: vi.fn(), unobserve: vi.fn(), disconnect: vi.fn() };
      },
      loadStage3D: vi.fn(async () => ({
        mountNpcStage3D: async () => ({ setPointer, celebrate, setVisible, dispose: dispose3d }),
      })),
    });

    observerCb!([{ target: stage, isIntersecting: true }]);
    for (let i = 0; i < 6; i += 1) await Promise.resolve();
    expect(setVisible).toHaveBeenLastCalledWith(true);
    expect(pauseBtn.hidden).toBe(false);

    pauseBtn.click();
    expect(npc.dataset.npcPaused).toBe("true");
    expect(pauseBtn.getAttribute("aria-pressed")).toBe("true");
    expect(pauseBtn.textContent).toBe("Resume motion");
    expect(setVisible).toHaveBeenLastCalledWith(false);

    // Pointer tracking and celebrate are suppressed while paused, dialog still works.
    hero.dispatchEvent(new Event("pointermove"));
    expect(setPointer).not.toHaveBeenCalled();

    openBtn.click();
    expect(dialog.hidden).toBe(false);
    expect(dialog.hasAttribute("open")).toBe(true);
    expect(celebrate).not.toHaveBeenCalled();
    closeBtn.click();
    expect(dialog.hidden).toBe(true);

    // Re-entering viewport while paused keeps rendering paused.
    observerCb!([{ target: stage, isIntersecting: false }]);
    observerCb!([{ target: stage, isIntersecting: true }]);
    expect(setVisible).toHaveBeenLastCalledWith(false);

    // Resuming restarts rendering when visible.
    pauseBtn.click();
    expect(npc.dataset.npcPaused).toBeUndefined();
    expect(pauseBtn.getAttribute("aria-pressed")).toBe("false");
    expect(pauseBtn.textContent).toBe("Pause motion");
    expect(setVisible).toHaveBeenLastCalledWith(true);

    // dispose() removes pause listener, clears paused state, and resets button UI.
    pauseBtn.click();
    expect(npc.dataset.npcPaused).toBe("true");
    expect(pauseBtn.getAttribute("aria-pressed")).toBe("true");
    expect(pauseBtn.textContent).toBe("Resume motion");
    dispose();
    expect(npc.dataset.npcPaused).toBeUndefined();
    expect(pauseBtn.getAttribute("aria-pressed")).toBe("false");
    expect(pauseBtn.textContent).toBe("Pause motion");
    expect(pauseBtn.hidden).toBe(true);
    pauseBtn.click();
    expect(npc.dataset.npcPaused).toBeUndefined();
  });

  it("keeps 3D paused if pause is toggled while mountNpcStage3D is pending", async () => {
    const { document, stage, pauseBtn } = makeDom();
    const setVisible = vi.fn();
    let resolveMount!: (ctrl: {
      setPointer: () => void;
      celebrate: () => void;
      setVisible: (v: boolean) => void;
      dispose: () => void;
    }) => void;
    let observerCb: ((entries: Array<{ target: Element; isIntersecting: boolean }>) => void) | null = null;

    const dispose = initCharacterNpcs(document, {
      matchMedia: () => ({ matches: false }),
      hasWebGL: () => true,
      createObserver: (cb) => {
        observerCb = cb;
        return { observe: vi.fn(), unobserve: vi.fn(), disconnect: vi.fn() };
      },
      loadStage3D: vi.fn(async () => ({
        mountNpcStage3D: () =>
          new Promise((resolve) => {
            resolveMount = resolve;
          }),
      })),
    });

    observerCb!([{ target: stage, isIntersecting: true }]);
    for (let i = 0; i < 4; i += 1) await Promise.resolve();
    pauseBtn.click();

    resolveMount({ setPointer: vi.fn(), celebrate: vi.fn(), setVisible, dispose: vi.fn() });
    for (let i = 0; i < 6; i += 1) await Promise.resolve();
    expect(setVisible).toHaveBeenCalledWith(false);
    dispose();
  });

  it("hides pause button under prefers-reduced-motion: reduce initially and dynamically", () => {
    const initial = makeDom();
    const disposeInitial = initCharacterNpcs(initial.document, {
      matchMedia: () => ({ matches: true }),
      hasWebGL: () => true,
      loadStage3D: vi.fn(),
    });
    expect(initial.pauseBtn.hidden).toBe(true);
    disposeInitial();

    const dyn = makeDom();
    let motionListener: ((e: { matches: boolean }) => void) | null = null;
    const disposeDyn = initCharacterNpcs(dyn.document, {
      matchMedia: () => ({
        matches: false,
        addEventListener: (_type, listener) => {
          motionListener = listener;
        },
        removeEventListener: vi.fn(),
      }),
      hasWebGL: () => false,
      loadStage3D: vi.fn(),
    });
    expect(dyn.pauseBtn.hidden).toBe(false);
    motionListener!({ matches: true });
    expect(dyn.pauseBtn.hidden).toBe(true);
    disposeDyn();
  });
});
