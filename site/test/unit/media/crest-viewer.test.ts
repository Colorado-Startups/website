// @vitest-environment jsdom
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it, vi } from "vitest";

import { CREST_3D_MODELS, type Crest3DId } from "../../../src/components/media/crest-models";
import type { CrestStage3DController, CrestStage3DOptions } from "../../../src/components/media/crest-stage-3d";
import { initCrestViewers } from "../../../src/components/media/crest-viewer.client";

const REPO = path.resolve(__dirname, "../../../..");
const lock = JSON.parse(readFileSync(path.join(REPO, "brand.lock.json"), "utf8")) as {
  files: Record<string, string>;
};
const sizes = JSON.parse(readFileSync(path.join(REPO, "site/public/art/brand/sizes.json"), "utf8")) as Record<
  string,
  unknown
>;

type ObserverCallback = (entries: Array<{ target: Element; isIntersecting: boolean }>) => void;

function makeFakeObserverFactory() {
  const callbacks: ObserverCallback[] = [];
  const observed: Element[] = [];
  const unobserve = vi.fn();
  const disconnect = vi.fn();
  const createObserver = (cb: ObserverCallback) => {
    callbacks.push(cb);
    return {
      observe: (el: Element) => {
        observed.push(el);
      },
      unobserve,
      disconnect,
    };
  };
  const trigger = (target: Element, isIntersecting: boolean) => {
    for (const cb of callbacks) cb([{ target, isIntersecting }]);
  };
  return { createObserver, observed, unobserve, disconnect, trigger };
}

async function flushMicrotasks(turns = 8): Promise<void> {
  for (let i = 0; i < turns; i += 1) await Promise.resolve();
}

describe("CREST_3D_MODELS Brand lock and disk integrity", () => {
  const glbIds: Crest3DId[] = [
    "colorado-startups",
    "photon-mountain",
    "space-peak",
    "fusion-canyon",
    "genome-basin",
    "aero-plateau",
    "therma-caldera",
  ];

  it("pins and ships all 7 GLBs and posters outside sizes.json", () => {
    for (const id of glbIds) {
      const meta = CREST_3D_MODELS[id];
      expect(meta.glb, id).toBe(`/art/brand/3d/${id}.glb`);
      expect(meta.poster, id).toBe(`/art/brand/3d/${id}-poster.jpg`);
      expect(lock.files[`dist/3d/${id}.glb`], `${id}.glb locked`).toMatch(/^[0-9a-f]{64}$/);
      expect(lock.files[`dist/3d/${id}-poster.jpg`], `${id}-poster.jpg locked`).toMatch(/^[0-9a-f]{64}$/);
      expect(existsSync(path.join(REPO, "site/public", meta.glb!)), meta.glb).toBe(true);
      expect(existsSync(path.join(REPO, "site/public", meta.poster)), meta.poster).toBe(true);
    }

    for (const key of Object.keys(sizes)) {
      expect(key.includes("3d"), `unexpected 3d key in sizes.json: ${key}`).toBe(false);
      expect(key.endsWith("-poster"), `unexpected poster key in sizes.json: ${key}`).toBe(false);
    }
  });

  it("provides a clean 2D fallback for Helios Mesa until Brand ships its GLB", () => {
    const helios = CREST_3D_MODELS["helios-mesa"];
    expect(helios.glb).toBeUndefined();
    expect(helios.poster).toBe("/art/brand/helios-mesa-512-512.webp");
    expect(existsSync(path.join(REPO, "site/public", helios.poster))).toBe(true);
  });
});

