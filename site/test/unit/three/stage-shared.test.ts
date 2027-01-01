// @vitest-environment jsdom
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { mockDecoderToken } = vi.hoisted(() => ({
  mockDecoderToken: { name: "mock-meshopt-decoder" },
}));
const rendererDisposeMock = vi.fn();
const rendererRenderMock = vi.fn();
const rendererSetPixelRatioMock = vi.fn();
const rendererSetSizeMock = vi.fn();
const setMeshoptDecoderMock = vi.fn();
const registerPluginMock = vi.fn();
let mockContextLost = false;

vi.mock("three", () => {
  class Vec3 {
    x = 0;
    y = 0;
    z = 0;
    set(x: number, y: number, z: number) {
      this.x = x;
      this.y = y;
      this.z = z;
      return this;
    }
  }
  class Obj {
    position = new Vec3();
    children: Obj[] = [];
    add(child: Obj) {
      this.children.push(child);
    }
    traverse(fn: (obj: Obj) => void) {
      fn(this);
      for (const child of this.children) child.traverse(fn);
    }
  }
  class WebGLRenderer {
    outputColorSpace = "";
    toneMapping = 0;
    toneMappingExposure = 1;
    constructor(public options: Record<string, unknown>) {}
    setPixelRatio = rendererSetPixelRatioMock;
    setSize = rendererSetSizeMock;
    getContext() {
      return { isContextLost: () => mockContextLost };
    }
    render = rendererRenderMock;
    dispose = rendererDisposeMock;
  }
  class PerspectiveCamera {
    aspect = 1;
    updateProjectionMatrix = vi.fn();
  }
  class HemisphereLight {
    constructor(
      public skyColor: number,
      public groundColor: number,
      public intensity: number,
    ) {}
  }
  class DirectionalLight {
    position = new Vec3();
    constructor(
      public color: number,
      public intensity: number,
    ) {}
  }
  class TextureLoader {
    constructor(public manager: unknown) {}
  }
  return {
    ACESFilmicToneMapping: 4,
    DirectionalLight,
    HemisphereLight,
    LoopOnce: 2200,
    Object3D: Obj,
    PerspectiveCamera,
    Scene: Obj,
    SRGBColorSpace: "srgb",
    TextureLoader,
    WebGLRenderer,
  };
});

vi.mock("three/examples/jsm/libs/meshopt_decoder.module.js", () => ({
  MeshoptDecoder: mockDecoderToken,
}));

vi.mock("three/examples/jsm/loaders/GLTFLoader.js", () => ({
  GLTFLoader: class {
    setMeshoptDecoder = setMeshoptDecoderMock;
    register = registerPluginMock;
  },
}));

import { PerspectiveCamera, Scene, TextureLoader } from "three";

import {
  addSunlitLightingRig,
  createCspGltfLoader,
  createStageLifecycle,
  createStageRenderer,
  disposeMaterial,
  disposeObject,
  guardContextLossDuringLoad,
  measureStageSize,
  versionGlbUrl,
} from "../../../src/lib/three/stage-shared";

const REPO = path.resolve(__dirname, "../../../..");

