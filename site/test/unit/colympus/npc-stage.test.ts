// @vitest-environment jsdom
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import axe from "axe-core";
import { describe, expect, it, vi } from "vitest";

import {
  initCharacterNpcs,
  MAX_ACTIVE_WEBGL_CONTEXTS,
} from "../../../src/components/colympus/npc-stage.client";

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

  it("closes quest dialog on plain left-click of same-page hash link without refocusing trigger, and cleans up on dispose", () => {
    const doc = new DOMParser().parseFromString(
      `<section class="lp-hero">
        <div data-character-npc="guildalf" data-npc-instance="founders-guildalf">
          <a href="#waitlist" aria-haspopup="dialog" aria-controls="npc-quest-dialog-founders-guildalf" data-npc-open>Open</a>
          <dialog id="npc-quest-dialog-founders-guildalf" data-npc-dialog hidden>
            <a href="#waitlist" data-hash-cta>Apply to join the Guild</a>
            <a href="#" data-empty-hash>Empty hash</a>
            <button type="button" data-npc-close>Decline</button>
          </dialog>
        </div>
      </section>`,
      "text/html",
    );
    const openBtn = doc.querySelector<HTMLAnchorElement>("[data-npc-open]")!;
    const dialog = doc.querySelector<HTMLDialogElement>("[data-npc-dialog]")!;
    const hashCta = doc.querySelector<HTMLAnchorElement>("[data-hash-cta]")!;
    const emptyHash = doc.querySelector<HTMLAnchorElement>("[data-empty-hash]")!;
    const focusSpy = vi.spyOn(openBtn, "focus");

    const dispose = initCharacterNpcs(doc, {
      matchMedia: () => ({ matches: true }),
      hasWebGL: () => false,
      loadStage3D: vi.fn(),
    });

    // Modifier clicks, non-left clicks, and bare "#" stay open.
    openBtn.click();
    for (const init of [
      { bubbles: true, cancelable: true, button: 0, ctrlKey: true },
      { bubbles: true, cancelable: true, button: 0, metaKey: true },
      { bubbles: true, cancelable: true, button: 0, shiftKey: true },
      { bubbles: true, cancelable: true, button: 0, altKey: true },
      { bubbles: true, cancelable: true, button: 1 },
    ]) {
      hashCta.dispatchEvent(new MouseEvent("click", init));
      expect(dialog.hidden).toBe(false);
    }
    emptyHash.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 }));
    expect(dialog.hidden).toBe(false);

    // Plain left-click on "#waitlist" closes dialog WITHOUT refocusing openBtn.
    hashCta.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 }));
    expect(dialog.hidden).toBe(true);
    expect(dialog.hasAttribute("open")).toBe(false);
    expect(focusSpy).not.toHaveBeenCalled();

    // After dispose, the click listener is removed.
    dispose();
    dialog.hidden = false;
    dialog.setAttribute("open", "");
    hashCta.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 }));
    expect(dialog.hidden).toBe(false);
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
        mountNpcStage3D: async (el: HTMLElement) => {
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

  it("supports npc-stage:set-paused and respects data-npc-paused set before init", async () => {
    const { document, npc, stage, pauseBtn } = makeDom();
    npc.dataset.npcPaused = "true";
    const setVisible = vi.fn();
    const mountNpcStage3D = vi.fn(async () => ({
      setPointer: vi.fn(),
      celebrate: vi.fn(),
      setVisible,
      dispose: vi.fn(),
    }));
    let observerCb: ((entries: Array<{ target: Element; isIntersecting: boolean }>) => void) | null = null;

    const dispose = initCharacterNpcs(document, {
      matchMedia: () => ({ matches: false }),
      hasWebGL: () => true,
      createObserver: (cb) => {
        observerCb = cb;
        return { observe: vi.fn(), unobserve: vi.fn(), disconnect: vi.fn() };
      },
      loadStage3D: vi.fn(async () => ({ mountNpcStage3D })),
    });

    expect(pauseBtn.getAttribute("aria-pressed")).toBe("true");
    expect(pauseBtn.textContent).toBe("Resume motion");

    // Visible while pre-paused: must not boot 3D.
    observerCb!([{ target: stage, isIntersecting: true }]);
    await flushMicrotasks();
    expect(mountNpcStage3D).not.toHaveBeenCalled();

    // External resume boots and shows 3D.
    npc.dispatchEvent(new CustomEvent("npc-stage:set-paused", { detail: { paused: false } }));
    await flushMicrotasks();
    expect(npc.dataset.npcPaused).toBeUndefined();
    expect(pauseBtn.getAttribute("aria-pressed")).toBe("false");
    expect(pauseBtn.textContent).toBe("Pause motion");
    expect(mountNpcStage3D).toHaveBeenCalledTimes(1);

    // External pause hides 3D.
    npc.dispatchEvent(new CustomEvent("npc-stage:set-paused", { detail: { paused: true } }));
    expect(npc.dataset.npcPaused).toBe("true");
    expect(pauseBtn.getAttribute("aria-pressed")).toBe("true");
    expect(pauseBtn.textContent).toBe("Resume motion");
    expect(setVisible).toHaveBeenLastCalledWith(false);

    dispose();
    npc.dispatchEvent(new CustomEvent("npc-stage:set-paused", { detail: { paused: false } }));
    expect(npc.dataset.npcPaused).toBeUndefined();
  });

  function makeMultiDom(items: Array<{ slug: string; instanceId: string }>) {
    const html = items
      .map(
        ({ slug, instanceId }) =>
          `<div class="npc-stage" data-character-npc="${slug}" data-npc-instance="${instanceId}" role="group" aria-label="Interactive 3D scene of ${slug} (${instanceId})">
            <a href="/colympus/" class="npc-stage__actor" aria-haspopup="dialog" aria-controls="npc-quest-dialog-${instanceId}" data-npc-open data-npc-model="/art/characters/linken-ocarina.glb">
              <span class="npc-stage__quest-mark" aria-hidden="true">
                <svg width="44" height="64" viewBox="0 0 44 64"><defs><linearGradient id="npc-mark-grad-${instanceId}"></linearGradient></defs></svg>
              </span>
              <span class="npc-stage__viewport">
                <canvas class="npc-stage__canvas" aria-hidden="true" data-slot="${instanceId}"></canvas>
              </span>
              <span>Quest ${instanceId}</span>
            </a>
            <button type="button" data-npc-pause aria-pressed="false">Pause motion</button>
            <dialog id="npc-quest-dialog-${instanceId}" class="npc-parchment" data-npc-dialog hidden aria-labelledby="npc-quest-title-${instanceId}">
              <p id="npc-quest-title-${instanceId}">Quest Title ${instanceId}</p>
              <button type="button" data-npc-close>Decline</button>
            </dialog>
          </div>`,
      )
      .join("\n");
    const doc = new DOMParser().parseFromString(`<main>${html}</main>`, "text/html");
    const stages = [...doc.querySelectorAll<HTMLElement>("[data-npc-model]")];
    const dialogs = [...doc.querySelectorAll<HTMLDialogElement>("[data-npc-dialog]")];
    const openBtns = [...doc.querySelectorAll<HTMLAnchorElement>("[data-npc-open]")];
    const closeBtns = [...doc.querySelectorAll<HTMLButtonElement>("[data-npc-close]")];
    const pauseBtns = [...doc.querySelectorAll<HTMLButtonElement>("[data-npc-pause]")];
    return { document: doc, stages, dialogs, openBtns, closeBtns, pauseBtns };
  }

  async function flushMicrotasks(count = 10) {
    for (let i = 0; i < count; i += 1) await Promise.resolve();
  }

  it("supports multiple instances sharing the same slug with zero duplicate IDs and independent dialogs", async () => {
    const { document, dialogs, openBtns, closeBtns } = makeMultiDom([
      { slug: "gameia", instanceId: "home-hero" },
      { slug: "gameia", instanceId: "home-mcp" },
    ]);

    const ids = [...document.querySelectorAll("[id]")].map((el) => el.id);
    expect(ids.length).toBeGreaterThanOrEqual(6);
    expect(new Set(ids).size).toBe(ids.length);

    const dispose = initCharacterNpcs(document, {
      matchMedia: () => ({ matches: true }),
      hasWebGL: () => false,
      loadStage3D: vi.fn(),
    });

    expect(openBtns[0]!.getAttribute("aria-controls")).toBe("npc-quest-dialog-home-hero");
    expect(openBtns[1]!.getAttribute("aria-controls")).toBe("npc-quest-dialog-home-mcp");

    openBtns[0]!.click();
    expect(dialogs[0]!.hidden).toBe(false);
    expect(dialogs[0]!.hasAttribute("open")).toBe(true);
    expect(dialogs[1]!.hidden).toBe(true);
    expect(dialogs[1]!.hasAttribute("open")).toBe(false);

    openBtns[1]!.click();
    expect(dialogs[1]!.hidden).toBe(false);
    expect(dialogs[1]!.hasAttribute("open")).toBe(true);

    closeBtns[0]!.click();
    expect(dialogs[0]!.hidden).toBe(true);
    expect(dialogs[1]!.hidden).toBe(false);

    closeBtns[1]!.click();
    expect(dialogs[1]!.hidden).toBe(true);

    const axeResults = await axe.run(document.body, {
      runOnly: {
        type: "rule",
        values: ["duplicate-id", "duplicate-id-active", "duplicate-id-aria"],
      },
    });
    expect(axeResults.violations).toEqual([]);

    dispose();
  });

  it("caps active WebGL controllers via LRU eviction across 6 stages and cleanly replaces canvases on remount", async () => {
    expect(MAX_ACTIVE_WEBGL_CONTEXTS).toBe(3);
    const { document, stages } = makeMultiDom(
      [1, 2, 3, 4, 5, 6].map((n) => ({ slug: `char-${n}`, instanceId: `inst-${n}` })),
    );

    const active = new Set<HTMLElement>();
    let maxObserved = 0;
    const records: Array<{
      stage: HTMLElement;
      canvas: HTMLCanvasElement;
      dispose: ReturnType<typeof vi.fn>;
      setVisible: ReturnType<typeof vi.fn>;
    }> = [];

    let observerCb: ((entries: Array<{ target: Element; isIntersecting: boolean }>) => void) | null = null;
    const dispose = initCharacterNpcs(document, {
      matchMedia: () => ({ matches: false }),
      hasWebGL: () => true,
      createObserver: (cb) => {
        observerCb = cb;
        return { observe: vi.fn(), unobserve: vi.fn(), disconnect: vi.fn() };
      },
      loadStage3D: vi.fn(async () => ({
        mountNpcStage3D: async (el: HTMLElement, canvas: HTMLCanvasElement) => {
          el.dataset.npc3dReady = "true";
          active.add(el);
          maxObserved = Math.max(maxObserved, active.size);
          const setVisible = vi.fn();
          const disposeCtrl = vi.fn(() => {
            active.delete(el);
          });
          records.push({ stage: el, canvas, dispose: disposeCtrl, setVisible });
          return { setPointer: vi.fn(), celebrate: vi.fn(), setVisible, dispose: disposeCtrl };
        },
      })),
    });

    const stage1InitialCanvas = stages[0]!.querySelector<HTMLCanvasElement>("canvas")!;

    // Mount stages 1, 2, and 3.
    observerCb!([{ target: stages[0]!, isIntersecting: true }]);
    await flushMicrotasks();
    observerCb!([{ target: stages[1]!, isIntersecting: true }]);
    await flushMicrotasks();
    observerCb!([{ target: stages[2]!, isIntersecting: true }]);
    await flushMicrotasks();
    expect(active.size).toBe(3);
    expect(stages[0]!.dataset.npc3dReady).toBe("true");
    expect(stages[1]!.dataset.npc3dReady).toBe("true");
    expect(stages[2]!.dataset.npc3dReady).toBe("true");

    // Scroll stage 1 out and stage 4 in: stage 1 is evicted with canvas replaced.
    observerCb!([{ target: stages[0]!, isIntersecting: false }]);
    observerCb!([{ target: stages[3]!, isIntersecting: true }]);
    await flushMicrotasks();

    expect(active.size).toBe(3);
    expect(records[0]!.dispose).toHaveBeenCalledTimes(1);
    expect(stages[0]!.dataset.npc3dReady).toBeUndefined();
    const stage1FreshCanvas = stages[0]!.querySelector<HTMLCanvasElement>("canvas")!;
    expect(stage1FreshCanvas).not.toBe(stage1InitialCanvas);
    expect(stage1FreshCanvas.className).toBe("npc-stage__canvas");
    expect(stage1FreshCanvas.getAttribute("aria-hidden")).toBe("true");
    expect(stage1FreshCanvas.getAttribute("data-slot")).toBe("inst-1");

    // Cycle through stages 5 and 6 while scrolling earlier ones off-screen.
    for (let i = 4; i < 6; i += 1) {
      observerCb!([{ target: stages[i - 3]!, isIntersecting: false }]);
      observerCb!([{ target: stages[i]!, isIntersecting: true }]);
      await flushMicrotasks();
      expect(active.size).toBeLessThanOrEqual(3);
    }

    // Scroll active stages (4, 5, 6) off-screen.
    observerCb!([{ target: stages[3]!, isIntersecting: false }]);
    observerCb!([{ target: stages[4]!, isIntersecting: false }]);
    observerCb!([{ target: stages[5]!, isIntersecting: false }]);

    // Touch stages 4 and 5 so stage 6 becomes LRU off-screen.
    observerCb!([{ target: stages[3]!, isIntersecting: true }]);
    observerCb!([{ target: stages[3]!, isIntersecting: false }]);
    observerCb!([{ target: stages[4]!, isIntersecting: true }]);
    observerCb!([{ target: stages[4]!, isIntersecting: false }]);

    // Scroll stage 1 back into view: remounts on fresh canvas and evicts LRU off-screen stage 6.
    observerCb!([{ target: stages[0]!, isIntersecting: true }]);
    await flushMicrotasks();

    expect(maxObserved).toBe(3);
    expect(active.size).toBe(3);
    expect(active.has(stages[0]!)).toBe(true);
    expect(active.has(stages[3]!)).toBe(true);
    expect(active.has(stages[4]!)).toBe(true);
    expect(active.has(stages[5]!)).toBe(false);
    expect(stages[5]!.dataset.npc3dReady).toBeUndefined();
    expect(records[records.length - 1]!.canvas).toBe(stage1FreshCanvas);

    dispose();
    expect(active.size).toBe(0);
  });

  it("evicts gracefully when paused and reduced-motion interacts with LRU pool remount", async () => {
    const { document, stages, pauseBtns } = makeMultiDom([
      { slug: "a", instanceId: "a" },
      { slug: "b", instanceId: "b" },
      { slug: "c", instanceId: "c" },
      { slug: "d", instanceId: "d" },
    ]);

    const active = new Set<HTMLElement>();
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
        return { observe: vi.fn(), unobserve: vi.fn(), disconnect: vi.fn() };
      },
      loadStage3D: vi.fn(async () => ({
        mountNpcStage3D: async (el: HTMLElement) => {
          el.dataset.npc3dReady = "true";
          active.add(el);
          return {
            setPointer: vi.fn(),
            celebrate: vi.fn(),
            setVisible: vi.fn(),
            dispose: () => {
              active.delete(el);
            },
          };
        },
      })),
    });

    // Mount a, b, and c, pause a, then mount d (evicting a).
    observerCb!([{ target: stages[0]!, isIntersecting: true }]);
    await flushMicrotasks();
    observerCb!([{ target: stages[1]!, isIntersecting: true }]);
    await flushMicrotasks();
    observerCb!([{ target: stages[2]!, isIntersecting: true }]);
    await flushMicrotasks();
    pauseBtns[0]!.click();
    observerCb!([{ target: stages[3]!, isIntersecting: true }]);
    await flushMicrotasks();

    expect(active.size).toBe(3);
    expect(active.has(stages[0]!)).toBe(false);
    expect(stages[0]!.dataset.npc3dReady).toBeUndefined();

    // Resume a while still visible: remounts cleanly and keeps pool capped at 3.
    const canvasBeforeResume = stages[0]!.querySelector<HTMLCanvasElement>("canvas")!;
    pauseBtns[0]!.click();
    await flushMicrotasks();
    expect(active.size).toBe(3);
    expect(active.has(stages[0]!)).toBe(true);
    expect(stages[0]!.dataset.npc3dReady).toBe("true");
    expect(stages[0]!.querySelector<HTMLCanvasElement>("canvas")).toBe(canvasBeforeResume);

    // Switching to reduced motion evicts every active stage and replaces canvases.
    const canvasBeforeReduce = stages[0]!.querySelector<HTMLCanvasElement>("canvas")!;
    motionListener!({ matches: true });
    expect(active.size).toBe(0);
    expect(stages[0]!.dataset.npc3dReady).toBeUndefined();
    expect(stages[0]!.querySelector<HTMLCanvasElement>("canvas")).not.toBe(canvasBeforeReduce);

    dispose();
  });

  it("serializes simultaneous mounts so concurrent mounted plus mounting WebGL contexts never exceed 3", async () => {
    const { document, stages, pauseBtns } = makeMultiDom([
      { slug: "s1", instanceId: "s1" },
      { slug: "s2", instanceId: "s2" },
      { slug: "s3", instanceId: "s3" },
      { slug: "s4", instanceId: "s4" },
    ]);

    const resolvers = new Map<
      HTMLElement,
      (ctrl: {
        setPointer: () => void;
        celebrate: () => void;
        setVisible: (v: boolean) => void;
        dispose: () => void;
      }) => void
    >();
    const active = new Set<HTMLElement>();
    const inFlight = new Set<HTMLElement>();
    const mountCalls: HTMLElement[] = [];
    let peakContexts = 0;
    let observerCb: ((entries: Array<{ target: Element; isIntersecting: boolean }>) => void) | null = null;

    const recordPeak = () => {
      peakContexts = Math.max(peakContexts, active.size + inFlight.size);
    };

    const resolveStage = (s: HTMLElement) => {
      const resolve = resolvers.get(s);
      expect(resolve).toBeDefined();
      inFlight.delete(s);
      s.dataset.npc3dReady = "true";
      active.add(s);
      recordPeak();
      resolve!({
        setPointer: vi.fn(),
        celebrate: vi.fn(),
        setVisible: vi.fn(),
        dispose: () => {
          active.delete(s);
        },
      });
    };

    const dispose = initCharacterNpcs(document, {
      matchMedia: () => ({ matches: false }),
      hasWebGL: () => true,
      createObserver: (cb) => {
        observerCb = cb;
        return { observe: vi.fn(), unobserve: vi.fn(), disconnect: vi.fn() };
      },
      loadStage3D: vi.fn(async () => ({
        mountNpcStage3D: (el: HTMLElement) => {
          mountCalls.push(el);
          inFlight.add(el);
          recordPeak();
          return new Promise<{
            setPointer: () => void;
            celebrate: () => void;
            setVisible: (v: boolean) => void;
            dispose: () => void;
          }>((resolve) => {
            resolvers.set(el, resolve);
          });
        },
      })),
    });

    // All 4 intersect simultaneously: only s1 starts mounting first.
    observerCb!([
      { target: stages[0]!, isIntersecting: true },
      { target: stages[1]!, isIntersecting: true },
      { target: stages[2]!, isIntersecting: true },
      { target: stages[3]!, isIntersecting: true },
    ]);
    await flushMicrotasks(4);
    expect(mountCalls).toEqual([stages[0]!]);
    expect(active.size + inFlight.size).toBe(1);

    // Pause s4 while queued: once s1, s2, and s3 fill the pool, s4 is skipped without mounting.
    pauseBtns[3]!.click();

    resolveStage(stages[0]!);
    await flushMicrotasks(6);
    expect(mountCalls).toEqual([stages[0]!, stages[1]!]);
    expect(active.size + inFlight.size).toBe(2);

    resolveStage(stages[1]!);
    await flushMicrotasks(6);
    expect(mountCalls).toEqual([stages[0]!, stages[1]!, stages[2]!]);
    expect(active.size + inFlight.size).toBe(3);

    resolveStage(stages[2]!);
    await flushMicrotasks(6);
    expect(mountCalls).toEqual([stages[0]!, stages[1]!, stages[2]!]);
    expect(active.size).toBe(3);
    expect(peakContexts).toBe(3);

    // Unpause s4: s1 is evicted BEFORE s4 calls mountNpcStage3D, keeping peak at 3.
    pauseBtns[3]!.click();
    await flushMicrotasks(6);
    expect(mountCalls).toEqual([stages[0]!, stages[1]!, stages[2]!, stages[3]!]);
    expect(active.has(stages[0]!)).toBe(false);
    expect(stages[0]!.dataset.npc3dReady).toBeUndefined();
    expect(active.size + inFlight.size).toBe(3);
    expect(peakContexts).toBe(3);

    resolveStage(stages[3]!);
    await flushMicrotasks(6);
    expect(active.size).toBe(3);
    expect(peakContexts).toBe(3);

    dispose();
  });

  it("does not evict active stages if loadStage3D fails for an incoming stage", async () => {
    const { document, stages } = makeMultiDom([
      { slug: "s1", instanceId: "s1" },
      { slug: "s2", instanceId: "s2" },
      { slug: "s3", instanceId: "s3" },
      { slug: "s4", instanceId: "s4" },
    ]);

    const active = new Set<HTMLElement>();
    let calls = 0;
    let observerCb: ((entries: Array<{ target: Element; isIntersecting: boolean }>) => void) | null = null;

    const dispose = initCharacterNpcs(document, {
      matchMedia: () => ({ matches: false }),
      hasWebGL: () => true,
      createObserver: (cb) => {
        observerCb = cb;
        return { observe: vi.fn(), unobserve: vi.fn(), disconnect: vi.fn() };
      },
      loadStage3D: vi.fn(async () => {
        calls += 1;
        if (calls === 4) throw new Error("chunk fetch failed");
        return {
          mountNpcStage3D: async (el: HTMLElement) => {
            el.dataset.npc3dReady = "true";
            active.add(el);
            return {
              setPointer: vi.fn(),
              celebrate: vi.fn(),
              setVisible: vi.fn(),
              dispose: () => {
                active.delete(el);
              },
            };
          },
        };
      }),
    });

    observerCb!([{ target: stages[0]!, isIntersecting: true }]);
    await flushMicrotasks();
    observerCb!([{ target: stages[1]!, isIntersecting: true }]);
    await flushMicrotasks();
    observerCb!([{ target: stages[2]!, isIntersecting: true }]);
    await flushMicrotasks();
    expect(active.size).toBe(3);

    observerCb!([{ target: stages[3]!, isIntersecting: true }]);
    await flushMicrotasks();
    expect(active.size).toBe(3);
    expect(active.has(stages[0]!)).toBe(true);
    expect(active.has(stages[1]!)).toBe(true);
    expect(active.has(stages[2]!)).toBe(true);
    expect(stages[3]!.dataset.npc3dError).toBe("true");

    dispose();
  });

  it("restores focus to an external opener recorded in data-npc-return-focus and clears it afterward", () => {
    const { document } = makeMultiDom([{ slug: "gameia", instanceId: "home-hero" }]);
    const external = document.createElement("a");
    external.id = "hero-quest-open";
    external.href = "/join/slack/";
    document.body.prepend(external);

    const dialog = document.querySelector<HTMLDialogElement>("#npc-quest-dialog-home-hero")!;
    const trigger = document.querySelector<HTMLElement>("[data-npc-open]")!;
    const closeBtn = document.querySelector<HTMLButtonElement>("[data-npc-close]")!;
    const extFocus = vi.spyOn(external, "focus");
    const triggerFocus = vi.spyOn(trigger, "focus");

    const dispose = initCharacterNpcs(document, {
      matchMedia: () => ({ matches: true }),
      hasWebGL: () => false,
    });

    // External opener takes precedence once.
    dialog.dataset.npcReturnFocus = external.id;
    trigger.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 }));
    expect(dialog.dataset.npcReturnFocus).toBeUndefined();
    closeBtn.click();
    expect(extFocus).toHaveBeenCalledTimes(1);

    // Next direct trigger click returns focus to Gameia's trigger.
    trigger.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 }));
    closeBtn.click();
    expect(triggerFocus).toHaveBeenCalledTimes(1);

    dispose();
  });

  it("defers 3D mount for data-npc-defer=interaction until hover intent, focus, click, or npc-stage:promote while capping pool at 3", async () => {
    vi.useFakeTimers();
    try {
      const { document, stages, openBtns } = makeMultiDom([
        { slug: "c1", instanceId: "c1" },
        { slug: "c2", instanceId: "c2" },
        { slug: "c3", instanceId: "c3" },
        { slug: "c4", instanceId: "c4" },
      ]);
      for (const s of stages) s.dataset.npcDefer = "interaction";
      const npcs = [...document.querySelectorAll<HTMLElement>("[data-character-npc]")];
      const active = new Set<HTMLElement>();
      const celebrates = new Map<HTMLElement, ReturnType<typeof vi.fn>>();
      let peakActive = 0;
      let observerCb: ((entries: Array<{ target: Element; isIntersecting: boolean }>) => void) | null = null;

      const makePointerEvent = (type: string, pointerType: string) => {
        const ev = new Event(type, { bubbles: false });
        Object.defineProperty(ev, "pointerType", { value: pointerType });
        return ev;
      };

      const hasWebGL = vi.fn(() => true);
      const dispose = initCharacterNpcs(document, {
        matchMedia: () => ({ matches: false }),
        hasWebGL,
        createObserver: (cb) => {
          observerCb = cb;
          return { observe: vi.fn(), unobserve: vi.fn(), disconnect: vi.fn() };
        },
        loadStage3D: vi.fn(async () => ({
          mountNpcStage3D: async (el: HTMLElement) => {
            el.dataset.npc3dReady = "true";
            active.add(el);
            peakActive = Math.max(peakActive, active.size);
            const celebrate = vi.fn();
            celebrates.set(el, celebrate);
            return {
              setPointer: vi.fn(),
              celebrate,
              setVisible: vi.fn(),
              dispose: () => {
                active.delete(el);
              },
            };
          },
        })),
      });

      // Intersection alone does NOT mount deferred stages.
      observerCb!(stages.map((s) => ({ target: s, isIntersecting: true })));
      await flushMicrotasks();
      expect(active.size).toBe(0);

      // Touch pointerenter does NOT auto-promote.
      npcs[0]!.dispatchEvent(makePointerEvent("pointerenter", "touch"));
      vi.advanceTimersByTime(200);
      await flushMicrotasks();
      expect(active.size).toBe(0);

      // Sweeping mouse pointerenter canceled by pointerleave does NOT promote.
      npcs[0]!.dispatchEvent(makePointerEvent("pointerenter", "mouse"));
      vi.advanceTimersByTime(60);
      npcs[0]!.dispatchEvent(new Event("pointerleave"));
      vi.advanceTimersByTime(200);
      await flushMicrotasks();
      expect(active.size).toBe(0);

      // Sustained mouse hover intent (120ms) promotes c1.
      npcs[0]!.dispatchEvent(makePointerEvent("pointerenter", "mouse"));
      vi.advanceTimersByTime(120);
      await flushMicrotasks();
      expect(active.has(stages[0]!)).toBe(true);

      // focusin immediately promotes c2.
      openBtns[1]!.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
      await flushMicrotasks();
      expect(active.has(stages[1]!)).toBe(true);
      expect(active.size).toBe(2);

      // Click promotes c3 and triggers celebrate on already-active cards.
      openBtns[1]!.click();
      expect(celebrates.get(stages[1]!)).toHaveBeenCalledTimes(1);
      openBtns[2]!.click();
      await flushMicrotasks();
      expect(active.has(stages[2]!)).toBe(true);
      expect(active.size).toBe(3);

      // Custom event npc-stage:promote promotes c4 while keeping active pool <= 3 (evicts LRU c1).
      npcs[3]!.dispatchEvent(new CustomEvent("npc-stage:promote"));
      await flushMicrotasks();
      expect(active.has(stages[3]!)).toBe(true);
      expect(active.has(stages[0]!)).toBe(false);
      expect(active.size).toBe(3);
      expect(peakActive).toBe(3);

      // WebGL availability probe is cached once per init (no context leaks on repeated hover/focus/click/promote).
      expect(hasWebGL).toHaveBeenCalledTimes(1);

      dispose();
    } finally {
      vi.useRealTimers();
    }
  });

  it("does not boot an intersecting deferred stage when unpausing via npc-stage:set-paused", async () => {
    const { document, stages } = makeMultiDom([{ slug: "deferred", instanceId: "deferred" }]);
    stages[0]!.dataset.npcDefer = "interaction";
    const npc = document.querySelector<HTMLElement>("[data-character-npc]")!;
    const mountNpcStage3D = vi.fn(async () => ({
      setPointer: vi.fn(),
      celebrate: vi.fn(),
      setVisible: vi.fn(),
      dispose: vi.fn(),
    }));
    let observerCb: ((entries: Array<{ target: Element; isIntersecting: boolean }>) => void) | null = null;

    const dispose = initCharacterNpcs(document, {
      matchMedia: () => ({ matches: false }),
      hasWebGL: () => true,
      createObserver: (cb) => {
        observerCb = cb;
        return { observe: vi.fn(), unobserve: vi.fn(), disconnect: vi.fn() };
      },
      loadStage3D: vi.fn(async () => ({ mountNpcStage3D })),
    });

    observerCb!([{ target: stages[0]!, isIntersecting: true }]);
    await flushMicrotasks();
    expect(mountNpcStage3D).not.toHaveBeenCalled();

    npc.dispatchEvent(new CustomEvent("npc-stage:set-paused", { detail: { paused: true } }));
    npc.dispatchEvent(new CustomEvent("npc-stage:set-paused", { detail: { paused: false } }));
    await flushMicrotasks();
    expect(mountNpcStage3D).not.toHaveBeenCalled();

    dispose();
  });

  it("mounts promoted offscreen stage within pool cap without marking it visible", async () => {
    const { document, stages } = makeMultiDom([
      { slug: "a", instanceId: "a" },
      { slug: "b", instanceId: "b" },
      { slug: "c", instanceId: "c" },
      { slug: "d", instanceId: "d" },
    ]);
    stages[3]!.dataset.npcDefer = "interaction";
    const npcs = [...document.querySelectorAll<HTMLElement>("[data-character-npc]")];
    const active = new Set<HTMLElement>();
    const visByStage = new Map<HTMLElement, ReturnType<typeof vi.fn>>();
    let observerCb: ((entries: Array<{ target: Element; isIntersecting: boolean }>) => void) | null = null;

    const dispose = initCharacterNpcs(document, {
      matchMedia: () => ({ matches: false }),
      hasWebGL: () => true,
      createObserver: (cb) => {
        observerCb = cb;
        return { observe: vi.fn(), unobserve: vi.fn(), disconnect: vi.fn() };
      },
      loadStage3D: vi.fn(async () => ({
        mountNpcStage3D: async (el: HTMLElement) => {
          el.dataset.npc3dReady = "true";
          active.add(el);
          const setVisible = vi.fn();
          visByStage.set(el, setVisible);
          return {
            setPointer: vi.fn(),
            celebrate: vi.fn(),
            setVisible,
            dispose: () => {
              active.delete(el);
            },
          };
        },
      })),
    });

    observerCb!([
      { target: stages[0]!, isIntersecting: true },
      { target: stages[1]!, isIntersecting: true },
      { target: stages[2]!, isIntersecting: true },
      { target: stages[3]!, isIntersecting: false },
    ]);
    await flushMicrotasks();
    expect(active.size).toBe(3);

    // Promote offscreen stage d: mounts while keeping pool capped at 3, stays invisible (setVisible(false)).
    npcs[3]!.dispatchEvent(new CustomEvent("npc-stage:promote"));
    await flushMicrotasks();
    expect(active.size).toBe(3);
    expect(active.has(stages[3]!)).toBe(true);
    expect(visByStage.get(stages[3]!)).toHaveBeenLastCalledWith(false);

    // Re-promoting while still offscreen keeps it invisible.
    npcs[3]!.dispatchEvent(new CustomEvent("npc-stage:promote"));
    await flushMicrotasks();
    expect(visByStage.get(stages[3]!)).toHaveBeenLastCalledWith(false);

    // Observer later reports stage d intersecting: now setVisible(true) fires.
    observerCb!([{ target: stages[3]!, isIntersecting: true }]);
    expect(visByStage.get(stages[3]!)).toHaveBeenLastCalledWith(true);

    dispose();
  });

  it("evicts [hidden] stages before newly promoted stages even before observer updates", async () => {
    const { document, stages } = makeMultiDom([
      { slug: "a", instanceId: "a" },
      { slug: "b", instanceId: "b" },
      { slug: "c", instanceId: "c" },
      { slug: "d", instanceId: "d" },
      { slug: "e", instanceId: "e" },
    ]);
    stages[3]!.dataset.npcDefer = "interaction";
    stages[4]!.dataset.npcDefer = "interaction";
    const npcs = [...document.querySelectorAll<HTMLElement>("[data-character-npc]")];
    const active = new Set<HTMLElement>();
    let observerCb: ((entries: Array<{ target: Element; isIntersecting: boolean }>) => void) | null = null;

    const dispose = initCharacterNpcs(document, {
      matchMedia: () => ({ matches: false }),
      hasWebGL: () => true,
      createObserver: (cb) => {
        observerCb = cb;
        return { observe: vi.fn(), unobserve: vi.fn(), disconnect: vi.fn() };
      },
      loadStage3D: vi.fn(async () => ({
        mountNpcStage3D: async (el: HTMLElement) => {
          el.dataset.npc3dReady = "true";
          active.add(el);
          return {
            setPointer: vi.fn(),
            celebrate: vi.fn(),
            setVisible: vi.fn(),
            dispose: () => {
              active.delete(el);
            },
          };
        },
      })),
    });

    // a, b, and c are active and still in visibleStages.
    observerCb!([
      { target: stages[0]!, isIntersecting: true },
      { target: stages[1]!, isIntersecting: true },
      { target: stages[2]!, isIntersecting: true },
    ]);
    await flushMicrotasks();
    expect(active.has(stages[0]!)).toBe(true);
    expect(active.has(stages[1]!)).toBe(true);
    expect(active.has(stages[2]!)).toBe(true);

    // Track filter hides a and b synchronously and promotes d and e before observerCb fires.
    npcs[0]!.hidden = true;
    npcs[1]!.hidden = true;
    npcs[3]!.dispatchEvent(new CustomEvent("npc-stage:promote"));
    npcs[4]!.dispatchEvent(new CustomEvent("npc-stage:promote"));
    await flushMicrotasks();

    expect(active.size).toBe(3);
    expect(active.has(stages[0]!)).toBe(false);
    expect(active.has(stages[1]!)).toBe(false);
    expect(active.has(stages[2]!)).toBe(true);
    expect(active.has(stages[3]!)).toBe(true);
    expect(active.has(stages[4]!)).toBe(true);

    dispose();
  });

  it("re-observes stages when prefers-reduced-motion toggles false -> true -> false", async () => {
    const { document, stages } = makeMultiDom([{ slug: "a", instanceId: "a" }]);
    stages[0]!.dataset.npcDefer = "interaction";
    const npc = document.querySelector<HTMLElement>("[data-character-npc]")!;
    const observe = vi.fn();
    const disconnect = vi.fn();
    const setVisible = vi.fn();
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
        return { observe, unobserve: vi.fn(), disconnect };
      },
      loadStage3D: vi.fn(async () => ({
        mountNpcStage3D: async (el: HTMLElement) => {
          el.dataset.npc3dReady = "true";
          return { setPointer: vi.fn(), celebrate: vi.fn(), setVisible, dispose: vi.fn() };
        },
      })),
    });

    expect(observe).toHaveBeenCalledTimes(1);
    observerCb!([{ target: stages[0]!, isIntersecting: true }]);

    motionListener!({ matches: true });
    expect(disconnect).toHaveBeenCalledTimes(1);

    motionListener!({ matches: false });
    expect(observe).toHaveBeenCalledTimes(2);
    expect(observe).toHaveBeenLastCalledWith(stages[0]!);

    // Observer re-delivers intersecting state, then promotion mounts with setVisible(true).
    observerCb!([{ target: stages[0]!, isIntersecting: true }]);
    npc.dispatchEvent(new CustomEvent("npc-stage:promote"));
    await flushMicrotasks();
    expect(setVisible).toHaveBeenLastCalledWith(true);

    dispose();
  });

  it("syncs dialog.hidden = true on native close events (closedby=any light dismiss)", () => {
    const { document, openBtns, dialogs } = makeMultiDom([{ slug: "linken", instanceId: "team-linken" }]);
    const dispose = initCharacterNpcs(document, {
      matchMedia: () => ({ matches: true }),
      hasWebGL: () => false,
    });

    openBtns[0]!.click();
    expect(dialogs[0]!.hidden).toBe(false);
    dialogs[0]!.removeAttribute("open");
    dialogs[0]!.dispatchEvent(new Event("close"));
    expect(dialogs[0]!.hidden).toBe(true);

    dispose();
  });
});

