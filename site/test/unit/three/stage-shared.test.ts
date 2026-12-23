// @vitest-environment jsdom
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const rendererState = {
  instances: [] as Array<{
    options: unknown;
    pixelRatios: number[];
    sizes: Array<[number, number, boolean]>;
    outputColorSpace: string;
    toneMapping: number;
    toneMappingExposure: number;
  }>,
  contextLost: false,
};

const loaderState = {
  meshoptDecoders: [] as unknown[],
  plugins: [] as Array<{ name: string; loadTexture: (index: number) => unknown }>,
  loadTextureImage: vi.fn((idx: number, src: number, loader: unknown) => ({ idx, src, loader })),
};

const { fakeMeshoptDecoder } = vi.hoisted(() => ({
  fakeMeshoptDecoder: { name: "mock-meshopt-decoder" },
}));

vi.mock("three/examples/jsm/libs/meshopt_decoder.module.js", () => ({
  MeshoptDecoder: fakeMeshoptDecoder,
}));

vi.mock("three/examples/jsm/loaders/GLTFLoader.js", () => ({
  GLTFLoader: class {
    setMeshoptDecoder(decoder: unknown) {
      loaderState.meshoptDecoders.push(decoder);
    }
    register(factory: (parser: unknown) => { name: string; loadTexture: (index: number) => unknown }) {
      const parser = {
        options: { manager: { id: "mock-manager" } },
        json: { textures: [{ source: 3 }, {}] },
        loadTextureImage: loaderState.loadTextureImage,
      };
      loaderState.plugins.push(factory(parser));
    }
  },
}));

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
    name = "";
    children: Obj[] = [];
    position = new Vec3();
    add(child: Obj) {
      this.children.push(child);
    }
    traverse(fn: (obj: Obj) => void) {
      fn(this);
      for (const child of this.children) child.traverse(fn);
    }
  }
  class HemisphereLight extends Obj {
    constructor(
      public skyColor: number,
      public groundColor: number,
      public intensity: number,
    ) {
      super();
    }
  }
  class DirectionalLight extends Obj {
    constructor(
      public color: number,
      public intensity: number,
    ) {
      super();
    }
  }
  class WebGLRenderer {
    pixelRatios: number[] = [];
    sizes: Array<[number, number, boolean]> = [];
    outputColorSpace = "";
    toneMapping = 0;
    toneMappingExposure = 1;
    constructor(public options: unknown) {
      rendererState.instances.push(this);
    }
    setPixelRatio(ratio: number) {
      this.pixelRatios.push(ratio);
    }
    setSize(w: number, h: number, updateStyle: boolean) {
      this.sizes.push([w, h, updateStyle]);
    }
    getContext() {
      return { isContextLost: () => rendererState.contextLost };
    }
  }
  class TextureLoader {
    constructor(public manager: unknown) {}
  }
  class PerspectiveCamera {
    aspect = 1;
    updateProjectionMatrix = vi.fn();
  }
  return {
    ACESFilmicToneMapping: 4,
    DirectionalLight,
    HemisphereLight,
    Object3D: Obj,
    PerspectiveCamera,
    Scene: Obj,
    SRGBColorSpace: "srgb",
    TextureLoader,
    WebGLRenderer,
  };
});

import { DirectionalLight, HemisphereLight, Object3D, PerspectiveCamera, Scene, WebGLRenderer } from "three";

import {
  addSunlitLightingRig,
  createStageGLTFLoader,
  createStageLifecycle,
  createStageRenderer,
  disposeMaterial,
  disposeObject,
  findHipsBone,
  MAX_PIXEL_RATIO,
} from "../../../src/lib/three/stage-shared";

const REPO = path.resolve(__dirname, "../../../..");

