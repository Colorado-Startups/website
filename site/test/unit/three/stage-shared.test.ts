// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const setMeshoptDecoderMock = vi.fn();
const registerMock = vi.fn();
let mockContextLost = false;
const setPixelRatioMock = vi.fn();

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
  class Light {
    position = new Vec3();
  }
  class WebGLRenderer {
    outputColorSpace = "";
    toneMapping = 0;
    toneMappingExposure = 1;
    setPixelRatio = setPixelRatioMock;
    setSize() {}
    getContext() {
      return { isContextLost: () => mockContextLost };
    }
  }
  return {
    ACESFilmicToneMapping: 4,
    DirectionalLight: Light,
    HemisphereLight: Light,
    SRGBColorSpace: "srgb",
    TextureLoader: class {},
    WebGLRenderer,
  };
});

vi.mock("three/examples/jsm/loaders/GLTFLoader.js", () => ({
  GLTFLoader: class {
    setMeshoptDecoder = setMeshoptDecoderMock;
    register = registerMock;
  },
}));

vi.mock("three/examples/jsm/libs/meshopt_decoder.module.js", () => ({
  MeshoptDecoder: { ready: Promise.resolve() },
}));

import {
  bindStageLifecycle,
  createCspGltfLoader,
  disposeMaterial,
  disposeObject,
} from "../../../src/lib/three/stage-shared";
import type { Object3D, WebGLRenderer } from "three";

