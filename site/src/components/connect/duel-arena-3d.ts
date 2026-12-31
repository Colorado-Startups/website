// Dynamically imported Three.js glowing blade duel arena for /connect/.
// Never statically imported from .client.ts or .astro files so up-front JS
// stays tiny and strict CSP (script-src 'self') is preserved.
//
// Calibrated directly against Blender 5.3.1 paired choreography
// (duel_calibration.json): Ray Sunwalker (left, -0.96m) vs. Emperor Pimpletine
// (right, +0.96m), seamless 6.0s loop, canonical saber-lock at 3.10s.
import {
  AdditiveBlending,
  AnimationMixer,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  CylinderGeometry,
  DoubleSide,
  Group,
  LoopRepeat,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  NormalBlending,
  Object3D,
  PerspectiveCamera,
  PlaneGeometry,
  PointLight,
  Points,
  PointsMaterial,
  Scene,
  Sprite,
  SpriteMaterial,
  SRGBColorSpace,
  Vector3,
} from "three";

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

export type DuelSide = "light" | "dark";

export interface DuelArena3DOptions {
  lightModelUrl: string;
  darkModelUrl: string;
  initialSide?: DuelSide;
  initialReducedMotion?: boolean;
}

export interface DuelArena3DController {
  setActiveSide(side: DuelSide): void;
  setPaused(paused: boolean): void;
  setReducedMotion(reduced: boolean): void;
  setVisible(visible: boolean): void;
  dispose(): void;
}

export interface SegmentClosestResult {
  pointA: Vector3;
  pointB: Vector3;
  midpoint: Vector3;
  distance: number;
}

const FALLBACK_WIDTH = 960;
const FALLBACK_HEIGHT = 290;
const CAMERA_FOV = 32;
const DUEL_DURATION = 6.0;
const STATIC_CLASH_TIME = 3.1;
const DUEL_HALF_SPAN = 0.96;
const HILT_TO_EMITTER = 0.14;
const BLADE_LENGTH = 1.02;
const CLASH_THRESHOLD = 0.14;
const TRAIL_SAMPLES = 10;
const SPARK_COUNT = 72;

// Exact bone-local attachment calibration from Blender 5.3.1 (RightHand bone HEAD).
const RAY_CALIB = {
  hiltLocalPos: [0, 0.06, -0.012] as const,
  bladeLocalDir: [-0.07402, 0.062, 0.99533] as const,
};
const PIMP_CALIB = {
  hiltLocalPos: [0, 0.06, -0.012] as const,
  bladeLocalDir: [0.66276, 0.22337, 0.71474] as const,
};

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

/**
 * Exact 3D closest points between line segments a0-a1 and b0-b1.
 * Exported for deterministic unit testing of blade-to-blade clash detection.
 */
export function segmentClosestPoints(
  a0: Vector3,
  a1: Vector3,
  b0: Vector3,
  b1: Vector3,
): SegmentClosestResult {
  const d1 = new Vector3().subVectors(a1, a0);
  const d2 = new Vector3().subVectors(b1, b0);
  const r = new Vector3().subVectors(a0, b0);
  const a = d1.dot(d1);
  const e = d2.dot(d2);
  const f = d2.dot(r);
  const EPS = 1e-8;

  let s = 0;
  let t = 0;
  if (a <= EPS && e <= EPS) {
    s = 0;
    t = 0;
  } else if (a <= EPS) {
    s = 0;
    t = clamp(f / e, 0, 1);
  } else {
    const c = d1.dot(r);
    if (e <= EPS) {
      t = 0;
      s = clamp(-c / a, 0, 1);
    } else {
      const b = d1.dot(d2);
      const denom = a * e - b * b;
      s = Math.abs(denom) > EPS ? clamp((b * f - c * e) / denom, 0, 1) : 0;
      t = (b * s + f) / e;
      if (t < 0) {
        t = 0;
        s = clamp(-c / a, 0, 1);
      } else if (t > 1) {
        t = 1;
        s = clamp((b - c) / a, 0, 1);
      }
    }
  }

  const pointA = a0.clone().addScaledVector(d1, s);
  const pointB = b0.clone().addScaledVector(d2, t);
  const midpoint = pointA.clone().add(pointB).multiplyScalar(0.5);
  return { pointA, pointB, midpoint, distance: pointA.distanceTo(pointB) };
}

function findRightHandBone(root: Object3D): Object3D | null {
  let found: Object3D | null = null;
  root.traverse((obj) => {
    if (!found && /mixamorig:?righthand$/i.test(obj.name || "")) {
      found = obj;
    }
  });
  return found;
}

