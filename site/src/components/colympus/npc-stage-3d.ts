// Dynamically imported full-body 3D WebGL stage for frameless Colympus NPCs.
// Kept strictly out of up-front JS bundles via dynamic import() in
// npc-stage.client.ts. Embedded motion-captured animation clips play natively
// via AnimationMixer; static/unanimated GLBs fall back to npc-props.ts IK rigs.
import {
  type AnimationAction,
  type AnimationClip,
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

import {
  CHARACTER_NPC_DEFAULTS,
  isNpcMovementMode,
  NPC_MOVEMENT_MODES,
  type NpcMovementMode,
  type NpcMovementsMap,
} from "../../lib/colympus/character-npc/character-npc";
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

export type { NpcMovementMode, NpcMovementsMap };

export interface NpcStage3DController {
  setPointer(nx: number, ny: number): void;
  celebrate(): void;
  setMovement(mode: NpcMovementMode): void;
  getMovement(): NpcMovementMode;
  getAvailableMovements(): readonly NpcMovementMode[];
  setVisible(visible: boolean): void;
  dispose(): void;
}

const MOVEMENT_PREFIX_RES: Readonly<Record<NpcMovementMode, RegExp>> = {
  greeting: /^greeting(?:_|\b)/i,
  dance: /^dance(?:_|\b)/i,
  battle: /^battle(?:_|\b)/i,
};

function parseMovementsDataset(raw: string | undefined): NpcMovementsMap | undefined {
  if (!raw || !raw.trim()) return undefined;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return undefined;
    return parsed as NpcMovementsMap;
  } catch {
    return undefined;
  }
}

export function partitionMovementClips(
  clips: readonly AnimationClip[],
  movementMap?: NpcMovementsMap,
): Record<NpcMovementMode, AnimationClip[]> {
  const validClips =
    clips.length > 1
      ? clips.filter((c) => Number.isFinite(c.duration) && c.duration > 0)
      : [...clips];
  const groups: Record<NpcMovementMode, AnimationClip[]> = {
    greeting: [],
    dance: [],
    battle: [],
  };
  if (validClips.length === 0) return groups;

  if (movementMap) {
    const byName = new Map<string, AnimationClip>();
    for (const clip of validClips) {
      if (clip.name && !byName.has(clip.name)) byName.set(clip.name, clip);
    }
    for (const mode of NPC_MOVEMENT_MODES) {
      const ref = movementMap[mode];
      if (!ref) continue;
      const names = Array.isArray(ref) ? ref : [ref];
      for (const name of names) {
        if (typeof name !== "string") continue;
        const matched = byName.get(name);
        if (matched && !groups[mode].includes(matched)) {
          groups[mode].push(matched);
        }
      }
    }
  }

  for (const clip of validClips) {
    const alreadyMapped =
      groups.greeting.includes(clip) ||
      groups.dance.includes(clip) ||
      groups.battle.includes(clip);
    if (alreadyMapped) continue;
    const name = clip.name || "";
    if (MOVEMENT_PREFIX_RES.greeting.test(name)) {
      groups.greeting.push(clip);
    } else if (MOVEMENT_PREFIX_RES.dance.test(name)) {
      groups.dance.push(clip);
    } else if (MOVEMENT_PREFIX_RES.battle.test(name)) {
      groups.battle.push(clip);
    }
  }

  if (
    groups.greeting.length === 0 &&
    groups.dance.length === 0 &&
    groups.battle.length === 0
  ) {
    groups.greeting.push(...validClips);
  }
  return groups;
}

export function computeClipFloorOffsetY(
  clip: AnimationClip | undefined,
  hipsRestY: number,
): number {
  if (!clip || !Number.isFinite(hipsRestY) || hipsRestY <= 0) return 0;
  const tracks = clip.tracks ?? [];
  const hipsTrack = tracks.find((t) => /hips.*\.position$/i.test(t.name || ""));
  if (!hipsTrack || !hipsTrack.values || hipsTrack.values.length < 3) return 0;
  let maxY = -Infinity;
  for (let i = 1; i < hipsTrack.values.length; i += 3) {
    const y = hipsTrack.values[i]!;
    if (Number.isFinite(y) && y > maxY) maxY = y;
  }
  if (!Number.isFinite(maxY)) return 0;
  const drop = hipsRestY - maxY;
  // Only rebase clips whose entire vertical range sits well below standing hip height
  // (e.g., inverted breakdance exports whose origin is shifted down).
  return drop > hipsRestY * 0.25 ? drop : 0;
}