describe("stage-shared helpers", () => {
  let hiddenValue = false;

  beforeEach(() => {
    hiddenValue = false;
    mockContextLost = false;
    setMeshoptDecoderMock.mockClear();
    registerMock.mockClear();
    setPixelRatioMock.mockClear();

    Object.defineProperty(document, "hidden", {
      configurable: true,
      get: () => hiddenValue,
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    Object.defineProperty(document, "hidden", {
      configurable: true,
      get: () => false,
    });
  });

  it("disposes textures, materials, geometries, and skeletons via disposeMaterial/disposeObject", () => {
    const texDispose = vi.fn();
    const matDispose = vi.fn();
    const geoDispose = vi.fn();
    const skelDispose = vi.fn();

    const material = {
      map: { isTexture: true, dispose: texDispose },
      dispose: matDispose,
    };
    disposeMaterial(material);
    expect(texDispose).toHaveBeenCalledTimes(1);
    expect(matDispose).toHaveBeenCalledTimes(1);

    const meshNode = {
      geometry: { dispose: geoDispose },
      material: [{ map: { isTexture: true, dispose: vi.fn() }, dispose: vi.fn() }],
      skeleton: { dispose: skelDispose },
    };
    const root = {
      traverse(fn: (obj: unknown) => void) {
        fn(meshNode);
      },
    } as unknown as Object3D;

    disposeObject(root);
    expect(skelDispose).toHaveBeenCalledTimes(1);
    expect(geoDispose).toHaveBeenCalledTimes(1);
    expect(meshNode.material[0]!.map.dispose).toHaveBeenCalledTimes(1);
    expect(meshNode.material[0]!.dispose).toHaveBeenCalledTimes(1);
  });

  it("configures MeshoptDecoder and cs-csp-texture TextureLoader plugin in createCspGltfLoader", () => {
    createCspGltfLoader();
    expect(setMeshoptDecoderMock).toHaveBeenCalledTimes(1);
    expect(registerMock).toHaveBeenCalledTimes(1);
    const pluginFactory = registerMock.mock.calls[0]![0] as (parser: {
      options: { manager: unknown };
      json: { textures?: Array<{ source?: number }> };
      loadTextureImage: ReturnType<typeof vi.fn>;
    }) => { name: string; loadTexture: (idx: number) => unknown };

    const loadTextureImage = vi.fn(() => "tex");
    const plugin = pluginFactory({
      options: { manager: {} },
      json: { textures: [{ source: 0 }] },
      loadTextureImage,
    });
    expect(plugin.name).toBe("cs-csp-texture");
    expect(plugin.loadTexture(0)).toBe("tex");
    expect(loadTextureImage).toHaveBeenCalledTimes(1);
    expect(plugin.loadTexture(1)).toBeNull();
  });

  it("handles visibilitychange, webglcontextlost, webglcontextrestored, and exact listener cleanup", () => {
    const docAddSpy = vi.spyOn(document, "addEventListener");
    const docRemoveSpy = vi.spyOn(document, "removeEventListener");
    const container = document.createElement("div");
    const canvas = document.createElement("canvas");
    const canvasAddSpy = vi.spyOn(canvas, "addEventListener");
    const canvasRemoveSpy = vi.spyOn(canvas, "removeEventListener");

    const renderer = {
      getContext: () => ({ isContextLost: () => mockContextLost }),
      setPixelRatio: setPixelRatioMock,
    } as unknown as WebGLRenderer;

    const onResize = vi.fn();
    const onStartLoop = vi.fn();
    const onStopLoop = vi.fn();
    const onRenderOnce = vi.fn();
    const onContextLost = vi.fn();
    const onContextRestored = vi.fn();

    const handle = bindStageLifecycle({
      container,
      canvas,
      renderer,
      readyKey: "npc3dReady",
      errorKey: "npc3dError",
      onResize,
      onStartLoop,
      onStopLoop,
      onRenderOnce,
      onContextLost,
      onContextRestored,
    });

    expect(container.dataset.npc3dReady).toBe("true");
    expect(container.dataset.npc3dError).toBeUndefined();
    expect(onRenderOnce).toHaveBeenCalledTimes(1);
    expect(onStartLoop).toHaveBeenCalledTimes(1);

    hiddenValue = true;
    document.dispatchEvent(new Event("visibilitychange"));
    expect(handle.isDocVisible()).toBe(false);
    expect(onStopLoop).toHaveBeenCalledTimes(1);

    hiddenValue = false;
    document.dispatchEvent(new Event("visibilitychange"));
    expect(handle.isDocVisible()).toBe(true);
    expect(onStartLoop).toHaveBeenCalledTimes(2);

    const lostEvent = new Event("webglcontextlost", { cancelable: true });
    canvas.dispatchEvent(lostEvent);
    expect(lostEvent.defaultPrevented).toBe(true);
    expect(handle.isContextLost()).toBe(true);
    expect(container.dataset.npc3dReady).toBeUndefined();
    expect(container.dataset.npc3dError).toBe("true");
    expect(onContextLost).toHaveBeenCalledTimes(1);
    expect(onStopLoop).toHaveBeenCalledTimes(2);

    // Visibility resume while lost must not restart the loop.
    document.dispatchEvent(new Event("visibilitychange"));
    expect(onStartLoop).toHaveBeenCalledTimes(2);

    // Restoring while hidden refreshes frame & flags, without starting loop.
    hiddenValue = true;
    document.dispatchEvent(new Event("visibilitychange"));
    canvas.dispatchEvent(new Event("webglcontextrestored"));
    expect(handle.isContextLost()).toBe(false);
    expect(container.dataset.npc3dReady).toBe("true");
    expect(container.dataset.npc3dError).toBeUndefined();
    expect(setPixelRatioMock).toHaveBeenCalledTimes(1);
    expect(onResize).toHaveBeenCalledTimes(1);
    expect(onRenderOnce).toHaveBeenCalledTimes(2);
    expect(onContextRestored).toHaveBeenCalledTimes(1);
    expect(onStartLoop).toHaveBeenCalledTimes(2);

    // Restoring while visible restarts the loop.
    hiddenValue = false;
    document.dispatchEvent(new Event("visibilitychange"));
    expect(onStartLoop).toHaveBeenCalledTimes(3);

    const visHandler = docAddSpy.mock.calls.find(([t]) => t === "visibilitychange")?.[1];
    const lostHandler = canvasAddSpy.mock.calls.find(([t]) => t === "webglcontextlost")?.[1];
    const restoredHandler = canvasAddSpy.mock.calls.find(([t]) => t === "webglcontextrestored")?.[1];

    handle.dispose();
    handle.dispose();
    expect(handle.isDisposed()).toBe(true);
    expect(docRemoveSpy).toHaveBeenCalledWith("visibilitychange", visHandler);
    expect(canvasRemoveSpy).toHaveBeenCalledWith("webglcontextlost", lostHandler);
    expect(canvasRemoveSpy).toHaveBeenCalledWith("webglcontextrestored", restoredHandler);
  });

  it("defers startup render when context is already lost and recovers on webglcontextrestored", () => {
    mockContextLost = true;
    const container = document.createElement("div");
    const canvas = document.createElement("canvas");
    const renderer = {
      getContext: () => ({ isContextLost: () => mockContextLost }),
      setPixelRatio: setPixelRatioMock,
    } as unknown as WebGLRenderer;

    const onResize = vi.fn();
    const onStartLoop = vi.fn();
    const onStopLoop = vi.fn();
    const onRenderOnce = vi.fn();
    const onContextLost = vi.fn();
    const onContextRestored = vi.fn();

    const handle = bindStageLifecycle({
      container,
      canvas,
      renderer,
      readyKey: "quest3dReady",
      errorKey: "quest3dError",
      onResize,
      onStartLoop,
      onStopLoop,
      onRenderOnce,
      onContextLost,
      onContextRestored,
    });

    expect(container.dataset.quest3dReady).toBeUndefined();
    expect(container.dataset.quest3dError).toBe("true");
    expect(onRenderOnce).not.toHaveBeenCalled();
    expect(onStartLoop).not.toHaveBeenCalled();
    expect(onContextLost).toHaveBeenCalledTimes(1);

    mockContextLost = false;
    canvas.dispatchEvent(new Event("webglcontextrestored"));
    expect(container.dataset.quest3dReady).toBe("true");
    expect(container.dataset.quest3dError).toBeUndefined();
    expect(onResize).toHaveBeenCalledTimes(1);
    expect(onRenderOnce).toHaveBeenCalledTimes(1);
    expect(onStartLoop).toHaveBeenCalledTimes(1);
    expect(onContextRestored).toHaveBeenCalledTimes(1);

    handle.dispose();
  });
});
