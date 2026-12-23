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
  addSunlitLightingRig,
  createStageGLTFLoader,
  createStageLifecycle,
  createStageRenderer,
  disposeObject,
  findHipsBone,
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
const DEFAULT_SIZE = 112;

export async function mountQuestStage3D(
  container: HTMLElement,
  canvas: HTMLCanvasElement,
  modelUrl: string,
): Promise<QuestStage3DController> {
  const { renderer, width, height } = createStageRenderer({
    canvas,
    container,
    defaultWidth: DEFAULT_SIZE,
    defaultHeight: DEFAULT_SIZE,
    exposure: 1.15,
  });

  const scene = new Scene();
  const camera = new PerspectiveCamera(30, width / height, 0.1, 20);
  // Hero 3/4 upper-body framing so face, robes, and idle motion read clearly inside the circular stage.
  camera.position.set(0, 1.34, 2.35);
  camera.lookAt(0, 1.24, 0);

  // Sunlit Olympus light-mode lighting rig matching Colorado State Blue + Aspen Gold palette.
  addSunlitLightingRig(scene, {
    hemiIntensity: 1.4,
    keyIntensity: 1.8,
    keyPos: [2.2, 3.4, 3.2],
    rimIntensity: 0.75,
    rimPos: [-2.5, 2.2, -1.8],
    fillIntensity: 0.55,
    fillPos: [-1.8, 1.2, 2.0],
  });

  const pivot = new Group();
  scene.add(pivot);

  let disposed = false;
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

  const lifecycle = createStageLifecycle({
    container,
    canvas,
    renderer,
    camera,
    fallbackWidth: width,
    fallbackHeight: height,
    readyAttr: "quest3dReady",
    errorAttr: "quest3dError",
    onRenderOnce: () => renderer.render(scene, camera),
    onFrame: (dt) => {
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
    },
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
      lifecycle.setVisible(nextVisible);
    },
    dispose() {
      disposed = true;
      lifecycle.dispose();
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