describe("CrestViewer3D.astro static guard", () => {
  const astroSource = readFileSync(path.join(REPO, "site/src/components/media/CrestViewer3D.astro"), "utf8");
  const clientSource = readFileSync(path.join(REPO, "site/src/components/media/crest-viewer.client.ts"), "utf8");
  const stageSource = readFileSync(path.join(REPO, "site/src/components/media/crest-stage-3d.ts"), "utf8");
  const sharedSource = readFileSync(path.join(REPO, "site/src/lib/three/stage-shared.ts"), "utf8");

  it("avoids is:inline, keeps three and stage-shared behind dynamic import, and enforces TextureLoader for strict CSP", () => {
    expect(astroSource).not.toContain("is:inline");
    expect(astroSource).not.toMatch(/from\s+["']three["']/);
    expect(astroSource).toContain("data-crest3d-ready");
    expect(clientSource).not.toMatch(/import\s+(?!type\s)[^;]*from\s+["']three/);
    expect(clientSource).not.toMatch(/import\s+(?!type\s)[^;]*stage-shared/);
    expect(clientSource).toContain('import("./crest-stage-3d")');
    expect(stageSource).toContain("../../lib/three/stage-shared");
    expect(stageSource).toContain("createStageGLTFLoader");
    expect(sharedSource).toContain("cs-csp-texture");
    expect(sharedSource).toContain("TextureLoader");
    expect(sharedSource).toContain("MeshoptDecoder");
  });
});

describe("initCrestViewers", () => {
  function setupDom(autoLoad = true) {
    const doc = new DOMParser().parseFromString(
      `<figure data-crest-viewer="photon-mountain" data-crest-model="/art/brand/3d/photon-mountain.glb" data-crest-auto="${autoLoad ? "true" : "false"}">
        <div data-crest-stage tabindex="0">
          <img src="/art/brand/3d/photon-mountain-poster.jpg" alt="Photon Mountain crest" />
          <canvas aria-hidden="true"></canvas>
        </div>
        <button type="button" data-crest-activate>Inspect in 3D</button>
        <button type="button" data-crest-pause aria-pressed="false" hidden>Pause spin</button>
        <button type="button" data-crest-reset hidden>Reset view</button>
        <p data-crest-status aria-live="polite"></p>
      </figure>`,
      "text/html",
    );
    const figure = doc.querySelector<HTMLElement>("[data-crest-viewer]")!;
    const stage = doc.querySelector<HTMLElement>("[data-crest-stage]")!;
    const activateBtn = doc.querySelector<HTMLButtonElement>("[data-crest-activate]")!;
    const pauseBtn = doc.querySelector<HTMLButtonElement>("[data-crest-pause]")!;
    const resetBtn = doc.querySelector<HTMLButtonElement>("[data-crest-reset]")!;
    const status = doc.querySelector<HTMLElement>("[data-crest-status]")!;
    return { document: doc, figure, stage, activateBtn, pauseBtn, resetBtn, status };
  }

  function makeMockController() {
    const ctrl: CrestStage3DController = {
      setPaused: vi.fn(),
      resetView: vi.fn(),
      nudge: vi.fn(),
      setVisible: vi.fn(),
      dispose: vi.fn(),
    };
    const mountCrestStage3D = vi.fn(
      async (_container: HTMLElement, _canvas: HTMLCanvasElement, _url: string, _opts?: CrestStage3DOptions) => ctrl,
    );
    const loadStage3D = vi.fn(async () => ({ mountCrestStage3D }));
    return { ctrl, mountCrestStage3D, loadStage3D };
  }

  it("initializes idempotently, loads on intersection, toggles pause/spin, resets, handles keys, and disposes", async () => {
    const { document, figure, stage, activateBtn, pauseBtn, resetBtn, status } = setupDom();
    const fake = makeFakeObserverFactory();
    const mock = makeMockController();

    const disposeA = initCrestViewers(document, {
      matchMedia: () => ({ matches: false }),
      hasWebGL: () => true,
      createObserver: fake.createObserver,
      loadStage3D: mock.loadStage3D,
    });
    const disposeB = initCrestViewers(document, {
      matchMedia: () => ({ matches: false }),
      hasWebGL: () => true,
      createObserver: fake.createObserver,
      loadStage3D: mock.loadStage3D,
    });

    expect(fake.observed).toEqual([stage]);
    expect(mock.loadStage3D).not.toHaveBeenCalled();

    fake.trigger(stage, true);
    await flushMicrotasks();

    expect(mock.loadStage3D).toHaveBeenCalledTimes(1);
    expect(mock.mountCrestStage3D).toHaveBeenCalledWith(
      figure,
      expect.any(HTMLCanvasElement),
      "/art/brand/3d/photon-mountain.glb",
      expect.objectContaining({ startPaused: false, onContextLost: expect.any(Function) }),
    );
    expect(activateBtn.hidden).toBe(true);
    expect(pauseBtn.hidden).toBe(false);
    expect(resetBtn.hidden).toBe(false);
    expect(status.textContent).toContain("3D crest ready");

    pauseBtn.click();
    expect(mock.ctrl.setPaused).toHaveBeenCalledWith(true);
    expect(pauseBtn.getAttribute("aria-pressed")).toBe("true");
    expect(pauseBtn.textContent).toBe("Spin");

    pauseBtn.click();
    expect(mock.ctrl.setPaused).toHaveBeenCalledWith(false);
    expect(pauseBtn.getAttribute("aria-pressed")).toBe("false");
    expect(pauseBtn.textContent).toBe("Pause spin");

    const modReload = new KeyboardEvent("keydown", { key: "r", metaKey: true, bubbles: true, cancelable: true });
    stage.dispatchEvent(modReload);
    expect(modReload.defaultPrevented).toBe(false);
    expect(mock.ctrl.resetView).not.toHaveBeenCalled();

    const ctrlReload = new KeyboardEvent("keydown", { key: "R", ctrlKey: true, bubbles: true, cancelable: true });
    stage.dispatchEvent(ctrlReload);
    expect(ctrlReload.defaultPrevented).toBe(false);
    expect(mock.ctrl.resetView).not.toHaveBeenCalled();

    const altBack = new KeyboardEvent("keydown", { key: "ArrowLeft", altKey: true, bubbles: true, cancelable: true });
    stage.dispatchEvent(altBack);
    expect(altBack.defaultPrevented).toBe(false);

    stage.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }));
    expect(mock.ctrl.nudge).toHaveBeenCalledWith(-0.22, 0);

    stage.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    expect(mock.ctrl.nudge).toHaveBeenCalledWith(0.22, 0);

    stage.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true }));
    expect(mock.ctrl.nudge).toHaveBeenCalledWith(0, -0.22);

    stage.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
    expect(mock.ctrl.nudge).toHaveBeenCalledWith(0, 0.22);

    stage.dispatchEvent(new KeyboardEvent("keydown", { key: "r", bubbles: true }));
    expect(mock.ctrl.resetView).toHaveBeenCalledTimes(1);

    resetBtn.click();
    expect(mock.ctrl.resetView).toHaveBeenCalledTimes(2);

    fake.trigger(stage, false);
    expect(mock.ctrl.setVisible).toHaveBeenCalledWith(false);

    disposeB();
    disposeA();
    expect(fake.disconnect).toHaveBeenCalledTimes(1);
    expect(mock.ctrl.dispose).toHaveBeenCalledTimes(1);
    expect(figure.dataset.crestInit).toBeUndefined();
  });

  it("skips auto-load under prefers-reduced-motion: reduce, but boots paused when clicked", async () => {
    const { document, figure, pauseBtn, activateBtn } = setupDom();
    const fake = makeFakeObserverFactory();
    const mock = makeMockController();

    const dispose = initCrestViewers(document, {
      matchMedia: () => ({ matches: true }),
      hasWebGL: () => true,
      createObserver: fake.createObserver,
      loadStage3D: mock.loadStage3D,
    });

    expect(fake.observed).toHaveLength(0);
    expect(mock.loadStage3D).not.toHaveBeenCalled();

    activateBtn.click();
    await flushMicrotasks();

    expect(mock.mountCrestStage3D).toHaveBeenCalledWith(
      figure,
      expect.any(HTMLCanvasElement),
      "/art/brand/3d/photon-mountain.glb",
      expect.objectContaining({ startPaused: true, onContextLost: expect.any(Function) }),
    );
    expect(pauseBtn.getAttribute("aria-pressed")).toBe("true");
    expect(pauseBtn.textContent).toBe("Spin");
    dispose();
  });

  it("keeps poster visible and surfaces error status when 3D load fails", async () => {
    const { document, figure, activateBtn, pauseBtn, resetBtn, status } = setupDom(false);
    const loadStage3D = vi.fn(async () => {
      throw new Error("boom");
    });

    const dispose = initCrestViewers(document, {
      matchMedia: () => ({ matches: false }),
      hasWebGL: () => true,
      loadStage3D,
    });

    activateBtn.click();
    await flushMicrotasks();

    expect(figure.dataset.crest3dError).toBe("true");
    expect(figure.dataset.crest3dReady).toBeUndefined();
    expect(activateBtn.hidden).toBe(false);
    expect(activateBtn.disabled).toBe(false);
    expect(pauseBtn.hidden).toBe(true);
    expect(resetBtn.hidden).toBe(true);
    expect(status.textContent).toContain("3D view unavailable");
    dispose();
  });

  it("resets controls, announces fallback on WebGL context loss, and restores visibility tracking on retry", async () => {
    const { document, figure, stage, activateBtn, pauseBtn, resetBtn, status } = setupDom(true);
    const fake = makeFakeObserverFactory();
    let capturedOnContextLost: (() => void) | undefined;
    const ctrlA: CrestStage3DController = {
      setPaused: vi.fn(),
      resetView: vi.fn(),
      nudge: vi.fn(),
      setVisible: vi.fn(),
      dispose: vi.fn(),
    };
    const ctrlB: CrestStage3DController = {
      setPaused: vi.fn(),
      resetView: vi.fn(),
      nudge: vi.fn(),
      setVisible: vi.fn(),
      dispose: vi.fn(),
    };
    let mounts = 0;
    const loadStage3D = vi.fn(async () => ({
      mountCrestStage3D: vi.fn(
        async (_container: HTMLElement, _canvas: HTMLCanvasElement, _url: string, opts?: CrestStage3DOptions) => {
          mounts += 1;
          capturedOnContextLost = opts?.onContextLost;
          return mounts === 1 ? ctrlA : ctrlB;
        },
      ),
    }));

    const dispose = initCrestViewers(document, {
      matchMedia: () => ({ matches: false }),
      hasWebGL: () => true,
      createObserver: fake.createObserver,
      loadStage3D,
    });

    fake.trigger(stage, true);
    await flushMicrotasks();
    expect(activateBtn.hidden).toBe(true);
    expect(pauseBtn.hidden).toBe(false);
    expect(resetBtn.hidden).toBe(false);

    capturedOnContextLost?.();
    // Controller stays mounted so automatic webglcontextrestored can recover.
    expect(ctrlA.dispose).not.toHaveBeenCalled();
    expect(figure.dataset.crest3dError).toBe("true");
    expect(figure.dataset.crest3dReady).toBeUndefined();
    expect(activateBtn.hidden).toBe(false);
    expect(activateBtn.disabled).toBe(false);
    expect(pauseBtn.hidden).toBe(true);
    expect(resetBtn.hidden).toBe(true);
    expect(status.textContent).toContain("3D view unavailable");

    // Re-intersecting alone must not auto-loop retry after failure.
    fake.trigger(stage, false);
    fake.trigger(stage, true);
    await flushMicrotasks();
    expect(loadStage3D).toHaveBeenCalledTimes(1);

    // Clicking Inspect in 3D mounts ctrlB on a fresh cloned canvas, disposes ctrlA, swaps it in, and tracks visibility.
    const originalCanvas = stage.querySelector("canvas");
    activateBtn.click();
    await flushMicrotasks();
    expect(ctrlA.dispose).toHaveBeenCalledTimes(1);
    expect(loadStage3D).toHaveBeenCalledTimes(2);
    expect(stage.querySelector("canvas")).not.toBe(originalCanvas);
    fake.trigger(stage, false);
    expect(ctrlB.setVisible).toHaveBeenCalledWith(false);
    dispose();
  });

  it("keeps original controller and recovery listener intact when manual retry fails during context loss", async () => {
    const { document, figure, stage, activateBtn, pauseBtn, resetBtn, status } = setupDom(true);
    const fake = makeFakeObserverFactory();
    const originalCanvas = stage.querySelector("canvas");
    let capturedOnContextLost: (() => void) | undefined;
    let capturedOnContextRestored: (() => void) | undefined;
    const ctrlA: CrestStage3DController = {
      setPaused: vi.fn(),
      resetView: vi.fn(),
      nudge: vi.fn(),
      setVisible: vi.fn(),
      dispose: vi.fn(),
    };
    let mounts = 0;
    const loadStage3D = vi.fn(async () => ({
      mountCrestStage3D: vi.fn(
        async (_container: HTMLElement, _canvas: HTMLCanvasElement, _url: string, opts?: CrestStage3DOptions) => {
          mounts += 1;
          if (mounts === 1) {
            capturedOnContextLost = opts?.onContextLost;
            capturedOnContextRestored = opts?.onContextRestored;
            return ctrlA;
          }
          throw new Error("context still lost");
        },
      ),
    }));

    const dispose = initCrestViewers(document, {
      matchMedia: () => ({ matches: false }),
      hasWebGL: () => true,
      createObserver: fake.createObserver,
      loadStage3D,
    });

    fake.trigger(stage, true);
    await flushMicrotasks();
    capturedOnContextLost?.();
    expect(ctrlA.dispose).not.toHaveBeenCalled();

    activateBtn.click();
    await flushMicrotasks();
    expect(loadStage3D).toHaveBeenCalledTimes(2);
    expect(ctrlA.dispose).not.toHaveBeenCalled();
    expect(stage.querySelector("canvas")).toBe(originalCanvas);
    expect(figure.dataset.crest3dError).toBe("true");
    expect(activateBtn.hidden).toBe(false);
    expect(activateBtn.disabled).toBe(false);
    expect(status.textContent).toContain("3D view unavailable");

    capturedOnContextRestored?.();
    expect(figure.dataset.crest3dError).toBeUndefined();
    expect(activateBtn.hidden).toBe(true);
    expect(pauseBtn.hidden).toBe(false);
    expect(resetBtn.hidden).toBe(false);
    expect(status.textContent).toContain("3D crest restored");

    dispose();
    expect(ctrlA.dispose).toHaveBeenCalledTimes(1);
  });

  it("disposes in-flight retry controller if original context restores before retry finishes", async () => {
    const { document, figure, stage, activateBtn, pauseBtn, resetBtn, status } = setupDom(true);
    const fake = makeFakeObserverFactory();
    const originalCanvas = stage.querySelector("canvas");
    let capturedOnContextLost: (() => void) | undefined;
    let capturedOnContextRestored: (() => void) | undefined;
    let resolveRetry!: (ctrl: CrestStage3DController) => void;
    const ctrlA: CrestStage3DController = {
      setPaused: vi.fn(),
      resetView: vi.fn(),
      nudge: vi.fn(),
      setVisible: vi.fn(),
      dispose: vi.fn(),
    };
    const ctrlB: CrestStage3DController = {
      setPaused: vi.fn(),
      resetView: vi.fn(),
      nudge: vi.fn(),
      setVisible: vi.fn(),
      dispose: vi.fn(),
    };
    let mounts = 0;
    const loadStage3D = vi.fn(async () => ({
      mountCrestStage3D: vi.fn(
        async (_container: HTMLElement, _canvas: HTMLCanvasElement, _url: string, opts?: CrestStage3DOptions) => {
          mounts += 1;
          if (mounts === 1) {
            capturedOnContextLost = opts?.onContextLost;
            capturedOnContextRestored = opts?.onContextRestored;
            return ctrlA;
          }
          return new Promise<CrestStage3DController>((resolve) => {
            resolveRetry = resolve;
          });
        },
      ),
    }));

    const dispose = initCrestViewers(document, {
      matchMedia: () => ({ matches: false }),
      hasWebGL: () => true,
      createObserver: fake.createObserver,
      loadStage3D,
    });

    fake.trigger(stage, true);
    await flushMicrotasks();
    capturedOnContextLost?.();

    activateBtn.click();
    await flushMicrotasks();
    capturedOnContextRestored?.();

    resolveRetry(ctrlB);
    await flushMicrotasks();

    expect(ctrlB.dispose).toHaveBeenCalledTimes(1);
    expect(ctrlA.dispose).not.toHaveBeenCalled();
    expect(stage.querySelector("canvas")).toBe(originalCanvas);
    expect(figure.dataset.crest3dReady).toBe("true");
    expect(figure.dataset.crest3dError).toBeUndefined();
    expect(activateBtn.hidden).toBe(true);
    expect(pauseBtn.hidden).toBe(false);
    expect(resetBtn.hidden).toBe(false);
    expect(status.textContent).toContain("3D crest restored");

    dispose();
    expect(ctrlA.dispose).toHaveBeenCalledTimes(1);
  });

  it("restores crest controls and announces recovery automatically on onContextRestored", async () => {
    const { document, figure, stage, activateBtn, pauseBtn, resetBtn, status } = setupDom(true);
    const fake = makeFakeObserverFactory();
    let capturedOnContextLost: (() => void) | undefined;
    let capturedOnContextRestored: (() => void) | undefined;
    const ctrl: CrestStage3DController = {
      setPaused: vi.fn(),
      resetView: vi.fn(),
      nudge: vi.fn(),
      setVisible: vi.fn(),
      dispose: vi.fn(),
    };
    const loadStage3D = vi.fn(async () => ({
      mountCrestStage3D: vi.fn(
        async (_container: HTMLElement, _canvas: HTMLCanvasElement, _url: string, opts?: CrestStage3DOptions) => {
          capturedOnContextLost = opts?.onContextLost;
          capturedOnContextRestored = opts?.onContextRestored;
          return ctrl;
        },
      ),
    }));

    const dispose = initCrestViewers(document, {
      matchMedia: () => ({ matches: false }),
      hasWebGL: () => true,
      createObserver: fake.createObserver,
      loadStage3D,
    });

    fake.trigger(stage, true);
    await flushMicrotasks();
    expect(activateBtn.hidden).toBe(true);
    expect(pauseBtn.hidden).toBe(false);

    // Pause before context loss so recovery preserves the paused toggle state.
    pauseBtn.click();
    expect(pauseBtn.getAttribute("aria-pressed")).toBe("true");

    capturedOnContextLost?.();
    expect(ctrl.dispose).not.toHaveBeenCalled();
    expect(figure.dataset.crest3dError).toBe("true");
    expect(activateBtn.hidden).toBe(false);
    expect(pauseBtn.hidden).toBe(true);
    expect(resetBtn.hidden).toBe(true);

    // Controls and keyboard shortcuts must ignore input while WebGL context is lost.
    stage.dispatchEvent(new KeyboardEvent("keydown", { key: "r", bubbles: true, cancelable: true }));
    stage.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true, cancelable: true }));
    resetBtn.click();
    pauseBtn.click();
    expect(ctrl.resetView).not.toHaveBeenCalled();
    expect(ctrl.nudge).not.toHaveBeenCalled();
    expect(ctrl.setPaused).toHaveBeenCalledTimes(1);
    expect(status.textContent).toContain("3D view unavailable");

    capturedOnContextRestored?.();
    expect(ctrl.dispose).not.toHaveBeenCalled();
    expect(activateBtn.hidden).toBe(true);
    expect(pauseBtn.hidden).toBe(false);
    expect(pauseBtn.getAttribute("aria-pressed")).toBe("true");
    expect(resetBtn.hidden).toBe(false);
    expect(status.textContent).toContain("3D crest restored");

    dispose();
    expect(ctrl.dispose).toHaveBeenCalledTimes(1);
  });

  it("keeps fallback UI when onContextLost fires during initial mount", async () => {
    const { document, figure, stage, activateBtn, pauseBtn, resetBtn, status } = setupDom(true);
    const fake = makeFakeObserverFactory();
    const ctrl: CrestStage3DController = {
      setPaused: vi.fn(),
      resetView: vi.fn(),
      nudge: vi.fn(),
      setVisible: vi.fn(),
      dispose: vi.fn(),
    };
    const loadStage3D = vi.fn(async () => ({
      mountCrestStage3D: vi.fn(
        async (_container: HTMLElement, _canvas: HTMLCanvasElement, _url: string, opts?: CrestStage3DOptions) => {
          opts?.onContextLost?.();
          return ctrl;
        },
      ),
    }));

    const dispose = initCrestViewers(document, {
      matchMedia: () => ({ matches: false }),
      hasWebGL: () => true,
      createObserver: fake.createObserver,
      loadStage3D,
    });

    fake.trigger(stage, true);
    await flushMicrotasks();

    expect(figure.dataset.crest3dError).toBe("true");
    expect(activateBtn.hidden).toBe(false);
    expect(pauseBtn.hidden).toBe(true);
    expect(resetBtn.hidden).toBe(true);
    expect(status.textContent).toContain("3D view unavailable");
    dispose();
  });

  it("falls back cleanly when WebGL is unavailable", async () => {
    const { document, figure, activateBtn, status } = setupDom(false);
    const loadStage3D = vi.fn();

    const dispose = initCrestViewers(document, {
      matchMedia: () => ({ matches: false }),
      hasWebGL: () => false,
      loadStage3D,
    });

    activateBtn.click();
    await flushMicrotasks();
    expect(loadStage3D).not.toHaveBeenCalled();
    expect(figure.dataset.crest3dError).toBe("true");
    expect(status.textContent).toContain("3D view unavailable");
    dispose();
  });
});