function applyClipFloorOffset(
  clip: AnimationClip,
  hipsRestY: number,
): AnimationClip {
  const offset = computeClipFloorOffsetY(clip, hipsRestY);
  if (offset === 0) return clip;
  const cloned = clip.clone();
  for (const track of cloned.tracks) {
    if (!/hips.*\.position$/i.test(track.name || "")) continue;
    const values = track.values;
    for (let i = 1; i < values.length; i += 3) {
      values[i] = values[i]! + offset;
    }
  }
  return cloned;
}

export function needsLoopCrossfade(clip: AnimationClip | undefined): boolean {
  if (!clip || !Number.isFinite(clip.duration) || clip.duration <= 0.6) return false;
  const tracks = clip.tracks ?? [];
  for (const track of tracks) {
    const name = track.name || "";
    const values = track.values;
    if (!values) continue;
    if (/\.quaternion$/i.test(name) && values.length >= 8) {
      const end = values.length - 4;
      const dot = Math.min(
        1,
        Math.abs(
          values[0]! * values[end]! +
            values[1]! * values[end + 1]! +
            values[2]! * values[end + 2]! +
            values[3]! * values[end + 3]!,
        ),
      );
      const deg = (2 * Math.acos(dot) * 180) / Math.PI;
      if (deg > 12) return true;
    } else if (/hips.*\.position$/i.test(name) && values.length >= 6) {
      const end = values.length - 3;
      const dist = Math.hypot(
        values[end]! - values[0]!,
        values[end + 1]! - values[1]!,
        values[end + 2]! - values[2]!,
      );
      if (dist > 0.04) return true;
    }
  }
  return false;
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
  let movementGroups: Record<NpcMovementMode, AnimationClip[]> = {
    greeting: [],
    dance: [],
    battle: [],
  };
  const actionCache = new Map<
    NpcMovementMode,
    { actions: AnimationAction[]; durations: number[] }
  >();
  let availableMovements: NpcMovementMode[] = [];
  let activeMovement: NpcMovementMode = isNpcMovementMode(container.dataset.npcMovement)
    ? container.dataset.npcMovement
    : "greeting";
  let playlistActions: AnimationAction[] = [];
  let playlistDurations: number[] = [];
  let activeClipIndex = 0;
  let activeClipElapsed = 0;
  let modelRoot: Group | null = null;
  let hipsBone: Object3D | null = null;
  let hipsRestX = 0;
  let hipsRestY = 0;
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
  const movementMap = parseMovementsDataset(container.dataset.npcMovements);
  movementGroups = partitionMovementClips(gltf.animations, movementMap);
  availableMovements = NPC_MOVEMENT_MODES.filter((mode) => movementGroups[mode].length > 0);
  const hasEmbeddedAnimation = availableMovements.length > 0;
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

  const buildActionsForMode = (mode: NpcMovementMode) => {
    const cached = actionCache.get(mode);
    if (cached) return cached;
    const rawClips = movementGroups[mode];
    const sourceClips =
      rawClips.length === 1 &&
      needsLoopCrossfade(rawClips[0]) &&
      typeof rawClips[0]?.clone === "function"
        ? [rawClips[0]!, rawClips[0]!.clone()]
        : rawClips;
    const durations: number[] = [];
    const actions = sourceClips.map((rawClip) => {
      const clip = applyClipFloorOffset(rawClip, hipsRestY);
      const act = mixer!.clipAction(clip);
      if (sourceClips.length === 1) {
        act.setLoop(LoopRepeat, Infinity);
        act.clampWhenFinished = false;
        durations.push(clip.duration > 0 ? clip.duration : 0);
      } else {
        const rawDur = clip.duration;
        const reps = rawDur > 0 && rawDur < 1.2 ? Math.ceil(MIN_PLAYLIST_CLIP_SEC / rawDur) : 1;
        if (reps > 1) {
          act.setLoop(LoopRepeat, reps);
        } else {
          act.setLoop(LoopOnce, 1);
        }
        act.clampWhenFinished = true;
        durations.push(rawDur * reps);
      }
      return act;
    });
    const entry = { actions, durations };
    actionCache.set(mode, entry);
    return entry;
  };

  if (hasEmbeddedAnimation) {
    // Play real motion-captured animation clip(s) partitioned by movement mode
    // (greeting default, dance playlist with smooth crossfades, battle clip).
    mixer = new AnimationMixer(modelRoot);
    if (hipsBone) {
      hipsRestX = hipsBone.position.x;
      hipsRestY = hipsBone.position.y;
      hipsRestZ = hipsBone.position.z;
      hipsRestCaptured = true;
    }
    const requestedMovement = container.dataset.npcMovement;
    const initialMode =
      isNpcMovementMode(requestedMovement) && availableMovements.includes(requestedMovement)
        ? requestedMovement
        : availableMovements[0]!;
    activeMovement = initialMode;
    container.dataset.npcMovement = activeMovement;
    const entry = buildActionsForMode(activeMovement);
    playlistActions = entry.actions;
    playlistDurations = entry.durations;
    activeClipIndex = 0;
    activeClipElapsed = 0;
    playlistActions[0]!.reset().play();
    mixer.update(0);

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

  let maxDriftX = MAX_ROOT_DRIFT_X / (scale > 0.001 ? scale : 1);
  let maxDriftZ = MAX_ROOT_DRIFT_Z / (scale > 0.001 ? scale : 1);
  const syncDriftLimits = () => {
    const isMultiClipGroup = movementGroups[activeMovement].length > 1;
    const driftScale = isMultiClipGroup || activeMovement !== "greeting" ? 0.3 : 1;
    maxDriftX = (MAX_ROOT_DRIFT_X * driftScale) / (scale > 0.001 ? scale : 1);
    maxDriftZ = (MAX_ROOT_DRIFT_Z * driftScale) / (scale > 0.001 ? scale : 1);
  };
  syncDriftLimits();

  let lastAspect = 0;
  let lastWideMode = false;
  const syncMovementCamera = (force = false) => {
    const isMultiClipGroup = movementGroups[activeMovement].length > 1;
    const wide = activeMovement === "dance" || activeMovement === "battle" || isMultiClipGroup;
    const aspect = camera.aspect || width / height || 1;
    if (!force && aspect === lastAspect && wide === lastWideMode) return;
    lastAspect = aspect;
    lastWideMode = wide;
    if (wide) {
      const narrowBoost = aspect < 0.85 ? Math.min(1.22, 0.85 / aspect) : 1;
      camera.position.z = cameraZ * 1.08 * narrowBoost;
    } else {
      camera.position.z = cameraZ;
    }
    camera.lookAt(0, lookY, 0);
  };
  syncMovementCamera(true);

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
      syncMovementCamera(true);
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

      syncMovementCamera();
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
    setMovement(mode: NpcMovementMode) {
      if (!mixer || !isNpcMovementMode(mode) || mode === activeMovement) return;
      if (movementGroups[mode].length === 0) return;
      const prevAction = playlistActions[activeClipIndex];
      const nextEntry = buildActionsForMode(mode);
      const nextAction = nextEntry.actions[0]!;
      const prevDur = playlistDurations[activeClipIndex] ?? 0;
      const fade =
        prevDur > 0 ? Math.min(CLIP_CROSSFADE_SEC, Math.max(0.08, prevDur * 0.25)) : CLIP_CROSSFADE_SEC;
      nextAction.reset().setEffectiveTimeScale(1).setEffectiveWeight(1).play();
      if (prevAction && prevAction !== nextAction) {
        prevAction.crossFadeTo(nextAction, fade, false);
      }
      activeMovement = mode;
      container.dataset.npcMovement = mode;
      playlistActions = nextEntry.actions;
      playlistDurations = nextEntry.durations;
      activeClipIndex = 0;
      activeClipElapsed = 0;
      syncDriftLimits();
      syncMovementCamera(true);
    },
    getMovement() {
      return activeMovement;
    },
    getAvailableMovements() {
      return [...availableMovements];
    },
    setVisible(nextVisible: boolean) {
      lifecycle.setVisible(nextVisible);
    },
    dispose() {
      lifecycle.dispose();
      if (mixer) {
        mixer.stopAllAction();
        mixer = null;
        actionCache.clear();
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
