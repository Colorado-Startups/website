// @vitest-environment jsdom
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it, vi } from "vitest";

import { initAmbientClips } from "../../../src/components/media/ambient-clip";
import {
  fireRiveTrigger,
  initRiveCanvases,
  setRiveBoolean,
  type RiveRuntimeBundle,
} from "../../../src/components/media/rive-loader";
import { AMBIENT_CLIPS, RIVE_SCENES } from "../../../src/components/media/rive-scenes";

const REPO = path.resolve(__dirname, "../../../..");
const lock = JSON.parse(readFileSync(path.join(REPO, "brand.lock.json"), "utf8")) as {
  repo: string;
  tag: string;
  files: Record<string, string>;
};
const sizes = JSON.parse(readFileSync(path.join(REPO, "site/public/art/brand/sizes.json"), "utf8")) as Record<
  string,
  { file: string }
>;

type ObserverCallback = (entries: Array<{ target: Element; isIntersecting: boolean }>) => void;

function makeFakeObserverFactory() {
  const callbacks: ObserverCallback[] = [];
  const observed: Element[] = [];
  const disconnect = vi.fn();
  const createObserver = (cb: ObserverCallback) => {
    callbacks.push(cb);
    return {
      observe: (el: Element) => {
        observed.push(el);
      },
      unobserve: vi.fn(),
      disconnect,
    };
  };
  const trigger = (target: Element, isIntersecting: boolean) => {
    for (const cb of callbacks) cb([{ target, isIntersecting }]);
  };
  return { createObserver, observed, disconnect, trigger };
}

async function flushMicrotasks(turns = 6): Promise<void> {
  for (let i = 0; i < turns; i += 1) await Promise.resolve();
}

describe("brand Rive scenes and LTX clips lock and routing", () => {
  const riveIds = Object.keys(RIVE_SCENES) as (keyof typeof RIVE_SCENES)[];
  const clipIds = Object.keys(AMBIENT_CLIPS) as (keyof typeof AMBIENT_CLIPS)[];

  it("pins all 12 Rive scenes and routes binaries, posters, and sidecars separately", () => {
    expect(riveIds).toHaveLength(12);
    for (const id of riveIds) {
      const meta = RIVE_SCENES[id];
      expect(lock.files[`dist/rive/${id}.riv`], `${id}.riv locked`).toMatch(/^[0-9a-f]{64}$/);
      expect(lock.files[`dist/rive/${id}-poster.jpg`], `${id}-poster.jpg locked`).toMatch(/^[0-9a-f]{64}$/);
      expect(lock.files[`dist/rive/${id}.json`], `${id}.json locked`).toMatch(/^[0-9a-f]{64}$/);

      expect(existsSync(path.join(REPO, "site/public", meta.src)), meta.src).toBe(true);
      expect(existsSync(path.join(REPO, "site/public", meta.poster)), meta.poster).toBe(true);
      const sidecarPath = path.join(REPO, "data/brand/rive", `${id}.json`);
      expect(existsSync(sidecarPath), sidecarPath).toBe(true);
      expect(existsSync(path.join(REPO, "site/public/art/brand/rive", `${id}.json`))).toBe(false);

      const sidecar = JSON.parse(readFileSync(sidecarPath, "utf8")) as {
        scene: string;
        artboard: { name: string; width: number; height: number };
        state_machine: { name: string };
      };
      expect(meta.scene).toBe(sidecar.scene);
      expect(meta.artboard).toBe(sidecar.artboard.name);
      expect(meta.width).toBe(sidecar.artboard.width);
      expect(meta.height).toBe(sidecar.artboard.height);
      expect(meta.stateMachine).toBe(sidecar.state_machine.name);
    }
  });

  it("pins all 18 LTX clips and routes videos, posters, and sidecars without collisions", () => {
    expect(clipIds).toHaveLength(18);
    for (const id of clipIds) {
      const meta = AMBIENT_CLIPS[id];
      expect(lock.files[`dist/clips/${id}.webm`], `${id}.webm locked`).toMatch(/^[0-9a-f]{64}$/);
      expect(lock.files[`dist/clips/${id}.mp4`], `${id}.mp4 locked`).toMatch(/^[0-9a-f]{64}$/);
      expect(lock.files[`dist/clips/${id}.json`], `${id}.json locked`).toMatch(/^[0-9a-f]{64}$/);

      expect(existsSync(path.join(REPO, "site/public", meta.webm)), meta.webm).toBe(true);
      expect(existsSync(path.join(REPO, "site/public", meta.mp4)), meta.mp4).toBe(true);
      const posterPath = meta.poster.split("?")[0]!;
      expect(existsSync(path.join(REPO, "site/public", posterPath)), meta.poster).toBe(true);
      if (posterPath.endsWith(".webp")) {
        expect(meta.poster, meta.poster).toMatch(/\?v=[0-9a-f]{8}$/);
      }
      const sidecarPath = path.join(REPO, "data/brand/clips", `${id}.json`);
      expect(existsSync(sidecarPath), sidecarPath).toBe(true);
      expect(existsSync(path.join(REPO, "site/public/art/brand", `${id}.json`))).toBe(false);

      if (id.startsWith("crest-")) {
        expect(lock.files[`dist/clips/${id}-poster.jpg`], `${id}-poster.jpg locked`).toMatch(/^[0-9a-f]{64}$/);
        expect(existsSync(path.join(REPO, "site/public/art/brand", `${id}-poster.jpg`))).toBe(true);
      }

      if (id.startsWith("region-")) {
        const regionId = id.slice("region-".length);
        expect(lock.files[`dist/regions/${regionId}.jpg`], `${regionId}.jpg locked`).toMatch(/^[0-9a-f]{64}$/);
        expect(existsSync(path.join(REPO, "site/public/art/brand", `${regionId}.jpg`))).toBe(true);
        expect(existsSync(path.join(REPO, "site/public/art/brand", `${regionId}-1440.webp`))).toBe(true);
      }
    }
  });

  it("keeps dist/rive and dist/clips files out of sizes.json", () => {
    for (const key of Object.keys(sizes)) {
      expect(key.startsWith("crest-"), `unexpected crest entry in sizes.json: ${key}`).toBe(false);
      expect(key.endsWith("-poster"), `unexpected poster entry in sizes.json: ${key}`).toBe(false);
    }
  });
});

