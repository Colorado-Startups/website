// Dynamically imported full-body 3D WebGL stage for frameless Colympus NPCs
// (first rollout: Linken on /linken-app/). Kept strictly out of up-front JS
// bundles via dynamic import() in npc-stage.client.ts.
//
// For held-instrument NPCs (`data-npc-prop="ocarina"`), uses direct Three.js
// skeletal animation over the bind pose with the prop parented to
// `mixamorig:Head` and both arms locked onto the instrument via world-space
// 2-bone analytic IK for a seamless infinite performance loop.
import {
  ACESFilmicToneMapping,
  AnimationMixer,
  Box3,
  CanvasTexture,
  ConeGeometry,
  CylinderGeometry,
  DirectionalLight,
  Euler,
  Group,
  HemisphereLight,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  PerspectiveCamera,
  PlaneGeometry,
  Quaternion,
  Scene,
  SkinnedMesh,
  SphereGeometry,
  Sprite,
  SpriteMaterial,
  SRGBColorSpace,
  TextureLoader,
  TorusGeometry,
  Vector3,
  WebGLRenderer,
} from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

export interface NpcStage3DController {
  setPointer(nx: number, ny: number): void;
  celebrate(): void;
  setVisible(visible: boolean): void;
  dispose(): void;
}

const MAX_PIXEL_RATIO = 2;
const TARGET_HEIGHT = 1.9;
const CAMERA_FOV = 32;
const MAX_YAW_OFFSET = 0.28;
const MAX_PITCH_OFFSET = 0.06;
const CELEBRATE_DURATION = 0.55;

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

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

function disposeMaterial(material: { dispose(): void }): void {
  for (const value of Object.values(material)) {
    const tex = value as { isTexture?: boolean; dispose?: () => void } | null | undefined;
    if (tex?.isTexture && typeof tex.dispose === "function") {
      tex.dispose();
    }
  }
  material.dispose();
}

function disposeObject(root: Object3D): void {
  root.traverse((obj) => {
    const mesh = obj as {
      geometry?: { dispose(): void };
      material?: { dispose(): void } | Array<{ dispose(): void }>;
      skeleton?: { dispose(): void };
    };
    mesh.skeleton?.dispose?.();
    mesh.geometry?.dispose();
    if (Array.isArray(mesh.material)) {
      for (const m of mesh.material) disposeMaterial(m);
    } else if (mesh.material) {
      disposeMaterial(mesh.material);
    }
  });
}

