// Dynamically imported 3D WebGL stage for Colympus Quest Givers (pilot:
// Gameia on / and Knowstor on /ecosystem-canvas/). Kept out of the up-front
// JS bundle via dynamic import() in quest-giver.client.ts.
import {
  type AnimationClip,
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
  createCspGltfLoader,
  createStageLifecycle,
  createStageRenderer,
  disposeObject,
  guardContextLossDuringLoad,
  type SingleClipLoopPlayer,
  startSingleClipLoop,
  versionGlbUrl,
} from "../../lib/three/stage-shared";

export interface QuestStage3DController {
  setPointer(nx: number, ny: number): void;
  greet(): void;
  setVisible(visible: boolean): void;
  dispose(): void;
}

const FALLBACK_WIDTH = 112;
const FALLBACK_HEIGHT = 112;
const TARGET_HEIGHT = 1.9;
const MAX_YAW = 0.38;
const MAX_PITCH = 0.1;

const GREETING_CLIP_RE = /^greeting(?:_|\b)/i;
const LEGACY_IDLE_CLIP_RE = /idle/i;

export function selectGreetingClip(
  animations: readonly AnimationClip[],
): AnimationClip | null {
  if (animations.length === 0) return null;
  const named = animations.find(
    (clip) =>
      GREETING_CLIP_RE.test(clip.name || "") &&
      (animations.length === 1 || !Number.isFinite(clip.duration) || clip.duration > 0),
  );
  if (named) return named;
  return animations[0] ?? null;
}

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
  const { renderer, width, height } = createStageRenderer({
    canvas,
    container,
    fallbackWidth: FALLBACK_WIDTH,
    fallbackHeight: FALLBACK_HEIGHT,
    exposure: 1.15,
  });

  const scene = new Scene();
  const camera = new PerspectiveCamera(30, width / height, 0.1, 20);
  // Hero 3/4 upper-body framing so face, robes, and idle motion read clearly inside the circular stage.
  camera.position.set(0, 1.34, 2.35);
  camera.lookAt(0, 1.24, 0);

  // Sunlit Olympus light-mode lighting rig matching Colorado State Blue + Aspen Gold palette.
  addSunlitLightingRig(scene, {
    hemi: { skyColor: 0xebf5fe, groundColor: 0xfaf3dd, intensity: 1.4 },
    key: { color: 0xfff8e7, intensity: 1.8, position: [2.2, 3.4, 3.2] },
    rim: { color: 0xffd100, intensity: 0.75, position: [-2.5, 2.2, -1.8] },
    fill: { color: 0xdfe8f7, intensity: 0.55, position: [-1.8, 1.2, 2.0] },
  });

  const pivot = new Group();
  scene.add(pivot);

  let elapsed = 0;
  let targetYaw = 0;
  let targetPitch = 0;
  let greetTimer = 0;
  let mixer: AnimationMixer | null = null;
  let clipPlayer: SingleClipLoopPlayer | null = null;
  let modelRoot: Group | null = null;
  let hipsBone: Object3D | null = null;
  let hipsRestX = 0;
  let hipsRestZ = 0;
  let hipsRestCaptured = false;

  const loader = createCspGltfLoader();
  const releasePreloadGuard = guardContextLossDuringLoad(canvas);
  let gltf;
  try {
    gltf = await loader.loadAsync(versionGlbUrl(modelUrl));
  } catch (err) {
    renderer.dispose();
    throw err;
  } finally {
    releasePreloadGuard();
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

  const selectedClip = selectGreetingClip(gltf.animations);

  // Allow per-character yaw override; otherwise apply the legacy 0.68 rad offset
  // only for older Meshy Mixamo Idle clips (forward-facing Greeting_* clips stay at 0).
  const yawAttr = container.dataset.questYaw;
  const parsedYaw = yawAttr !== undefined && yawAttr.trim() !== "" ? Number(yawAttr) : Number.NaN;
  if (Number.isFinite(parsedYaw)) {
    modelRoot.rotation.y = parsedYaw;
  } else if (
    selectedClip &&
    !GREETING_CLIP_RE.test(selectedClip.name || "") &&
    LEGACY_IDLE_CLIP_RE.test(selectedClip.name || "")
  ) {
    modelRoot.rotation.y = 0.68;
  }

  // Aim camera precisely around chest-to-crown (configurable per character for tall hats/statures).
  const scaledHeight = size.y * scale;
  const lookYRatio = Number(container.dataset.questLookY) || 0.76;
  const zoomRatio = Number(container.dataset.questZoom) || 0.78;
  const lookY = scaledHeight * lookYRatio;
  camera.position.set(0, lookY + 0.05, Math.max(1.52, scaledHeight * zoomRatio));
  camera.lookAt(0, lookY, 0);

  if (selectedClip) {
    mixer = new AnimationMixer(modelRoot);
    clipPlayer = startSingleClipLoop(mixer, selectedClip);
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
    fallbackWidth: FALLBACK_WIDTH,
    fallbackHeight: FALLBACK_HEIGHT,
    readyAttr: "quest3dReady",
    errorAttr: "quest3dError",
    onRender: () => renderer.render(scene, camera),
    onFrame: (dt) => {
      elapsed += dt;

      if (mixer) {
        clipPlayer?.update(dt);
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
      lifecycle.dispose();
      if (mixer) {
        mixer.stopAllAction();
        mixer = null;
      }
      clipPlayer = null;
      hipsBone = null;
      hipsRestCaptured = false;
      if (modelRoot) {
        disposeObject(modelRoot);
        modelRoot = null;
      }
      renderer.dispose();
      try {
        renderer.getContext?.().getExtension?.("WEBGL_lose_context")?.loseContext?.();
      } catch {
        // Best-effort release so mobile Safari frees the WebGL context slot immediately.
      }
    },
  };
}