describe("media Astro components", () => {
  const riveAstro = readFileSync(path.join(REPO, "site/src/components/media/RiveCanvas.astro"), "utf8");
  const clipAstro = readFileSync(path.join(REPO, "site/src/components/media/AmbientClip.astro"), "utf8");

  it("keeps RiveCanvas.astro free of is:inline and static @rive-app/canvas imports", () => {
    expect(riveAstro).not.toContain("is:inline");
    expect(riveAstro).not.toMatch(/import\s+[^;]*@rive-app\/canvas/);
    expect(riveAstro).toContain("overlay");
    expect(riveAstro).toContain("rive-canvas--overlay");
  });

  it("keeps AmbientClip.astro free of is:inline and data-region-clip", () => {
    expect(clipAstro).not.toContain("is:inline");
    expect(clipAstro).not.toContain("data-region-clip");
    expect(clipAstro).toContain("data-ambient-clip");
    expect(clipAstro).toContain('aria-hidden={decorative && !showToggle ? "true" : undefined}');
    expect(clipAstro).toMatch(/@media\s*\(prefers-reduced-motion:\s*reduce\)[\s\S]*\.ambient-clip__toggle\s*\{\s*display:\s*none;/);
  });
});

describe("initRiveCanvases", () => {
  function setupDom() {
    const doc = new DOMParser().parseFromString(
      `<div data-rive-canvas data-rive-src="/art/brand/rive/crest-master.riv" data-rive-artboard="Crest Colorado Startups" data-rive-state-machine="Crest" data-rive-fit="contain">
        <img src="/art/brand/rive/crest-master-poster.jpg" alt="Master crest" />
        <canvas aria-hidden="true"></canvas>
      </div>`,
      "text/html",
    );
    const container = doc.querySelector<HTMLElement>("[data-rive-canvas]")!;
    return { document: doc, container };
  }

  function makeMockBundle(options: { triggerError?: boolean } = {}) {
    const setWasmUrl = vi.fn();
    const setWasmFallbackUrl = vi.fn();
    const setWasmThreadsUrl = vi.fn();
    const play = vi.fn();
    const pause = vi.fn();
    const resizeDrawingSurfaceToCanvas = vi.fn();
    const cleanup = vi.fn();
    const triggerFn = vi.fn();
    const boolState = { value: false };
    const autoBindValues: Array<boolean | undefined> = [];

    class MockLayout {
      fit: string;
      constructor(params: { fit: string }) {
        this.fit = params.fit;
      }
    }

    class MockRive {
      viewModelInstance = {
        trigger: (name: string) => (name === "greet" || name === "replay" ? { trigger: triggerFn } : null),
        boolean: (name: string) => (name === "pointer" || name === "hover" ? boolState : null),
      };
      constructor(params: { autoBind?: boolean; onLoad?: () => void; onLoadError?: () => void }) {
        autoBindValues.push(params.autoBind);
        if (options.triggerError) {
          params.onLoadError?.();
        } else {
          params.onLoad?.();
        }
      }
      resizeDrawingSurfaceToCanvas = resizeDrawingSurfaceToCanvas;
      play = play;
      pause = pause;
      cleanup = cleanup;
    }

    const bundle: RiveRuntimeBundle = {
      Rive: MockRive,
      Layout: MockLayout,
      Fit: { Contain: "contain", Cover: "cover" },
      RuntimeLoader: { setWasmUrl, setWasmFallbackUrl, setWasmThreadsUrl },
      wasmUrl: "/_astro/rive.abc123.wasm",
    };

    const loadRuntime = vi.fn(async () => bundle);
    return {
      loadRuntime,
      setWasmUrl,
      setWasmFallbackUrl,
      setWasmThreadsUrl,
      play,
      pause,
      resizeDrawingSurfaceToCanvas,
      cleanup,
      triggerFn,
      boolState,
      autoBindValues,
    };
  }

  it("skips dynamic import completely under prefers-reduced-motion: reduce", () => {
    const { document } = setupDom();
    const fake = makeFakeObserverFactory();
    const mock = makeMockBundle();

    initRiveCanvases(document, {
      matchMedia: () => ({ matches: true }),
      createObserver: fake.createObserver,
      loadRuntime: mock.loadRuntime,
    });

    expect(fake.observed).toHaveLength(0);
    expect(mock.loadRuntime).not.toHaveBeenCalled();
  });

  it("lazily imports on intersection, pins self-hosted WASM, and toggles play/pause", async () => {
    const { document, container } = setupDom();
    const fake = makeFakeObserverFactory();
    const mock = makeMockBundle();

    const dispose = initRiveCanvases(document, {
      matchMedia: () => ({ matches: false }),
      createObserver: fake.createObserver,
      loadRuntime: mock.loadRuntime,
    });

    expect(mock.loadRuntime).not.toHaveBeenCalled();
    expect(fake.observed).toEqual([container]);

    fake.trigger(container, true);
    await flushMicrotasks();

    expect(mock.loadRuntime).toHaveBeenCalledTimes(1);
    expect(mock.setWasmUrl).toHaveBeenCalledWith("/_astro/rive.abc123.wasm");
    expect(mock.setWasmFallbackUrl).toHaveBeenCalledWith(null);
    expect(mock.setWasmThreadsUrl).toHaveBeenCalledWith(null);
    expect(mock.resizeDrawingSurfaceToCanvas).toHaveBeenCalledTimes(1);
    expect(container.dataset.riveReady).toBe("true");
    expect(mock.autoBindValues).toEqual([true]);

    expect(fireRiveTrigger(container, "greet")).toBe(true);
    expect(mock.triggerFn).toHaveBeenCalledTimes(1);
    expect(fireRiveTrigger(container, "missing")).toBe(false);
    expect(setRiveBoolean(container, "pointer", true)).toBe(true);
    expect(mock.boolState.value).toBe(true);
    expect(setRiveBoolean(container, "missing", true)).toBe(false);

    fake.trigger(container, false);
    expect(mock.pause).toHaveBeenCalledTimes(1);

    fake.trigger(container, true);
    expect(mock.play).toHaveBeenCalledTimes(1);

    dispose();
    expect(fake.disconnect).toHaveBeenCalledTimes(1);
    expect(mock.cleanup).toHaveBeenCalledTimes(1);
    expect(fireRiveTrigger(container, "greet")).toBe(false);
    expect(setRiveBoolean(container, "pointer", false)).toBe(false);
  });

  it("safely returns false from ViewModel helpers for null or uninitialized containers", () => {
    const { container } = setupDom();
    expect(fireRiveTrigger(null, "greet")).toBe(false);
    expect(fireRiveTrigger(container, "greet")).toBe(false);
    expect(setRiveBoolean(undefined, "pointer", true)).toBe(false);
    expect(setRiveBoolean(container, "pointer", true)).toBe(false);
  });

  it("keeps the static poster visible when onLoadError fires", async () => {
    const { document, container } = setupDom();
    const fake = makeFakeObserverFactory();
    const mock = makeMockBundle({ triggerError: true });

    initRiveCanvases(document, {
      matchMedia: () => ({ matches: false }),
      createObserver: fake.createObserver,
      loadRuntime: mock.loadRuntime,
    });

    fake.trigger(container, true);
    await flushMicrotasks();

    expect(container.dataset.riveReady).toBeUndefined();
    expect(container.dataset.riveError).toBe("true");
  });

  it("clears rejected runtimePromise so a later intersection can retry", async () => {
    const { document, container } = setupDom();
    const fake = makeFakeObserverFactory();
    const mock = makeMockBundle();
    let calls = 0;
    const loadRuntime = vi.fn(async () => {
      calls += 1;
      if (calls === 1) throw new Error("network blip");
      return mock.loadRuntime();
    });

    initRiveCanvases(document, {
      matchMedia: () => ({ matches: false }),
      createObserver: fake.createObserver,
      loadRuntime,
    });

    fake.trigger(container, true);
    await flushMicrotasks();
    expect(container.dataset.riveReady).toBeUndefined();
    expect(container.dataset.riveError).toBe("true");

    fake.trigger(container, false);
    fake.trigger(container, true);
    await flushMicrotasks();
    expect(loadRuntime).toHaveBeenCalledTimes(2);
    expect(container.dataset.riveReady).toBe("true");
  });
});

describe("initAmbientClips", () => {
  function setupDom() {
    const doc = new DOMParser().parseFromString(
      `<div data-ambient-clip data-clip-id="crest-master">
        <video muted loop playsinline preload="none" aria-hidden="true"></video>
        <button type="button" data-ambient-clip-toggle aria-pressed="false">Pause</button>
      </div>`,
      "text/html",
    );
    const container = doc.querySelector<HTMLElement>("[data-ambient-clip]")!;
    const video = container.querySelector<HTMLVideoElement>("video")!;
    const toggle = container.querySelector<HTMLButtonElement>("[data-ambient-clip-toggle]")!;
    const play = vi.fn(async () => undefined);
    const pause = vi.fn();
    Object.defineProperty(video, "play", { value: play });
    Object.defineProperty(video, "pause", { value: pause });
    return { document: doc, container, toggle, play, pause };
  }

  it("never plays under prefers-reduced-motion: reduce", () => {
    const { document, play } = setupDom();
    const fake = makeFakeObserverFactory();

    initAmbientClips(document, {
      matchMedia: () => ({ matches: true }),
      createObserver: fake.createObserver,
    });

    expect(fake.observed).toHaveLength(0);
    expect(play).not.toHaveBeenCalled();
  });

  it("plays on intersection, pauses offscreen, and respects Pause/Play toggle", async () => {
    const { document, container, toggle, play, pause } = setupDom();
    const fake = makeFakeObserverFactory();

    const dispose = initAmbientClips(document, {
      matchMedia: () => ({ matches: false }),
      createObserver: fake.createObserver,
    });

    expect(play).not.toHaveBeenCalled();

    fake.trigger(container, true);
    await flushMicrotasks();
    expect(play).toHaveBeenCalledTimes(1);
    expect(container.dataset.clipPlaying).toBe("true");

    fake.trigger(container, false);
    expect(pause).toHaveBeenCalledTimes(1);
    expect(container.dataset.clipPlaying).toBeUndefined();

    fake.trigger(container, true);
    await flushMicrotasks();
    expect(play).toHaveBeenCalledTimes(2);
    expect(container.dataset.clipPlaying).toBe("true");

    toggle.click();
    expect(toggle.textContent).toBe("Play");
    expect(toggle.getAttribute("aria-pressed")).toBe("true");
    expect(pause).toHaveBeenCalledTimes(2);
    expect(container.dataset.clipPlaying).toBeUndefined();

    toggle.click();
    await flushMicrotasks();
    expect(toggle.textContent).toBe("Pause");
    expect(toggle.getAttribute("aria-pressed")).toBe("false");
    expect(play).toHaveBeenCalledTimes(3);
    expect(container.dataset.clipPlaying).toBe("true");

    dispose();
    expect(fake.disconnect).toHaveBeenCalledTimes(1);
  });

  it("supports ambient-clip:set-paused and respects data-clip-held set before init", async () => {
    const preHeld = setupDom();
    preHeld.container.dataset.clipHeld = "true";
    const preFake = makeFakeObserverFactory();

    const disposePre = initAmbientClips(preHeld.document, {
      matchMedia: () => ({ matches: false }),
      createObserver: preFake.createObserver,
      isHidden: () => false,
    });

    expect(preHeld.toggle.textContent).toBe("Play");
    expect(preHeld.toggle.getAttribute("aria-pressed")).toBe("true");

    preFake.trigger(preHeld.container, true);
    await flushMicrotasks();
    expect(preHeld.play).not.toHaveBeenCalled();
    expect(preHeld.container.dataset.clipPlaying).toBeUndefined();

    preHeld.container.dispatchEvent(new CustomEvent("ambient-clip:set-paused", { detail: { paused: false } }));
    await flushMicrotasks();
    expect(preHeld.container.dataset.clipHeld).toBeUndefined();
    expect(preHeld.toggle.textContent).toBe("Pause");
    expect(preHeld.toggle.getAttribute("aria-pressed")).toBe("false");
    expect(preHeld.play).toHaveBeenCalledTimes(1);
    expect(preHeld.container.dataset.clipPlaying).toBe("true");

    preHeld.container.dispatchEvent(new CustomEvent("ambient-clip:set-paused", { detail: { paused: true } }));
    expect(preHeld.container.dataset.clipHeld).toBe("true");
    expect(preHeld.toggle.textContent).toBe("Play");
    expect(preHeld.toggle.getAttribute("aria-pressed")).toBe("true");
    expect(preHeld.pause).toHaveBeenCalled();
    expect(preHeld.container.dataset.clipPlaying).toBeUndefined();

    disposePre();
    expect(preHeld.container.dataset.clipHeld).toBeUndefined();
    preHeld.container.dispatchEvent(new CustomEvent("ambient-clip:set-paused", { detail: { paused: false } }));
    expect(preHeld.play).toHaveBeenCalledTimes(1);
  });

  it("defers observation until idle when data-clip-defer is set and cancels on dispose", () => {
    const { document, container } = setupDom();
    container.dataset.clipDefer = "true";
    const fake = makeFakeObserverFactory();
    const cancel = vi.fn();
    let runIdle: (() => void) | undefined;

    const dispose = initAmbientClips(document, {
      matchMedia: () => ({ matches: false }),
      createObserver: fake.createObserver,
      isHidden: () => false,
      scheduleIdle: (cb) => {
        runIdle = cb;
        return cancel;
      },
    });

    expect(fake.observed).toHaveLength(0);
    expect(runIdle).toBeDefined();
    runIdle?.();
    expect(fake.observed).toEqual([container]);

    dispose();
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(fake.disconnect).toHaveBeenCalledTimes(1);
  });

  it("never calls play on a hidden ambient clip container", async () => {
    const { document, container, play, pause } = setupDom();
    const fake = makeFakeObserverFactory();

    initAmbientClips(document, {
      matchMedia: () => ({ matches: false }),
      createObserver: fake.createObserver,
      isHidden: () => true,
    });

    fake.trigger(container, true);
    await flushMicrotasks();
    expect(play).not.toHaveBeenCalled();
    expect(pause).toHaveBeenCalled();
    expect(container.dataset.clipPlaying).toBeUndefined();
  });

  it("skips observation and hides toggle under navigator.connection.saveData", () => {
    const { document, toggle, play } = setupDom();
    const fake = makeFakeObserverFactory();
    const original = Object.getOwnPropertyDescriptor(navigator, "connection");
    Object.defineProperty(navigator, "connection", {
      configurable: true,
      value: { saveData: true },
    });
    try {
      initAmbientClips(document, {
        matchMedia: () => ({ matches: false }),
        createObserver: fake.createObserver,
      });
    } finally {
      if (original) Object.defineProperty(navigator, "connection", original);
      else delete (navigator as Navigator & { connection?: unknown }).connection;
    }

    expect(fake.observed).toHaveLength(0);
    expect(play).not.toHaveBeenCalled();
    expect(toggle.hidden).toBe(true);
  });
});