describe("stage-shared helpers", () => {
  beforeEach(() => {
    rendererState.instances = [];
    rendererState.contextLost = false;
    loaderState.meshoptDecoders = [];
    loaderState.plugins = [];
    loaderState.loadTextureImage.mockClear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    Object.defineProperty(document, "hidden", { configurable: true, get: () => false });
    Object.defineProperty(window, "devicePixelRatio", { configurable: true, value: 1 });
  });

  it("createStageRenderer clamps pixel ratio, configures color space/exposure, and uses fallback dimensions", () => {
    Object.defineProperty(window, "devicePixelRatio", { configurable: true, value: 3.5 });
    const container = document.createElement("div");
    const canvas = document.createElement("canvas");

    const { renderer, width, height } = createStageRenderer({
      canvas,
      container,
      defaultWidth: 360,
      defaultHeight: 420,
      exposure: 1.15,
    });

    expect(width).toBe(360);
    expect(height).toBe(420);
    const inst = rendererState.instances[0]!;
    expect(inst.pixelRatios).toEqual([MAX_PIXEL_RATIO]);
    expect(inst.sizes).toEqual([[360, 420, false]]);
    expect(renderer.outputColorSpace).toBe("srgb");
    expect(renderer.toneMapping).toBe(4);
    expect(renderer.toneMappingExposure).toBe(1.15);
  });

  it("addSunlitLightingRig adds 1 hemisphere and 3 directional lights with defaults and overrides", () => {
    const defaultScene = new Scene();
    addSunlitLightingRig(defaultScene);
    expect(defaultScene.children).toHaveLength(4);
    expect(defaultScene.children[0]).toBeInstanceOf(HemisphereLight);
    expect(defaultScene.children.slice(1).every((c) => c instanceof DirectionalLight)).toBe(true);

    const customScene = new Scene();
    addSunlitLightingRig(customScene, {
      hemiIntensity: 1.9,
      keyIntensity: 2.2,
      keyPos: [1, 2, 3],
      rimColor: 0x00ff00,
      fillPos: [-1, -2, -3],
    });
    const hemi = customScene.children[0] as unknown as { intensity: number };
    const key = customScene.children[1] as unknown as { intensity: number; position: { x: number; y: number; z: number } };
    const rim = customScene.children[2] as unknown as { color: number };
    const fill = customScene.children[3] as unknown as { position: { x: number; y: number; z: number } };
    expect(hemi.intensity).toBe(1.9);
    expect(key.intensity).toBe(2.2);
    expect([key.position.x, key.position.y, key.position.z]).toEqual([1, 2, 3]);
    expect(rim.color).toBe(0x00ff00);
    expect([fill.position.x, fill.position.y, fill.position.z]).toEqual([-1, -2, -3]);
  });

  it("createStageGLTFLoader wires MeshoptDecoder and strict-CSP TextureLoader plugin", () => {
    createStageGLTFLoader();
    expect(loaderState.meshoptDecoders).toEqual([fakeMeshoptDecoder]);
    expect(loaderState.plugins).toHaveLength(1);
    const plugin = loaderState.plugins[0]!;
    expect(plugin.name).toBe("cs-csp-texture");
    expect(plugin.loadTexture(0)).toEqual(expect.objectContaining({ idx: 0, src: 3 }));
    expect(plugin.loadTexture(1)).toBeNull();
    expect(loaderState.loadTextureImage).toHaveBeenCalledTimes(1);
  });

  it("disposeMaterial and disposeObject release textures, materials, geometry, and skeletons", () => {
    const texA = { isTexture: true, dispose: vi.fn() };
    const texB = { isTexture: true, dispose: vi.fn() };
    const matA = { map: texA, dispose: vi.fn() };
    const matB = { normalMap: texB, dispose: vi.fn() };
    const geo = { dispose: vi.fn() };
    const skeleton = { dispose: vi.fn() };

    disposeMaterial(matA);
    expect(texA.dispose).toHaveBeenCalledTimes(1);
    expect(matA.dispose).toHaveBeenCalledTimes(1);

    const root = new Object3D();
    const child = new Object3D() as Object3D & {
      geometry: typeof geo;
      material: Array<typeof matA | typeof matB>;
      skeleton: typeof skeleton;
    };
    child.geometry = geo;
    child.material = [matA, matB];
    child.skeleton = skeleton;
    root.add(child);

    disposeObject(root);
    expect(skeleton.dispose).toHaveBeenCalledTimes(1);
    expect(geo.dispose).toHaveBeenCalledTimes(1);
    expect(texB.dispose).toHaveBeenCalledTimes(1);
    expect(matB.dispose).toHaveBeenCalledTimes(1);
  });

  it("findHipsBone locates Mixamo hips bones case-insensitively and returns null when absent", () => {
    const root = new Object3D();
    const torso = new Object3D();
    torso.name = "Spine";
    root.add(torso);
    expect(findHipsBone(root)).toBeNull();

    const hips = new Object3D();
    hips.name = "mixamorig:Hips";
    torso.add(hips);
    expect(findHipsBone(root)).toBe(hips);
  });
});

