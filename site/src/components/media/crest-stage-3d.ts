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
  addSunlitLightingRig,
  createStageGLTFLoader,
  createStageLifecycle,
  createStageRenderer,
  disposeObject,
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
const DEFAULT_SIZE = 320;

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export async function mountCrestStage3D(
  container: HTMLElement,
  canvas: HTMLCanvasElement,
  modelUrl: string,
  options: CrestStage3DOptions = {},
): Promise<CrestStage3DController> {
  const { renderer, width, height } = createStageRenderer({
    canvas,
    container,
    defaultWidth: DEFAULT_SIZE,
    defaultHeight: DEFAULT_SIZE,
    exposure: 1.12,
  });

  const scene = new Scene();
  const camera = new PerspectiveCamera(CAMERA_FOV, width / height, 0.1, 20);
  camera.position.set(0, 0.12, 3.8);
  camera.lookAt(0, 0, 0);

  // Sunlit Olympus lighting rig matching Colorado State Blue + Aspen Gold.
  addSunlitLightingRig(scene, {
    hemiIntensity: 1.45,
    keyIntensity: 1.85,
    keyPos: [2.4, 3.2, 3.4],
    rimIntensity: 0.85,
    rimPos: [-2.6, 2.0, -2.0],
    fillIntensity: 0.6,
    fillPos: [-2.0, 1.0, 2.2],
  });

  const pivot = new Group();
  scene.add(pivot);

  let disposed = false;
  let paused = Boolean(options.startPaused);
  let dragging = false;
  let activePointerId: number | null = null;
  let lastPointerX = 0;
  let lastPointerY = 0;
  let yaw = 0;
  let pitch = 0;
  let targetYaw = 0;
  let targetPitch = 0;
  let resetting = false;
  let modelRoot: Group | null = null;

  const loader = createStageGLTFLoader();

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

  const renderOnce = () => {
    pivot.rotation.y = yaw;
    pivot.rotation.x = pitch;
    renderer.render(scene, camera);
  };

  const lifecycle = createStageLifecycle({
    container,
    canvas,
    renderer,
    camera,
    fallbackWidth: width,
    fallbackHeight: height,
    readyAttr: "crest3dReady",
    errorAttr: "crest3dError",
    shouldLoop: () => !paused || dragging || resetting,
    onRenderOnce: renderOnce,
    onFrame: (dt) => {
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
    },
    onContextLost: () => {
      resetting = false;
      releaseActivePointer();
      options.onContextLost?.();
    },
    onContextRestored: () => {
      options.onContextRestored?.();
    },
  });

  const onPointerDown = (event: PointerEvent) => {
    if (lifecycle.isDisposed() || lifecycle.isContextLost()) return;
    if (event.button !== 0 && event.pointerType === "mouse") return;
    dragging = true;
    resetting = false;
    activePointerId = event.pointerId;
    lastPointerX = event.clientX;
    lastPointerY = event.clientY;
    canvas.setPointerCapture?.(event.pointerId);
    container.dataset.crestDragging = "true";
    lifecycle.startLoop();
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
    lifecycle.renderNow();
    lifecycle.startLoop();
  };

  canvas.addEventListener("pointerdown", onPointerDown);
  canvas.addEventListener("pointermove", onPointerMove);
  canvas.addEventListener("pointerup", endDrag);
  canvas.addEventListener("pointercancel", endDrag);

  return {
    setPaused(nextPaused: boolean) {
      paused = nextPaused;
      if (paused && !dragging && !resetting) {
        lifecycle.stopLoop();
        lifecycle.renderNow();
      } else {
        lifecycle.startLoop();
      }
    },
    resetView() {
      if (lifecycle.isDisposed() || lifecycle.isContextLost()) return;
      resetting = true;
      lifecycle.startLoop();
    },
    nudge(dyaw: number, dpitch: number) {
      if (lifecycle.isDisposed() || lifecycle.isContextLost()) return;
      resetting = false;
      yaw += dyaw;
      targetYaw = yaw;
      pitch = clamp(pitch + dpitch, MIN_PITCH, MAX_PITCH);
      targetPitch = pitch;
      lifecycle.renderNow();
    },
    setVisible(nextVisible: boolean) {
      lifecycle.setVisible(nextVisible);
    },
    dispose() {
      disposed = true;
      lifecycle.dispose();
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