function parseFiniteAttr(value: string | undefined, fallback: number): number {
  if (value === undefined || value.trim() === "") return fallback;
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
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

// Reusable scratch math objects for per-frame world-space bone deltas & 2-bone IK.
const _qWorld = new Quaternion();
const _qNewWorld = new Quaternion();
const _qParentWorld = new Quaternion();
const _qDelta = new Quaternion();
const _qIdentity = new Quaternion();
const _qBlended = new Quaternion();
const _qPivotEuler = new Quaternion();
const _eulerTmp = new Euler(0, 0, 0, "YXZ");

function applyWorldDeltaToBone(bone: Object3D, qWorldDelta: Quaternion): void {
  bone.getWorldQuaternion(_qWorld);
  _qNewWorld.copy(qWorldDelta).multiply(_qWorld);
  if (bone.parent) {
    bone.parent.getWorldQuaternion(_qParentWorld);
    bone.quaternion.copy(_qParentWorld.invert().multiply(_qNewWorld));
  } else {
    bone.quaternion.copy(_qNewWorld);
  }
  bone.updateMatrixWorld(true);
}

/** Rotate a bone relative to the character pivot's frame (+X left, +Y up, +Z forward). */
function addPivotRotation(
  bone: Object3D | null | undefined,
  pivotWorldQuat: Quaternion,
  pivotWorldQuatInv: Quaternion,
  rx: number,
  ry: number,
  rz: number,
): void {
  if (!bone) return;
  _eulerTmp.set(rx, ry, rz, "YXZ");
  _qPivotEuler.setFromEuler(_eulerTmp);
  // Convert local pivot delta into world space: qPivot * qLocal * qPivot^-1.
  _qDelta.copy(pivotWorldQuat).multiply(_qPivotEuler).multiply(pivotWorldQuatInv);
  applyWorldDeltaToBone(bone, _qDelta);
}

const _ikA = new Vector3();
const _ikB = new Vector3();
const _ikC = new Vector3();
const _ikT = new Vector3();
const _ikDir = new Vector3();
const _ikPoleVec = new Vector3();
const _ikBendDir = new Vector3();
const _ikBDesired = new Vector3();
const _ikCur = new Vector3();
const _ikTargetDir = new Vector3();
const _ikTipPos = new Vector3();
const _ikEndPos = new Vector3();

/**
 * Coordinate-frame-independent world-space 2-bone analytic IK solver.
 * Aligns upper -> lower -> end so `end` lands on `targetWorld` with elbow
 * bending cleanly toward `poleWorld`, then softly cups `handTip` toward `handAimWorld`.
 */
function solveTwoBoneIK(
  upper: Object3D,
  lower: Object3D,
  end: Object3D,
  targetWorld: Vector3,
  poleWorld: Vector3,
  handTip?: Object3D | null,
  handAimWorld?: Vector3 | null,
): void {
  upper.parent?.updateWorldMatrix(true, false);
  upper.updateWorldMatrix(true, true);

  upper.getWorldPosition(_ikA);
  lower.getWorldPosition(_ikB);
  end.getWorldPosition(_ikC);

  const l1 = _ikA.distanceTo(_ikB);
  const l2 = _ikB.distanceTo(_ikC);
  if (l1 < 1e-4 || l2 < 1e-4) return;

  _ikT.subVectors(targetWorld, _ikA);
  const minDist = Math.abs(l1 - l2) + 0.002;
  const maxDist = l1 + l2 - 0.002;
  const d = clamp(_ikT.length(), minDist, maxDist);
  _ikDir.copy(_ikT).normalize();

  const cosA = clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1);
  const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));

  // Project pole vector perpendicular to shoulder->target axis.
  _ikPoleVec.subVectors(poleWorld, _ikA);
  _ikBendDir.copy(_ikPoleVec).addScaledVector(_ikDir, -_ikPoleVec.dot(_ikDir));
  if (_ikBendDir.lengthSq() < 1e-6) {
    _ikBendDir.set(0, -1, 0).addScaledVector(_ikDir, -_ikDir.dot(new Vector3(0, -1, 0)));
  }
  _ikBendDir.normalize();

  _ikBDesired.copy(_ikA).addScaledVector(_ikDir, l1 * cosA).addScaledVector(_ikBendDir, l1 * sinA);

  // 1. Rotate upper arm so elbow reaches desired world position.
  _ikCur.subVectors(_ikB, _ikA).normalize();
  _ikTargetDir.subVectors(_ikBDesired, _ikA).normalize();
  _qDelta.setFromUnitVectors(_ikCur, _ikTargetDir);
  applyWorldDeltaToBone(upper, _qDelta);

  // 2. Rotate forearm so wrist reaches target world position.
  lower.getWorldPosition(_ikB);
  end.getWorldPosition(_ikC);
  _ikCur.subVectors(_ikC, _ikB).normalize();
  _ikTargetDir.subVectors(targetWorld, _ikB).normalize();
  _qDelta.setFromUnitVectors(_ikCur, _ikTargetDir);
  applyWorldDeltaToBone(lower, _qDelta);

  // 3. Softly orient the hand/fingers around the front of the ocarina.
  if (handTip && handAimWorld) {
    end.getWorldPosition(_ikEndPos);
    handTip.getWorldPosition(_ikTipPos);
    _ikCur.subVectors(_ikTipPos, _ikEndPos);
    _ikTargetDir.subVectors(handAimWorld, _ikEndPos);
    if (_ikCur.lengthSq() > 1e-6 && _ikTargetDir.lengthSq() > 1e-6) {
      _ikCur.normalize();
      _ikTargetDir.normalize();
      _qDelta.setFromUnitVectors(_ikCur, _ikTargetDir);
      const qLen = 0.52;
      _qBlended.copy(_qIdentity).slerp(_qDelta, qLen);
      applyWorldDeltaToBone(end, _qBlended);
    }
  }
}

interface OcarinaRig {
  group: Group;
  leftGrip: Object3D;
  rightGrip: Object3D;
  centerAim: Object3D;
  notes: Array<{
    sprite: Sprite;
    phase: number;
    speed: number;
    driftX: number;
    driftZ: number;
    swayFreq: number;
    swayAmp: number;
    baseScale: number;
  }>;
  dispose: () => void;
}

