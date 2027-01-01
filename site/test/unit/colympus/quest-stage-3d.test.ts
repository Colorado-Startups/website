// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const disposeMock = vi.fn();
const renderMock = vi.fn();
const playedClips: string[] = [];
let mockContextLost = false;
let mockQuestAnimations: Array<{ name: string; duration?: number }> = [];
let mockModelRoot: {
  scale: { setScalar(): void };
  position: { set(): void };
  rotation: { y: number };
  traverse(): void;
} | null = null;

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
    name = "";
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
  class AnimationMixer {
    clipAction(clip: { name?: string }) {
      return {
        play() {
          playedClips.push(clip?.name ?? "");
        },
      };
    }
    update() {}
    stopAllAction() {}
  }
  return {
    ACESFilmicToneMapping: 4,
    AnimationMixer,
    Box3,
    DirectionalLight: Light,
    Group: Obj,
    HemisphereLight: Light,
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
        rotation: { y: 0 },
        traverse() {},
      };
      mockModelRoot = scene;
      return { scene, animations: mockQuestAnimations };
    }
  },
}));

import { mountQuestStage3D, selectGreetingClip } from "../../../src/components/colympus/quest-stage-3d";

describe("mountQuestStage3D lifecycle guards", () => {
  let nextRafId = 1;
  let rafCallbacks = new Map<number, FrameRequestCallback>();
  let hiddenValue = false;

  beforeEach(() => {
    nextRafId = 1;
    rafCallbacks = new Map();
    hiddenValue = false;
    mockContextLost = false;
    mockQuestAnimations = [];
    mockModelRoot = null;
    playedClips.length = 0;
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
    Object.defineProperty(document, "hidden", {
      configurable: true,
      get: () => false,
    });
  });

  function makeElements() {
    const container = document.createElement("button");
    const canvas = document.createElement("canvas");
    Object.defineProperty(canvas, "clientWidth", { value: 112 });
    Object.defineProperty(canvas, "clientHeight", { value: 112 });
    container.appendChild(canvas);
    return { container, canvas };
  }

  it("pauses on visibilitychange when hidden and resumes when visible", async () => {
    const { container, canvas } = makeElements();
    const ctrl = await mountQuestStage3D(container, canvas, "/art/quests/gameia.glb");

    expect(container.dataset.quest3dReady).toBe("true");
    expect(rafCallbacks.size).toBe(1);

    hiddenValue = true;
    document.dispatchEvent(new Event("visibilitychange"));
    expect(rafCallbacks.size).toBe(0);

    hiddenValue = false;
    document.dispatchEvent(new Event("visibilitychange"));
    expect(rafCallbacks.size).toBe(1);

    ctrl.dispose();
  });

  it("stops loop and marks error state on webglcontextlost, blocking setVisible restart", async () => {
    const { container, canvas } = makeElements();
    const ctrl = await mountQuestStage3D(container, canvas, "/art/quests/gameia.glb");

    mockContextLost = true;
    const lostEvent = new Event("webglcontextlost", { cancelable: true });
    canvas.dispatchEvent(lostEvent);

    expect(lostEvent.defaultPrevented).toBe(true);
    expect(rafCallbacks.size).toBe(0);
    expect(container.dataset.quest3dReady).toBeUndefined();
    expect(container.dataset.quest3dError).toBe("true");

    ctrl.setVisible(true);
    expect(rafCallbacks.size).toBe(0);

    ctrl.dispose();
  });

  it("restores quest3dReady, re-renders, and resumes rAF on webglcontextrestored", async () => {
    const { container, canvas } = makeElements();
    const ctrl = await mountQuestStage3D(container, canvas, "/art/quests/gameia.glb");
    expect(renderMock).toHaveBeenCalledTimes(1);

    mockContextLost = true;
    canvas.dispatchEvent(new Event("webglcontextlost", { cancelable: true }));
    expect(container.dataset.quest3dReady).toBeUndefined();
    expect(container.dataset.quest3dError).toBe("true");
    expect(rafCallbacks.size).toBe(0);

    mockContextLost = false;
    canvas.dispatchEvent(new Event("webglcontextrestored"));
    expect(container.dataset.quest3dReady).toBe("true");
    expect(container.dataset.quest3dError).toBeUndefined();
    expect(renderMock).toHaveBeenCalledTimes(2);
    expect(rafCallbacks.size).toBe(1);

    ctrl.dispose();
  });

  it("removes visibilitychange, webglcontextlost, and webglcontextrestored listeners on dispose", async () => {
    const docAddSpy = vi.spyOn(document, "addEventListener");
    const docRemoveSpy = vi.spyOn(document, "removeEventListener");
    const { container, canvas } = makeElements();
    const canvasAddSpy = vi.spyOn(canvas, "addEventListener");
    const canvasRemoveSpy = vi.spyOn(canvas, "removeEventListener");

    const ctrl = await mountQuestStage3D(container, canvas, "/art/quests/gameia.glb");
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

  it("keeps fallback state and skips rAF if WebGL context is already lost after load", async () => {
    mockContextLost = true;
    const { container, canvas } = makeElements();
    const ctrl = await mountQuestStage3D(container, canvas, "/art/quests/gameia.glb");

    expect(renderMock).not.toHaveBeenCalled();
    expect(rafCallbacks.size).toBe(0);
    expect(container.dataset.quest3dReady).toBeUndefined();
    expect(container.dataset.quest3dError).toBe("true");

    ctrl.setVisible(true);
    expect(rafCallbacks.size).toBe(0);

    ctrl.dispose();
  });

  it("selects named Greeting clip even when Dance is index 0 and keeps yaw at 0", async () => {
    mockQuestAnimations = [
      { name: "Dance_Hip_Hop", duration: 2.0 },
      { name: "Greeting_Warm_Welcome", duration: 3.0 },
      { name: "Battle_Spell_Cast", duration: 1.5 },
    ];
    expect(selectGreetingClip(mockQuestAnimations as never)?.name).toBe("Greeting_Warm_Welcome");

    const { container, canvas } = makeElements();
    const ctrl = await mountQuestStage3D(container, canvas, "/art/quests/assistwen.glb");
    expect(playedClips).toEqual(["Greeting_Warm_Welcome"]);
    expect(mockModelRoot?.rotation.y).toBe(0);
    ctrl.dispose();
  });

  it("applies 0.68 yaw fallback only for legacy Idle clips and honors data-quest-yaw", async () => {
    mockQuestAnimations = [{ name: "Idle", duration: 2.0 }];
    const { container, canvas } = makeElements();
    const ctrl = await mountQuestStage3D(container, canvas, "/art/quests/gameia.glb");
    expect(mockModelRoot?.rotation.y).toBe(0.68);
    ctrl.dispose();

    mockQuestAnimations = [{ name: "Greeting_Warm_Welcome", duration: 3.0 }];
    const override = makeElements();
    override.container.dataset.questYaw = "0.25";
    const ctrl2 = await mountQuestStage3D(override.container, override.canvas, "/art/quests/assistwen.glb");
    expect(mockModelRoot?.rotation.y).toBe(0.25);
    ctrl2.dispose();
  });
});
