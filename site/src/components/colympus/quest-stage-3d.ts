// Dynamically imported 3D WebGL stage for Colympus Quest Givers (pilot:
// Gameia on / and Resourzeus on /ecosystem-canvas/). Kept out of the up-front
// JS bundle via dynamic import() in quest-giver.client.ts.
import {
  AnimationMixer,
  Box3,
  Group,
  Object3D,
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

export interface QuestStage3DController {
  setPointer(nx: number, ny: number): void;
  greet(): void;
  setVisible(visible: boolean): void;
  dispose(): void;
}

const TARGET_HEIGHT = 1.9;
const MAX_YAW = 0.38;
const MAX_PITCH = 0.1;

function findHipsBone(root: Object3D): Object3D | null {
  let found: Object3D | null = null;
  root.traverse((obj) => {
    if (!found && /hips$|mixamorig:?hips/i.test(obj.name || "")) {
      found = obj;
    }
  });
  return found;
}

export async function mountQuestStage3D(
  container: HTMLElement,
  canvas: HTMLCanvasElement,
  modelUrl: string,
): Promise<QuestStage3DController> {
  const width = Math.max(1, Math.round(canvas.clientWidth || container.clientWidth || 112));
  const height = Math.max(1, Math.round(canvas.clientHeight || container.clientHeight || 112));

  const renderer = createSunlitRenderer(canvas, width, height, 1.15);

  const scene = new Scene();
  const camera = new PerspectiveCamera(30, width / height, 0.1, 20);
  // Hero 3/4 upper-body framing so face, robes, and idle motion read clearly inside the circular stage.
  camera.position.set(0, 1.34, 2.35);
  camera.lookAt(0, 1.24, 0);

  // Sunlit Olympus light-mode lighting rig matching Colorado State Blue + Aspen Gold palette.
  addSunlitOlympusLights(scene, {
    hemiSky: 0xebf5fe,
    hemiGround: 0xfaf3dd,
    hemiIntensity: 1.4,
    keyColor: 0xfff8e7,
    keyIntensity: 1.8,
    keyPos: [2.2, 3.4, 3.2],
    rimColor: 0xffd100,
    rimIntensity: 0.75,
    rimPos: [-2.5, 2.2, -1.8],
    fillColor: 0xdfe8f7,
    fillIntensity: 0.55,
    fillPos: [-1.8, 1.2, 2.0],
  });

  const pivot = new Group();
  scene.add(pivot);

  let disposed = false;
  let visible = true;
  let lifecycle: StageLifecycleHandle | null = null;
  let rafId = 0;
  let lastMs = performance.now();
  let elapsed = 0;
  let targetYaw = 0;
  let targetPitch = 0;
  let greetTimer = 0;
  let mixer: AnimationMixer | null = null;
  let modelRoot: Group | null = null;
  let hipsBone: Object3D | null = null;
  let hipsRestX = 0;
  let hipsRestZ = 0;
  let hipsRestCaptured = false;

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
      setPointer: () => undefined,
      greet: () => undefined,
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

  const scale = size.y > 0.001 ? TARGET_HEIGHT / size.y : 1;
  modelRoot.scale.setScalar(scale);
  modelRoot.position.set(-center.x * scale, -bounds.min.y * scale, -center.z * scale);
  pivot.add(modelRoot);

  // Allow per-character yaw override; otherwise counteract the average yaw
  // offset baked into Meshy's Mixamo Idle clip so the character faces forward.
  const yawAttr = container.dataset.questYaw;
  const parsedYaw = yawAttr !== undefined && yawAttr.trim() !== "" ? Number(yawAttr) : Number.NaN;
  if (Number.isFinite(parsedYaw)) {
    modelRoot.rotation.y = parsedYaw;
  } else if (gltf.animations.length > 0) {
    modelRoot.rotation.y = 0.68;
  }

  // Aim camera precisely around chest-to-crown (configurable per character for tall hats/statures).
  const scaledHeight = size.y * scale;
  const lookYRatio = Number(container.dataset.questLookY) || 0.76;
  const zoomRatio = Number(container.dataset.questZoom) || 0.78;
  const lookY = scaledHeight * lookYRatio;
  camera.position.set(0, lookY + 0.05, Math.max(1.52, scaledHeight * zoomRatio));
  camera.lookAt(0, lookY, 0);

  if (gltf.animations.length > 0) {
    mixer = new AnimationMixer(modelRoot);
    const action = mixer.clipAction(gltf.animations[0]!);
    action.play();
    mixer.update(0);
    hipsBone = findHipsBone(modelRoot);
    if (hipsBone) {
      hipsRestX = hipsBone.position.x;
      hipsRestZ = hipsBone.position.z;
      hipsRestCaptured = true;
    }
  }

  const resize = () => {
    const w = Math.max(1, Math.round(canvas.clientWidth || container.clientWidth || width));
    const h = Math.max(1, Math.round(canvas.clientHeight || container.clientHeight || height));
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h, false);
  };

  const renderFrame = (nowMs: number) => {
    if (disposed || lifecycle?.isContextLost() || !visible || !(lifecycle?.isDocVisible() ?? true)) {
      rafId = 0;
      return;
    }
    const dt = Math.min(0.05, Math.max(0, (nowMs - lastMs) / 1000));
    lastMs = nowMs;
    elapsed += dt;

    if (mixer) {
      mixer.update(dt);
      if (hipsBone && hipsRestCaptured) {
        hipsBone.position.x = hipsRestX;
        hipsBone.position.z = hipsRestZ;
      }
    } else {
      // Smooth procedural idle breathing for static fallback meshes.
      pivot.position.y = Math.sin(elapsed * 2.1) * 0.014;
      pivot.rotation.z = Math.sin(elapsed * 1.1) * 0.012;
    }

    if (greetTimer > 0) {
      greetTimer = Math.max(0, greetTimer - dt);
      const t = 1 - greetTimer / 0.55;
      const bounce = Math.sin(t * Math.PI) * 0.05;
      pivot.position.y = (mixer ? 0 : Math.sin(elapsed * 2.1) * 0.014) + bounce;
    } else if (mixer) {
      pivot.position.y = 0;
    }

    pivot.rotation.y += (targetYaw - pivot.rotation.y) * Math.min(1, dt * 8);
    pivot.rotation.x += (targetPitch - pivot.rotation.x) * Math.min(1, dt * 8);

    renderer.render(scene, camera);
    rafId = window.requestAnimationFrame(renderFrame);
  };

  const startLoop = () => {
    if (disposed || lifecycle?.isContextLost() || !visible || !(lifecycle?.isDocVisible() ?? true) || rafId) return;
    lastMs = performance.now();
    rafId = window.requestAnimationFrame(renderFrame);
  };

  const stopLoop = () => {
    if (!rafId) return;
    window.cancelAnimationFrame(rafId);
    rafId = 0;
  };

  lifecycle = bindStageLifecycle({
    container,
    canvas,
    renderer,
    readyKey: "quest3dReady",
    errorKey: "quest3dError",
    onResize: resize,
    onStartLoop: startLoop,
    onStopLoop: stopLoop,
    onRenderOnce: () => renderer.render(scene, camera),
  });

  return {
    setPointer(nx: number, ny: number) {
      const cx = Math.max(-1, Math.min(1, nx));
      const cy = Math.max(-1, Math.min(1, ny));
      targetYaw = cx * MAX_YAW;
      targetPitch = cy * MAX_PITCH;
    },
    greet() {
      greetTimer = 0.55;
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
      if (mixer) {
        mixer.stopAllAction();
        mixer = null;
      }
      hipsBone = null;
      hipsRestCaptured = false;
      if (modelRoot) {
        disposeObject(modelRoot);
        modelRoot = null;
      }
      renderer.dispose();
    },
  };
}