function createNoteTexture(glyph: string): CanvasTexture | null {
  if (typeof document === "undefined") return null;
  const size = 128;
  const texCanvas = document.createElement("canvas");
  texCanvas.width = size;
  texCanvas.height = size;
  const ctx = texCanvas.getContext("2d");
  if (!ctx) return null;

  ctx.clearRect(0, 0, size, size);
  ctx.font = "800 84px system-ui, -apple-system, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.lineJoin = "round";
  ctx.shadowColor = "rgba(255, 209, 0, 0.72)";
  ctx.shadowBlur = 16;
  ctx.lineWidth = 10;
  ctx.strokeStyle = "#001970";
  ctx.strokeText(glyph, size / 2, size / 2 + 4);
  ctx.fillStyle = "#FFD100";
  ctx.fillText(glyph, size / 2, size / 2 + 4);

  const texture = new CanvasTexture(texCanvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

function createOcarinaRig(): OcarinaRig {
  const group = new Group();
  group.name = "ocarina-prop";

  const cobaltMat = new MeshStandardMaterial({
    color: 0x1648c4,
    roughness: 0.22,
    metalness: 0.16,
  });
  const goldMat = new MeshStandardMaterial({
    color: 0xffd100,
    roughness: 0.24,
    metalness: 0.72,
  });
  const holeMat = new MeshStandardMaterial({
    color: 0x001970,
    roughness: 0.85,
    metalness: 0.05,
  });

  // Main teardrop ceramic chamber.
  const bodyGeo = new SphereGeometry(1, 24, 18);
  const body = new Mesh(bodyGeo, cobaltMat);
  body.scale.set(0.095, 0.058, 0.052);
  group.add(body);

  // Tapered ceramic tail extending to the player's left (+X).
  const tailGeo = new ConeGeometry(0.042, 0.11, 18);
  const tail = new Mesh(tailGeo, cobaltMat);
  tail.rotation.z = -Math.PI / 2 - 0.18;
  tail.position.set(0.112, -0.012, 0);
  group.add(tail);

  // Angled mouthpiece extending back toward the lips (-Z).
  const mouthGeo = new CylinderGeometry(0.017, 0.024, 0.078, 16);
  const mouth = new Mesh(mouthGeo, cobaltMat);
  mouth.rotation.x = Math.PI / 2 - 0.24;
  mouth.position.set(0, 0.02, -0.06);
  group.add(mouth);

  // Aspen gold collar band wrapping the center of the chamber.
  const bandGeo = new TorusGeometry(0.053, 0.0065, 12, 28);
  const band = new Mesh(bandGeo, goldMat);
  band.rotation.y = Math.PI / 2;
  band.position.set(0.012, 0, 0);
  group.add(band);

  // Decorative gold ring around the mouthpiece seam.
  const lipRingGeo = new TorusGeometry(0.019, 0.004, 10, 20);
  const lipRing = new Mesh(lipRingGeo, goldMat);
  lipRing.position.set(0, 0.018, -0.046);
  group.add(lipRing);

  // Four recessed Colorado-navy tone holes across the front face.
  const holeGeo = new CylinderGeometry(0.0085, 0.0085, 0.006, 12);
  const holeOffsets: Array<[number, number, number]> = [
    [-0.045, 0.014, 0.045],
    [-0.018, 0.018, 0.05],
    [0.036, 0.016, 0.047],
    [0.062, 0.008, 0.039],
  ];
  for (const [hx, hy, hz] of holeOffsets) {
    const hole = new Mesh(holeGeo, holeMat);
    hole.rotation.x = Math.PI / 2 - 0.2;
    hole.position.set(hx, hy, hz);
    group.add(hole);
  }

  // Grip targets in ocarina local space (character faces +Z: left is +X, right is -X).
  // Kept wide and slightly behind the front face so both hands cup the sides while
  // leaving the glossy cobalt chamber, gold band, and tone holes clearly visible.
  const leftGrip = new Object3D();
  leftGrip.name = "ocarina-left-grip";
  leftGrip.position.set(0.118, -0.022, -0.012);
  group.add(leftGrip);

  const rightGrip = new Object3D();
  rightGrip.name = "ocarina-right-grip";
  rightGrip.position.set(-0.118, -0.022, -0.012);
  group.add(rightGrip);

  // Subtle inward/front aim marker so wrists cup the ocarina's edges naturally.
  const centerAim = new Object3D();
  centerAim.name = "ocarina-center-aim";
  centerAim.position.set(0, -0.018, 0.016);
  group.add(centerAim);

  // Five staggered floating golden musical note sprites.
  const noteTextures = [createNoteTexture("♪"), createNoteTexture("♫")];
  const noteMaterials: SpriteMaterial[] = [];
  const notes: OcarinaRig["notes"] = [];
  const configs = [
    { phase: 0.0, speed: 0.42, driftX: 0.14, driftZ: 0.04, swayFreq: 2.3, swayAmp: 0.04, baseScale: 0.14 },
    { phase: 0.22, speed: 0.39, driftX: -0.16, driftZ: 0.06, swayFreq: 2.7, swayAmp: 0.05, baseScale: 0.16 },
    { phase: 0.44, speed: 0.44, driftX: 0.2, driftZ: -0.03, swayFreq: 2.1, swayAmp: 0.035, baseScale: 0.125 },
    { phase: 0.66, speed: 0.37, driftX: -0.11, driftZ: 0.08, swayFreq: 2.9, swayAmp: 0.045, baseScale: 0.145 },
    { phase: 0.85, speed: 0.41, driftX: 0.09, driftZ: 0.09, swayFreq: 2.5, swayAmp: 0.04, baseScale: 0.13 },
  ];

  for (let i = 0; i < configs.length; i += 1) {
    const tex = noteTextures[i % noteTextures.length];
    if (!tex) continue;
    const mat = new SpriteMaterial({
      map: tex,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    noteMaterials.push(mat);
    const sprite = new Sprite(mat);
    sprite.scale.setScalar(configs[i]!.baseScale);
    notes.push({ sprite, ...configs[i]! });
  }

  return {
    group,
    leftGrip,
    rightGrip,
    centerAim,
    notes,
    dispose() {
      bodyGeo.dispose();
      tailGeo.dispose();
      mouthGeo.dispose();
      bandGeo.dispose();
      lipRingGeo.dispose();
      holeGeo.dispose();
      cobaltMat.dispose();
      goldMat.dispose();
      holeMat.dispose();
      for (const m of noteMaterials) m.dispose();
      for (const t of noteTextures) t?.dispose();
    },
  };
}

interface BardBones {
  hips: Object3D | null;
  spine: Object3D | null;
  spine1: Object3D | null;
  spine2: Object3D | null;
  neck: Object3D | null;
  head: Object3D | null;
  leftShoulder: Object3D | null;
  leftArm: Object3D | null;
  leftForeArm: Object3D | null;
  leftHand: Object3D | null;
  leftHandTip: Object3D | null;
  rightShoulder: Object3D | null;
  rightArm: Object3D | null;
  rightForeArm: Object3D | null;
  rightHand: Object3D | null;
  rightHandTip: Object3D | null;
  leftUpLeg: Object3D | null;
  leftLeg: Object3D | null;
  leftFoot: Object3D | null;
  leftToeBase: Object3D | null;
  rightUpLeg: Object3D | null;
  rightLeg: Object3D | null;
  rightFoot: Object3D | null;
  rightToeBase: Object3D | null;
}

export async function mountNpcStage3D(
  container: HTMLElement,
  canvas: HTMLCanvasElement,
  modelUrl: string,
): Promise<NpcStage3DController> {
  const width = Math.max(1, Math.round(canvas.clientWidth || container.clientWidth || 360));
  const height = Math.max(1, Math.round(canvas.clientHeight || container.clientHeight || 420));

  const renderer = new WebGLRenderer({
    canvas,
    alpha: true,
    antialias: true,
    powerPreference: "high-performance",
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO));
  renderer.setSize(width, height, false);
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;

  const scene = new Scene();
  const baseYaw = parseFiniteAttr(container.dataset.npcYaw, 0);
  const cameraY = parseFiniteAttr(container.dataset.npcCameraY, 1.02);
  const cameraZ = parseFiniteAttr(container.dataset.npcCameraZ, 3.85);
  const lookY = parseFiniteAttr(container.dataset.npcLookY, 0.96);

  const camera = new PerspectiveCamera(CAMERA_FOV, width / height, 0.1, 25);
  camera.position.set(0, cameraY, cameraZ);
  camera.lookAt(0, lookY, 0);

  // Sunlit Colorado lighting rig matching the light-mode website ground.
  const hemi = new HemisphereLight(0xf0f7ff, 0xf8eed4, 1.45);
  scene.add(hemi);

  const keyLight = new DirectionalLight(0xfff9ea, 1.9);
  keyLight.position.set(2.2, 3.6, 3.4);
  scene.add(keyLight);

  const rimLight = new DirectionalLight(0xffd100, 0.9);
  rimLight.position.set(-2.6, 2.4, -2.0);
  scene.add(rimLight);

  const fillLight = new DirectionalLight(0xd9e8fc, 0.65);
  fillLight.position.set(-2.0, 1.4, 2.2);
  scene.add(fillLight);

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

  let disposed = false;
  let contextLost = false;
  let visible = true;
  let docVisible = typeof document === "undefined" ? true : !document.hidden;
  let rafId = 0;
  let lastMs = performance.now();
  let elapsed = 0;
  let targetYaw = baseYaw;
  let targetPitch = 0;
  let celebrateTimer = 0;
  let mixer: AnimationMixer | null = null;
  let modelRoot: Group | null = null;
  let hipsBone: Object3D | null = null;
  let hipsRestX = 0;
  let hipsRestZ = 0;
  let hipsRestCaptured = false;
  let ocarinaRig: OcarinaRig | null = null;
  const wantOcarina = container.dataset.npcProp === "ocarina";

  const loader = new GLTFLoader();
  // Use HTMLImageElement-backed TextureLoader instead of ImageBitmapLoader so
  // embedded GLB textures decode via img-src blob: without fetch(blob:) against
  // connect-src 'self'.
  loader.register((parser) => {
    const textureLoader = new TextureLoader(parser.options.manager);
    return {
      name: "cs-csp-texture",
      loadTexture(textureIndex: number) {
        const textureDef = parser.json.textures?.[textureIndex];
        if (!textureDef || textureDef.source === undefined) return null;
        return parser.loadTextureImage(textureIndex, textureDef.source, textureLoader);
      },
    };
  });

  let gltf;
  try {
    gltf = await loader.loadAsync(modelUrl);
  } catch (err) {
    shadowGeo.dispose();
    disposeMaterial(shadowMat);
    renderer.dispose();
    throw err;
  }

  if (disposed) {
    disposeObject(gltf.scene);
    shadowGeo.dispose();
    disposeMaterial(shadowMat);
    renderer.dispose();
    return {
      setPointer: () => undefined,
      celebrate: () => undefined,
      setVisible: () => undefined,
      dispose: () => undefined,
    };
  }

  modelRoot = gltf.scene;
  const skinnedMesh = findFirstSkinnedMesh(modelRoot);
  if (wantOcarina && skinnedMesh?.skeleton) {
    // Reset cleanly to the symmetrical T-pose bind skeleton before procedural IK.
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

  const bones: BardBones = {
    hips: findHipsBone(modelRoot),
    spine: findBone(modelRoot, /mixamorig:?spine$/i),
    spine1: findBone(modelRoot, /mixamorig:?spine1$/i),
    spine2: findBone(modelRoot, /mixamorig:?spine2$/i),
    neck: findBone(modelRoot, /mixamorig:?neck$/i),
    head: findBone(modelRoot, /mixamorig:?head$/i),
    leftShoulder: findBone(modelRoot, /mixamorig:?leftshoulder$/i),
    leftArm: findBone(modelRoot, /mixamorig:?leftarm$/i),
    leftForeArm: findBone(modelRoot, /mixamorig:?leftforearm$/i),
    leftHand: findBone(modelRoot, /mixamorig:?lefthand$/i),
    leftHandTip: findBone(modelRoot, /mixamorig:?lefthandmiddle4$/i),
    rightShoulder: findBone(modelRoot, /mixamorig:?rightshoulder$/i),
    rightArm: findBone(modelRoot, /mixamorig:?rightarm$/i),
    rightForeArm: findBone(modelRoot, /mixamorig:?rightforearm$/i),
    rightHand: findBone(modelRoot, /mixamorig:?righthand$/i),
    rightHandTip: findBone(modelRoot, /mixamorig:?righthandmiddle4$/i),
    leftUpLeg: findBone(modelRoot, /mixamorig:?leftupleg$/i),
    leftLeg: findBone(modelRoot, /mixamorig:?leftleg$/i),
    leftFoot: findBone(modelRoot, /mixamorig:?leftfoot$/i),
    leftToeBase: findBone(modelRoot, /mixamorig:?lefttoebase$/i),
    rightUpLeg: findBone(modelRoot, /mixamorig:?rightupleg$/i),
    rightLeg: findBone(modelRoot, /mixamorig:?rightleg$/i),
    rightFoot: findBone(modelRoot, /mixamorig:?rightfoot$/i),
    rightToeBase: findBone(modelRoot, /mixamorig:?righttoebase$/i),
  };

  hipsBone = bones.hips;

  // Capture clean bind-pose local quaternions & hip position for procedural IK ocarina loop.
  const bindQuats = new Map<Object3D, Quaternion>();
  for (const b of Object.values(bones)) {
    if (b) bindQuats.set(b, b.quaternion.clone());
  }
  const bindHipsPos = bones.hips ? bones.hips.position.clone() : new Vector3();

  const useProceduralOcarina = wantOcarina && Boolean(bones.head && bones.leftArm && bones.rightArm);

  if (useProceduralOcarina && bones.head) {
    ocarinaRig = createOcarinaRig();
    // Parent ocarina directly to head bone so mouthpiece stays locked to lips through every nod/sway.
    ocarinaRig.group.scale.setScalar(1.18 / scale);
    ocarinaRig.group.position.set(0, -0.016, 0.1);
    ocarinaRig.group.rotation.set(0.16, 0, 0);
    bones.head.add(ocarinaRig.group);
    for (const n of ocarinaRig.notes) scene.add(n.sprite);
  } else if (gltf.animations.length > 0) {
    mixer = new AnimationMixer(modelRoot);
    const clip = gltf.animations[0]!;
    const action = mixer.clipAction(clip);
    action.play();
    mixer.update(0);
    if (hipsBone) {
      hipsRestX = hipsBone.position.x;
      hipsRestZ = hipsBone.position.z;
      hipsRestCaptured = true;
    }
    modelRoot.updateMatrixWorld(true);
    const posedBounds = new Box3().setFromObject(modelRoot);
    const posedCenter = new Vector3();
    posedBounds.getCenter(posedCenter);
    modelRoot.position.x -= posedCenter.x;
    modelRoot.position.z -= posedCenter.z;
    modelRoot.position.y -= posedBounds.min.y;
  }

  // Scratch vectors for procedural ocarina animation.
  const tmpPivotQuat = new Quaternion();
  const tmpPivotQuatInv = new Quaternion();
  const tmpPivotRight = new Vector3();
  const tmpPivotUp = new Vector3();
  const tmpPivotForward = new Vector3();
  const tmpSpine2World = new Vector3();
  const tmpLeftTarget = new Vector3();
  const tmpRightTarget = new Vector3();
  const tmpCenterAim = new Vector3();
  const tmpLeftPole = new Vector3();
  const tmpRightPole = new Vector3();
  const tmpOcarinaWorld = new Vector3();

  const updateProceduralOcarina = (t: number, celebrateEnergy: number) => {
    if (!ocarinaRig || !modelRoot) return;

    // Reset all animated bones to clean bind pose before applying periodic phrasing.
    for (const [bone, q] of bindQuats.entries()) {
      bone.quaternion.copy(q);
    }
    if (bones.hips) {
      bones.hips.position.copy(bindHipsPos);
    }

    pivot.updateMatrixWorld(true);
    pivot.getWorldQuaternion(tmpPivotQuat);
    tmpPivotQuatInv.copy(tmpPivotQuat).invert();
    tmpPivotRight.set(1, 0, 0).applyQuaternion(tmpPivotQuat).normalize();
    tmpPivotUp.set(0, 1, 0).applyQuaternion(tmpPivotQuat).normalize();
    tmpPivotForward.set(0, 0, 1).applyQuaternion(tmpPivotQuat).normalize();

    const w = 1.9; // lively melodic tempo
    const sway = Math.sin(t * w);
    const swayLag1 = Math.sin(t * w - 0.32);
    const swayLag2 = Math.sin(t * w - 0.64);
    const phrase = Math.sin(t * w * 0.5);
    const beat = Math.sin(t * w * 2.0);
    const beatDip = Math.pow(Math.sin(t * w), 2);
    const toeTap = Math.max(0, Math.sin(t * w * 2.0));

    // Hips: clear musical weight shift and gentle knee-dip rhythm.
    if (bones.hips) {
      bones.hips.position.x = bindHipsPos.x + (sway * 0.024) / scale;
      bones.hips.position.y = bindHipsPos.y - (beatDip * 0.018) / scale;
    }
    addPivotRotation(bones.hips, tmpPivotQuat, tmpPivotQuatInv, 0, phrase * 0.075, sway * 0.042);

    // Legs: relaxed grounded hero stance matching the hip dip + subtle right-boot tap.
    addPivotRotation(bones.leftUpLeg, tmpPivotQuat, tmpPivotQuatInv, -0.06 - beatDip * 0.045, 0.03, 0.055);
    addPivotRotation(bones.leftLeg, tmpPivotQuat, tmpPivotQuatInv, 0.08 + beatDip * 0.075, 0, 0);
    addPivotRotation(bones.leftFoot, tmpPivotQuat, tmpPivotQuatInv, -0.02 - beatDip * 0.03, 0, -0.055);

    addPivotRotation(bones.rightUpLeg, tmpPivotQuat, tmpPivotQuatInv, -0.06 - beatDip * 0.045, -0.03, -0.055);
    addPivotRotation(bones.rightLeg, tmpPivotQuat, tmpPivotQuatInv, 0.08 + beatDip * 0.075, 0, 0);
    addPivotRotation(bones.rightFoot, tmpPivotQuat, tmpPivotQuatInv, -0.02 - beatDip * 0.03 - toeTap * 0.08, 0, 0.055);
    addPivotRotation(bones.rightToeBase, tmpPivotQuat, tmpPivotQuatInv, toeTap * 0.18, 0, 0);

    // Spine chain: organic layered melodic sway + gentle breathing chest lift.
    const breath = Math.sin(t * w * 0.5 + 0.8) * 0.024;
    addPivotRotation(bones.spine, tmpPivotQuat, tmpPivotQuatInv, breath, phrase * 0.05, -swayLag1 * 0.04);
    addPivotRotation(bones.spine1, tmpPivotQuat, tmpPivotQuatInv, breath * 0.8, phrase * 0.05, -swayLag2 * 0.045);
    addPivotRotation(bones.spine2, tmpPivotQuat, tmpPivotQuatInv, 0.03 + breath, phrase * 0.055, -swayLag2 * 0.035);

    // Relaxed slight shoulder lift so arms frame the ocarina cleanly.
    addPivotRotation(bones.leftShoulder, tmpPivotQuat, tmpPivotQuatInv, 0, 0.08, 0.09);
    addPivotRotation(bones.rightShoulder, tmpPivotQuat, tmpPivotQuatInv, 0, -0.08, -0.09);

    // Neck & Head: slight chin tuck toward ocarina mouthpiece + lyrical tilt and nods.
    addPivotRotation(bones.neck, tmpPivotQuat, tmpPivotQuatInv, 0.04 + beat * 0.02, phrase * 0.055, swayLag1 * 0.065);
    addPivotRotation(
      bones.head,
      tmpPivotQuat,
      tmpPivotQuatInv,
      0.065 + beat * 0.045 - celebrateEnergy * 0.08,
      phrase * 0.095,
      swayLag2 * 0.125,
    );

    // Update world matrices so head-locked ocarina grip anchors reflect the live head pose.
    modelRoot.updateMatrixWorld(true);

    // Read ocarina grip anchors in world space + subtle fingering micro-motion.
    ocarinaRig.leftGrip.getWorldPosition(tmpLeftTarget);
    ocarinaRig.rightGrip.getWorldPosition(tmpRightTarget);
    ocarinaRig.centerAim.getWorldPosition(tmpCenterAim);

    const fingerL = Math.sin(t * w * 3.0) * 0.004;
    const fingerR = Math.sin(t * w * 4.0 + 1.1) * 0.004;
    tmpLeftTarget.addScaledVector(tmpPivotUp, fingerL);
    tmpRightTarget.addScaledVector(tmpPivotUp, fingerR);

    // Iconic 75-90 degree lifted outward elbows (remake silhouette).
    if (bones.spine2) {
      bones.spine2.getWorldPosition(tmpSpine2World);
    } else {
      tmpSpine2World.copy(tmpCenterAim).addScaledVector(tmpPivotUp, -0.35);
    }
    tmpLeftPole
      .copy(tmpSpine2World)
      .addScaledVector(tmpPivotRight, 0.44)
      .addScaledVector(tmpPivotUp, -0.1)
      .addScaledVector(tmpPivotForward, 0.28);
    tmpRightPole
      .copy(tmpSpine2World)
      .addScaledVector(tmpPivotRight, -0.44)
      .addScaledVector(tmpPivotUp, -0.1)
      .addScaledVector(tmpPivotForward, 0.28);

    if (bones.leftArm && bones.leftForeArm && bones.leftHand) {
      solveTwoBoneIK(
        bones.leftArm,
        bones.leftForeArm,
        bones.leftHand,
        tmpLeftTarget,
        tmpLeftPole,
        bones.leftHandTip,
        tmpCenterAim,
      );
    }
    if (bones.rightArm && bones.rightForeArm && bones.rightHand) {
      solveTwoBoneIK(
        bones.rightArm,
        bones.rightForeArm,
        bones.rightHand,
        tmpRightTarget,
        tmpRightPole,
        bones.rightHandTip,
        tmpCenterAim,
      );
    }

    // Floating golden musical notes drifting upward from the ocarina.
    ocarinaRig.group.getWorldPosition(tmpOcarinaWorld);
    const burst = 1 + celebrateEnergy * 0.55;
    for (const n of ocarinaRig.notes) {
      const cycle = (t * n.speed + n.phase) % 1;
      const fadeIn = Math.min(1, cycle / 0.16);
      const fadeOut = 1 - Math.max(0, (cycle - 0.64) / 0.36);
      const swayX = Math.sin(t * n.swayFreq + n.phase * 6.283) * n.swayAmp;
      n.sprite.position.set(
        tmpOcarinaWorld.x + n.driftX * cycle * burst + swayX,
        tmpOcarinaWorld.y + 0.08 + cycle * 0.6 * burst,
        tmpOcarinaWorld.z + 0.11 + n.driftZ * cycle,
      );
      const scalePulse = (0.65 + cycle * 0.55) * (1 + celebrateEnergy * 0.25);
      n.sprite.scale.setScalar(n.baseScale * scalePulse);
      (n.sprite.material as SpriteMaterial).opacity = fadeIn * fadeOut * 0.94;
    }
  };

  const resize = () => {
    const w = Math.max(1, Math.round(canvas.clientWidth || container.clientWidth || width));
    const h = Math.max(1, Math.round(canvas.clientHeight || container.clientHeight || height));
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h, false);
  };

  const renderFrame = (nowMs: number) => {
    if (disposed || contextLost || !visible || !docVisible) {
      rafId = 0;
      return;
    }
    const dt = Math.min(0.05, Math.max(0, (nowMs - lastMs) / 1000));
    lastMs = nowMs;
    elapsed += dt;

    let hopY = 0;
    let celebrateEnergy = 0;
    let celebrateScale = 1;
    if (celebrateTimer > 0) {
      celebrateTimer = Math.max(0, celebrateTimer - dt);
      const p = 1 - celebrateTimer / CELEBRATE_DURATION;
      celebrateEnergy = Math.sin(p * Math.PI);
      hopY += celebrateEnergy * 0.14;
      celebrateScale = 1 + celebrateEnergy * 0.04;
    }

    const lerp = Math.min(1, dt * 7.5);
    pivot.rotation.y += (targetYaw - pivot.rotation.y) * lerp;
    pivot.rotation.x += (targetPitch - pivot.rotation.x) * lerp;
    pivot.position.y = hopY;
    pivot.scale.setScalar(celebrateScale);

    if (useProceduralOcarina) {
      updateProceduralOcarina(elapsed, celebrateEnergy);
    } else if (mixer) {
      mixer.update(dt);
      if (hipsBone && hipsRestCaptured) {
        hipsBone.position.x = hipsRestX;
        hipsBone.position.z = hipsRestZ;
      }
    } else {
      pivot.position.y += Math.sin(elapsed * 2.4) * 0.018;
      pivot.rotation.z = Math.sin(elapsed * 1.4) * 0.018;
    }

    const shadowScale = Math.max(0.76, 1 - hopY * 0.9) + Math.sin(elapsed * 3.1) * 0.025;
    shadowMesh.scale.setScalar(shadowScale);
    shadowMat.opacity = (shadowTexture ? 0.82 : 0) * Math.max(0.55, 1 - hopY * 1.8);

    renderer.render(scene, camera);
    rafId = window.requestAnimationFrame(renderFrame);
  };

  const startLoop = () => {
    if (disposed || contextLost || !visible || !docVisible || rafId) return;
    lastMs = performance.now();
    rafId = window.requestAnimationFrame(renderFrame);
  };

  const stopLoop = () => {
    if (!rafId) return;
    window.cancelAnimationFrame(rafId);
    rafId = 0;
  };

  const onVisibilityChange = () => {
    docVisible = !document.hidden;
    if (docVisible) startLoop();
    else stopLoop();
  };

  const onContextLost = (event: Event) => {
    event.preventDefault();
    contextLost = true;
    stopLoop();
    delete container.dataset.npc3dReady;
    container.dataset.npc3dError = "true";
  };

  if (typeof document !== "undefined") {
    document.addEventListener("visibilitychange", onVisibilityChange);
  }
  canvas.addEventListener("webglcontextlost", onContextLost);

  let resizeObserver: ResizeObserver | null = null;
  if (typeof ResizeObserver === "function") {
    resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(canvas);
  }

  if (useProceduralOcarina) {
    updateProceduralOcarina(0, 0);
  }
  renderer.render(scene, camera);
  delete container.dataset.npc3dError;
  container.dataset.npc3dReady = "true";
  startLoop();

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
      visible = nextVisible;
      if (visible) startLoop();
      else stopLoop();
    },
    dispose() {
      disposed = true;
      stopLoop();
      resizeObserver?.disconnect();
      if (typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", onVisibilityChange);
      }
      canvas.removeEventListener("webglcontextlost", onContextLost);
      if (mixer) {
        mixer.stopAllAction();
        mixer = null;
      }
      if (ocarinaRig) {
        ocarinaRig.group.parent?.remove(ocarinaRig.group);
        for (const n of ocarinaRig.notes) scene.remove(n.sprite);
        ocarinaRig.dispose();
        ocarinaRig = null;
      }
      if (modelRoot) {
        disposeObject(modelRoot);
        modelRoot = null;
      }
      shadowGeo.dispose();
      disposeMaterial(shadowMat);
      renderer.dispose();
    },
  };
}
