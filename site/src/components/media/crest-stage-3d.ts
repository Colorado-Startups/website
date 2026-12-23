// Dynamically imported WebGL turntable viewer for Colorado Startups 3D crest
// statues (/regions/[id]/ and /colympus/). Kept out of up-front JS bundles via
// dynamic import() in crest-viewer.client.ts, and never loaded on /.
import {
  Box3,
  Group,
  PerspectiveCamera,
  Scene,
  Vector3,
} from "three";

import {
  addSunlitOlympusLights,
  bindStageLifecycle,
  createCspGltfLoader,
  createSunlitRenderer,
  disposeObject,
  type StageLifecycleHandle,
} from "../../lib/three/stage-shared";

export interface CrestStage3DController {
  setPaused(paused: boolean): void;
  resetView(): void;
  nudge(dyaw: number, dpitch: number): void;
  setVisible(visible: boolean): void;
  dispose(): void;
}

export interface CrestStage3DOptions {
  startPaused?: boolean;
  onContextLost?: () => void;
  onContextRestored?: () => void;
}

const TARGET_SIZE = 1.65;
const AUTO_SPIN_SPEED = 0.35;
const MIN_PITCH = -0.65;
const MAX_PITCH = 0.65;
const DRAG_SENSITIVITY = 0.009;
const CAMERA_FOV = 30;
const FRAME_PADDING = 1.18;

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export async function mountCrestStage3D(
  container: HTMLElement,
  canvas: HTMLCanvasElement,
  modelUrl: string,
  options: CrestStage3DOptions = {},
): Promise<CrestStage3DController> {
  const width = Math.max(1, Math.round(canvas.clientWidth || container.clientWidth || 320));
  const height = Math.max(1, Math.round(canvas.clientHeight || container.clientHeight || 320));

  const renderer = createSunlitRenderer(canvas, width, height, 1.12);

  const scene = new Scene();
  const camera = new PerspectiveCamera(CAMERA_FOV, width / height, 0.1, 20);
  camera.position.set(0, 0.12, 3.8);
  camera.lookAt(0, 0, 0);

  // Sunlit Olympus lighting rig matching Colorado State Blue + Aspen Gold.
  addSunlitOlympusLights(scene, {
    hemiSky: 0xebf5fe,
    hemiGround: 0xfaf3dd,
    hemiIntensity: 1.45,
    keyColor: 0xfff8e7,
    keyIntensity: 1.85,
    keyPos: [2.4, 3.2, 3.4],
    rimColor: 0xffd100,
    rimIntensity: 0.85,
    rimPos: [-2.6, 2.0, -2.0],
    fillColor: 0xdfe8f7,
    fillIntensity: 0.6,
    fillPos: [-2.0, 1.0, 2.2],
  });

  const pivot = new Group();
  scene.add(pivot);

  let disposed = false;
  let visible = true;
  let lifecycle: StageLifecycleHandle | null = null;
  let paused = Boolean(options.startPaused);
  let dragging = false;
  let activePointerId: number | null = null;
  let lastPointerX = 0;
  let lastPointerY = 0;
  let rafId = 0;
  let lastMs = performance.now();
  let yaw = 0;
  let pitch = 0;
  let targetYaw = 0;
  let targetPitch = 0;
  let resetting = false;
  let modelRoot: Group | null = null;

  const loader = createCspGltfLoader();

  let gltf;
  try {
    gltf = await loader.loadAsync(modelUrl);
  } catch (err) {
    renderer.dispose();
    throw err;
  }

  if (disposed) {
    disposeObject(gltf.scene);
    renderer.dispose();
    return {
      setPaused: () => undefined,
      resetView: () => undefined,
      nudge: () => undefined,
      setVisible: () => undefined,
      dispose: () => undefined,
    };
  }

  modelRoot = gltf.scene;
  const bounds = new Box3().setFromObject(modelRoot);
  const size = new Vector3();
  const center = new Vector3();
  bounds.getSize(size);
  bounds.getCenter(center);

  const maxDim = Math.max(size.x, size.y, size.z);
  const scale = maxDim > 0.001 ? TARGET_SIZE / maxDim : 1;
  modelRoot.scale.setScalar(scale);
  modelRoot.position.set(-center.x * scale, -center.y * scale, -center.z * scale);
  pivot.add(modelRoot);

  // Compute camera distance from the normalized bounding box so tall/wide crests
  // stay comfortably framed inside the square pedestal without cropping edges.
  const scaledHeight = size.y * scale;
  const scaledRadius = Math.sqrt(
    (size.x * scale) ** 2 + (size.y * scale) ** 2 + (size.z * scale) ** 2,
  ) * 0.5;
  const halfFovRad = ((CAMERA_FOV * Math.PI) / 180) * 0.5;
  const fitDist = Math.max(scaledHeight * 0.55, scaledRadius) / Math.tan(halfFovRad);
  camera.position.set(0, 0.1, Math.max(3.6, fitDist * FRAME_PADDING));
  camera.lookAt(0, 0, 0);

  const renderOnce = () => {
    if (disposed || lifecycle?.isContextLost()) return;
    pivot.rotation.y = yaw;
    pivot.rotation.x = pitch;
    renderer.render(scene, camera);
  };

  const resize = () => {
    const w = Math.max(1, Math.round(canvas.clientWidth || container.clientWidth || width));
    const h = Math.max(1, Math.round(canvas.clientHeight || container.clientHeight || height));
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h, false);
    if (!rafId && !lifecycle?.isContextLost()) renderOnce();
  };

  const needsLoop = () =>
    !disposed &&
    !lifecycle?.isContextLost() &&
    (lifecycle?.isDocVisible() ?? true) &&
    visible &&
    (!paused || dragging || resetting);

  const stopLoop = () => {
    if (!rafId) return;
    window.cancelAnimationFrame(rafId);
    rafId = 0;
  };

  const tick = (nowMs: number) => {
    if (disposed || lifecycle?.isContextLost() || !(lifecycle?.isDocVisible() ?? true) || !visible) {
      rafId = 0;
      return;
    }
    const dt = Math.min(0.05, Math.max(0, (nowMs - lastMs) / 1000));
    lastMs = nowMs;

    if (resetting) {
      const k = Math.min(1, dt * 8);
      yaw += (0 - yaw) * k;
      pitch += (0 - pitch) * k;
      targetYaw = yaw;
      targetPitch = pitch;
      if (Math.abs(yaw) < 0.002 && Math.abs(pitch) < 0.002) {
        yaw = 0;
        pitch = 0;
        targetYaw = 0;
        targetPitch = 0;
        resetting = false;
      }
    } else if (dragging) {
      const k = Math.min(1, dt * 16);
      yaw += (targetYaw - yaw) * k;
      pitch += (targetPitch - pitch) * k;
    } else if (!paused) {
      yaw += dt * AUTO_SPIN_SPEED;
      targetYaw = yaw;
      pitch += (targetPitch - pitch) * Math.min(1, dt * 8);
    }

    renderOnce();
    if (needsLoop()) {
      rafId = window.requestAnimationFrame(tick);
    } else {
      rafId = 0;
    }
  };

  const startLoop = () => {
    if (!needsLoop() || rafId) return;
    lastMs = performance.now();
    rafId = window.requestAnimationFrame(tick);
  };

  const onPointerDown = (event: PointerEvent) => {
    if (event.button !== 0 && event.pointerType === "mouse") return;
    dragging = true;
    resetting = false;
    activePointerId = event.pointerId;
    lastPointerX = event.clientX;
    lastPointerY = event.clientY;
    canvas.setPointerCapture?.(event.pointerId);
    container.dataset.crestDragging = "true";
    startLoop();
  };

  const onPointerMove = (event: PointerEvent) => {
    if (!dragging || event.pointerId !== activePointerId) return;
    const dx = event.clientX - lastPointerX;
    const dy = event.clientY - lastPointerY;
    lastPointerX = event.clientX;
    lastPointerY = event.clientY;
    targetYaw += dx * DRAG_SENSITIVITY;
    targetPitch = clamp(targetPitch + dy * DRAG_SENSITIVITY, MIN_PITCH, MAX_PITCH);
  };

  const endDrag = (event: PointerEvent) => {
    if (!dragging || (activePointerId !== null && event.pointerId !== activePointerId)) return;
    dragging = false;
    if (activePointerId !== null) {
      try {
        canvas.releasePointerCapture?.(activePointerId);
      } catch {
        // Ignore if capture was already released by the browser.
      }
    }
    activePointerId = null;
    delete container.dataset.crestDragging;
    yaw = targetYaw;
    pitch = targetPitch;
    renderOnce();
    if (!paused && visible) startLoop();
  };

  const releaseActivePointer = () => {
    if (activePointerId !== null) {
      try {
        canvas.releasePointerCapture?.(activePointerId);
      } catch {
        // Ignore if capture was already released by the browser.
      }
      activePointerId = null;
    }
    dragging = false;
    delete container.dataset.crestDragging;
  };

  canvas.addEventListener("pointerdown", onPointerDown);
  canvas.addEventListener("pointermove", onPointerMove);
  canvas.addEventListener("pointerup", endDrag);
  canvas.addEventListener("pointercancel", endDrag);

  lifecycle = bindStageLifecycle({
    container,
    canvas,
    renderer,
    readyKey: "crest3dReady",
    errorKey: "crest3dError",
    onResize: resize,
    onStartLoop: startLoop,
    onStopLoop: stopLoop,
    onRenderOnce: renderOnce,
    onContextLost: () => {
      resetting = false;
      releaseActivePointer();
      options.onContextLost?.();
    },
    onContextRestored: () => {
      options.onContextRestored?.();
    },
  });

  return {
    setPaused(nextPaused: boolean) {
      paused = nextPaused;
      if (paused && !dragging && !resetting) {
        stopLoop();
        renderOnce();
      } else {
        startLoop();
      }
    },
    resetView() {
      resetting = true;
      startLoop();
    },
    nudge(dyaw: number, dpitch: number) {
      if (disposed || lifecycle?.isContextLost()) return;
      resetting = false;
      yaw += dyaw;
      targetYaw = yaw;
      pitch = clamp(pitch + dpitch, MIN_PITCH, MAX_PITCH);
      targetPitch = pitch;
      renderOnce();
    },
    setVisible(nextVisible: boolean) {
      visible = nextVisible;
      if (visible) startLoop();
      else stopLoop();
    },
    dispose() {
      disposed = true;
      stopLoop();
      lifecycle?.dispose();
      lifecycle = null;
      releaseActivePointer();
      canvas.removeEventListener("pointerdown", onPointerDown);
      canvas.removeEventListener("pointermove", onPointerMove);
      canvas.removeEventListener("pointerup", endDrag);
      canvas.removeEventListener("pointercancel", endDrag);
      delete container.dataset.crestDragging;
      if (modelRoot) {
        disposeObject(modelRoot);
        modelRoot = null;
      }
      renderer.dispose();
    },
  };
}
