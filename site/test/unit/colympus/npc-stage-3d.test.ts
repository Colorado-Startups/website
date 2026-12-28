// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const disposeMock = vi.fn();
const renderMock = vi.fn();
const mixerPlayMock = vi.fn();
const mixerUpdateMock = vi.fn();
const propAttachMock = vi.fn(() => false);
let mockContextLost = false;
let mockAnimations: Array<{ name: string }> = [];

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
    clone() {
      const c = new Vec3();
      c.set(this.x, this.y, this.z);
      return c;
    }
  }
  class Quat {
    clone() {
      return new Quat();
    }
  }
  class Obj {
    name = "";
    position = new Vec3();
    rotation = new Vec3();
    quaternion = new Quat();
    scale = new Vec3();
    children: Obj[] = [];
    add(child: Obj) {
      this.children.push(child);
    }
    updateMatrixWorld() {}
    traverse(fn: (obj: Obj) => void) {
      fn(this);
      for (const child of this.children) child.traverse(fn);
    }
  }
  class SkinnedMesh extends Obj {}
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
  class Disposable {
    dispose() {}
  }
  class AnimationMixer {
    clipAction() {
      return { play: mixerPlayMock };
    }
    update = mixerUpdateMock;
    stopAllAction() {}
  }
  return {
    ACESFilmicToneMapping: 4,
    AnimationMixer,
    Box3,
    CanvasTexture: Disposable,
    DirectionalLight: Light,
    Group: Obj,
    HemisphereLight: Light,
    Mesh: Obj,
    MeshBasicMaterial: Disposable,
    Object3D: Obj,
    PerspectiveCamera,
    PlaneGeometry: Disposable,
    Quaternion: Quat,
    Scene: Obj,
    SkinnedMesh,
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
        rotation: { y: 0 },
        updateMatrixWorld() {},
        traverse() {},
      };
      return { scene, animations: mockAnimations };
    }
  },
}));

vi.mock("../../../src/components/colympus/npc-props", () => ({
  isNpcPropId: (v: string | undefined) => v === "scroll",
  createNpcPropRig: () => ({
    attach: propAttachMock,
    update: () => {},
    dispose: () => {},
  }),
}));

import { mountNpcStage3D } from "../../../src/components/colympus/npc-stage-3d";

describe("mountNpcStage3D lifecycle guards", () => {
  let nextRafId = 1;
  let rafCallbacks = new Map<number, FrameRequestCallback>();
  let hiddenValue = false;

  beforeEach(() => {
    nextRafId = 1;
    rafCallbacks = new Map();
    hiddenValue = false;
    mockContextLost = false;
    mockAnimations = [];
    disposeMock.mockClear();
    renderMock.mockClear();
    mixerPlayMock.mockClear();
    mixerUpdateMock.mockClear();
    propAttachMock.mockClear();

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
    Object.defineProperty(document, "hidden", {
      configurable: true,
      get: () => false,
    });
  });

  function makeElements() {
    const container = document.createElement("a");
    const canvas = document.createElement("canvas");
    Object.defineProperty(canvas, "clientWidth", { value: 360 });
    Object.defineProperty(canvas, "clientHeight", { value: 420 });
    container.appendChild(canvas);
    return { container, canvas };
  }

  it("pauses on visibilitychange, recovers on webglcontextrestored, and keeps paused stages paused", async () => {
    const { container, canvas } = makeElements();
    const ctrl = await mountNpcStage3D(container, canvas, "/art/characters/linken-ocarina.glb");

    expect(container.dataset.npc3dReady).toBe("true");
    expect(renderMock).toHaveBeenCalledTimes(1);
    expect(rafCallbacks.size).toBe(1);

    hiddenValue = true;
    document.dispatchEvent(new Event("visibilitychange"));
    expect(rafCallbacks.size).toBe(0);

    hiddenValue = false;
    document.dispatchEvent(new Event("visibilitychange"));
    expect(rafCallbacks.size).toBe(1);

    mockContextLost = true;
    const lostEvent = new Event("webglcontextlost", { cancelable: true });
    canvas.dispatchEvent(lostEvent);
    expect(lostEvent.defaultPrevented).toBe(true);
    expect(container.dataset.npc3dReady).toBeUndefined();
    expect(container.dataset.npc3dError).toBe("true");
    expect(rafCallbacks.size).toBe(0);

    // Paused via setVisible(false) before restore: re-renders once but stays paused.
    ctrl.setVisible(false);
    mockContextLost = false;
    canvas.dispatchEvent(new Event("webglcontextrestored"));
    expect(container.dataset.npc3dReady).toBe("true");
    expect(container.dataset.npc3dError).toBeUndefined();
    expect(renderMock).toHaveBeenCalledTimes(2);
    expect(rafCallbacks.size).toBe(0);

    ctrl.setVisible(true);
    expect(rafCallbacks.size).toBe(1);

    ctrl.dispose();
  });

  it("removes visibilitychange, webglcontextlost, and webglcontextrestored listeners on dispose", async () => {
    const docAddSpy = vi.spyOn(document, "addEventListener");
    const docRemoveSpy = vi.spyOn(document, "removeEventListener");
    const { container, canvas } = makeElements();
    const canvasAddSpy = vi.spyOn(canvas, "addEventListener");
    const canvasRemoveSpy = vi.spyOn(canvas, "removeEventListener");

    const ctrl = await mountNpcStage3D(container, canvas, "/art/characters/linken-ocarina.glb");
    const visHandler = docAddSpy.mock.calls.find(([type]) => type === "visibilitychange")?.[1];
    const lostHandler = canvasAddSpy.mock.calls.find(([type]) => type === "webglcontextlost")?.[1];
    const restoredHandler = canvasAddSpy.mock.calls.find(([type]) => type === "webglcontextrestored")?.[1];

    expect(visHandler).toBeDefined();
    expect(lostHandler).toBeDefined();
    expect(restoredHandler).toBeDefined();

    ctrl.dispose();
    expect(rafCallbacks.size).toBe(0);
    expect(disposeMock).toHaveBeenCalledTimes(1);
    expect(docRemoveSpy).toHaveBeenCalledWith("visibilitychange", visHandler);
    expect(canvasRemoveSpy).toHaveBeenCalledWith("webglcontextlost", lostHandler);
    expect(canvasRemoveSpy).toHaveBeenCalledWith("webglcontextrestored", restoredHandler);
  });

  it("prioritizes embedded AnimationMixer dance clips even when data-npc-prop is set", async () => {
    mockAnimations = [{ name: "All_Night_Dance" }];
    const { container, canvas } = makeElements();
    container.dataset.npcProp = "scroll";

    const ctrl = await mountNpcStage3D(container, canvas, "/art/quests/resourzeus.glb");

    expect(container.dataset.npc3dReady).toBe("true");
    expect(mixerPlayMock).toHaveBeenCalledTimes(1);
    expect(mixerUpdateMock).toHaveBeenCalledWith(0);
    expect(propAttachMock).not.toHaveBeenCalled();

    // Advance one animation frame and confirm the mixer advances.
    const nextCb = [...rafCallbacks.values()][0];
    expect(nextCb).toBeDefined();
    nextCb?.(16);
    nextCb?.(32);
    expect(mixerUpdateMock.mock.calls.length).toBeGreaterThanOrEqual(2);

    ctrl.dispose();
  });
});
