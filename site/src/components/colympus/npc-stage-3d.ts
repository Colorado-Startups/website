// Dynamically imported full-body 3D WebGL stage for frameless Colympus NPCs.
// Kept strictly out of up-front JS bundles via dynamic import() in
// npc-stage.client.ts. Embedded motion-captured animation clips play natively
// via AnimationMixer; static/unanimated GLBs fall back to npc-props.ts IK rigs.
import {
  type AnimationAction,
  AnimationMixer,
  Box3,
  CanvasTexture,
  Group,
  LoopOnce,
  LoopRepeat,
  Mesh,
  MeshBasicMaterial,
  Object3D,
  PerspectiveCamera,
  PlaneGeometry,
  Quaternion,
  Scene,
  SkinnedMesh,
  SRGBColorSpace,
  Vector3,
} from "three";

import { CHARACTER_NPC_DEFAULTS } from "../../lib/colympus/character-npc/character-npc";
import {
  addSunlitLightingRig,
  createCspGltfLoader,
  createStageLifecycle,
  createStageRenderer,
  disposeMaterial,
  disposeObject,
  guardContextLossDuringLoad,
  versionGlbUrl,
} from "../../lib/three/stage-shared";
import {
  createNpcPropRig,
  isNpcPropId,
  type NpcBones,
  type NpcPropRig,
} from "./npc-props";

export interface NpcStage3DController {
  setPointer(nx: number, ny: number): void;
  celebrate(): void;
  setVisible(visible: boolean): void;
  dispose(): void;
}

const FALLBACK_WIDTH = 360;
const FALLBACK_HEIGHT = 420;
const TARGET_HEIGHT = 1.9;
const CAMERA_FOV = 32;
const MAX_YAW_OFFSET = 0.28;
const MAX_PITCH_OFFSET = 0.06;
const CELEBRATE_DURATION = 0.65;
const CLIP_CROSSFADE_SEC = 0.35;
const MIN_PLAYLIST_CLIP_SEC = 2.0;
const MAX_ROOT_DRIFT_X = 0.14;
const MAX_ROOT_DRIFT_Z = 0.1;

