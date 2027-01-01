// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const disposeMock = vi.fn();
const renderMock = vi.fn();
const mixerPlayMock = vi.fn();
const mixerUpdateMock = vi.fn();
const propAttachMock = vi.fn(() => false);
const battleVfxSetActiveMock = vi.fn();
const battleVfxUpdateMock = vi.fn();
const battleVfxDisposeMock = vi.fn();
let battleVfxActive = false;
let mockContextLost = false;
interface MockAction {
  clip: { name: string; duration?: number };
  time: number;
  playing: boolean;
  clampWhenFinished: boolean;
  loopMode?: number;
  loopReps?: number;
  play: ReturnType<typeof vi.fn>;
  reset: ReturnType<typeof vi.fn>;
  setLoop: ReturnType<typeof vi.fn>;
  setEffectiveTimeScale: ReturnType<typeof vi.fn>;
  setEffectiveWeight: ReturnType<typeof vi.fn>;
  crossFadeTo: ReturnType<typeof vi.fn>;
  getClip: () => { name: string; duration?: number };
}

let mockAnimations: Array<{ name: string; duration?: number }> = [];
let mockActions: MockAction[] = [];
let lastCamera: { aspect: number; position: { x: number; y: number; z: number } } | null = null;
let mockHipsBone: {
  name: string;
  quaternion: { clone: () => object };
  position: { x: number; y: number; z: number };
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
    constructor(_fov: number, aspect = 1) {
      this.aspect = aspect;
      lastCamera = this;
    }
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
    clipAction(clip: { name: string; duration?: number }) {
      const action: MockAction = {
        clip,
        time: 0,
        playing: false,
        clampWhenFinished: false,
        play: vi.fn(() => {
          mixerPlayMock();
          action.playing = true;
          return action;
        }),
        reset: vi.fn(() => {
          action.time = 0;
          return action;
        }),
        setLoop: vi.fn((mode: number, reps: number) => {
          action.loopMode = mode;
          action.loopReps = reps;
          return action;
        }),
        setEffectiveTimeScale: vi.fn(() => action),
        setEffectiveWeight: vi.fn(() => action),
        crossFadeTo: vi.fn((target: MockAction) => {
          action.playing = false;
          target.playing = true;
          return action;
        }),
        getClip: () => clip,
      };
      mockActions.push(action);
      return action;
    }
    update(dt: number) {
      mixerUpdateMock(dt);
      for (const act of mockActions) {
        if (act.playing) act.time += dt;
      }
    }
    stopAllAction() {
      for (const act of mockActions) act.playing = false;
    }
  }
  return {
    ACESFilmicToneMapping: 4,
    AnimationMixer,
    Box3,
    CanvasTexture: Disposable,
    DirectionalLight: Light,
    Group: Obj,
    HemisphereLight: Light,
    LoopOnce: 2200,
    LoopRepeat: 2201,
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
        traverse(fn: (obj: unknown) => void) {
          if (mockHipsBone) fn(mockHipsBone);
        },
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

vi.mock("../../../src/components/colympus/battle-vfx", () => ({
  resolveBattleVfxId: (slug: string | null | undefined, prop: string | null | undefined) =>
    slug === "gameia" || prop === "prism" ? "mother_earth" : null,
  createBattleVfxRig: () => ({
    id: "mother_earth",
    setActive: (next: boolean) => {
      battleVfxActive = next;
      battleVfxSetActiveMock(next);
    },
    isActive: () => battleVfxActive,
    update: battleVfxUpdateMock,
    dispose: battleVfxDisposeMock,
  }),
}));

import {
  computeClipFloorOffsetY,
  mountNpcStage3D,
  needsLoopCrossfade,
  partitionMovementClips,
} from "../../../src/components/colympus/npc-stage-3d";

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
    mockActions = [];
    lastCamera = null;
    mockHipsBone = null;
    disposeMock.mockClear();
    renderMock.mockClear();
    mixerPlayMock.mockClear();
    mixerUpdateMock.mockClear();
    propAttachMock.mockClear();
    battleVfxSetActiveMock.mockClear();
    battleVfxUpdateMock.mockClear();
    battleVfxDisposeMock.mockClear();
    battleVfxActive = false;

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

  function makeElements(width = 360, height = 420) {
    const container = document.createElement("a");
    const canvas = document.createElement("canvas");
    Object.defineProperty(canvas, "clientWidth", { value: width });
    Object.defineProperty(canvas, "clientHeight", { value: height });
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

    const ctrl = await mountNpcStage3D(container, canvas, "/art/quests/knowstor.glb");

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

  it("cycles through multi-clip animation playlists with crossFadeTo and repeats short clips", async () => {
    mockAnimations = [
      { name: "Step_Hip_Hop_Dance", duration: 2.0 },
      { name: "One_Arm_Handstand", duration: 3.0 },
      { name: "Breakdance_1990", duration: 0.5 },
    ];
    const { container, canvas } = makeElements();

    // Control performance.now so frame dt steps are deterministic (0.05s cap per tick).
    let now = 0;
    vi.spyOn(performance, "now").mockImplementation(() => now);

    const ctrl = await mountNpcStage3D(container, canvas, "/art/characters/linken-ocarina.glb");
    expect(container.dataset.npc3dReady).toBe("true");
    expect(mockActions).toHaveLength(3);

    const [clip0, clip1, clip2] = mockActions;
    expect(clip0!.setLoop).toHaveBeenCalledWith(2200, 1);
    expect(clip0!.clampWhenFinished).toBe(true);
    expect(clip1!.setLoop).toHaveBeenCalledWith(2200, 1);
    expect(clip1!.clampWhenFinished).toBe(true);
    // Short 0.5s clip repeats 4x to fill >= 2.0s before crossfading.
    expect(clip2!.setLoop).toHaveBeenCalledWith(2201, 4);
    expect(clip2!.clampWhenFinished).toBe(true);
    expect(clip0!.reset).toHaveBeenCalledTimes(1);
    expect(clip0!.play).toHaveBeenCalledTimes(1);

    const tickBy = (seconds: number) => {
      const steps = Math.ceil(seconds / 0.05);
      for (let i = 0; i < steps; i += 1) {
        now += 50;
        const cb = [...rafCallbacks.values()][0];
        cb?.(now);
      }
    };

    // Advance past clip 0 fade threshold (2.0 - min(0.35, 2.0 * 0.15) = 1.70s).
    tickBy(1.75);
    expect(clip1!.reset).toHaveBeenCalledTimes(1);
    expect(clip1!.play).toHaveBeenCalledTimes(1);
    expect(clip0!.crossFadeTo).toHaveBeenCalledWith(clip1, expect.closeTo(0.3, 5), false);

    // Advance past clip 1 fade threshold (3.0 - 0.35 = 2.65s) into short repeating clip 2.
    tickBy(2.7);
    expect(clip2!.reset).toHaveBeenCalledTimes(1);
    expect(clip2!.play).toHaveBeenCalledTimes(1);
    expect(clip1!.crossFadeTo).toHaveBeenCalledWith(clip2, expect.closeTo(0.35, 5), false);

    // Advance past clip 2 repeated duration fade threshold (2.0 - 0.30 = 1.70s) to wrap back to clip 0.
    tickBy(1.75);
    expect(clip0!.reset).toHaveBeenCalledTimes(2);
    expect(clip0!.play).toHaveBeenCalledTimes(2);
    expect(clip2!.crossFadeTo).toHaveBeenCalledWith(clip0, expect.closeTo(0.3, 5), false);

    ctrl.dispose();
  });

  it("updates playlist camera distance on live resize, clamps root drift to 0.3x, and skips invalid durations", async () => {
    mockAnimations = [
      { name: "Step_Hip_Hop_Dance", duration: 2.0 },
      { name: "Broken_Zero", duration: 0 },
      { name: "Broken_NaN", duration: Number.NaN },
      { name: "One_Arm_Handstand", duration: 3.0 },
    ];
    mockHipsBone = {
      name: "mixamorig:Hips",
      quaternion: { clone: () => ({}) },
      position: {
        x: 0,
        y: 0,
        z: 0,
        clone() {
          return { x: this.x, y: this.y, z: this.z };
        },
      } as { x: number; y: number; z: number },
    };

    const { container, canvas } = makeElements(204, 272);
    container.dataset.npcCameraZ = "3.85";

    let now = 0;
    vi.spyOn(performance, "now").mockImplementation(() => now);

    const ctrl = await mountNpcStage3D(container, canvas, "/art/characters/linken-ocarina.glb");
    // Only the 2 valid positive-duration clips enter the playlist.
    expect(mockActions).toHaveLength(2);
    expect(lastCamera).not.toBeNull();

    // Narrow 204x272 (aspect = 0.75 < 0.85) applies boost = min(1.22, 0.85 / 0.75).
    const expectedNarrowZ = 3.85 * 1.08 * Math.min(1.22, 0.85 / (204 / 272));
    expect(lastCamera!.position.z).toBeCloseTo(expectedNarrowZ, 4);

    // Simulate live viewport resize while animating across the aspect threshold.
    lastCamera!.aspect = 1.0;
    // Simulate large horizontal hip root drift exceeding the 0.3x playlist cap.
    mockHipsBone.position.x = 5.0;
    mockHipsBone.position.z = -5.0;
    now += 50;
    const cb = [...rafCallbacks.values()][0];
    cb?.(now);

    expect(lastCamera!.position.z).toBeCloseTo(3.85 * 1.08, 4);
    // Box3 mock size.y = 2 -> scale = 1.9 / 2 = 0.95.
    const scale = 1.9 / 2;
    expect(mockHipsBone.position.x).toBeCloseTo((0.14 * 0.3) / scale, 5);
    expect(mockHipsBone.position.z).toBeCloseTo((-0.1 * 0.3) / scale, 5);

    ctrl.dispose();
  });

  it("defaults multi-category GLBs to greeting without cycling into dance or battle, and switches cleanly", async () => {
    mockAnimations = [
      { name: "Greeting_Energetic_Welcome", duration: 2.0 },
      { name: "Dance_Step_Hip_Hop_Dance", duration: 2.0 },
      { name: "Dance_Breakdance_1990", duration: 0.5 },
      { name: "Battle_Double_Blade_Spin", duration: 1.5 },
    ];
    const groups = partitionMovementClips(mockAnimations as never);
    expect(groups.greeting.map((c) => c.name)).toEqual(["Greeting_Energetic_Welcome"]);
    expect(groups.dance.map((c) => c.name)).toEqual([
      "Dance_Step_Hip_Hop_Dance",
      "Dance_Breakdance_1990",
    ]);
    expect(groups.battle.map((c) => c.name)).toEqual(["Battle_Double_Blade_Spin"]);

    const { container, canvas } = makeElements(204, 272);
    container.dataset.npcCameraZ = "3.85";

    let now = 0;
    vi.spyOn(performance, "now").mockImplementation(() => now);
    const ctrl = await mountNpcStage3D(container, canvas, "/art/characters/linken-ocarina.glb");

    expect(ctrl.getMovement()).toBe("greeting");
    expect(ctrl.getAvailableMovements()).toEqual(["greeting", "dance", "battle"]);
    expect(mockActions).toHaveLength(1);
    expect(lastCamera!.position.z).toBeCloseTo(3.85, 4);

    // Advance well past greeting duration: must NOT cycle into Dance or Battle (#719).
    for (let i = 0; i < 60; i += 1) {
      now += 50;
      const cb = [...rafCallbacks.values()][0];
      cb?.(now);
    }
    expect(ctrl.getMovement()).toBe("greeting");
    expect(mockActions).toHaveLength(1);

    // Switch to Dance: builds 2-clip dance playlist and widens narrow-card camera.
    ctrl.setMovement("dance");
    expect(ctrl.getMovement()).toBe("dance");
    expect(container.dataset.npcMovement).toBe("dance");
    expect(mockActions).toHaveLength(3);
    const expectedNarrowZ = 3.85 * 1.08 * Math.min(1.22, 0.85 / (204 / 272));
    expect(lastCamera!.position.z).toBeCloseTo(expectedNarrowZ, 4);

    // Switch to Battle: stays wide; switching back to Greeting restores close cameraZ.
    ctrl.setMovement("battle");
    expect(ctrl.getMovement()).toBe("battle");
    expect(lastCamera!.position.z).toBeCloseTo(expectedNarrowZ, 4);

    ctrl.setMovement("greeting");
    expect(ctrl.getMovement()).toBe("greeting");
    expect(lastCamera!.position.z).toBeCloseTo(3.85, 4);

    ctrl.dispose();
  });

  it("rebases inverted breakdance clips via computeClipFloorOffsetY without shifting upright clips", () => {
    const mkClip = (ys: number[]) => ({
      tracks: [
        {
          name: "mixamorig:Hips.position",
          values: new Float32Array(ys.flatMap((y) => [0, y, 0])),
        },
      ],
    });
    expect(computeClipFloorOffsetY(mkClip([0.525, 0.526]) as never, 0.5251)).toBe(0);
    expect(computeClipFloorOffsetY(mkClip([0.222, 0.516]) as never, 0.5251)).toBe(0);
    expect(computeClipFloorOffsetY(mkClip([-0.0813, -0.0713]) as never, 0.5251)).toBeCloseTo(
      0.5251 - -0.0713,
      4,
    );
  });

  it("honors a movement selection changed during async mountNpcStage3D", async () => {
    mockAnimations = [
      { name: "Greeting_Energetic_Welcome", duration: 2.0 },
      { name: "Dance_Step_Hip_Hop_Dance", duration: 2.0 },
      { name: "Battle_Double_Blade_Spin", duration: 1.5 },
    ];
    const { container, canvas } = makeElements();
    container.dataset.npcMovement = "greeting";
    const pending = mountNpcStage3D(container, canvas, "/art/characters/linken-ocarina.glb");
    // Simulate visitor clicking Dance while GLB is still downloading.
    container.dataset.npcMovement = "dance";
    const ctrl = await pending;
    expect(ctrl.getMovement()).toBe("dance");
    expect(container.dataset.npcMovement).toBe("dance");
    ctrl.dispose();
  });

  it("detects loop seams with needsLoopCrossfade and self-crossfades single snapping greeting clips at close cameraZ", async () => {
    const q30 = Math.sin((30 * Math.PI) / 360);
    const w30 = Math.cos((30 * Math.PI) / 360);
    const seamlessClip = {
      name: "Greeting_Seamless",
      duration: 2.0,
      tracks: [
        { name: "mixamorig:Hips.quaternion", values: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1]) },
        { name: "mixamorig:Hips.position", values: new Float32Array([0, 0.5, 0, 0.01, 0.5, 0]) },
      ],
    };
    const rotGapClip = {
      name: "Greeting_Wave_One_Hand",
      duration: 2.0,
      tracks: [
        { name: "mixamorig:RightArm.quaternion", values: new Float32Array([0, 0, 0, 1, 0, q30, 0, w30]) },
      ],
      clone() {
        return { ...this, name: `${this.name}_clone` };
      },
    };
    const posGapClip = {
      name: "Battle_Double_Blade_Spin",
      duration: 2.0,
      tracks: [
        { name: "mixamorig:Hips.position", values: new Float32Array([0, 0.5, 0, 0.25, 0.5, 0]) },
      ],
    };
    const shortClip = {
      name: "Short_Loop",
      duration: 0.5,
      tracks: [
        { name: "mixamorig:RightArm.quaternion", values: new Float32Array([0, 0, 0, 1, 0, q30, 0, w30]) },
      ],
    };

    expect(needsLoopCrossfade(undefined)).toBe(false);
    expect(needsLoopCrossfade(seamlessClip as never)).toBe(false);
    expect(needsLoopCrossfade(rotGapClip as never)).toBe(true);
    expect(needsLoopCrossfade(posGapClip as never)).toBe(true);
    expect(needsLoopCrossfade(shortClip as never)).toBe(false);

    mockAnimations = [rotGapClip as never];
    const { container, canvas } = makeElements(204, 272);
    container.dataset.npcCameraZ = "3.85";

    let now = 0;
    vi.spyOn(performance, "now").mockImplementation(() => now);
    const ctrl = await mountNpcStage3D(container, canvas, "/art/characters/assistwen.glb");

    expect(mockActions).toHaveLength(2);
    expect(lastCamera!.position.z).toBeCloseTo(3.85, 4);

    // Advance past fade threshold (2.0 - min(0.35, 2.0 * 0.15) = 1.70s).
    for (let i = 0; i < 35; i += 1) {
      now += 50;
      const cb = [...rafCallbacks.values()][0];
      cb?.(now);
    }
    expect(mockActions[0]!.crossFadeTo).toHaveBeenCalledWith(mockActions[1], expect.closeTo(0.3, 5), false);

    ctrl.dispose();
  });

  it("activates Gameia mother_earth battle VFX only during battle movement and disposes cleanly", async () => {
    mockAnimations = [
      { name: "Greeting_Wave_One_Hand", duration: 2.0 },
      { name: "Dance_Superlove_Pop_Dance", duration: 2.0 },
      { name: "Battle_Mage_Spell_Cast_1", duration: 3.5 },
    ];
    const { container, canvas } = makeElements();
    container.dataset.npcProp = "prism";
    container.dataset.npcMovement = "greeting";

    const ctrl = await mountNpcStage3D(container, canvas, "/art/quests/gameia.glb");
    expect(battleVfxSetActiveMock).toHaveBeenLastCalledWith(false);

    ctrl.setMovement("battle");
    expect(battleVfxSetActiveMock).toHaveBeenLastCalledWith(true);

    const cb = [...rafCallbacks.values()][0];
    cb?.(16);
    expect(battleVfxUpdateMock).toHaveBeenCalled();

    ctrl.setMovement("dance");
    expect(battleVfxSetActiveMock).toHaveBeenLastCalledWith(false);

    ctrl.setMovement("greeting");
    expect(battleVfxSetActiveMock).toHaveBeenLastCalledWith(false);

    ctrl.dispose();
    expect(battleVfxDisposeMock).toHaveBeenCalledTimes(1);
  });
});