describe("CharacterNpcStage component and runtime contracts", () => {
  it("supports instanceId, safe css posterMode without img, quest-body slot, inlinePanel, and modal scroll containment", () => {
    const astroSource = readFileSync(
      path.join(REPO, "site/src/components/colympus/CharacterNpcStage.astro"),
      "utf8",
    );
    expect(astroSource).toContain("instanceId?: string;");
    expect(astroSource).toContain("data-npc-instance={id}");
    expect(astroSource).toContain('posterMode?: "img" | "css";');
    expect(astroSource).toContain("SAFE_POSTER_SRC_RE = /^\\/art\\/[A-Za-z0-9._\\-\\/]+$/;");
    expect(astroSource).toContain('src.split("/").includes("..")');
    expect(astroSource).toContain('<slot name="quest-body" />');
    expect(astroSource).toContain('<slot name="quest-inline" />');
    expect(astroSource).toContain("inlinePanel?: boolean;");
    expect(astroSource).toContain(".npc-parchment:modal");
    expect(astroSource).toContain("overscroll-behavior: contain;");
    expect(astroSource).toContain("overflow: hidden;");
    expect(astroSource).toContain("background-image: var(--npc-poster-url);");
    expect(astroSource).toContain("background-size: contain;");
    expect(astroSource).toContain("background-repeat: no-repeat;");
    expect(astroSource).toContain(".npc-stage__fallback--css.npc-stage__fallback--medallion");
    expect(astroSource).toContain("hideDefaultActions?: boolean;");
    expect(astroSource).toContain("dialogWide?: boolean;");
    expect(astroSource).toContain("giverLabel?: string;");
    expect(astroSource).toContain("questDialogue?: string;");
    expect(astroSource).toContain("npc-parchment__dialogue");
    expect(astroSource).toContain("npc-parchment__avatar-css");
    expect(astroSource).toContain("Invalid dialogAvatarSrc for posterMode=\"css\"");
    expect(astroSource).toContain("{!hideDefaultActions && (");
    expect(astroSource).toContain("defer3D?: boolean;");
    expect(astroSource).toContain("compact?: boolean;");
    expect(astroSource).toContain("closeLabel?: string;");
    expect(astroSource).toContain("disclosureAttr?: boolean;");
    expect(astroSource).toContain('closedby: "any"');

    const cssBranchMatch = astroSource.match(
      /posterMode === "css" \? \(([\s\S]*?)\) : \(/,
    );
    expect(cssBranchMatch).not.toBeNull();
    expect(cssBranchMatch![1]).not.toContain("<img");
    expect(cssBranchMatch![1]).toContain("npc-stage__fallback--css");

    const clientSource = readFileSync(
      path.join(REPO, "site/src/components/colympus/npc-stage.client.ts"),
      "utf8",
    );
    expect(clientSource).not.toMatch(/^\s*import\s+.*from\s+["']three["']/m);

    const runtime3dSource = readFileSync(
      path.join(REPO, "site/src/components/colympus/npc-stage-3d.ts"),
      "utf8",
    );
    expect(runtime3dSource).toContain('getExtension?.("WEBGL_lose_context")?.loseContext?.()');
    expect(astroSource).toContain("data-npc-moves");
    expect(astroSource).toContain("role=\"group\"");
    expect(astroSource).toContain('data-npc-move="greeting"');
    expect(astroSource).toContain('data-npc-move="dance"');
    expect(astroSource).toContain('data-npc-move="battle"');
  });

  it("wires sibling movement buttons, hides under reduced motion, promotes defer3D, unpauses, and passes axe", async () => {
    const doc = new DOMParser().parseFromString(
      `<section class="lp-hero">
        <div data-character-npc="linken" role="group" aria-label="Interactive 3D scene of Linken, LinkedIn Hero">
          <a href="/colympus/" class="npc-stage__actor" data-npc-open data-npc-model="/art/characters/linken-ocarina.glb" data-npc-defer="interaction" data-npc-movement="greeting">
            <canvas aria-hidden="true"></canvas>
            <span>Linken</span>
          </a>
          <div class="npc-stage__moves" role="group" aria-label="Choose movement for Linken" data-npc-moves hidden>
            <button type="button" data-npc-move="greeting" aria-pressed="true">Greet</button>
            <button type="button" data-npc-move="dance" aria-pressed="false">Dance</button>
            <button type="button" data-npc-move="battle" aria-pressed="false">Battle</button>
          </div>
          <button type="button" data-npc-pause aria-pressed="false">Pause motion</button>
        </div>
      </section>`,
      "text/html",
    );
    const stage = doc.querySelector<HTMLElement>("[data-npc-model]")!;
    const movesGroup = doc.querySelector<HTMLElement>("[data-npc-moves]")!;
    const danceBtn = doc.querySelector<HTMLButtonElement>('[data-npc-move="dance"]')!;
    const battleBtn = doc.querySelector<HTMLButtonElement>('[data-npc-move="battle"]')!;
    const greetBtn = doc.querySelector<HTMLButtonElement>('[data-npc-move="greeting"]')!;
    const pauseBtn = doc.querySelector<HTMLButtonElement>("[data-npc-pause]")!;

    expect(movesGroup.closest("a")).toBeNull();

    // Under prefers-reduced-motion: reduce, movement controls stay hidden.
    const rmDispose = initCharacterNpcs(doc, {
      matchMedia: () => ({ matches: true }),
      hasWebGL: () => true,
      loadStage3D: vi.fn(),
    });
    expect(movesGroup.hidden).toBe(true);
    rmDispose();

    const setMovement = vi.fn();
    const setVisible = vi.fn();
    const mountNpcStage3D = vi.fn(async () => ({
      setPointer: vi.fn(),
      celebrate: vi.fn(),
      setMovement,
      getMovement: () => "greeting" as const,
      getAvailableMovements: () => ["greeting", "dance", "battle"] as const,
      setVisible,
      dispose: vi.fn(),
    }));
    const dispose = initCharacterNpcs(doc, {
      matchMedia: () => ({ matches: false }),
      hasWebGL: () => true,
      createObserver: () => ({ observe: vi.fn(), unobserve: vi.fn(), disconnect: vi.fn() }),
      loadStage3D: async () => ({ mountNpcStage3D }),
    });

    expect(movesGroup.hidden).toBe(false);
    // Clicking Dance promotes the defer3D stage and persists data-npc-movement.
    danceBtn.click();
    await new Promise((r) => setTimeout(r, 0));
    expect(stage.dataset.npcMovement).toBe("dance");
    expect(danceBtn.getAttribute("aria-pressed")).toBe("true");
    expect(greetBtn.getAttribute("aria-pressed")).toBe("false");
    expect(mountNpcStage3D).toHaveBeenCalledTimes(1);
    expect(setMovement).toHaveBeenCalledWith("dance");

    // Pause, then click Battle: unpauses and switches movement.
    pauseBtn.click();
    expect(pauseBtn.getAttribute("aria-pressed")).toBe("true");
    battleBtn.click();
    expect(pauseBtn.getAttribute("aria-pressed")).toBe("false");
    expect(stage.dataset.npcMovement).toBe("battle");
    expect(setMovement).toHaveBeenCalledWith("battle");

    // External shared pause stays paused on movement click while updating selection.
    const npc = doc.querySelector<HTMLElement>("[data-character-npc]")!;
    setVisible.mockClear();
    npc.dispatchEvent(new CustomEvent("npc-stage:set-paused", { detail: { paused: true } }));
    expect(setVisible).toHaveBeenCalledWith(false);
    setVisible.mockClear();
    greetBtn.click();
    expect(stage.dataset.npcMovement).toBe("greeting");
    expect(setMovement).toHaveBeenCalledWith("greeting");
    expect(setVisible).not.toHaveBeenCalledWith(true);

    const axeRes = await axe.run(doc.body, { rules: { "color-contrast": { enabled: false } } });
    expect(axeRes.violations).toEqual([]);

    dispose();
    expect(movesGroup.hidden).toBe(true);
  });
});
