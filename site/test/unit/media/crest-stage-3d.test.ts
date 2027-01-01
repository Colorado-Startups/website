// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const disposeMock = vi.fn();
const renderMock = vi.fn();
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
    setScalar(s: number) {
      this.x = s;
      this.y = s;
      this.z = s;
      return this;
    }
  }
  class Obj {
    position = new Vec3();
    rotation = new Vec3();
    scale = new Vec3();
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
    setPixelRatio() {}
    setSize() {}
    getContext() {
      return { isContextLost: () => mockContextLost };
    }
    render = renderMock;
    dispose = disposeMock;
  }
  class PerspectiveCamera {
    aspect = 1;
    position = new Vec3();
    lookAt() {}
    updateProjectionMatrix() {}
  }
  class Box3 {
    min = new Vec3();
    setFromObject() {
      return this;
    }
    getSize(out: Vec3) {
      return out.set(1, 2, 1);
    }
    getCenter(out: Vec3) {
      return out.set(0, 1, 0);
    }
  }
  class Light {
    position = new Vec3();
  }
  return {
    ACESFilmicToneMapping: 4,
    Box3,
    DirectionalLight: Light,
    Group: Obj,
    HemisphereLight: Light,
    LoopOnce: 2200,
    Object3D: Obj,
    PerspectiveCamera,
    Scene: Obj,
    SRGBColorSpace: "srgb",
    TextureLoader: class {},
    Vector3: Vec3,
    WebGLRenderer,
  };
});

vi.mock("three/examples/jsm/libs/meshopt_decoder.module.js", () => ({
  MeshoptDecoder: {},
}));

vi.mock("three/examples/jsm/loaders/GLTFLoader.js", () => ({
  GLTFLoader: class {
    setMeshoptDecoder() {}
    register() {}
    async loadAsync() {
      const scene = {
        scale: { setScalar() {} },
        position: { set() {} },
        traverse() {},
      };
      return { scene, animations: [] };
    }
  },
}));

import { mountCrestStage3D } from "../../../src/components/media/crest-stage-3d";

describe("mountCrestStage3D lifecycle guards", () => {
  let nextRafId = 1;
  let rafCallbacks = new Map<number, FrameRequestCallback>();
  let hiddenValue = false;

  beforeEach(() => {
    nextRafId = 1;
    rafCallbacks = new Map();
    hiddenValue = false;
    mockContextLost = false;
    disposeMock.mockClear();
    renderMock.mockClear();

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
  });

  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = "";
    Object.defineProperty(document, "hidden", {
      configurable: true,
      get: () => false,
    });
  });

  function makeElements() {
    const container = document.createElement("figure");
    const canvas = document.createElement("canvas");
    Object.defineProperty(canvas, "clientWidth", { value: 320 });
    Object.defineProperty(canvas, "clientHeight", { value: 320 });
    container.appendChild(canvas);
    document.body.appendChild(container);
    return { container, canvas };
  }

  it("pauses on visibilitychange, cancels active drag on context loss, and recovers on restore", async () => {
    const { container, canvas } = makeElements();
    const onContextLost = vi.fn();
    const onContextRestored = vi.fn();

    const ctrl = await mountCrestStage3D(container, canvas, "/art/brand/3d/photon-mountain.glb", {
      onContextLost,
      onContextRestored,
    });

    expect(container.dataset.crest3dReady).toBe("true");
    expect(rafCallbacks.size).toBe(1);

    hiddenValue = true;
    document.dispatchEvent(new Event("visibilitychange"));
    expect(rafCallbacks.size).toBe(0);

    hiddenValue = false;
    document.dispatchEvent(new Event("visibilitychange"));
    expect(rafCallbacks.size).toBe(1);

    const down = new Event("pointerdown") as PointerEvent;
    Object.assign(down, { button: 0, pointerType: "mouse", pointerId: 1, clientX: 10, clientY: 10 });
    canvas.dispatchEvent(down);
    expect(container.dataset.crestDragging).toBe("true");

    mockContextLost = true;
    const lost = new Event("webglcontextlost", { cancelable: true });
    canvas.dispatchEvent(lost);
    expect(lost.defaultPrevented).toBe(true);
    expect(container.dataset.crestDragging).toBeUndefined();
    expect(container.dataset.crest3dReady).toBeUndefined();
    expect(container.dataset.crest3dError).toBe("true");
    expect(onContextLost).toHaveBeenCalledTimes(1);
    expect(rafCallbacks.size).toBe(0);

    mockContextLost = false;
    canvas.dispatchEvent(new Event("webglcontextrestored"));
    expect(container.dataset.crest3dReady).toBe("true");
    expect(container.dataset.crest3dError).toBeUndefined();
    expect(onContextRestored).toHaveBeenCalledTimes(1);
    expect(rafCallbacks.size).toBe(1);

    ctrl.dispose();
  });

  it("respects startPaused after webglcontextrestored and removes listeners on dispose", async () => {
    const docAddSpy = vi.spyOn(document, "addEventListener");
    const docRemoveSpy = vi.spyOn(document, "removeEventListener");
    const { container, canvas } = makeElements();
    const canvasAddSpy = vi.spyOn(canvas, "addEventListener");
    const canvasRemoveSpy = vi.spyOn(canvas, "removeEventListener");

    const ctrl = await mountCrestStage3D(container, canvas, "/art/brand/3d/photon-mountain.glb", {
      startPaused: true,
    });
    expect(renderMock).toHaveBeenCalledTimes(1);
    expect(rafCallbacks.size).toBe(0);

    mockContextLost = true;
    canvas.dispatchEvent(new Event("webglcontextlost", { cancelable: true }));
    mockContextLost = false;
    canvas.dispatchEvent(new Event("webglcontextrestored"));
    expect(container.dataset.crest3dReady).toBe("true");
    expect(renderMock).toHaveBeenCalledTimes(2);
    expect(rafCallbacks.size).toBe(0);

    const visHandler = docAddSpy.mock.calls.find(([type]) => type === "visibilitychange")?.[1];
    const lostHandler = canvasAddSpy.mock.calls.find(([type]) => type === "webglcontextlost")?.[1];
    const restoredHandler = canvasAddSpy.mock.calls.find(([type]) => type === "webglcontextrestored")?.[1];

    expect(visHandler).toBeDefined();
    expect(lostHandler).toBeDefined();
    expect(restoredHandler).toBeDefined();

    ctrl.dispose();
    expect(disposeMock).toHaveBeenCalledTimes(1);
    expect(docRemoveSpy).toHaveBeenCalledWith("visibilitychange", visHandler);
    expect(canvasRemoveSpy).toHaveBeenCalledWith("webglcontextlost", lostHandler);
    expect(canvasRemoveSpy).toHaveBeenCalledWith("webglcontextrestored", restoredHandler);
  });
});