describe("stage-shared helpers", () => {
  let nextRafId = 1;
  let rafCallbacks = new Map<number, FrameRequestCallback>();
  let hiddenValue = false;

  beforeEach(() => {
    nextRafId = 1;
    rafCallbacks = new Map();
    hiddenValue = false;
    mockContextLost = false;
    rendererDisposeMock.mockClear();
    rendererRenderMock.mockClear();
    rendererSetPixelRatioMock.mockClear();
    rendererSetSizeMock.mockClear();
    setMeshoptDecoderMock.mockClear();
    registerPluginMock.mockClear();

    Object.defineProperty(document, "hidden", {
      configurable: true,
      get: () => hiddenValue,
    });
    Object.defineProperty(window, "devicePixelRatio", {
      configurable: true,
      value: 3,
    });
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
      const id = nextRafId++;
      rafCallbacks.set(id, cb);
      return id;
    });
    vi.spyOn(window, "cancelAnimationFrame").mockImplementation((id) => {
      rafCallbacks.delete(id);
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    Object.defineProperty(document, "hidden", {
      configurable: true,
      get: () => false,
    });
  });

  function makeElements(canvasW = 0, canvasH = 0, containerW = 240, containerH = 180) {
    const container = document.createElement("div");
    const canvas = document.createElement("canvas");
    Object.defineProperty(canvas, "clientWidth", { configurable: true, value: canvasW });
    Object.defineProperty(canvas, "clientHeight", { configurable: true, value: canvasH });
    Object.defineProperty(container, "clientWidth", { configurable: true, value: containerW });
    Object.defineProperty(container, "clientHeight", { configurable: true, value: containerH });
    container.appendChild(canvas);
    return { container, canvas };
  }

  it("measures stage size with canvas, container, and minimum fallback precedence", () => {
    const fromCanvas = makeElements(120.6, 80.2, 300, 200);
    expect(measureStageSize(fromCanvas.canvas, fromCanvas.container, 100, 100)).toEqual({
      width: 121,
      height: 80,
    });

    const fromContainer = makeElements(0, 0, 260, 190);
    expect(measureStageSize(fromContainer.canvas, fromContainer.container, 100, 100)).toEqual({
      width: 260,
      height: 190,
    });

    const fromFallback = makeElements(0, 0, 0, 0);
    expect(measureStageSize(fromFallback.canvas, fromFallback.container, 320, 240)).toEqual({
      width: 320,
      height: 240,
    });
  });

  it("creates a capped-DPR ACES Filmic WebGLRenderer with SRGB output", () => {
    const { container, canvas } = makeElements(200, 150);
    const { renderer, width, height } = createStageRenderer({
      canvas,
      container,
      fallbackWidth: 320,
      fallbackHeight: 320,
      exposure: 1.15,
    });

    expect(width).toBe(200);
    expect(height).toBe(150);
    expect(rendererSetPixelRatioMock).toHaveBeenCalledWith(2);
    expect(rendererSetSizeMock).toHaveBeenCalledWith(200, 150, false);
    expect(renderer.outputColorSpace).toBe("srgb");
    expect(renderer.toneMapping).toBe(4);
    expect(renderer.toneMappingExposure).toBe(1.15);
  });

  it("adds default sunlit lighting rig and supports per-stage overrides", () => {
    const scene = new Scene();
    const defaults = addSunlitLightingRig(scene);
    expect(scene.children).toHaveLength(4);
    expect(defaults.hemi.skyColor).toBe(0xebf5fe);
    expect(defaults.key.intensity).toBe(1.85);
    expect(defaults.rim.color).toBe(0xffd100);
    expect(defaults.fill.intensity).toBe(0.6);

    const customScene = new Scene();
    const custom = addSunlitLightingRig(customScene, {
      hemi: { skyColor: 0xf0f7ff, intensity: 1.4 },
      key: { position: [1, 2, 3] },
    });
    expect(custom.hemi.skyColor).toBe(0xf0f7ff);
    expect(custom.hemi.intensity).toBe(1.4);
    expect([custom.key.position.x, custom.key.position.y, custom.key.position.z]).toEqual([1, 2, 3]);
  });

  it("configures GLTFLoader with MeshoptDecoder and strict-CSP TextureLoader plugin", () => {
    createCspGltfLoader();
    expect(setMeshoptDecoderMock).toHaveBeenCalledWith(mockDecoderToken);
    expect(registerPluginMock).toHaveBeenCalledTimes(1);

    const factory = registerPluginMock.mock.calls[0]![0] as (parser: {
      options: { manager: unknown };
      textureLoader?: unknown;
      json: { textures?: Array<{ source?: number; extensions?: Record<string, { source?: number }> }> };
      loadTextureImage: (idx: number, src: number, loader: unknown) => string;
    }) => { name: string; loadTexture: (idx: number) => string | null };

    const loadTextureImage = vi.fn(() => "loaded-texture");
    const parser = {
      options: { manager: {} },
      json: {
        textures: [
          { source: 2 },
          { extensions: { EXT_texture_webp: { source: 4 } } },
          {},
        ],
      },
      loadTextureImage,
    };
    const plugin = factory(parser);
    expect(parser.textureLoader).toBeInstanceOf(TextureLoader);
    expect(plugin.name).toBe("cs-csp-texture");
    expect(plugin.loadTexture(0)).toBe("loaded-texture");
    expect(loadTextureImage).toHaveBeenCalledWith(0, 2, parser.textureLoader);
    expect(plugin.loadTexture(1)).toBe("loaded-texture");
    expect(loadTextureImage).toHaveBeenCalledWith(1, 4, parser.textureLoader);
    expect(loadTextureImage).toHaveBeenCalledTimes(2);
    expect(plugin.loadTexture(2)).toBeNull();
    expect(plugin.loadTexture(9)).toBeNull();
  });

  it("disposes material textures once and deduplicates shared materials in disposeObject", () => {
    const texDispose = vi.fn();
    const matDispose = vi.fn();
    const sharedMat = { map: { isTexture: true, dispose: texDispose }, dispose: matDispose };
    const mat2Dispose = vi.fn();
    const mat2 = { dispose: mat2Dispose };
    const geo1Dispose = vi.fn();
    const geo2Dispose = vi.fn();
    const skelDispose = vi.fn();

    disposeMaterial(mat2);
    expect(mat2Dispose).toHaveBeenCalledTimes(1);
    mat2Dispose.mockClear();

    const root = new Scene();
    Object.assign(root, {
      children: [
        { geometry: { dispose: geo1Dispose }, skeleton: { dispose: skelDispose }, material: sharedMat, traverse(fn: (o: unknown) => void) { fn(this); } },
        { geometry: { dispose: geo2Dispose }, material: [sharedMat, mat2], traverse(fn: (o: unknown) => void) { fn(this); } },
      ],
    });

    disposeObject(root);
    expect(skelDispose).toHaveBeenCalledTimes(1);
    expect(geo1Dispose).toHaveBeenCalledTimes(1);
    expect(geo2Dispose).toHaveBeenCalledTimes(1);
    expect(texDispose).toHaveBeenCalledTimes(1);
    expect(matDispose).toHaveBeenCalledTimes(1);
    expect(mat2Dispose).toHaveBeenCalledTimes(1);
  });

  it("prevents default on webglcontextlost during preload and detaches on release", () => {
    const { canvas } = makeElements();
    const release = guardContextLossDuringLoad(canvas);

    const duringLoad = new Event("webglcontextlost", { cancelable: true });
    canvas.dispatchEvent(duringLoad);
    expect(duringLoad.defaultPrevented).toBe(true);

    release();
    const afterRelease = new Event("webglcontextlost", { cancelable: true });
    canvas.dispatchEvent(afterRelease);
    expect(afterRelease.defaultPrevented).toBe(false);
  });

  it("recovers from webglcontextlost on webglcontextrestored, respects pause/visibility, and cleans up listeners", () => {
    const { container, canvas } = makeElements(200, 150);
    const { renderer } = createStageRenderer({
      canvas,
      container,
      fallbackWidth: 200,
      fallbackHeight: 150,
    });
    const camera = new PerspectiveCamera();
    const onFrame = vi.fn();
    const onRender = vi.fn();
    const onContextLost = vi.fn();
    const onContextRestored = vi.fn();
    let animate = true;

    const docAddSpy = vi.spyOn(document, "addEventListener");
    const docRemoveSpy = vi.spyOn(document, "removeEventListener");
    const canvasAddSpy = vi.spyOn(canvas, "addEventListener");
    const canvasRemoveSpy = vi.spyOn(canvas, "removeEventListener");

    const lifecycle = createStageLifecycle({
      container,
      canvas,
      renderer,
      camera,
      fallbackWidth: 200,
      fallbackHeight: 150,
      readyAttr: "test3dReady",
      errorAttr: "test3dError",
      shouldAnimate: () => animate,
      onFrame,
      onRender,
      onContextLost,
      onContextRestored,
    });

    expect(container.dataset.test3dReady).toBe("true");
    expect(onRender).toHaveBeenCalledTimes(1);
    expect(rafCallbacks.size).toBe(1);

    // Pause on visibilitychange hidden, resume when visible.
    hiddenValue = true;
    document.dispatchEvent(new Event("visibilitychange"));
    expect(rafCallbacks.size).toBe(0);

    // resize while stopped redraws once.
    lifecycle.resize();
    expect(onRender).toHaveBeenCalledTimes(2);

    hiddenValue = false;
    document.dispatchEvent(new Event("visibilitychange"));
    expect(rafCallbacks.size).toBe(1);

    // Context lost stops loop, sets error attr, prevents restart via setVisible.
    mockContextLost = true;
    const lostEvent = new Event("webglcontextlost", { cancelable: true });
    canvas.dispatchEvent(lostEvent);
    expect(lostEvent.defaultPrevented).toBe(true);
    expect(lifecycle.isContextLost()).toBe(true);
    expect(rafCallbacks.size).toBe(0);
    expect(container.dataset.test3dReady).toBeUndefined();
    expect(container.dataset.test3dError).toBe("true");
    expect(onContextLost).toHaveBeenCalledTimes(1);
    lifecycle.setVisible(true);
    expect(rafCallbacks.size).toBe(0);

    // Restore ignored while gl.isContextLost() is still true.
    canvas.dispatchEvent(new Event("webglcontextrestored"));
    expect(lifecycle.isContextLost()).toBe(true);
    expect(onContextRestored).not.toHaveBeenCalled();

    // Restore succeeds once context is valid again.
    mockContextLost = false;
    canvas.dispatchEvent(new Event("webglcontextrestored"));
    expect(lifecycle.isContextLost()).toBe(false);
    expect(container.dataset.test3dReady).toBe("true");
    expect(container.dataset.test3dError).toBeUndefined();
    expect(onRender).toHaveBeenCalledTimes(3);
    expect(onContextRestored).toHaveBeenCalledTimes(1);
    expect(rafCallbacks.size).toBe(1);

    // If shouldAnimate() is false, restore re-renders without starting rAF.
    animate = false;
    canvas.dispatchEvent(new Event("webglcontextlost", { cancelable: true }));
    canvas.dispatchEvent(new Event("webglcontextrestored"));
    expect(container.dataset.test3dReady).toBe("true");
    expect(onRender).toHaveBeenCalledTimes(4);
    expect(rafCallbacks.size).toBe(0);

    // If onRender throws during restore, revert cleanly to lost state.
    onRender.mockImplementationOnce(() => {
      throw new Error("shader compile failed");
    });
    canvas.dispatchEvent(new Event("webglcontextlost", { cancelable: true }));
    canvas.dispatchEvent(new Event("webglcontextrestored"));
    expect(lifecycle.isContextLost()).toBe(true);
    expect(container.dataset.test3dReady).toBeUndefined();
    expect(container.dataset.test3dError).toBe("true");
    expect(onContextLost).toHaveBeenCalledTimes(4);

    // Dispose is idempotent and removes all listeners.
    const visHandler = docAddSpy.mock.calls.find(([t]) => t === "visibilitychange")?.[1];
    const lostHandler = canvasAddSpy.mock.calls.find(([t]) => t === "webglcontextlost")?.[1];
    const restoredHandler = canvasAddSpy.mock.calls.find(([t]) => t === "webglcontextrestored")?.[1];
    lifecycle.dispose();
    lifecycle.dispose();
    expect(lifecycle.isDisposed()).toBe(true);
    expect(docRemoveSpy).toHaveBeenCalledWith("visibilitychange", visHandler);
    expect(canvasRemoveSpy).toHaveBeenCalledWith("webglcontextlost", lostHandler);
    expect(canvasRemoveSpy).toHaveBeenCalledWith("webglcontextrestored", restoredHandler);

    // Events after dispose are ignored.
    canvas.dispatchEvent(new Event("webglcontextrestored"));
    expect(onContextRestored).toHaveBeenCalledTimes(2);
  });

  it("starts in fallback state when context is already lost on mount, and recovers on restore", () => {
    mockContextLost = true;
    const { container, canvas } = makeElements(200, 150);
    const { renderer } = createStageRenderer({
      canvas,
      container,
      fallbackWidth: 200,
      fallbackHeight: 150,
    });
    const camera = new PerspectiveCamera();
    const onRender = vi.fn();
    const onContextLost = vi.fn();
    const onContextRestored = vi.fn();

    const lifecycle = createStageLifecycle({
      container,
      canvas,
      renderer,
      camera,
      fallbackWidth: 200,
      fallbackHeight: 150,
      readyAttr: "test3dReady",
      errorAttr: "test3dError",
      onFrame: vi.fn(),
      onRender,
      onContextLost,
      onContextRestored,
    });

    expect(onRender).not.toHaveBeenCalled();
    expect(rafCallbacks.size).toBe(0);
    expect(container.dataset.test3dReady).toBeUndefined();
    expect(container.dataset.test3dError).toBe("true");
    expect(onContextLost).toHaveBeenCalledTimes(1);

    mockContextLost = false;
    canvas.dispatchEvent(new Event("webglcontextrestored"));
    expect(onRender).toHaveBeenCalledTimes(1);
    expect(container.dataset.test3dReady).toBe("true");
    expect(container.dataset.test3dError).toBeUndefined();
    expect(onContextRestored).toHaveBeenCalledTimes(1);
    expect(rafCallbacks.size).toBe(1);

    lifecycle.dispose();
  });

  it("versions GLB URLs from content-hash maps without touching unknown or queried paths", () => {
    const hashes = {
      "/art/quests/leaderbeard.glb": "a1b2c3d4",
      "/art/characters/linken-ocarina.glb": "deadbeef",
    };
    expect(versionGlbUrl("/art/quests/leaderbeard.glb", hashes)).toBe(
      "/art/quests/leaderbeard.glb?v=a1b2c3d4",
    );
    expect(versionGlbUrl("/art/characters/linken-ocarina.glb", hashes)).toBe(
      "/art/characters/linken-ocarina.glb?v=deadbeef",
    );
    expect(versionGlbUrl("/art/quests/unknown.glb", hashes)).toBe("/art/quests/unknown.glb");
    expect(versionGlbUrl("/art/quests/leaderbeard.glb?v=custom", hashes)).toBe(
      "/art/quests/leaderbeard.glb?v=custom",
    );
    expect(versionGlbUrl("/art/quests/leaderbeard.glb", undefined)).toBe(
      "/art/quests/leaderbeard.glb",
    );
  });

  it("keeps stage-shared and three strictly out of .client.ts and .astro files", () => {
    const dirs = [
      path.join(REPO, "site/src/components/colympus"),
      path.join(REPO, "site/src/components/media"),
    ];
    for (const dir of dirs) {
      for (const entry of readdirSync(dir)) {
        if (!entry.endsWith(".client.ts") && !entry.endsWith(".astro")) continue;
        const source = readFileSync(path.join(dir, entry), "utf8");
        expect(source, entry).not.toMatch(/import\s+(?!type\s)[^;]*from\s+["'][^"']*stage-shared/);
        expect(source, entry).not.toMatch(/import\s+(?!type\s)[^;]*from\s+["']three/);
      }
    }
  });
});