describe("createStageLifecycle", () => {
  let nextRafId = 1;
  let rafCallbacks = new Map<number, FrameRequestCallback>();
  let hiddenValue = false;
  let resizeCallbacks: Array<() => void> = [];
  let roDisconnect: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    nextRafId = 1;
    rafCallbacks = new Map();
    hiddenValue = false;
    resizeCallbacks = [];
    rendererState.instances = [];
    rendererState.contextLost = false;
    roDisconnect = vi.fn();

    Object.defineProperty(document, "hidden", {
      configurable: true,
      get: () => hiddenValue,
    });
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
      const id = nextRafId++;
      rafCallbacks.set(id, cb);
      return id;
    });
    vi.spyOn(window, "cancelAnimationFrame").mockImplementation((id) => {
      rafCallbacks.delete(id);
    });
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(cb: () => void) {
          resizeCallbacks.push(cb);
        }
        observe() {}
        disconnect = roDisconnect;
      },
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    Object.defineProperty(document, "hidden", { configurable: true, get: () => false });
  });

  function makeLifecycle(overrides: Partial<Parameters<typeof createStageLifecycle>[0]> = {}) {
    const container = document.createElement("div");
    const canvas = document.createElement("canvas");
    Object.defineProperty(canvas, "clientWidth", { value: 200, configurable: true });
    Object.defineProperty(canvas, "clientHeight", { value: 240, configurable: true });
    container.appendChild(canvas);
    const renderer = new WebGLRenderer({ canvas });
    const camera = new PerspectiveCamera();
    const onFrame = vi.fn();
    const onRenderOnce = vi.fn();
    const onContextLost = vi.fn();
    const onContextRestored = vi.fn();

    const lifecycle = createStageLifecycle({
      container,
      canvas,
      renderer,
      camera,
      fallbackWidth: 200,
      fallbackHeight: 240,
      readyAttr: "test3dReady",
      errorAttr: "test3dError",
      onFrame,
      onRenderOnce,
      onContextLost,
      onContextRestored,
      ...overrides,
    });

    return { container, canvas, renderer, camera, onFrame, onRenderOnce, onContextLost, onContextRestored, lifecycle };
  }

  it("renders initially, marks ready, pauses on visibilitychange, and resumes", () => {
    const { container, onRenderOnce, lifecycle } = makeLifecycle();
    expect(onRenderOnce).toHaveBeenCalledTimes(1);
    expect(container.dataset.test3dReady).toBe("true");
    expect(container.dataset.test3dError).toBeUndefined();
    expect(rafCallbacks.size).toBe(1);

    hiddenValue = true;
    document.dispatchEvent(new Event("visibilitychange"));
    expect(rafCallbacks.size).toBe(0);

    hiddenValue = false;
    document.dispatchEvent(new Event("visibilitychange"));
    expect(rafCallbacks.size).toBe(1);

    lifecycle.dispose();
  });

  it("handles webglcontextlost and recovers cleanly on webglcontextrestored", () => {
    const { container, canvas, onRenderOnce, onContextLost, onContextRestored, lifecycle } = makeLifecycle();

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

    canvas.dispatchEvent(new Event("webglcontextrestored"));
    expect(lifecycle.isContextLost()).toBe(false);
    expect(container.dataset.test3dError).toBeUndefined();
    expect(container.dataset.test3dReady).toBe("true");
    expect(onContextRestored).toHaveBeenCalledTimes(1);
    expect(onRenderOnce).toHaveBeenCalledTimes(2);
    expect(rafCallbacks.size).toBe(1);

    // Duplicate restore when not lost is a no-op.
    canvas.dispatchEvent(new Event("webglcontextrestored"));
    expect(onContextRestored).toHaveBeenCalledTimes(1);
    expect(onRenderOnce).toHaveBeenCalledTimes(2);

    lifecycle.dispose();
  });

  it("renders once on webglcontextrestored without starting rAF when shouldLoop() is false", () => {
    let shouldLoopVal = false;
    const { container, canvas, onRenderOnce, onContextRestored, lifecycle } = makeLifecycle({
      shouldLoop: () => shouldLoopVal,
    });
    expect(onRenderOnce).toHaveBeenCalledTimes(1);
    expect(rafCallbacks.size).toBe(0);

    canvas.dispatchEvent(new Event("webglcontextlost", { cancelable: true }));
    expect(container.dataset.test3dError).toBe("true");

    canvas.dispatchEvent(new Event("webglcontextrestored"));
    expect(container.dataset.test3dError).toBeUndefined();
    expect(container.dataset.test3dReady).toBe("true");
    expect(onContextRestored).toHaveBeenCalledTimes(1);
    expect(onRenderOnce).toHaveBeenCalledTimes(2);
    expect(rafCallbacks.size).toBe(0);

    shouldLoopVal = true;
    lifecycle.startLoop();
    expect(rafCallbacks.size).toBe(1);

    lifecycle.dispose();
  });

  it("handles initial isContextLost() === true and recovers on later webglcontextrestored", () => {
    rendererState.contextLost = true;
    const { container, canvas, onRenderOnce, onContextLost, onContextRestored, lifecycle } = makeLifecycle();

    expect(onRenderOnce).not.toHaveBeenCalled();
    expect(rafCallbacks.size).toBe(0);
    expect(container.dataset.test3dReady).toBeUndefined();
    expect(container.dataset.test3dError).toBe("true");
    expect(onContextLost).toHaveBeenCalledTimes(1);

    // Restoring while context is still lost must stay in error state.
    canvas.dispatchEvent(new Event("webglcontextrestored"));
    expect(lifecycle.isContextLost()).toBe(true);
    expect(onContextRestored).not.toHaveBeenCalled();

    rendererState.contextLost = false;
    canvas.dispatchEvent(new Event("webglcontextrestored"));
    expect(lifecycle.isContextLost()).toBe(false);
    expect(container.dataset.test3dError).toBeUndefined();
    expect(container.dataset.test3dReady).toBe("true");
    expect(onContextRestored).toHaveBeenCalledTimes(1);
    expect(onRenderOnce).toHaveBeenCalledTimes(1);
    expect(rafCallbacks.size).toBe(1);

    lifecycle.dispose();
  });

  it("disconnects ResizeObserver and removes all listeners on dispose", () => {
    const docAddSpy = vi.spyOn(document, "addEventListener");
    const docRemoveSpy = vi.spyOn(document, "removeEventListener");
    const { canvas, lifecycle } = makeLifecycle();
    const canvasAddSpy = vi.spyOn(canvas, "addEventListener");
    const canvasRemoveSpy = vi.spyOn(canvas, "removeEventListener");
    const inner = createStageLifecycle({
      container: canvas.parentElement!,
      canvas,
      renderer: new WebGLRenderer({ canvas }),
      camera: new PerspectiveCamera(),
      fallbackWidth: 200,
      fallbackHeight: 240,
      readyAttr: "innerReady",
      errorAttr: "innerError",
      onFrame: vi.fn(),
      onRenderOnce: vi.fn(),
    });

    const visHandler = docAddSpy.mock.calls.find(([type]) => type === "visibilitychange")?.[1];
    const lostHandler = canvasAddSpy.mock.calls.find(([type]) => type === "webglcontextlost")?.[1];
    const restoredHandler = canvasAddSpy.mock.calls.find(([type]) => type === "webglcontextrestored")?.[1];

    expect(visHandler).toBeDefined();
    expect(lostHandler).toBeDefined();
    expect(restoredHandler).toBeDefined();

    inner.dispose();
    lifecycle.dispose();
    expect(rafCallbacks.size).toBe(0);
    expect(roDisconnect).toHaveBeenCalledTimes(2);
    expect(docRemoveSpy).toHaveBeenCalledWith("visibilitychange", visHandler);
    expect(canvasRemoveSpy).toHaveBeenCalledWith("webglcontextlost", lostHandler);
    expect(canvasRemoveSpy).toHaveBeenCalledWith("webglcontextrestored", restoredHandler);
  });
});

describe("stage-shared lazy-only boundary", () => {
  it("is never statically imported by client entry scripts or .astro components", () => {
    const clients = [
      "site/src/components/colympus/npc-stage.client.ts",
      "site/src/components/colympus/quest-giver.client.ts",
      "site/src/components/media/crest-viewer.client.ts",
    ];
    for (const rel of clients) {
      const src = readFileSync(path.join(REPO, rel), "utf8");
      expect(src, rel).not.toMatch(/import\s+(?!type\s)[^;]*stage-shared/);
    }

    const walkAstro = (dir: string): string[] => {
      const out: string[] = [];
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) out.push(...walkAstro(full));
        else if (entry.name.endsWith(".astro")) out.push(full);
      }
      return out;
    };

    for (const file of walkAstro(path.join(REPO, "site/src"))) {
      const src = readFileSync(file, "utf8");
      expect(src, file).not.toMatch(/stage-shared/);
    }
  });
});