function createContactShadowTexture(): CanvasTexture | null {
  if (typeof document === "undefined") return null;
  const size = 256;
  const texCanvas = document.createElement("canvas");
  texCanvas.width = size;
  texCanvas.height = size;
  const ctx = texCanvas.getContext("2d");
  if (!ctx) return null;

  const half = size * 0.5;
  const grad = ctx.createRadialGradient(half, half, size * 0.04, half, half, half);
  grad.addColorStop(0, "rgba(0, 25, 112, 0.34)");
  grad.addColorStop(0.42, "rgba(0, 25, 112, 0.16)");
  grad.addColorStop(0.75, "rgba(0, 25, 112, 0.05)");
  grad.addColorStop(1, "rgba(0, 25, 112, 0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const texture = new CanvasTexture(texCanvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

function parseFiniteAttr(value: string | undefined, fallback: number): number {
  if (value === undefined || value.trim() === "") return fallback;
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function findBone(root: Object3D, pattern: RegExp): Object3D | null {
  let found: Object3D | null = null;
  root.traverse((obj) => {
    if (found) return;
    if (pattern.test(obj.name || "")) {
      found = obj;
    }
  });
  return found;
}

function findHipsBone(root: Object3D): Object3D | null {
  return findBone(root, /hips$|mixamorig:?hips/i);
}

function findFirstSkinnedMesh(root: Object3D): SkinnedMesh | null {
  let found: SkinnedMesh | null = null;
  root.traverse((obj) => {
    if (!found && obj instanceof SkinnedMesh) {
      found = obj;
    }
  });
  return found;
}

function extractNpcBones(root: Object3D): NpcBones {
  return {
    hips: findHipsBone(root),
    spine: findBone(root, /mixamorig:?spine$/i),
    spine1: findBone(root, /mixamorig:?spine1$/i),
    spine2: findBone(root, /mixamorig:?spine2$/i),
    neck: findBone(root, /mixamorig:?neck$/i),
    head: findBone(root, /mixamorig:?head$/i),
    leftShoulder: findBone(root, /mixamorig:?leftshoulder$/i),
    leftArm: findBone(root, /mixamorig:?leftarm$/i),
    leftForeArm: findBone(root, /mixamorig:?leftforearm$/i),
    leftHand: findBone(root, /mixamorig:?lefthand$/i),
    leftHandTip: findBone(root, /mixamorig:?lefthandmiddle4$/i),
    rightShoulder: findBone(root, /mixamorig:?rightshoulder$/i),
    rightArm: findBone(root, /mixamorig:?rightarm$/i),
    rightForeArm: findBone(root, /mixamorig:?rightforearm$/i),
    rightHand: findBone(root, /mixamorig:?righthand$/i),
    rightHandTip: findBone(root, /mixamorig:?righthandmiddle4$/i),
    leftUpLeg: findBone(root, /mixamorig:?leftupleg$/i),
    leftLeg: findBone(root, /mixamorig:?leftleg$/i),
    leftFoot: findBone(root, /mixamorig:?leftfoot$/i),
    leftToeBase: findBone(root, /mixamorig:?lefttoebase$/i),
    rightUpLeg: findBone(root, /mixamorig:?rightupleg$/i),
    rightLeg: findBone(root, /mixamorig:?rightleg$/i),
    rightFoot: findBone(root, /mixamorig:?rightfoot$/i),
    rightToeBase: findBone(root, /mixamorig:?righttoebase$/i),
  };
}

export async function mountNpcStage3D(
  container: HTMLElement,
  canvas: HTMLCanvasElement,
  modelUrl: string,
): Promise<NpcStage3DController> {
  const { renderer, width, height } = createStageRenderer({
    canvas,
    container,
    fallbackWidth: FALLBACK_WIDTH,
    fallbackHeight: FALLBACK_HEIGHT,
    exposure: 1.12,
  });

  const scene = new Scene();
  const baseYaw = parseFiniteAttr(container.dataset.npcYaw, CHARACTER_NPC_DEFAULTS.baseYaw);
  const cameraY = parseFiniteAttr(container.dataset.npcCameraY, CHARACTER_NPC_DEFAULTS.cameraY);
  const cameraZ = parseFiniteAttr(container.dataset.npcCameraZ, CHARACTER_NPC_DEFAULTS.cameraZ);
  const lookY = parseFiniteAttr(container.dataset.npcLookY, 0.96);

  const camera = new PerspectiveCamera(CAMERA_FOV, width / height, 0.1, 25);
  camera.position.set(0, cameraY, cameraZ);
  camera.lookAt(0, lookY, 0);

  // Sunlit Colorado lighting rig matching the light-mode website ground.
  addSunlitLightingRig(scene, {
    hemi: { skyColor: 0xf0f7ff, groundColor: 0xf8eed4, intensity: 1.45 },
    key: { color: 0xfff9ea, intensity: 1.9, position: [2.2, 3.6, 3.4] },
    rim: { color: 0xffd100, intensity: 0.9, position: [-2.6, 2.4, -2.0] },
    fill: { color: 0xd9e8fc, intensity: 0.65, position: [-2.0, 1.4, 2.2] },
  });

  const pivot = new Group();
  pivot.rotation.y = baseYaw;
  scene.add(pivot);

  // Soft grounded contact shadow tinted Colorado navy (#001970).
  const shadowTexture = createContactShadowTexture();
  const shadowGeo = new PlaneGeometry(1.15, 1.15);
  const shadowMat = new MeshBasicMaterial({
    map: shadowTexture ?? undefined,
    transparent: true,
    opacity: shadowTexture ? 0.82 : 0,
    depthWrite: false,
  });
  const shadowMesh = new Mesh(shadowGeo, shadowMat);
  shadowMesh.rotation.x = -Math.PI / 2;
  shadowMesh.position.y = 0.004;
  scene.add(shadowMesh);

  let elapsed = 0;
  let targetYaw = baseYaw;
  let targetPitch = 0;
  let celebrateTimer = 0;
  let mixer: AnimationMixer | null = null;
  let playlistActions: AnimationAction[] = [];
  let playlistDurations: number[] = [];
  let activeClipIndex = 0;
  let activeClipElapsed = 0;
  let modelRoot: Group | null = null;
  let hipsBone: Object3D | null = null;
  let hipsRestX = 0;
  let hipsRestZ = 0;
  let hipsRestCaptured = false;
  let propRig: NpcPropRig | null = null;

  const propAttr = container.dataset.npcProp;
  const propId = isNpcPropId(propAttr) ? propAttr : null;

  const loader = createCspGltfLoader();
  const releasePreloadGuard = guardContextLossDuringLoad(canvas);
  let gltf;
  try {
    gltf = await loader.loadAsync(versionGlbUrl(modelUrl));
  } catch (err) {
    shadowGeo.dispose();
    disposeMaterial(shadowMat);
    renderer.dispose();
    throw err;
  } finally {
    releasePreloadGuard();
  }

  modelRoot = gltf.scene;
  const validClips =
    gltf.animations.length > 1
      ? gltf.animations.filter((c) => Number.isFinite(c.duration) && c.duration > 0)
      : gltf.animations;
  const hasEmbeddedAnimation = validClips.length > 0;
  const skinnedMesh = findFirstSkinnedMesh(modelRoot);
  if (!hasEmbeddedAnimation && propId && skinnedMesh?.skeleton) {
    // Reset cleanly to the symmetrical bind skeleton before procedural IK fallback.
    skinnedMesh.skeleton.pose();
  }

  modelRoot.updateMatrixWorld(true);
  const bounds = new Box3().setFromObject(modelRoot);
  const size = new Vector3();
  const center = new Vector3();
  bounds.getSize(size);
  bounds.getCenter(center);

  const scale = size.y > 0.001 ? TARGET_HEIGHT / size.y : 1;
  modelRoot.scale.setScalar(scale);
  modelRoot.position.set(-center.x * scale, -bounds.min.y * scale, -center.z * scale);
  pivot.add(modelRoot);
  modelRoot.updateMatrixWorld(true);

  const bones = extractNpcBones(modelRoot);
  hipsBone = bones.hips;

  const bindQuats = new Map<Object3D, Quaternion>();
  for (const b of Object.values(bones)) {
    if (b) bindQuats.set(b, b.quaternion.clone());
  }
  const bindHipsPos = bones.hips ? bones.hips.position.clone() : new Vector3();

  if (hasEmbeddedAnimation) {
    // Play real motion-captured animation clip(s) natively (freeing arms and torso
    // from static chest-locked props just like WoW /dance). Multi-clip GLBs cycle
    // sequentially with smooth quaternion crossfades.
    mixer = new AnimationMixer(modelRoot);
    if (validClips.length === 1) {
      const action = mixer.clipAction(validClips[0]!);
      action.play();
    } else {
      playlistDurations = [];
      playlistActions = validClips.map((clip) => {
        const act = mixer!.clipAction(clip);
        const rawDur = clip.duration;
        const reps = rawDur < 1.2 ? Math.ceil(MIN_PLAYLIST_CLIP_SEC / rawDur) : 1;
        if (reps > 1) {
          act.setLoop(LoopRepeat, reps);
        } else {
          act.setLoop(LoopOnce, 1);
        }
        act.clampWhenFinished = true;
        playlistDurations.push(rawDur * reps);
        return act;
      });
      activeClipIndex = 0;
      activeClipElapsed = 0;
      playlistActions[0]!.reset().play();
    }
    mixer.update(0);
    if (hipsBone) {
      hipsRestX = hipsBone.position.x;
      hipsRestZ = hipsBone.position.z;
      hipsRestCaptured = true;
    }

    // Center X/Z and ground Y at t = 0.
    modelRoot.updateMatrixWorld(true);
    const posedBounds = new Box3().setFromObject(modelRoot);
    const posedCenter = new Vector3();
    posedBounds.getCenter(posedCenter);
    modelRoot.position.x -= posedCenter.x;
    modelRoot.position.z -= posedCenter.z;
    modelRoot.position.y -= posedBounds.min.y;
  } else if (propId) {
    const candidate = createNpcPropRig(propId);
    if (candidate.attach(bones, scale, scene, pivot)) {
      propRig = candidate;
    } else {
      candidate.dispose();
    }
  }

  if (propRig && modelRoot) {
    propRig.update({
      t: 0,
      celebrateEnergy: 0,
      scale,
      bones,
      bindQuats,
      bindHipsPos,
      pivot,
      modelRoot,
      scene,
    });
  }

  const driftScale = playlistActions.length > 1 ? 0.3 : 1;
  const maxDriftX = (MAX_ROOT_DRIFT_X * driftScale) / (scale > 0.001 ? scale : 1);
  const maxDriftZ = (MAX_ROOT_DRIFT_Z * driftScale) / (scale > 0.001 ? scale : 1);

  let lastAspect = 0;
  const syncPlaylistCamera = () => {
    if (playlistActions.length <= 1) return;
    const aspect = camera.aspect || width / height || 1;
    if (aspect === lastAspect) return;
    lastAspect = aspect;
    const narrowBoost = aspect < 0.85 ? Math.min(1.22, 0.85 / aspect) : 1;
    camera.position.z = cameraZ * 1.08 * narrowBoost;
    camera.lookAt(0, lookY, 0);
  };
  syncPlaylistCamera();

  const lifecycle = createStageLifecycle({
    container,
    canvas,
    renderer,
    camera,
    fallbackWidth: FALLBACK_WIDTH,
    fallbackHeight: FALLBACK_HEIGHT,
    readyAttr: "npc3dReady",
    errorAttr: "npc3dError",
    onRender: () => {
      syncPlaylistCamera();
      renderer.render(scene, camera);
    },
    onFrame: (dt) => {
      elapsed += dt;

      let hopY = 0;
      let celebrateEnergy = 0;
      let celebrateScale = 1;
      let celebrateYaw = 0;
      if (celebrateTimer > 0) {
        celebrateTimer = Math.max(0, celebrateTimer - dt);
        const p = 1 - celebrateTimer / CELEBRATE_DURATION;
        celebrateEnergy = Math.sin(p * Math.PI);
        hopY += celebrateEnergy * 0.14;
        celebrateScale = 1 + celebrateEnergy * 0.045;
        celebrateYaw = Math.sin(p * Math.PI * 2) * 0.2;
      }

      const lerp = Math.min(1, dt * 7.5);
      pivot.rotation.y += (targetYaw + celebrateYaw - pivot.rotation.y) * lerp;
      pivot.rotation.x += (targetPitch - pivot.rotation.x) * lerp;
      pivot.position.y = hopY;
      pivot.scale.setScalar(celebrateScale);

      if (mixer) {
        mixer.update(dt);
        if (playlistActions.length > 1) {
          activeClipElapsed += dt;
          const totalDur = playlistDurations[activeClipIndex] ?? 0;
          if (totalDur > 0) {
            const fade = Math.min(CLIP_CROSSFADE_SEC, Math.max(0.08, totalDur * 0.15));
            if (activeClipElapsed >= totalDur - fade) {
              const cur = playlistActions[activeClipIndex]!;
              const nextIndex = (activeClipIndex + 1) % playlistActions.length;
              const next = playlistActions[nextIndex]!;
              next.reset().setEffectiveTimeScale(1).setEffectiveWeight(1).play();
              cur.crossFadeTo(next, fade, false);
              activeClipIndex = nextIndex;
              activeClipElapsed = 0;
            }
          }
        }
        if (hipsBone && hipsRestCaptured) {
          // Clamp horizontal root drift so the dancer stays centered in the card
          // while leaving vertical Y motion 100% free for natural bounces and hops.
          hipsBone.position.x = clamp(hipsBone.position.x, hipsRestX - maxDriftX, hipsRestX + maxDriftX);
          hipsBone.position.z = clamp(hipsBone.position.z, hipsRestZ - maxDriftZ, hipsRestZ + maxDriftZ);
        }
      } else if (propRig && modelRoot) {
        propRig.update({
          t: elapsed,
          celebrateEnergy,
          scale,
          bones,
          bindQuats,
          bindHipsPos,
          pivot,
          modelRoot,
          scene,
        });
      } else {
        pivot.position.y += Math.sin(elapsed * 2.4) * 0.018;
        pivot.rotation.z = Math.sin(elapsed * 1.4) * 0.018;
      }

      const danceBounce = Math.abs(Math.sin(elapsed * 4.0)) * 0.04;
      const shadowScale = Math.max(0.74, 1 - hopY * 0.9) + danceBounce;
      shadowMesh.scale.setScalar(shadowScale);
      shadowMat.opacity = (shadowTexture ? 0.82 : 0) * Math.max(0.52, 1 - hopY * 1.8 - danceBounce * 0.9);

      syncPlaylistCamera();
      renderer.render(scene, camera);
    },
  });

  return {
    setPointer(nx: number, ny: number) {
      const cx = Math.max(-1, Math.min(1, nx));
      const cy = Math.max(-1, Math.min(1, ny));
      targetYaw = baseYaw + cx * MAX_YAW_OFFSET;
      targetPitch = cy * MAX_PITCH_OFFSET;
    },
    celebrate() {
      celebrateTimer = CELEBRATE_DURATION;
    },
    setVisible(nextVisible: boolean) {
      lifecycle.setVisible(nextVisible);
    },
    dispose() {
      lifecycle.dispose();
      if (mixer) {
        mixer.stopAllAction();
        mixer = null;
        playlistActions = [];
        playlistDurations = [];
        activeClipIndex = 0;
        activeClipElapsed = 0;
      }
      if (propRig) {
        propRig.dispose();
        propRig = null;
      }
      if (modelRoot) {
        disposeObject(modelRoot);
        modelRoot = null;
      }
      shadowGeo.dispose();
      disposeMaterial(shadowMat);
      renderer.dispose();
      try {
        renderer.getContext?.().getExtension?.("WEBGL_lose_context")?.loseContext?.();
      } catch {
        // Best-effort release so mobile Safari frees the WebGL context slot immediately.
      }
    },
  };
}