function createContactShadowTexture(): CanvasTexture | null {
  if (typeof document === "undefined") return null;
  const size = 128;
  const texCanvas = document.createElement("canvas");
  texCanvas.width = size;
  texCanvas.height = size;
  const ctx = texCanvas.getContext("2d");
  if (!ctx) return null;
  const half = size * 0.5;
  const grad = ctx.createRadialGradient(half, half, 4, half, half, half);
  grad.addColorStop(0, "rgba(0, 10, 32, 0.52)");
  grad.addColorStop(0.55, "rgba(0, 10, 32, 0.22)");
  grad.addColorStop(1, "rgba(0, 10, 32, 0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const texture = new CanvasTexture(texCanvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

function createSparkTexture(): CanvasTexture | null {
  if (typeof document === "undefined") return null;
  const size = 64;
  const c = document.createElement("canvas");
  c.width = size;
  c.height = size;
  const ctx = c.getContext("2d");
  if (!ctx) return null;
  const half = size * 0.5;
  const grad = ctx.createRadialGradient(half, half, 1, half, half, half);
  grad.addColorStop(0, "rgba(255, 255, 255, 1)");
  grad.addColorStop(0.28, "rgba(255, 232, 128, 0.92)");
  grad.addColorStop(0.65, "rgba(255, 165, 48, 0.35)");
  grad.addColorStop(1, "rgba(255, 90, 20, 0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const texture = new CanvasTexture(c);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

function createStarburstTexture(): CanvasTexture | null {
  if (typeof document === "undefined") return null;
  const size = 256;
  const c = document.createElement("canvas");
  c.width = size;
  c.height = size;
  const ctx = c.getContext("2d");
  if (!ctx) return null;
  const half = size * 0.5;
  const rad = ctx.createRadialGradient(half, half, 2, half, half, half);
  rad.addColorStop(0, "rgba(255, 255, 255, 1)");
  rad.addColorStop(0.16, "rgba(255, 244, 175, 0.95)");
  rad.addColorStop(0.42, "rgba(255, 184, 0, 0.48)");
  rad.addColorStop(0.75, "rgba(255, 48, 56, 0.16)");
  rad.addColorStop(1, "rgba(255, 0, 0, 0)");
  ctx.fillStyle = rad;
  ctx.fillRect(0, 0, size, size);

  // Subtle crisp 4-point flare rays
  ctx.save();
  ctx.translate(half, half);
  ctx.globalCompositeOperation = "lighter";
  for (let i = 0; i < 6; i += 1) {
    ctx.rotate((Math.PI / 6) * (i % 2 === 0 ? 1 : 0.7));
    const lg = ctx.createLinearGradient(-half, 0, half, 0);
    lg.addColorStop(0, "rgba(255,255,255,0)");
    lg.addColorStop(0.48, "rgba(255,255,255,0.68)");
    lg.addColorStop(0.52, "rgba(255,255,255,0.68)");
    lg.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = lg;
    ctx.fillRect(-half, -3, size, 6);
  }
  ctx.restore();

  const texture = new CanvasTexture(c);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

interface SaberRig {
  group: Group;
  baseMarker: Object3D;
  tipMarker: Object3D;
  bladeLight: PointLight;
  innerGlowMat: MeshBasicMaterial;
  outerGlowMat: MeshBasicMaterial;
  trailMesh: Mesh;
  trailPositions: Float32Array;
  trailColors: Float32Array;
  trailHistory: Array<{ base: Vector3; tip: Vector3 }>;
  trailColor: Color;
  baseIntensity: number;
}

function createSaberRig(
  side: DuelSide,
  scene: Scene,
  calib: { hiltLocalPos: readonly [number, number, number]; bladeLocalDir: readonly [number, number, number] },
): SaberRig {
  const isLight = side === "light";
  const group = new Group();
  group.name = isLight ? "RaySunwalkerSaber" : "EmperorPimpletineSaber";
  group.position.set(calib.hiltLocalPos[0], calib.hiltLocalPos[1], calib.hiltLocalPos[2]);
  const dir = new Vector3(
    calib.bladeLocalDir[0],
    calib.bladeLocalDir[1],
    calib.bladeLocalDir[2],
  ).normalize();
  group.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), dir);

  // Sculpted metallic cylindrical hilt (pommel, grip, collar, emitter shroud, switch)
  const metalColor = isLight ? 0x0b2d7a : 0x1e2028;
  const accentColor = isLight ? 0xffd100 : 0xc3002f;
  const bodyMat = new MeshStandardMaterial({ color: metalColor, metalness: 0.88, roughness: 0.28 });
  const ringMat = new MeshStandardMaterial({ color: accentColor, metalness: 0.82, roughness: 0.22 });
  const steelMat = new MeshStandardMaterial({ color: 0xcbd5e1, metalness: 0.92, roughness: 0.2 });

  const pommel = new Mesh(new CylinderGeometry(0.018, 0.015, 0.032, 16), steelMat);
  pommel.position.y = -0.085;
  group.add(pommel);

  const grip = new Mesh(new CylinderGeometry(0.015, 0.015, 0.16, 16), bodyMat);
  grip.position.y = 0.01;
  group.add(grip);

  const gripBand = new Mesh(new CylinderGeometry(0.0165, 0.0165, 0.022, 16), ringMat);
  gripBand.position.y = 0.04;
  group.add(gripBand);

  const emitterCollar = new Mesh(new CylinderGeometry(0.021, 0.017, 0.028, 16), ringMat);
  emitterCollar.position.y = HILT_TO_EMITTER - 0.024;
  group.add(emitterCollar);

  const emitterShroud = new Mesh(new CylinderGeometry(0.022, 0.019, 0.022, 16), steelMat);
  emitterShroud.position.y = HILT_TO_EMITTER - 0.004;
  group.add(emitterShroud);

  // Multi-layer procedural plasma blade
  const bladeCenterY = HILT_TO_EMITTER + BLADE_LENGTH * 0.5;
  const coreHex = 0xffffff;
  const primaryHex = isLight ? 0xffd100 : 0xff1a2b;
  const outerHex = isLight ? 0xffb800 : 0xc3002f;

  // 1. Incandescent pure white-hot core
  const coreMat = new MeshBasicMaterial({ color: coreHex, toneMapped: false });
  const coreMesh = new Mesh(new CylinderGeometry(0.0115, 0.0135, BLADE_LENGTH, 14), coreMat);
  coreMesh.position.y = bladeCenterY;
  group.add(coreMesh);

  // 2. Vibrant chromatic inner sheath (normal blending keeps rich gold/red color on bright areas)
  const innerTintMat = new MeshBasicMaterial({
    color: primaryHex,
    transparent: true,
    opacity: 0.78,
    blending: NormalBlending,
    depthWrite: false,
    toneMapped: false,
  });
  const innerTintMesh = new Mesh(new CylinderGeometry(0.0165, 0.019, BLADE_LENGTH + 0.01, 14), innerTintMat);
  innerTintMesh.position.y = bladeCenterY;
  group.add(innerTintMesh);

  // 3. Inner additive plasma glow
  const innerGlowMat = new MeshBasicMaterial({
    color: primaryHex,
    transparent: true,
    opacity: 0.56,
    blending: AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  const innerGlowMesh = new Mesh(new CylinderGeometry(0.025, 0.028, BLADE_LENGTH + 0.025, 14), innerGlowMat);
  innerGlowMesh.position.y = bladeCenterY;
  group.add(innerGlowMesh);

  // 4. Outer wide additive plasma halo
  const outerGlowMat = new MeshBasicMaterial({
    color: outerHex,
    transparent: true,
    opacity: 0.28,
    blending: AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  const outerGlowMesh = new Mesh(new CylinderGeometry(0.042, 0.046, BLADE_LENGTH + 0.05, 14), outerGlowMat);
  outerGlowMesh.position.y = bladeCenterY;
  group.add(outerGlowMesh);

  // Matching colored PointLight illuminating fighters dynamically
  const baseIntensity = isLight ? 2.4 : 2.8;
  const bladeLight = new PointLight(primaryHex, baseIntensity, 3.6, 1.5);
  bladeLight.position.y = bladeCenterY;
  group.add(bladeLight);

  // Exact world-space sampling markers
  const baseMarker = new Object3D();
  baseMarker.position.y = HILT_TO_EMITTER;
  group.add(baseMarker);

  const tipMarker = new Object3D();
  tipMarker.position.y = HILT_TO_EMITTER + BLADE_LENGTH;
  group.add(tipMarker);

  // Sweeping swing-trail ribbon in world space (triangle strip = (TRAIL_SAMPLES - 1) * 2 tris)
  const vertexCount = TRAIL_SAMPLES * 2;
  const trailPositions = new Float32Array(vertexCount * 3);
  const trailColors = new Float32Array(vertexCount * 3);
  const indices: number[] = [];
  for (let i = 0; i < TRAIL_SAMPLES - 1; i += 1) {
    const a = i * 2;
    const b = a + 1;
    const c = a + 2;
    const d = a + 3;
    indices.push(a, b, c, b, d, c);
  }
  const trailGeo = new BufferGeometry();
  const trailUvs = new Float32Array(vertexCount * 2);
  for (let i = 0; i < TRAIL_SAMPLES; i += 1) {
    const u = i / Math.max(1, TRAIL_SAMPLES - 1);
    trailUvs[i * 4] = u;
    trailUvs[i * 4 + 1] = 0;
    trailUvs[i * 4 + 2] = u;
    trailUvs[i * 4 + 3] = 1;
  }
  trailGeo.setAttribute("position", new BufferAttribute(trailPositions, 3));
  trailGeo.setAttribute("color", new BufferAttribute(trailColors, 3));
  trailGeo.setAttribute("uv", new BufferAttribute(trailUvs, 2));
  trailGeo.setIndex(indices);
  const trailTex = createTrailGradientTexture(isLight ? "255, 209, 0" : "255, 32, 48");
  const trailMat = new MeshBasicMaterial({
    map: trailTex ?? undefined,
    color: 0xffffff,
    vertexColors: true,
    transparent: true,
    opacity: 0.42,
    blending: NormalBlending,
    depthWrite: false,
    side: DoubleSide,
    toneMapped: false,
  });
  const trailMesh = new Mesh(trailGeo, trailMat);
  trailMesh.frustumCulled = false;
  scene.add(trailMesh);

  return {
    group,
    baseMarker,
    tipMarker,
    bladeLight,
    innerGlowMat,
    outerGlowMat,
    trailMesh,
    trailPositions,
    trailColors,
    trailHistory: [],
    trailColor: new Color(primaryHex),
    baseIntensity,
  };
}

function createTrailGradientTexture(rgbTuple: string): CanvasTexture | null {
  if (typeof document === "undefined") return null;
  const w = 128;
  const h = 64;
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d");
  if (!ctx) return null;
  // Horizontal U: leading blade edge (0) = bright translucent, trailing tail (1) = 0
  // Vertical V: base (0) = subtle, tip (1) = vivid
  const hGrad = ctx.createLinearGradient(0, 0, w, 0);
  hGrad.addColorStop(0.0, `rgba(255, 255, 255, 0.85)`);
  hGrad.addColorStop(0.18, `rgba(${rgbTuple}, 0.62)`);
  hGrad.addColorStop(0.60, `rgba(${rgbTuple}, 0.22)`);
  hGrad.addColorStop(1.0, `rgba(${rgbTuple}, 0)`);
  ctx.fillStyle = hGrad;
  ctx.fillRect(0, 0, w, h);

  // Fade softly toward the hilt base (bottom of canvas, V=0)
  ctx.globalCompositeOperation = "destination-in";
  const vGrad = ctx.createLinearGradient(0, h, 0, 0);
  vGrad.addColorStop(0.0, "rgba(255,255,255,0.2)");
  vGrad.addColorStop(0.55, "rgba(255,255,255,0.92)");
  vGrad.addColorStop(1.0, "rgba(255,255,255,1.0)");
  ctx.fillStyle = vGrad;
  ctx.fillRect(0, 0, w, h);

  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  return tex;
}

function updateTrailRibbon(saber: SaberRig, baseWorld: Vector3, tipWorld: Vector3, clear = false): void {
  const geo = saber.trailMesh.geometry;
  const posAttr = geo.getAttribute("position") as BufferAttribute;
  const colAttr = geo.getAttribute("color") as BufferAttribute;

  if (clear) {
    saber.trailHistory.length = 0;
    saber.trailMesh.visible = false;
    return;
  }

  saber.trailHistory.unshift({ base: baseWorld.clone(), tip: tipWorld.clone() });
  if (saber.trailHistory.length > TRAIL_SAMPLES) {
    saber.trailHistory.pop();
  }
  if (saber.trailHistory.length < 2) {
    saber.trailMesh.visible = false;
    return;
  }

  // Compute swing speed from newest vs second sample so stationary saber-lock stays crisp.
  const latest = saber.trailHistory[0]!;
  const prev = saber.trailHistory[1]!;
  const moveSpeed = latest.tip.distanceTo(prev.tip);
  const ribbonGain = clamp(moveSpeed * 12, 0, 1);

  saber.trailMesh.visible = ribbonGain > 0.04;
  for (let i = 0; i < TRAIL_SAMPLES; i += 1) {
    const sample = saber.trailHistory[Math.min(i, saber.trailHistory.length - 1)]!;
    const vIdx = i * 2;
    const pOff = vIdx * 3;
    saber.trailPositions[pOff] = sample.base.x;
    saber.trailPositions[pOff + 1] = sample.base.y;
    saber.trailPositions[pOff + 2] = sample.base.z;
    saber.trailPositions[pOff + 3] = sample.tip.x;
    saber.trailPositions[pOff + 4] = sample.tip.y;
    saber.trailPositions[pOff + 5] = sample.tip.z;

    const ageFade = Math.pow(1 - i / Math.max(1, TRAIL_SAMPLES - 1), 1.8) * ribbonGain;
    // Base slightly dimmer, tip vivid
    saber.trailColors[pOff] = saber.trailColor.r * ageFade * 0.45;
    saber.trailColors[pOff + 1] = saber.trailColor.g * ageFade * 0.45;
    saber.trailColors[pOff + 2] = saber.trailColor.b * ageFade * 0.45;
    saber.trailColors[pOff + 3] = saber.trailColor.r * ageFade;
    saber.trailColors[pOff + 4] = saber.trailColor.g * ageFade;
    saber.trailColors[pOff + 5] = saber.trailColor.b * ageFade;
  }

  posAttr.needsUpdate = true;
  colAttr.needsUpdate = true;
}

interface SparkState {
  positions: Float32Array;
  colors: Float32Array;
  velocities: Float32Array;
  ages: Float32Array;
  lifetimes: Float32Array;
  cursor: number;
  points: Points;
  texture: CanvasTexture | null;
}

function createSparkSystem(scene: Scene): SparkState {
  const positions = new Float32Array(SPARK_COUNT * 3);
  const colors = new Float32Array(SPARK_COUNT * 3);
  const velocities = new Float32Array(SPARK_COUNT * 3);
  const ages = new Float32Array(SPARK_COUNT);
  const lifetimes = new Float32Array(SPARK_COUNT);
  for (let i = 0; i < SPARK_COUNT; i += 1) {
    ages[i] = 10;
    lifetimes[i] = 0.35;
    positions[i * 3 + 1] = -99;
  }
  const geo = new BufferGeometry();
  geo.setAttribute("position", new BufferAttribute(positions, 3));
  geo.setAttribute("color", new BufferAttribute(colors, 3));
  const texture = createSparkTexture();
  const mat = new PointsMaterial({
    size: 0.135,
    map: texture ?? undefined,
    vertexColors: true,
    transparent: true,
    opacity: 0.98,
    blending: AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  const points = new Points(geo, mat);
  points.frustumCulled = false;
  scene.add(points);
  return { positions, colors, velocities, ages, lifetimes, cursor: 0, points, texture };
}

function emitSparks(state: SparkState, origin: Vector3, count: number): void {
  for (let k = 0; k < count; k += 1) {
    const i = state.cursor % SPARK_COUNT;
    state.cursor += 1;
    const off = i * 3;
    state.positions[off] = origin.x + (Math.random() - 0.5) * 0.04;
    state.positions[off + 1] = origin.y + (Math.random() - 0.5) * 0.04;
    state.positions[off + 2] = origin.z + (Math.random() - 0.5) * 0.04;

    const theta = Math.random() * Math.PI * 2;
    const speed = 1.4 + Math.random() * 2.8;
    state.velocities[off] = Math.cos(theta) * speed;
    state.velocities[off + 1] = Math.sin(theta) * speed * 0.85 + 0.8;
    state.velocities[off + 2] = (Math.random() - 0.5) * 1.4;

    state.ages[i] = 0;
    state.lifetimes[i] = 0.24 + Math.random() * 0.34;

    // Mix incandescent white-gold and crimson sparks!
    const pick = Math.random();
    if (pick < 0.45) {
      state.colors[off] = 1.0;
      state.colors[off + 1] = 0.98;
      state.colors[off + 2] = 0.84;
    } else if (pick < 0.78) {
      state.colors[off] = 1.0;
      state.colors[off + 1] = 0.78;
      state.colors[off + 2] = 0.08;
    } else {
      state.colors[off] = 1.0;
      state.colors[off + 1] = 0.16;
      state.colors[off + 2] = 0.22;
    }
  }
}

function resetSparks(state: SparkState): void {
  const posAttr = state.points.geometry.getAttribute("position") as BufferAttribute;
  const colAttr = state.points.geometry.getAttribute("color") as BufferAttribute;
  for (let i = 0; i < SPARK_COUNT; i += 1) {
    const off = i * 3;
    state.ages[i] = 10;
    state.positions[off + 1] = -99;
    state.colors[off] = 0;
    state.colors[off + 1] = 0;
    state.colors[off + 2] = 0;
  }
  posAttr.needsUpdate = true;
  colAttr.needsUpdate = true;
}

function updateSparks(state: SparkState, dt: number): void {
  const posAttr = state.points.geometry.getAttribute("position") as BufferAttribute;
  const colAttr = state.points.geometry.getAttribute("color") as BufferAttribute;
  for (let i = 0; i < SPARK_COUNT; i += 1) {
    const off = i * 3;
    if (state.ages[i]! >= state.lifetimes[i]!) {
      state.positions[off + 1] = -99;
      continue;
    }
    state.ages[i]! += dt;
    const life = clamp(1 - state.ages[i]! / state.lifetimes[i]!, 0, 1);
    state.velocities[off + 1]! -= 4.8 * dt;
    state.velocities[off]! *= 0.96;
    state.velocities[off + 2]! *= 0.96;
    state.positions[off]! += state.velocities[off]! * dt;
    state.positions[off + 1]! += state.velocities[off + 1]! * dt;
    state.positions[off + 2]! += state.velocities[off + 2]! * dt;
    if (life < 0.4) {
      const f = life / 0.4;
      state.colors[off]! *= f;
      state.colors[off + 1]! *= f;
      state.colors[off + 2]! *= f;
    }
  }
  posAttr.needsUpdate = true;
  colAttr.needsUpdate = true;
}

/**
 * Select the intended fighter clip by exact name so dual-action GLB exports
 * never bind the opponent's choreography.
 */
export function selectDuelClip<T extends { name: string }>(
  animations: readonly T[],
  expectedName: string,
): T | undefined {
  return animations.find((clip) => clip.name === expectedName) ?? animations[0];
}

export async function mountDuelArena3D(
  container: HTMLElement,
  canvas: HTMLCanvasElement,
  options: DuelArena3DOptions,
): Promise<DuelArena3DController> {
  const { renderer, width, height } = createStageRenderer({
    canvas,
    container,
    fallbackWidth: FALLBACK_WIDTH,
    fallbackHeight: FALLBACK_HEIGHT,
    exposure: 1.15,
  });

  const scene = new Scene();
  const camera = new PerspectiveCamera(CAMERA_FOV, width / height, 0.1, 25);
  camera.position.set(0, 1.24, 4.75);
  camera.lookAt(0, 1.12, 0);

  const rig = addSunlitLightingRig(scene, {
    hemi: { skyColor: 0xdbeafe, groundColor: 0x3f475e, intensity: 1.18 },
    key: { color: 0xfff8e7, intensity: 1.45, position: [0.4, 3.2, 3.8] },
    rim: { color: 0xffd100, intensity: 1.15, position: [-2.8, 2.2, -1.6] },
    fill: { color: 0xff2b45, intensity: 0.72, position: [2.8, 1.9, -1.4] },
  });

  // Soft contact shadows under both fighters
  const shadowTexture = createContactShadowTexture();
  const shadowGeo = new PlaneGeometry(1.15, 0.9);
  const shadowMat = new MeshBasicMaterial({
    map: shadowTexture ?? undefined,
    transparent: true,
    opacity: shadowTexture ? 0.78 : 0,
    depthWrite: false,
  });
  const rayShadow = new Mesh(shadowGeo, shadowMat);
  rayShadow.rotation.x = -Math.PI / 2;
  rayShadow.position.set(-DUEL_HALF_SPAN + 0.1, 0.005, 0);
  scene.add(rayShadow);

  const pimpShadow = new Mesh(shadowGeo, shadowMat);
  pimpShadow.rotation.x = -Math.PI / 2;
  pimpShadow.position.set(DUEL_HALF_SPAN - 0.1, 0.005, 0);
  scene.add(pimpShadow);

  // Clash flash starburst + PointLight
  const starTexture = createStarburstTexture();
  const clashMat = new SpriteMaterial({
    map: starTexture ?? undefined,
    transparent: true,
    opacity: 0,
    blending: AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  const clashSprite = new Sprite(clashMat);
  clashSprite.scale.set(0.01, 0.01, 1);
  scene.add(clashSprite);

  const clashLight = new PointLight(0xfff4bd, 0, 5.2, 1.4);
  scene.add(clashLight);

  const sparks = createSparkSystem(scene);

  const loader = createCspGltfLoader();
  const releasePreloadGuard = guardContextLossDuringLoad(canvas);
  let lightGltf;
  let darkGltf;
  try {
    [lightGltf, darkGltf] = await Promise.all([
      loader.loadAsync(versionGlbUrl(options.lightModelUrl)),
      loader.loadAsync(versionGlbUrl(options.darkModelUrl)),
    ]);
  } catch (err) {
    shadowGeo.dispose();
    disposeMaterial(shadowMat);
    clashMat.dispose();
    starTexture?.dispose();
    sparks.points.geometry.dispose();
    disposeMaterial(sparks.points.material as MeshBasicMaterial);
    sparks.texture?.dispose();
    renderer.dispose();
    throw err;
  } finally {
    releasePreloadGuard();
  }

  const rayRoot = lightGltf.scene;
  rayRoot.position.set(-DUEL_HALF_SPAN, 0, 0);
  rayRoot.rotation.y = Math.PI / 2;
  scene.add(rayRoot);

  const pimpRoot = darkGltf.scene;
  pimpRoot.position.set(DUEL_HALF_SPAN, 0, 0);
  pimpRoot.rotation.y = -Math.PI / 2;
  scene.add(pimpRoot);

  const rayMixer = new AnimationMixer(rayRoot);
  const pimpMixer = new AnimationMixer(pimpRoot);
  const rayClip = selectDuelClip(lightGltf.animations, "RayDuelLoop");
  const pimpClip = selectDuelClip(darkGltf.animations, "PimpletineDuelLoop");
  const clipDuration = rayClip?.duration ?? pimpClip?.duration ?? DUEL_DURATION;

  if (rayClip) {
    const a = rayMixer.clipAction(rayClip);
    a.setLoop(LoopRepeat, Infinity);
    a.play();
  }
  if (pimpClip) {
    const a = pimpMixer.clipAction(pimpClip);
    a.setLoop(LoopRepeat, Infinity);
    a.play();
  }

  const raySaber = createSaberRig("light", scene, RAY_CALIB);
  const pimpSaber = createSaberRig("dark", scene, PIMP_CALIB);

  const rayHand = findRightHandBone(rayRoot);
  const pimpHand = findRightHandBone(pimpRoot);
  if (rayHand) rayHand.add(raySaber.group);
  else rayRoot.add(raySaber.group);
  if (pimpHand) pimpHand.add(pimpSaber.group);
  else pimpRoot.add(pimpSaber.group);

  let activeSide: DuelSide = options.initialSide ?? "light";
  let paused = false;
  let reducedMotion = Boolean(options.initialReducedMotion);
  let duelTime = reducedMotion ? STATIC_CLASH_TIME : 2.6;
  let flickerClock = 0;
  let camX = activeSide === "light" ? -0.24 : 0.24;
  let lookX = activeSide === "light" ? -0.12 : 0.12;
  let clashFlash = 0;
  const rayBaseWorld = new Vector3();
  const rayTipWorld = new Vector3();
  const pimpBaseWorld = new Vector3();
  const pimpTipWorld = new Vector3();

  const applyDuelState = (dt: number, clearTrails = false, staticPose = false) => {
    rayMixer.setTime(duelTime);
    pimpMixer.setTime(duelTime);
    rayRoot.updateMatrixWorld(true);
    pimpRoot.updateMatrixWorld(true);

    raySaber.baseMarker.getWorldPosition(rayBaseWorld);
    raySaber.tipMarker.getWorldPosition(rayTipWorld);
    pimpSaber.baseMarker.getWorldPosition(pimpBaseWorld);
    pimpSaber.tipMarker.getWorldPosition(pimpTipWorld);

    updateTrailRibbon(raySaber, rayBaseWorld, rayTipWorld, clearTrails || staticPose);
    updateTrailRibbon(pimpSaber, pimpBaseWorld, pimpTipWorld, clearTrails || staticPose);

    const closest = segmentClosestPoints(
      rayBaseWorld,
      rayTipWorld,
      pimpBaseWorld,
      pimpTipWorld,
    );

    if (staticPose) {
      resetSparks(sparks);
      clashFlash = 0;
      clashSprite.position.copy(closest.midpoint);
      clashSprite.scale.set(0.72, 0.72, 1);
      clashMat.opacity = 0.88;
      clashLight.position.copy(closest.midpoint);
      clashLight.intensity = 4.5;
    } else if (closest.distance < CLASH_THRESHOLD) {
      clashFlash = Math.min(1, clashFlash + dt * 10);
      clashSprite.position.copy(closest.midpoint);
      clashLight.position.copy(closest.midpoint);
      if (dt > 0) emitSparks(sparks, closest.midpoint, 7);
    } else {
      clashFlash = Math.max(0, clashFlash - dt * 5.2);
    }

    if (!staticPose) {
      const pulse = 0.86 + Math.sin(flickerClock * 42) * 0.14;
      const starSize = clashFlash > 0.02 ? (0.34 + clashFlash * 0.56) * pulse : 0.01;
      clashSprite.scale.set(starSize, starSize, 1);
      clashMat.opacity = clashFlash * 0.94;
      clashLight.intensity = clashFlash * 7.5 * pulse;
      if (dt > 0) updateSparks(sparks, dt);
    }

    // Subtle plasma hum flicker on both blades
    const rayHum = 0.92 + Math.sin(flickerClock * 31) * 0.08;
    const pimpHum = 0.90 + Math.sin(flickerClock * 37 + 1.3) * 0.10;
    raySaber.innerGlowMat.opacity = 0.45 * rayHum;
    raySaber.outerGlowMat.opacity = 0.24 * rayHum;
    raySaber.bladeLight.intensity = raySaber.baseIntensity * rayHum;
    pimpSaber.innerGlowMat.opacity = 0.46 * pimpHum;
    pimpSaber.outerGlowMat.opacity = 0.26 * pimpHum;
    pimpSaber.bladeLight.intensity = pimpSaber.baseIntensity * pimpHum;

    // Smooth active-side lighting & camera focus shift
    const targetCamX = activeSide === "light" ? -0.24 : 0.24;
    const targetLookX = activeSide === "light" ? -0.12 : 0.12;
    const targetGoldRim = activeSide === "light" ? 1.55 : 0.72;
    const targetRedRim = activeSide === "dark" ? 1.65 : 0.65;
    const lerp = staticPose ? 1 : Math.min(1, dt * 4.5);
    camX += (targetCamX - camX) * lerp;
    lookX += (targetLookX - lookX) * lerp;
    rig.rim.intensity += (targetGoldRim - rig.rim.intensity) * lerp;
    rig.fill.intensity += (targetRedRim - rig.fill.intensity) * lerp;

    camera.position.set(camX, 1.24, 4.75);
    camera.lookAt(lookX, 1.12, 0);
  };

  // Initial pose frame before lifecycle renders once
  applyDuelState(0, true, reducedMotion);

  const lifecycle = createStageLifecycle({
    container,
    canvas,
    renderer,
    camera,
    fallbackWidth: FALLBACK_WIDTH,
    fallbackHeight: FALLBACK_HEIGHT,
    readyAttr: "duelReady",
    errorAttr: "duelError",
    shouldAnimate: () => !paused && !reducedMotion,
    onRender: () => {
      if (reducedMotion) applyDuelState(0, true, true);
      renderer.render(scene, camera);
    },
    onFrame: (dt) => {
      flickerClock += dt;
      duelTime = (duelTime + dt) % Math.max(0.01, clipDuration);
      applyDuelState(dt, false, false);
      renderer.render(scene, camera);
    },
  });

  return {
    setActiveSide(side: DuelSide) {
      activeSide = side;
      if (paused || reducedMotion) {
        applyDuelState(0, true, reducedMotion);
        renderer.render(scene, camera);
      }
    },
    setPaused(nextPaused: boolean) {
      paused = nextPaused;
      if (paused) {
        updateTrailRibbon(raySaber, rayBaseWorld, rayTipWorld, true);
        updateTrailRibbon(pimpSaber, pimpBaseWorld, pimpTipWorld, true);
      }
      lifecycle.syncLoop();
    },
    setReducedMotion(nextReduced: boolean) {
      reducedMotion = nextReduced;
      if (reducedMotion) {
        duelTime = STATIC_CLASH_TIME;
        applyDuelState(0, true, true);
        renderer.render(scene, camera);
      }
      lifecycle.syncLoop();
    },
    setVisible(visible: boolean) {
      lifecycle.setVisible(visible);
    },
    dispose() {
      lifecycle.dispose();
      rayMixer.stopAllAction();
      pimpMixer.stopAllAction();
      disposeObject(rayRoot);
      disposeObject(pimpRoot);
      disposeObject(raySaber.trailMesh);
      disposeObject(pimpSaber.trailMesh);
      shadowGeo.dispose();
      disposeMaterial(shadowMat);
      clashMat.dispose();
      starTexture?.dispose();
      sparks.points.geometry.dispose();
      disposeMaterial(sparks.points.material as MeshBasicMaterial);
      sparks.texture?.dispose();
      renderer.dispose();
      try {
        renderer.getContext?.().getExtension?.("WEBGL_lose_context")?.loseContext?.();
      } catch {
        // Best-effort context release for mobile Safari.
      }
    },
  };
}
