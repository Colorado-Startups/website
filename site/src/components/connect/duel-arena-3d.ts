// Dynamically imported Three.js playable glowing blade duel arena for /connect/.
// Never statically imported from .client.ts or .astro files so up-front JS
// stays tiny and strict CSP (script-src 'self') is preserved.
//
// Features:
// - 12/13 real human sword-fighting motion capture clips per fighter (assembled
//   in Blender 5.3.1, Meshopt-compressed under 1 MiB each)
// - Optical HDR bloom (EffectComposer + UnrealBloomPass + OutputPass) with
//   runtime framebuffer-completeness probing so unsupported GPUs render cleanly
// - Custom GLSL Fresnel plasma blades with rounded capsule tips & vivid swing arcs
// - Two-handed Golden Solar Beam charge + blast + head-on Beam Clash vs Dark Lightning
// - Independent lunge/knockback footwork, hit-stagger reactions, and dynamic FOV camera
import {
  AdditiveBlending,
  AnimationAction,
  AnimationMixer,
  BackSide,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  CapsuleGeometry,
  Color,
  CylinderGeometry,
  DoubleSide,
  FogExp2,
  Group,
  HalfFloatType,
  LoopOnce,
  LoopRepeat,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  PerspectiveCamera,
  PlaneGeometry,
  PMREMGenerator,
  PointLight,
  Points,
  PointsMaterial,
  RingGeometry,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  Sprite,
  SpriteMaterial,
  SRGBColorSpace,
  Vector2,
  Vector3,
  WebGLRenderer,
  WebGLRenderTarget,
} from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";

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
export type DuelAction = "strike" | "aerial" | "parry" | "special";
export type FighterClipName =
  | "Idle"
  | "SlashFlurry"
  | "CrossSlash"
  | "BladeDance"
  | "LungeThrust"
  | "StrikeCombo"
  | "StrikeHeavy"
  | "WhirlwindSlash"
  | "SpinAttack"
  | "JumpSlash"
  | "SolarBeam"
  | "GroundSlam"
  | "ThrustSlash"
  | "DarkCast"
  | "Parry"
  | "TwoHandParry"
  | "RollDodge"
  | "HitStagger"
  | "BeamBlast"
  | "SaberLock";

export interface DuelArena3DOptions {
  lightModelUrl: string;
  darkModelUrl: string;
  initialSide?: DuelSide;
  initialReducedMotion?: boolean;
  onClashCount?: (count: number) => void;
}

export interface DuelArena3DController {
  setActiveSide(side: DuelSide): void;
  setPaused(paused: boolean): void;
  setReducedMotion(reduced: boolean): void;
  setVisible(visible: boolean): void;
  triggerAction(action: DuelAction): void;
  dispose(): void;
}

export interface SegmentClosestResult {
  pointA: Vector3;
  pointB: Vector3;
  midpoint: Vector3;
  distance: number;
}

export interface CombatActionPlan {
  attacker: DuelSide;
  defender: DuelSide;
  attackerClip: FighterClipName;
  defenderClip: FighterClipName;
  playbackScale: number;
  impactTimes: number[];
  special: "none" | "dark-lightning" | "light-surge" | "beam-clash";
}

const FALLBACK_WIDTH = 960;
const FALLBACK_HEIGHT = 340;
const CAMERA_FOV = 34;
const DUEL_HALF_SPAN = 0.8;
const HILT_TO_EMITTER = 0.14;
const BLADE_LENGTH = 1.02;
const CLASH_THRESHOLD = 0.24;
const TRAIL_MAX_AGE = 0.165;
const TRAIL_SEGMENTS = 22;
const SPARK_COUNT = 128;
const AMBIENT_EMBERS = 36;
const FLOOR_Y = 0.018;
const LIGHTNING_BOLTS = 6;
const LIGHTNING_SEGMENTS = 10;
const SOLAR_CHARGE_SEC = 0.62;
const SOLAR_HOLD_START = 0.96;
const SOLAR_HOLD_END = 1.62;
const SOLAR_RING_COUNT = 3;
const SOLAR_CHARGE_MOTES = 36;
const SOLAR_ARC_SEGMENTS = 14;

// Exact bone-local attachment calibration from Blender 5.3.1 (RightHand bone HEAD).
const RAY_CALIB = {
  hiltLocalPos: [0, 0.058, -0.008] as const,
  bladeLocalDir: [-0.01391, 0.00969, 0.99986] as const,
};
const PIMP_CALIB = {
  hiltLocalPos: [0, 0.058, -0.008] as const,
  bladeLocalDir: [0.71748, 0.23105, 0.65715] as const,
};

// Measured high-velocity right-hand impact cues (seconds inside each raw 24fps clip)
const MEASURED_IMPACTS: Record<DuelSide, Partial<Record<FighterClipName, number[]>>> = {
  light: {
    SlashFlurry: [0.54, 1.29, 2.21],
    CrossSlash: [0.79, 1.79, 2.46],
    BladeDance: [1.13, 2.0, 3.0],
    LungeThrust: [0.75, 1.42, 2.42],
    StrikeCombo: [0.75, 1.54, 2.25],
    WhirlwindSlash: [0.38, 0.92],
    SpinAttack: [0.42, 0.83, 1.54],
    JumpSlash: [1.79, 2.33],
    SolarBeam: [0.84, 1.05, 1.22],
  },
  dark: {
    StrikeCombo: [0.54],
    StrikeHeavy: [1.0, 2.04, 3.33],
    SpinAttack: [0.67, 1.21, 1.63],
    GroundSlam: [0.33, 1.67, 2.58],
    ThrustSlash: [0.75, 1.42, 2.33],
    DarkCast: [0.62, 1.75, 2.29],
    RollDodge: [0.54, 1.08],
    HitStagger: [0.38],
    BeamBlast: [2.33],
  },
};

const LIGHT_STRIKE_POOL: FighterClipName[] = [
  "SlashFlurry",
  "CrossSlash",
  "BladeDance",
  "LungeThrust",
  "StrikeCombo",
];
const DARK_STRIKE_POOL: FighterClipName[] = [
  "StrikeCombo",
  "StrikeHeavy",
  "ThrustSlash",
  "SpinAttack",
];
const LIGHT_AERIAL_POOL: FighterClipName[] = ["WhirlwindSlash", "SpinAttack", "JumpSlash"];
const DARK_AERIAL_POOL: FighterClipName[] = ["GroundSlam", "SpinAttack"];
const LIGHT_DEFEND_POOL: FighterClipName[] = ["Parry"];
const DARK_DEFEND_POOL: FighterClipName[] = ["HitStagger", "Parry", "TwoHandParry", "RollDodge"];
const DARK_PARRY_POOL: FighterClipName[] = ["Parry", "TwoHandParry", "RollDodge"];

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

/**
 * Select the intended fighter clip by exact name so multi-clip GLB exports
 * never bind an unintended animation.
 */
export function selectDuelClip<T extends { name: string }>(
  animations: readonly T[],
  expectedName: string,
): T | undefined {
  return animations.find((clip) => clip.name === expectedName) ?? animations[0];
}

/** Advance and return the variant index for a specific `(side, action)` pair. */
export function nextMoveIndex(
  counts: Record<string, number>,
  side: DuelSide,
  action: DuelAction,
): number {
  const key = `${side}:${action}`;
  const idx = counts[key] ?? 0;
  counts[key] = idx + 1;
  return idx;
}

/** Return true when an opposing special should lock into a live head-on Beam Clash. */
export function shouldTriggerBeamClash(
  currentPhase: "idle" | "exchange" | "lock",
  currentPlan: Pick<CombatActionPlan, "special"> | null,
  incomingSide: DuelSide,
  incomingAction: DuelAction,
): boolean {
  if (currentPhase !== "exchange" || !currentPlan) return false;
  return (
    (currentPlan.special === "dark-lightning" &&
      incomingSide === "light" &&
      incomingAction === "special") ||
    (currentPlan.special === "light-surge" &&
      incomingSide === "dark" &&
      incomingAction === "special")
  );
}

/**
 * Pure combat exchange planner: rotates cleanly through Ray's slasher combos,
 * two-handed Golden Solar Beam, hit-stagger reactions, and Dark Lightning.
 */
export function resolveCombatAction(
  side: DuelSide,
  action: DuelAction,
  comboIndex = 0,
): CombatActionPlan {
  const other: DuelSide = side === "light" ? "dark" : "light";
  const idx = Math.max(0, Math.floor(comboIndex));

  if (action === "special") {
    if (side === "dark") {
      return {
        attacker: "dark",
        defender: "light",
        attackerClip: "DarkCast",
        defenderClip: "Parry",
        playbackScale: 1.15,
        impactTimes: MEASURED_IMPACTS.dark.DarkCast ?? [0.62, 1.75, 2.29],
        special: "dark-lightning",
      };
    }
    return {
      attacker: "light",
      defender: "dark",
      attackerClip: "SolarBeam",
      defenderClip: "BeamBlast",
      playbackScale: 1.0,
      impactTimes: MEASURED_IMPACTS.light.SolarBeam ?? [0.84, 1.32, 1.85],
      special: "light-surge",
    };
  }

  if (action === "parry") {
    const atkPool = other === "light" ? LIGHT_STRIKE_POOL : DARK_STRIKE_POOL;
    const defPool = side === "light" ? LIGHT_DEFEND_POOL : DARK_PARRY_POOL;
    const attackerClip = atkPool[idx % atkPool.length]!;
    const defenderClip = defPool[idx % defPool.length]!;
    return {
      attacker: other,
      defender: side,
      attackerClip,
      defenderClip,
      playbackScale: 1.45,
      impactTimes: MEASURED_IMPACTS[other][attackerClip] ?? [0.75],
      special: "none",
    };
  }

  const atkPool =
    action === "aerial"
      ? side === "light"
        ? LIGHT_AERIAL_POOL
        : DARK_AERIAL_POOL
      : side === "light"
        ? LIGHT_STRIKE_POOL
        : DARK_STRIKE_POOL;
  const defPool = other === "light" ? LIGHT_DEFEND_POOL : DARK_DEFEND_POOL;
  const attackerClip = atkPool[idx % atkPool.length]!;
  const defenderClip = defPool[idx % defPool.length]!;
  return {
    attacker: side,
    defender: other,
    attackerClip,
    defenderClip,
    playbackScale: action === "aerial" ? 1.45 : 1.52,
    impactTimes: MEASURED_IMPACTS[side][attackerClip] ?? [0.75],
    special: "none",
  };
}

/**
 * Probe actual WebGL2 half-float render-target & MSAA framebuffer completeness
 * so devices without renderable half-float color buffers fall back cleanly to
 * direct rendering instead of displaying a blank canvas.
 */
function pickHdrComposerSamples(renderer: WebGLRenderer): number | null {
  if (!renderer.capabilities.isWebGL2) return null;
  const gl = renderer.getContext() as WebGL2RenderingContext | null;
  if (!gl) return null;
  const extFloat = gl.getExtension("EXT_color_buffer_float");
  const extHalf = gl.getExtension("EXT_color_buffer_half_float");
  if (!extFloat && !extHalf) return null;

  const candidates = [4, 0];
  for (const samples of candidates) {
    const fbo = gl.createFramebuffer();
    const rb = gl.createRenderbuffer();
    if (!fbo || !rb) {
      if (fbo) gl.deleteFramebuffer(fbo);
      if (rb) gl.deleteRenderbuffer(rb);
      continue;
    }
    try {
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.bindRenderbuffer(gl.RENDERBUFFER, rb);
      if (samples > 0 && typeof gl.renderbufferStorageMultisample === "function") {
        gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, gl.RGBA16F, 16, 16);
      } else {
        gl.renderbufferStorage(gl.RENDERBUFFER, gl.RGBA16F, 16, 16);
      }
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, rb);
      const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
      if (status === gl.FRAMEBUFFER_COMPLETE) {
        return samples;
      }
    } catch {
      // Try lower sample count or fall back to direct rendering.
    } finally {
      gl.bindRenderbuffer(gl.RENDERBUFFER, null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.deleteRenderbuffer(rb);
      gl.deleteFramebuffer(fbo);
    }
  }
  return null;
}

function findBone(root: Object3D, pattern: RegExp): Object3D | null {
  let found: Object3D | null = null;
  root.traverse((obj) => {
    if (!found && pattern.test(obj.name || "")) {
      found = obj;
    }
  });
  return found;
}

function createContactShadowTexture(): CanvasTexture | null {
  if (typeof document === "undefined") return null;
  const size = 128;
  const c = document.createElement("canvas");
  c.width = size;
  c.height = size;
  const ctx = c.getContext("2d");
  if (!ctx) return null;
  const half = size * 0.5;
  const grad = ctx.createRadialGradient(half, half, 4, half, half, half);
  grad.addColorStop(0, "rgba(2, 6, 18, 0.72)");
  grad.addColorStop(0.55, "rgba(2, 6, 18, 0.28)");
  grad.addColorStop(1, "rgba(2, 6, 18, 0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  return tex;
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
  rad.addColorStop(0.14, "rgba(255, 245, 185, 0.96)");
  rad.addColorStop(0.38, "rgba(255, 188, 0, 0.52)");
  rad.addColorStop(0.7, "rgba(255, 42, 62, 0.16)");
  rad.addColorStop(1, "rgba(255, 0, 0, 0)");
  ctx.fillStyle = rad;
  ctx.fillRect(0, 0, size, size);

  ctx.save();
  ctx.translate(half, half);
  ctx.globalCompositeOperation = "lighter";
  for (let i = 0; i < 6; i += 1) {
    ctx.rotate((Math.PI / 6) * (i % 2 === 0 ? 1 : 0.72));
    const lg = ctx.createLinearGradient(-half, 0, half, 0);
    lg.addColorStop(0, "rgba(255,255,255,0)");
    lg.addColorStop(0.47, "rgba(255,255,255,0.75)");
    lg.addColorStop(0.53, "rgba(255,255,255,0.75)");
    lg.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = lg;
    ctx.fillRect(-half, -2.5, size, 5);
  }
  ctx.restore();

  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  return tex;
}

function createSlateFloorTextures(): { map: CanvasTexture | null; roughnessMap: CanvasTexture | null } {
  if (typeof document === "undefined") return { map: null, roughnessMap: null };
  const size = 512;
  const half = size * 0.5;

  const albedo = document.createElement("canvas");
  albedo.width = size;
  albedo.height = size;
  const actx = albedo.getContext("2d");

  const rough = document.createElement("canvas");
  rough.width = size;
  rough.height = size;
  const rctx = rough.getContext("2d");

  if (!actx || !rctx) return { map: null, roughnessMap: null };

  const baseGrad = actx.createRadialGradient(half, half, 12, half, half, half);
  baseGrad.addColorStop(0, "#1c2438");
  baseGrad.addColorStop(0.55, "#141b2e");
  baseGrad.addColorStop(1, "#0b1122");
  actx.fillStyle = baseGrad;
  actx.fillRect(0, 0, size, size);

  rctx.fillStyle = "rgb(72,72,72)";
  rctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 90; i += 1) {
    const r = 18 + (i / 90) * (half - 16);
    const alpha = 0.03 + ((i * 37) % 10) * 0.008;
    actx.strokeStyle =
      i % 10 === 0
        ? `rgba(148, 175, 224, ${alpha * 2.1})`
        : `rgba(8, 12, 24, ${alpha * 2.4})`;
    actx.lineWidth = i % 10 === 0 ? 1.8 : 1;
    actx.beginPath();
    actx.arc(half, half, r, 0, Math.PI * 2);
    actx.stroke();

    const rv = 48 + ((i * 29) % 52);
    rctx.strokeStyle = `rgb(${rv},${rv},${rv})`;
    rctx.lineWidth = 2;
    rctx.beginPath();
    rctx.arc(half, half, r, 0, Math.PI * 2);
    rctx.stroke();
  }

  actx.strokeStyle = "rgba(250, 243, 221, 0.09)";
  actx.lineWidth = 2;
  actx.beginPath();
  actx.moveTo(half, 18);
  actx.lineTo(half, size - 18);
  actx.stroke();

  const map = new CanvasTexture(albedo);
  map.colorSpace = SRGBColorSpace;
  const roughnessMap = new CanvasTexture(rough);
  return { map, roughnessMap };
}

function createSkyDome(): { mesh: Mesh; material: ShaderMaterial } {
  const geo = new SphereGeometry(18, 32, 24);
  const material = new ShaderMaterial({
    side: BackSide,
    depthWrite: false,
    uniforms: {
      uLightBias: { value: 0.5 },
      uTime: { value: 0 },
    },
    vertexShader: `
      varying vec3 vWorldDir;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldDir = normalize(position);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform float uLightBias;
      uniform float uTime;
      varying vec3 vWorldDir;
      void main() {
        float h = clamp(vWorldDir.y * 0.5 + 0.5, 0.0, 1.0);
        vec3 zenith = vec3(0.004, 0.009, 0.032);
        vec3 mid = vec3(0.011, 0.022, 0.068);
        vec3 horizon = vec3(0.024, 0.032, 0.074);
        vec3 col = mix(horizon, mid, smoothstep(0.45, 0.68, h));
        col = mix(col, zenith, smoothstep(0.65, 0.94, h));

        float sideX = smoothstep(-0.9, 0.9, vWorldDir.x);
        float band = exp(-pow((vWorldDir.y - 0.02) * 4.2, 2.0));
        vec3 goldGlow = vec3(0.85, 0.52, 0.02) * (1.0 - sideX) * band * (0.14 + uLightBias * 0.14);
        vec3 redGlow = vec3(0.85, 0.04, 0.10) * sideX * band * (0.14 + (1.0 - uLightBias) * 0.14);
        col += goldGlow + redGlow;

        vec2 starGrid = vWorldDir.xz * 72.0 + vWorldDir.y * 36.0;
        vec2 starCellId = floor(starGrid);
        vec2 starLocal = fract(starGrid) - 0.5;
        float starSeed = fract(sin(dot(starCellId, vec2(12.9898, 78.233))) * 43758.5453);
        float starDot = smoothstep(0.14, 0.02, length(starLocal));
        float star = step(0.985, starSeed) * starDot * smoothstep(0.14, 0.45, vWorldDir.y);
        float twinkle = 0.6 + 0.4 * sin(uTime * 1.8 + starSeed * 90.0);
        col += vec3(0.55, 0.68, 0.95) * star * twinkle * 0.55;

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const mesh = new Mesh(geo, material);
  mesh.frustumCulled = false;
  return { mesh, material };
}

function createMountainRidge(
  zPos: number,
  width: number,
  peaks: readonly number[],
  colorHex: number,
): Mesh {
  const segs = peaks.length - 1;
  const positions: number[] = [];
  const indices: number[] = [];
  for (let i = 0; i <= segs; i += 1) {
    const x = -width * 0.5 + (i / segs) * width;
    positions.push(x, -0.35, 0);
    positions.push(x, peaks[i]!, 0);
    if (i < segs) {
      const a = i * 2;
      indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
  }
  const geo = new BufferGeometry();
  geo.setAttribute("position", new BufferAttribute(new Float32Array(positions), 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  const mat = new MeshBasicMaterial({ color: colorHex, fog: true });
  const mesh = new Mesh(geo, mat);
  mesh.position.set(0, 0, zPos);
  return mesh;
}

function createPlasmaBladeShader(isLight: boolean): ShaderMaterial {
  const primary = isLight ? new Color(3.6, 2.15, 0.02) : new Color(4.0, 0.05, 0.11);
  const rim = isLight ? new Color(2.6, 1.15, 0.0) : new Color(2.8, 0.01, 0.05);
  return new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    toneMapped: false,
    uniforms: {
      uPrimary: { value: primary },
      uRim: { value: rim },
      uTime: { value: 0 },
      uIntensity: { value: 1.0 },
    },
    vertexShader: `
      varying vec3 vNormalV;
      varying vec3 vViewPos;
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vNormalV = normalize(normalMatrix * normal);
        vViewPos = -mvPos.xyz;
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      uniform vec3 uPrimary;
      uniform vec3 uRim;
      uniform float uTime;
      uniform float uIntensity;
      varying vec3 vNormalV;
      varying vec3 vViewPos;
      varying vec2 vUv;
      void main() {
        vec3 viewDir = normalize(vViewPos);
        float ndotv = abs(dot(normalize(vNormalV), viewDir));
        float coreFalloff = pow(ndotv, 1.85);
        float rimGlow = pow(1.0 - ndotv, 2.2) * 0.48;
        float hum = 0.88 + 0.12 * sin(uTime * 42.0 + vUv.y * 26.0);
        float tipTaper = smoothstep(0.0, 0.05, vUv.y) * smoothstep(1.0, 0.95, vUv.y);
        vec3 col = mix(uRim, uPrimary, coreFalloff) * hum * uIntensity;
        float alpha = clamp((coreFalloff * 0.95 + rimGlow) * tipTaper * 0.82, 0.0, 1.0);
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

function createTrailShader(isLight: boolean): ShaderMaterial {
  const color = isLight ? new Color(3.0, 2.25, 0.25) : new Color(3.2, 0.22, 0.34);
  return new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    side: DoubleSide,
    toneMapped: false,
    uniforms: {
      uColor: { value: color },
      uGain: { value: 0.0 },
    },
    vertexShader: `
      attribute float aAlpha;
      varying float vAlpha;
      varying vec2 vUv;
      void main() {
        vAlpha = aAlpha;
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      uniform float uGain;
      varying float vAlpha;
      varying vec2 vUv;
      void main() {
        float lengthFade = smoothstep(0.0, 0.52, vUv.y);
        float trailFade = smoothstep(0.0, 0.92, vUv.x) * vUv.x;
        float a = vAlpha * lengthFade * trailFade * uGain;
        vec3 col = mix(uColor, vec3(2.4, 2.35, 2.1), smoothstep(0.84, 1.0, vUv.x) * 0.45);
        gl_FragColor = vec4(col * a, a * 0.72);
      }
    `,
  });
}

interface TrailSample {
  base: Vector3;
  tip: Vector3;
  time: number;
}

interface SaberRig {
  group: Group;
  baseMarker: Object3D;
  tipMarker: Object3D;
  bladeMeshes: Mesh[];
  bladeLight: PointLight;
  plasmaShader: ShaderMaterial;
  outerHaloMat: MeshBasicMaterial;
  trailMesh: Mesh;
  trailMaterial: ShaderMaterial;
  trailPositions: Float32Array;
  trailAlphas: Float32Array;
  trailSamples: TrailSample[];
  baseIntensity: number;
}

function createSaberRig(
  side: DuelSide,
  scene: Scene,
  calib: {
    hiltLocalPos: readonly [number, number, number];
    bladeLocalDir: readonly [number, number, number];
  },
): SaberRig {
  const isLight = side === "light";
  const group = new Group();
  group.name = isLight ? "RaySunwalkerBlade" : "EmperorPimpletineBlade";
  group.position.set(calib.hiltLocalPos[0], calib.hiltLocalPos[1], calib.hiltLocalPos[2]);
  const dir = new Vector3(
    calib.bladeLocalDir[0],
    calib.bladeLocalDir[1],
    calib.bladeLocalDir[2],
  ).normalize();
  group.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), dir);

  const bodyMat = new MeshStandardMaterial({
    color: isLight ? 0x0b2d7a : 0x1e2028,
    metalness: 0.9,
    roughness: 0.24,
  });
  const ringMat = new MeshStandardMaterial({
    color: isLight ? 0xffd100 : 0xc3002f,
    metalness: 0.85,
    roughness: 0.18,
  });
  const steelMat = new MeshStandardMaterial({
    color: 0xdbe4f0,
    metalness: 0.95,
    roughness: 0.16,
  });

  const pommel = new Mesh(new CylinderGeometry(0.018, 0.014, 0.032, 16), steelMat);
  pommel.position.y = -0.085;
  group.add(pommel);

  const grip = new Mesh(new CylinderGeometry(0.015, 0.015, 0.16, 16), bodyMat);
  grip.position.y = 0.01;
  group.add(grip);

  const gripBand = new Mesh(new CylinderGeometry(0.0168, 0.0168, 0.022, 16), ringMat);
  gripBand.position.y = 0.042;
  group.add(gripBand);

  const emitterCollar = new Mesh(new CylinderGeometry(0.021, 0.017, 0.028, 16), ringMat);
  emitterCollar.position.y = HILT_TO_EMITTER - 0.024;
  group.add(emitterCollar);

  const emitterShroud = new Mesh(new CylinderGeometry(0.022, 0.019, 0.022, 16), steelMat);
  emitterShroud.position.y = HILT_TO_EMITTER - 0.004;
  group.add(emitterShroud);

  const bladeCenterY = HILT_TO_EMITTER + BLADE_LENGTH * 0.5;

  const coreColor = isLight ? new Color(2.8, 2.65, 2.1) : new Color(2.9, 1.9, 2.0);
  const coreMat = new MeshBasicMaterial({ color: coreColor, toneMapped: false });
  const coreMesh = new Mesh(new CapsuleGeometry(0.0085, BLADE_LENGTH - 0.018, 6, 16), coreMat);
  coreMesh.position.y = bladeCenterY;
  group.add(coreMesh);

  const plasmaShader = createPlasmaBladeShader(isLight);
  const plasmaMesh = new Mesh(new CapsuleGeometry(0.024, BLADE_LENGTH - 0.016, 6, 18), plasmaShader);
  plasmaMesh.position.y = bladeCenterY;
  group.add(plasmaMesh);

  const outerHaloColor = isLight ? new Color(1.9, 1.05, 0.0) : new Color(2.2, 0.04, 0.08);
  const outerHaloMat = new MeshBasicMaterial({
    color: outerHaloColor,
    transparent: true,
    opacity: 0.2,
    blending: AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  const outerHaloMesh = new Mesh(new CapsuleGeometry(0.046, BLADE_LENGTH, 4, 14), outerHaloMat);
  outerHaloMesh.position.y = bladeCenterY;
  group.add(outerHaloMesh);

  const baseIntensity = isLight ? 1.55 : 1.95;
  const bladeLight = new PointLight(isLight ? 0xffc800 : 0xff1628, baseIntensity, 3.8, 1.65);
  bladeLight.position.y = bladeCenterY;
  group.add(bladeLight);

  const baseMarker = new Object3D();
  baseMarker.position.y = HILT_TO_EMITTER;
  group.add(baseMarker);

  const tipMarker = new Object3D();
  tipMarker.position.y = HILT_TO_EMITTER + BLADE_LENGTH;
  group.add(tipMarker);

  const vertexCount = TRAIL_SEGMENTS * 2;
  const trailPositions = new Float32Array(vertexCount * 3);
  const trailAlphas = new Float32Array(vertexCount);
  const trailUvs = new Float32Array(vertexCount * 2);
  const indices: number[] = [];
  for (let i = 0; i < TRAIL_SEGMENTS; i += 1) {
    const u = 1 - i / Math.max(1, TRAIL_SEGMENTS - 1);
    trailUvs[i * 4] = u;
    trailUvs[i * 4 + 1] = 0;
    trailUvs[i * 4 + 2] = u;
    trailUvs[i * 4 + 3] = 1;
    if (i < TRAIL_SEGMENTS - 1) {
      const a = i * 2;
      indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  const trailGeo = new BufferGeometry();
  trailGeo.setAttribute("position", new BufferAttribute(trailPositions, 3));
  trailGeo.setAttribute("aAlpha", new BufferAttribute(trailAlphas, 1));
  trailGeo.setAttribute("uv", new BufferAttribute(trailUvs, 2));
  trailGeo.setIndex(indices);

  const trailMaterial = createTrailShader(isLight);
  const trailMesh = new Mesh(trailGeo, trailMaterial);
  trailMesh.frustumCulled = false;
  trailMesh.visible = false;
  scene.add(trailMesh);

  return {
    group,
    baseMarker,
    tipMarker,
    bladeMeshes: [coreMesh, plasmaMesh, outerHaloMesh],
    bladeLight,
    plasmaShader,
    outerHaloMat,
    trailMesh,
    trailMaterial,
    trailPositions,
    trailAlphas,
    trailSamples: [],
    baseIntensity,
  };
}

function catmullRomPoint(
  p0: Vector3,
  p1: Vector3,
  p2: Vector3,
  p3: Vector3,
  t: number,
  out: Vector3,
): Vector3 {
  const t2 = t * t;
  const t3 = t2 * t;
  out.set(
    0.5 *
      (2 * p1.x +
        (-p0.x + p2.x) * t +
        (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 +
        (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3),
    0.5 *
      (2 * p1.y +
        (-p0.y + p2.y) * t +
        (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 +
        (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3),
    0.5 *
      (2 * p1.z +
        (-p0.z + p2.z) * t +
        (2 * p0.z - 5 * p1.z + 4 * p2.z - p3.z) * t2 +
        (-p0.z + 3 * p1.z - 3 * p2.z + p3.z) * t3),
  );
  return out;
}

const tmpBase = new Vector3();
const tmpTip = new Vector3();

function updateTrailRibbon(
  saber: SaberRig,
  baseWorld: Vector3,
  tipWorld: Vector3,
  clock: number,
  clear = false,
): void {
  if (clear) {
    saber.trailSamples.length = 0;
    saber.trailMesh.visible = false;
    saber.trailMaterial.uniforms.uGain!.value = 0;
    return;
  }

  saber.trailSamples.unshift({ base: baseWorld.clone(), tip: tipWorld.clone(), time: clock });
  while (
    saber.trailSamples.length > 1 &&
    clock - saber.trailSamples[saber.trailSamples.length - 1]!.time > TRAIL_MAX_AGE
  ) {
    saber.trailSamples.pop();
  }
  if (saber.trailSamples.length < 3) {
    saber.trailMesh.visible = false;
    return;
  }

  const newest = saber.trailSamples[0]!;
  const prev = saber.trailSamples[1]!;
  const dt = Math.max(0.008, newest.time - prev.time);
  const tipSpeed = newest.tip.distanceTo(prev.tip) / dt;
  const gain = clamp((tipSpeed - 0.75) / 4.8, 0, 0.92);
  if (gain <= 0.03) {
    saber.trailMesh.visible = false;
    return;
  }

  const samples = saber.trailSamples;
  const n = samples.length - 1;
  for (let i = 0; i < TRAIL_SEGMENTS; i += 1) {
    const u = i / Math.max(1, TRAIL_SEGMENTS - 1);
    const f = u * n;
    const idx = Math.floor(f);
    const localT = f - idx;
    const i0 = Math.max(0, idx - 1);
    const i1 = Math.min(n, idx);
    const i2 = Math.min(n, idx + 1);
    const i3 = Math.min(n, idx + 2);
    catmullRomPoint(samples[i0]!.base, samples[i1]!.base, samples[i2]!.base, samples[i3]!.base, localT, tmpBase);
    catmullRomPoint(samples[i0]!.tip, samples[i1]!.tip, samples[i2]!.tip, samples[i3]!.tip, localT, tmpTip);

    const pOff = i * 6;
    saber.trailPositions[pOff] = tmpBase.x;
    saber.trailPositions[pOff + 1] = tmpBase.y;
    saber.trailPositions[pOff + 2] = tmpBase.z;
    saber.trailPositions[pOff + 3] = tmpTip.x;
    saber.trailPositions[pOff + 4] = tmpTip.y;
    saber.trailPositions[pOff + 5] = tmpTip.z;

    const fade = Math.pow(1 - u, 1.45);
    saber.trailAlphas[i * 2] = fade * 0.28;
    saber.trailAlphas[i * 2 + 1] = fade;
  }

  saber.trailMaterial.uniforms.uGain!.value = gain;
  (saber.trailMesh.geometry.getAttribute("position") as BufferAttribute).needsUpdate = true;
  (saber.trailMesh.geometry.getAttribute("aAlpha") as BufferAttribute).needsUpdate = true;
  saber.trailMesh.visible = true;
}

interface DarkLightningSystem {
  mesh: Mesh;
  positions: Float32Array;
  colors: Float32Array;
  light: PointLight;
  jitterTimer: number;
}

function createDarkLightning(scene: Scene): DarkLightningSystem {
  const segCount = LIGHTNING_BOLTS * LIGHTNING_SEGMENTS;
  const positions = new Float32Array(segCount * 4 * 3);
  const colors = new Float32Array(segCount * 4 * 3);
  const indices: number[] = [];
  for (let i = 0; i < segCount; i += 1) {
    const v = i * 4;
    indices.push(v, v + 1, v + 2, v, v + 2, v + 3);
    const isCore = i % 2 === 0;
    const r = isCore ? 3.8 : 2.1;
    const g = isCore ? 2.8 : 0.48;
    const b = isCore ? 4.8 : 4.6;
    for (let k = 0; k < 4; k += 1) {
      const cOff = (v + k) * 3;
      colors[cOff] = r;
      colors[cOff + 1] = g;
      colors[cOff + 2] = b;
    }
  }
  const geo = new BufferGeometry();
  geo.setAttribute("position", new BufferAttribute(positions, 3));
  geo.setAttribute("color", new BufferAttribute(colors, 3));
  geo.setIndex(indices);
  const mat = new MeshBasicMaterial({
    vertexColors: true,
    transparent: true,
    opacity: 0.95,
    blending: AdditiveBlending,
    depthWrite: false,
    side: DoubleSide,
    toneMapped: false,
  });
  const mesh = new Mesh(geo, mat);
  mesh.visible = false;
  mesh.frustumCulled = false;
  scene.add(mesh);

  const light = new PointLight(0xd040ff, 0, 5.6, 1.4);
  scene.add(light);
  return { mesh, positions, colors, light, jitterTimer: 0 };
}

const lDir = new Vector3();
const lToCam = new Vector3();
const lSide = new Vector3();

function updateDarkLightning(
  sys: DarkLightningSystem,
  active: boolean,
  start: Vector3,
  end: Vector3,
  camPos: Vector3,
  dt: number,
): void {
  if (!active) {
    sys.mesh.visible = false;
    sys.light.intensity = Math.max(0, sys.light.intensity - dt * 16);
    return;
  }

  sys.mesh.visible = true;
  sys.light.position.lerpVectors(start, end, 0.5);
  sys.light.intensity = 4.6 + Math.random() * 2.8;

  sys.jitterTimer -= dt;
  if (sys.jitterTimer > 0) return;
  sys.jitterTimer = 0.032;

  let vOff = 0;
  for (let b = 0; b < LIGHTNING_BOLTS; b += 1) {
    const spread = 0.16 + b * 0.055;
    const width = b % 2 === 0 ? 0.006 : 0.012;
    let px = start.x;
    let py = start.y;
    let pz = start.z;
    for (let s = 1; s <= LIGHTNING_SEGMENTS; s += 1) {
      const t = s / LIGHTNING_SEGMENTS;
      const arc = Math.sin(t * Math.PI);
      const nx =
        start.x + (end.x - start.x) * t + (s < LIGHTNING_SEGMENTS ? (Math.random() - 0.5) * spread * arc : 0);
      const ny =
        start.y + (end.y - start.y) * t + (s < LIGHTNING_SEGMENTS ? (Math.random() - 0.5) * spread * 1.5 * arc : 0);
      const nz =
        start.z + (end.z - start.z) * t + (s < LIGHTNING_SEGMENTS ? (Math.random() - 0.5) * spread * arc : 0);

      lDir.set(nx - px, ny - py, nz - pz);
      if (lDir.lengthSq() < 1e-6) lDir.set(1, 0, 0);
      lDir.normalize();
      lToCam.set(camPos.x - (px + nx) * 0.5, camPos.y - (py + ny) * 0.5, camPos.z - (pz + nz) * 0.5).normalize();
      lSide.crossVectors(lDir, lToCam).normalize().multiplyScalar(width);

      sys.positions[vOff] = px + lSide.x;
      sys.positions[vOff + 1] = py + lSide.y;
      sys.positions[vOff + 2] = pz + lSide.z;
      sys.positions[vOff + 3] = px - lSide.x;
      sys.positions[vOff + 4] = py - lSide.y;
      sys.positions[vOff + 5] = pz - lSide.z;
      sys.positions[vOff + 6] = nx - lSide.x;
      sys.positions[vOff + 7] = ny - lSide.y;
      sys.positions[vOff + 8] = nz - lSide.z;
      sys.positions[vOff + 9] = nx + lSide.x;
      sys.positions[vOff + 10] = ny + lSide.y;
      sys.positions[vOff + 11] = nz + lSide.z;
      vOff += 12;

      px = nx;
      py = ny;
      pz = nz;
    }
  }
  (sys.mesh.geometry.getAttribute("position") as BufferAttribute).needsUpdate = true;
}

interface SolarBeamSystem {
  group: Group;
  chargeOrb: Mesh;
  chargeOrbMat: ShaderMaterial;
  chargeHalo: Mesh;
  chargeHaloMat: MeshBasicMaterial;
  chargeMotes: Points;
  moteBaseDirs: Float32Array;
  motePhases: Float32Array;
  moteTexture: CanvasTexture | null;
  beamCore: Mesh;
  beamCoreMat: MeshBasicMaterial;
  beamSheath: Mesh;
  beamSheathMat: ShaderMaterial;
  rings: Mesh[];
  ringMat: MeshBasicMaterial;
  arcMesh: Mesh;
  arcPositions: Float32Array;
  arcMat: MeshBasicMaterial;
  impactFlare: Sprite;
  impactFlareMat: SpriteMaterial;
  scorch: Mesh;
  scorchMat: MeshBasicMaterial;
  light: PointLight;
  dispose(): void;
}

function createSolarOrbShader(): ShaderMaterial {
  return new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    toneMapped: false,
    uniforms: {
      uTime: { value: 0 },
      uPower: { value: 0 },
    },
    vertexShader: `
      varying vec3 vNormalV;
      varying vec3 vViewPos;
      void main() {
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vNormalV = normalize(normalMatrix * normal);
        vViewPos = -mvPos.xyz;
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uPower;
      varying vec3 vNormalV;
      varying vec3 vViewPos;
      void main() {
        float ndotv = abs(dot(normalize(vNormalV), normalize(vViewPos)));
        float core = pow(ndotv, 1.4);
        float rim = pow(1.0 - ndotv, 2.0) * 0.9;
        float pulse = 0.88 + 0.12 * sin(uTime * 34.0);
        vec3 inner = vec3(3.4, 2.9, 1.5);
        vec3 gold = vec3(2.8, 1.45, 0.04);
        vec3 col = mix(gold, inner, core) * pulse * uPower;
        float alpha = clamp((core * 0.92 + rim * 0.55) * uPower, 0.0, 1.0);
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

function createSolarBeamSheathShader(): ShaderMaterial {
  return new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    side: DoubleSide,
    toneMapped: false,
    uniforms: {
      uTime: { value: 0 },
      uPower: { value: 0 },
    },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vNormalV;
      varying vec3 vViewPos;
      void main() {
        vUv = uv;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vNormalV = normalize(normalMatrix * normal);
        vViewPos = -mvPos.xyz;
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uPower;
      varying vec2 vUv;
      varying vec3 vNormalV;
      varying vec3 vViewPos;
      void main() {
        float ndotv = abs(dot(normalize(vNormalV), normalize(vViewPos)));
        float flow = 0.72 + 0.28 * sin(vUv.y * 28.0 - uTime * 32.0 + sin(vUv.x * 12.56 + uTime * 10.0) * 0.6);
        float edge = pow(ndotv, 1.15);
        float ends = smoothstep(0.0, 0.08, vUv.y) * (1.0 - smoothstep(0.92, 1.0, vUv.y));
        vec3 outer = vec3(2.4, 0.95, 0.01);
        vec3 mid = vec3(3.1, 2.05, 0.18);
        vec3 col = mix(outer, mid, edge) * flow * uPower;
        float alpha = clamp((edge * 0.72 + 0.18 * (1.0 - ndotv)) * ends * uPower, 0.0, 1.0);
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

function createSolarBeam(scene: Scene, starTexture: CanvasTexture | null): SolarBeamSystem {
  const group = new Group();
  group.visible = false;
  scene.add(group);

  const chargeOrbGeo = new SphereGeometry(0.072, 18, 14);
  const chargeOrbMat = createSolarOrbShader();
  const chargeOrb = new Mesh(chargeOrbGeo, chargeOrbMat);
  group.add(chargeOrb);

  const chargeHaloGeo = new SphereGeometry(0.15, 16, 12);
  const chargeHaloMat = new MeshBasicMaterial({
    color: new Color(2.1, 1.15, 0.02),
    transparent: true,
    opacity: 0,
    blending: AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  const chargeHalo = new Mesh(chargeHaloGeo, chargeHaloMat);
  group.add(chargeHalo);

  const motePositions = new Float32Array(SOLAR_CHARGE_MOTES * 3);
  const moteBaseDirs = new Float32Array(SOLAR_CHARGE_MOTES * 3);
  const motePhases = new Float32Array(SOLAR_CHARGE_MOTES);
  for (let i = 0; i < SOLAR_CHARGE_MOTES; i += 1) {
    const theta = Math.random() * Math.PI * 2;
    const phi = Math.acos(2 * Math.random() - 1);
    moteBaseDirs[i * 3] = Math.sin(phi) * Math.cos(theta);
    moteBaseDirs[i * 3 + 1] = Math.cos(phi);
    moteBaseDirs[i * 3 + 2] = Math.sin(phi) * Math.sin(theta);
    motePhases[i] = Math.random();
  }
  const moteGeo = new BufferGeometry();
  moteGeo.setAttribute("position", new BufferAttribute(motePositions, 3));
  const moteTexture = createEmberTexture();
  const moteMat = new PointsMaterial({
    size: 0.075,
    color: new Color(3.6, 2.7, 0.55),
    map: moteTexture ?? undefined,
    transparent: true,
    opacity: 0,
    blending: AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  const chargeMotes = new Points(moteGeo, moteMat);
  chargeMotes.frustumCulled = false;
  group.add(chargeMotes);

  // Unit cylinders along Y oriented from beamStart -> beamEnd at runtime.
  const beamCoreGeo = new CylinderGeometry(0.042, 0.048, 1, 16, 1, true);
  const beamCoreMat = new MeshBasicMaterial({
    color: new Color(3.4, 2.85, 1.25),
    transparent: true,
    opacity: 0,
    blending: AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  const beamCore = new Mesh(beamCoreGeo, beamCoreMat);
  group.add(beamCore);

  const beamSheathGeo = new CylinderGeometry(0.105, 0.125, 1, 20, 8, true);
  const beamSheathMat = createSolarBeamSheathShader();
  const beamSheath = new Mesh(beamSheathGeo, beamSheathMat);
  group.add(beamSheath);

  const ringGeo = new RingGeometry(0.095, 0.145, 28);
  const ringMat = new MeshBasicMaterial({
    color: new Color(3.0, 2.0, 0.12),
    transparent: true,
    opacity: 0,
    blending: AdditiveBlending,
    side: DoubleSide,
    depthWrite: false,
    toneMapped: false,
  });
  const rings: Mesh[] = [];
  for (let i = 0; i < SOLAR_RING_COUNT; i += 1) {
    const r = new Mesh(ringGeo, ringMat);
    group.add(r);
    rings.push(r);
  }

  // Golden spiral ribbon arcs crackling around the beam shaft.
  const arcPositions = new Float32Array(SOLAR_ARC_SEGMENTS * 4 * 3);
  const arcIndices: number[] = [];
  for (let i = 0; i < SOLAR_ARC_SEGMENTS; i += 1) {
    const v = i * 4;
    arcIndices.push(v, v + 1, v + 2, v, v + 2, v + 3);
  }
  const arcGeo = new BufferGeometry();
  arcGeo.setAttribute("position", new BufferAttribute(arcPositions, 3));
  arcGeo.setIndex(arcIndices);
  const arcMat = new MeshBasicMaterial({
    color: new Color(4.2, 3.3, 0.65),
    transparent: true,
    opacity: 0,
    blending: AdditiveBlending,
    side: DoubleSide,
    depthWrite: false,
    toneMapped: false,
  });
  const arcMesh = new Mesh(arcGeo, arcMat);
  arcMesh.frustumCulled = false;
  group.add(arcMesh);

  const impactFlareMat = new SpriteMaterial({
    map: starTexture ?? undefined,
    color: new Color(3.2, 2.3, 0.45),
    transparent: true,
    opacity: 0,
    blending: AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  const impactFlare = new Sprite(impactFlareMat);
  group.add(impactFlare);

  const scorchGeo = new PlaneGeometry(1.6, 0.72);
  const scorchMat = new MeshBasicMaterial({
    map: moteTexture ?? undefined,
    color: new Color(2.8, 1.8, 0.14),
    transparent: true,
    opacity: 0,
    blending: AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  const scorch = new Mesh(scorchGeo, scorchMat);
  scorch.rotation.x = -Math.PI / 2;
  scorch.position.y = 0.012;
  group.add(scorch);

  const light = new PointLight(0xffcb2b, 0, 8.2, 1.28);
  group.add(light);

  return {
    group,
    chargeOrb,
    chargeOrbMat,
    chargeHalo,
    chargeHaloMat,
    chargeMotes,
    moteBaseDirs,
    motePhases,
    moteTexture,
    beamCore,
    beamCoreMat,
    beamSheath,
    beamSheathMat,
    rings,
    ringMat,
    arcMesh,
    arcPositions,
    arcMat,
    impactFlare,
    impactFlareMat,
    scorch,
    scorchMat,
    light,
    dispose() {
      chargeOrbGeo.dispose();
      chargeOrbMat.dispose();
      chargeHaloGeo.dispose();
      chargeHaloMat.dispose();
      moteGeo.dispose();
      moteMat.dispose();
      moteTexture?.dispose();
      beamCoreGeo.dispose();
      beamCoreMat.dispose();
      beamSheathGeo.dispose();
      beamSheathMat.dispose();
      ringGeo.dispose();
      ringMat.dispose();
      arcGeo.dispose();
      arcMat.dispose();
      impactFlareMat.dispose();
      scorchGeo.dispose();
      scorchMat.dispose();
    },
  };
}

const sbDir = new Vector3();
const sbMid = new Vector3();
const sbToCam = new Vector3();
const sbSide = new Vector3();
const sbUp = new Vector3(0, 1, 0);
const sbZ = new Vector3(0, 0, 1);

function updateSolarBeam(
  sys: SolarBeamSystem,
  mode: "off" | "charge" | "fire",
  start: Vector3,
  end: Vector3,
  chargeFrac: number,
  fireFrac: number,
  isClash: boolean,
  camPos: Vector3,
  clock: number,
): void {
  if (mode === "off") {
    sys.group.visible = false;
    sys.light.intensity = 0;
    return;
  }

  sys.group.visible = true;
  sys.chargeOrb.position.copy(start);
  sys.chargeHalo.position.copy(start);
  sys.chargeOrbMat.uniforms.uTime!.value = clock;
  sys.beamSheathMat.uniforms.uTime!.value = clock;

  const mp = sys.chargeMotes.geometry.getAttribute("position") as BufferAttribute;
  const moteMat = sys.chargeMotes.material as PointsMaterial;

  if (mode === "charge") {
    const p = clamp(chargeFrac, 0, 1);
    const pulse = 0.88 + 0.12 * Math.sin(clock * 46);
    const s = (0.35 + p * 0.72) * pulse;
    sys.chargeOrb.scale.setScalar(s);
    sys.chargeHalo.scale.setScalar(s * 1.15);
    sys.chargeOrbMat.uniforms.uPower!.value = 0.45 + p * 0.75;
    sys.chargeHaloMat.opacity = 0.2 + p * 0.32;
    sys.chargeOrb.visible = true;
    sys.chargeHalo.visible = true;

    for (let i = 0; i < SOLAR_CHARGE_MOTES; i += 1) {
      const cyc = (clock * 1.9 + sys.motePhases[i]!) % 1;
      const rad = (1 - cyc) * (0.68 + p * 0.25);
      mp.setXYZ(
        i,
        start.x + sys.moteBaseDirs[i * 3]! * rad,
        start.y + sys.moteBaseDirs[i * 3 + 1]! * rad,
        start.z + sys.moteBaseDirs[i * 3 + 2]! * rad,
      );
    }
    mp.needsUpdate = true;
    moteMat.opacity = 0.35 + p * 0.6;
    sys.chargeMotes.visible = true;

    sys.beamCore.visible = false;
    sys.beamSheath.visible = false;
    sys.arcMesh.visible = false;
    sys.impactFlare.visible = false;
    sys.scorch.visible = false;
    for (const r of sys.rings) r.visible = false;

    sys.light.position.copy(start);
    sys.light.intensity = 1.6 + p * 3.1;
    return;
  }

  // Fire mode: crisp golden plasma beam stretching start -> end!
  const power = clamp(fireFrac, 0, 1);
  const pulse = 0.92 + 0.08 * Math.sin(clock * 54);
  sbDir.subVectors(end, start);
  const len = Math.max(0.25, sbDir.length());
  sbDir.normalize();
  sbMid.lerpVectors(start, end, 0.5);

  sys.chargeOrb.visible = true;
  sys.chargeHalo.visible = true;
  sys.chargeOrb.scale.setScalar((0.85 + power * 0.3) * pulse);
  sys.chargeHalo.scale.setScalar((0.92 + power * 0.36) * pulse);
  sys.chargeOrbMat.uniforms.uPower!.value = 0.95 * power;
  sys.chargeHaloMat.opacity = 0.36 * power;
  sys.chargeMotes.visible = false;
  moteMat.opacity = 0;

  sys.beamCore.visible = true;
  sys.beamCore.position.copy(sbMid);
  sys.beamCore.quaternion.setFromUnitVectors(sbUp, sbDir);
  sys.beamCore.scale.set(0.75 + power * 0.4 * pulse, len, 0.75 + power * 0.4 * pulse);
  sys.beamCoreMat.opacity = 0.92 * power;

  sys.beamSheath.visible = true;
  sys.beamSheath.position.copy(sbMid);
  sys.beamSheath.quaternion.setFromUnitVectors(sbUp, sbDir);
  sys.beamSheath.scale.set(0.8 + power * 0.45 * pulse, len, 0.8 + power * 0.45 * pulse);
  sys.beamSheathMat.uniforms.uPower!.value = 0.95 * power;

  sys.ringMat.opacity = 0.92 * power;
  for (let i = 0; i < SOLAR_RING_COUNT; i += 1) {
    const r = sys.rings[i]!;
    r.visible = true;
    const t = (clock * 2.4 + i / SOLAR_RING_COUNT) % 1;
    r.position.lerpVectors(start, end, t);
    r.quaternion.setFromUnitVectors(sbZ, sbDir);
    const rs = (0.72 + Math.sin(t * Math.PI) * 0.62) * (0.68 + power * 0.42);
    r.scale.setScalar(rs);
  }

  // Golden spiral ribbon arc running down the beam
  sys.arcMesh.visible = true;
  sys.arcMat.opacity = 0.9 * power;
  let vOff = 0;
  let px = start.x;
  let py = start.y;
  let pz = start.z;
  for (let s = 1; s <= SOLAR_ARC_SEGMENTS; s += 1) {
    const t = s / SOLAR_ARC_SEGMENTS;
    const env = Math.sin(t * Math.PI);
    const spin = t * 14 - clock * 26;
    const amp = 0.16 * env * power;
    const nx = start.x + (end.x - start.x) * t;
    const ny = start.y + (end.y - start.y) * t + Math.sin(spin) * amp;
    const nz = start.z + (end.z - start.z) * t + Math.cos(spin) * amp;

    sbToCam.set(camPos.x - (px + nx) * 0.5, camPos.y - (py + ny) * 0.5, camPos.z - (pz + nz) * 0.5).normalize();
    sbSide.crossVectors(sbDir, sbToCam).normalize().multiplyScalar(0.016 * power);

    sys.arcPositions[vOff] = px + sbSide.x;
    sys.arcPositions[vOff + 1] = py + sbSide.y;
    sys.arcPositions[vOff + 2] = pz + sbSide.z;
    sys.arcPositions[vOff + 3] = px - sbSide.x;
    sys.arcPositions[vOff + 4] = py - sbSide.y;
    sys.arcPositions[vOff + 5] = pz - sbSide.z;
    sys.arcPositions[vOff + 6] = nx - sbSide.x;
    sys.arcPositions[vOff + 7] = ny - sbSide.y;
    sys.arcPositions[vOff + 8] = nz - sbSide.z;
    sys.arcPositions[vOff + 9] = nx + sbSide.x;
    sys.arcPositions[vOff + 10] = ny + sbSide.y;
    sys.arcPositions[vOff + 11] = nz + sbSide.z;
    vOff += 12;
    px = nx;
    py = ny;
    pz = nz;
  }
  (sys.arcMesh.geometry.getAttribute("position") as BufferAttribute).needsUpdate = true;

  sys.impactFlare.visible = true;
  sys.impactFlare.position.copy(end);
  const fSize = (isClash ? 0.72 : 0.58) * power * pulse;
  sys.impactFlare.scale.set(fSize, fSize, 1);
  sys.impactFlareMat.opacity = 0.88 * power;

  sys.scorch.visible = true;
  sys.scorch.position.set(sbMid.x, 0.012, sbMid.z);
  sys.scorch.scale.set(Math.max(1, len * 0.92), 0.64 + power * 0.35, 1);
  sys.scorchMat.opacity = 0.38 * power;

  sys.light.position.copy(sbMid);
  sys.light.intensity = (isClash ? 5.4 : 4.6) * power * pulse;
}

interface SparkStreakSystem {
  mesh: Mesh;
  positions: Float32Array;
  colors: Float32Array;
  px: Float32Array;
  py: Float32Array;
  pz: Float32Array;
  vx: Float32Array;
  vy: Float32Array;
  vz: Float32Array;
  cr: Float32Array;
  cg: Float32Array;
  cb: Float32Array;
  ages: Float32Array;
  lifetimes: Float32Array;
  cursor: number;
}

function createSparkStreaks(scene: Scene): SparkStreakSystem {
  const positions = new Float32Array(SPARK_COUNT * 4 * 3);
  const colors = new Float32Array(SPARK_COUNT * 4 * 3);
  const indices: number[] = [];
  for (let i = 0; i < SPARK_COUNT; i += 1) {
    const v = i * 4;
    indices.push(v, v + 1, v + 2, v, v + 2, v + 3);
  }
  const geo = new BufferGeometry();
  geo.setAttribute("position", new BufferAttribute(positions, 3));
  geo.setAttribute("color", new BufferAttribute(colors, 3));
  geo.setIndex(indices);
  const mat = new MeshBasicMaterial({
    vertexColors: true,
    transparent: true,
    opacity: 1,
    blending: AdditiveBlending,
    depthWrite: false,
    side: DoubleSide,
    toneMapped: false,
  });
  const mesh = new Mesh(geo, mat);
  mesh.frustumCulled = false;
  scene.add(mesh);

  const ages = new Float32Array(SPARK_COUNT).fill(10);
  const lifetimes = new Float32Array(SPARK_COUNT).fill(0.24);
  return {
    mesh,
    positions,
    colors,
    px: new Float32Array(SPARK_COUNT),
    py: new Float32Array(SPARK_COUNT).fill(-99),
    pz: new Float32Array(SPARK_COUNT),
    vx: new Float32Array(SPARK_COUNT),
    vy: new Float32Array(SPARK_COUNT),
    vz: new Float32Array(SPARK_COUNT),
    cr: new Float32Array(SPARK_COUNT),
    cg: new Float32Array(SPARK_COUNT),
    cb: new Float32Array(SPARK_COUNT),
    ages,
    lifetimes,
    cursor: 0,
  };
}

function emitSparkStreaks(
  state: SparkStreakSystem,
  origin: Vector3,
  count: number,
  tint: "mixed" | "gold" | "lightning" = "mixed",
): void {
  for (let k = 0; k < count; k += 1) {
    const i = state.cursor % SPARK_COUNT;
    state.cursor += 1;
    state.px[i] = origin.x + (Math.random() - 0.5) * 0.04;
    state.py[i] = origin.y + (Math.random() - 0.5) * 0.04;
    state.pz[i] = origin.z + (Math.random() - 0.5) * 0.04;

    const theta = Math.random() * Math.PI * 2;
    const speed = 2.8 + Math.random() * 4.4;
    state.vx[i] = Math.cos(theta) * speed;
    state.vy[i] = Math.sin(theta) * speed * 0.8 + 1.1;
    state.vz[i] = (Math.random() - 0.5) * 2.4;

    state.ages[i] = 0;
    state.lifetimes[i] = 0.16 + Math.random() * 0.22;

    const pick = Math.random();
    if (tint === "lightning") {
      state.cr[i] = pick < 0.5 ? 3.8 : 2.9;
      state.cg[i] = pick < 0.5 ? 2.4 : 0.45;
      state.cb[i] = 4.2;
    } else if (tint === "gold") {
      state.cr[i] = 3.8;
      state.cg[i] = pick < 0.5 ? 3.4 : 2.1;
      state.cb[i] = pick < 0.5 ? 2.1 : 0.16;
    } else if (pick < 0.45) {
      state.cr[i] = 3.8;
      state.cg[i] = 3.5;
      state.cb[i] = 2.4;
    } else if (pick < 0.78) {
      state.cr[i] = 3.4;
      state.cg[i] = 2.1;
      state.cb[i] = 0.18;
    } else {
      state.cr[i] = 3.6;
      state.cg[i] = 0.36;
      state.cb[i] = 0.44;
    }
  }
}

function resetSparkStreaks(state: SparkStreakSystem): void {
  for (let i = 0; i < SPARK_COUNT; i += 1) {
    state.ages[i] = 10;
    state.py[i] = -99;
    const vOff = i * 12;
    for (let k = 0; k < 12; k += 1) {
      state.positions[vOff + k] = k % 3 === 1 ? -99 : 0;
      state.colors[vOff + k] = 0;
    }
  }
  (state.mesh.geometry.getAttribute("position") as BufferAttribute).needsUpdate = true;
  (state.mesh.geometry.getAttribute("color") as BufferAttribute).needsUpdate = true;
}

const sDir = new Vector3();
const sToCam = new Vector3();
const sSide = new Vector3();

function updateSparkStreaks(state: SparkStreakSystem, dt: number, camPos: Vector3): void {
  for (let i = 0; i < SPARK_COUNT; i += 1) {
    const vOff = i * 12;
    if (state.ages[i]! >= state.lifetimes[i]!) {
      state.positions[vOff + 1] = -99;
      state.positions[vOff + 4] = -99;
      state.positions[vOff + 7] = -99;
      state.positions[vOff + 10] = -99;
      continue;
    }
    state.ages[i]! += dt;
    state.vy[i]! -= 12.5 * dt;
    state.vx[i]! *= 0.985;
    state.vz[i]! *= 0.985;
    state.px[i]! += state.vx[i]! * dt;
    state.py[i]! += state.vy[i]! * dt;
    state.pz[i]! += state.vz[i]! * dt;

    if (state.py[i]! < FLOOR_Y && state.vy[i]! < 0) {
      state.py[i] = FLOOR_Y;
      state.vy[i] = -state.vy[i]! * 0.42;
      state.vx[i] = state.vx[i]! * 0.72;
      state.vz[i] = state.vz[i]! * 0.72;
    }

    const life = clamp(1 - state.ages[i]! / state.lifetimes[i]!, 0, 1);
    const speed = Math.hypot(state.vx[i]!, state.vy[i]!, state.vz[i]!);
    const tailLen = clamp(speed * 0.036, 0.04, 0.22);
    sDir.set(state.vx[i]!, state.vy[i]!, state.vz[i]!).normalize();
    sToCam.set(camPos.x - state.px[i]!, camPos.y - state.py[i]!, camPos.z - state.pz[i]!).normalize();
    sSide.crossVectors(sDir, sToCam).normalize().multiplyScalar(0.0085 * (0.4 + 0.6 * life));

    const hx = state.px[i]!;
    const hy = state.py[i]!;
    const hz = state.pz[i]!;
    const tx = hx - sDir.x * tailLen;
    const ty = hy - sDir.y * tailLen;
    const tz = hz - sDir.z * tailLen;

    state.positions[vOff] = hx + sSide.x;
    state.positions[vOff + 1] = hy + sSide.y;
    state.positions[vOff + 2] = hz + sSide.z;
    state.positions[vOff + 3] = hx - sSide.x;
    state.positions[vOff + 4] = hy - sSide.y;
    state.positions[vOff + 5] = hz - sSide.z;
    state.positions[vOff + 6] = tx - sSide.x * 0.3;
    state.positions[vOff + 7] = ty - sSide.y * 0.3;
    state.positions[vOff + 8] = tz - sSide.z * 0.3;
    state.positions[vOff + 9] = tx + sSide.x * 0.3;
    state.positions[vOff + 10] = ty + sSide.y * 0.3;
    state.positions[vOff + 11] = tz + sSide.z * 0.3;

    const hr = state.cr[i]! * life;
    const hg = state.cg[i]! * life;
    const hb = state.cb[i]! * life;
    state.colors[vOff] = hr;
    state.colors[vOff + 1] = hg;
    state.colors[vOff + 2] = hb;
    state.colors[vOff + 3] = hr;
    state.colors[vOff + 4] = hg;
    state.colors[vOff + 5] = hb;
    state.colors[vOff + 6] = hr * 0.1;
    state.colors[vOff + 7] = hg * 0.05;
    state.colors[vOff + 8] = hb * 0.05;
    state.colors[vOff + 9] = hr * 0.1;
    state.colors[vOff + 10] = hg * 0.05;
    state.colors[vOff + 11] = hb * 0.05;
  }
  (state.mesh.geometry.getAttribute("position") as BufferAttribute).needsUpdate = true;
  (state.mesh.geometry.getAttribute("color") as BufferAttribute).needsUpdate = true;
}

function createEmberTexture(): CanvasTexture | null {
  if (typeof document === "undefined") return null;
  const size = 32;
  const c = document.createElement("canvas");
  c.width = size;
  c.height = size;
  const ctx = c.getContext("2d");
  if (!ctx) return null;
  const half = size * 0.5;
  const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
  grad.addColorStop(0, "rgba(255,255,255,1)");
  grad.addColorStop(0.35, "rgba(255,255,255,0.65)");
  grad.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  return tex;
}

function createAmbientEmbers(scene: Scene): {
  points: Points;
  texture: CanvasTexture | null;
  baseY: Float32Array;
  phases: Float32Array;
} {
  const positions = new Float32Array(AMBIENT_EMBERS * 3);
  const colors = new Float32Array(AMBIENT_EMBERS * 3);
  const baseY = new Float32Array(AMBIENT_EMBERS);
  const phases = new Float32Array(AMBIENT_EMBERS);
  for (let i = 0; i < AMBIENT_EMBERS; i += 1) {
    const x = (Math.random() - 0.5) * 6.5;
    const y = 0.2 + Math.random() * 2.6;
    const z = -1.6 - Math.random() * 3.4;
    positions[i * 3] = x;
    positions[i * 3 + 1] = y;
    positions[i * 3 + 2] = z;
    baseY[i] = y;
    phases[i] = Math.random() * Math.PI * 2;
    const gold = x < 0;
    colors[i * 3] = gold ? 1.0 : 1.1;
    colors[i * 3 + 1] = gold ? 0.72 : 0.14;
    colors[i * 3 + 2] = gold ? 0.08 : 0.18;
  }
  const geo = new BufferGeometry();
  geo.setAttribute("position", new BufferAttribute(positions, 3));
  geo.setAttribute("color", new BufferAttribute(colors, 3));
  const texture = createEmberTexture();
  const mat = new PointsMaterial({
    size: 0.065,
    map: texture ?? undefined,
    vertexColors: true,
    transparent: true,
    opacity: 0.55,
    blending: AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  const points = new Points(geo, mat);
  scene.add(points);
  return { points, texture, baseY, phases };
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
    exposure: 0.92,
  });

  const scene = new Scene();
  scene.fog = new FogExp2(0x060b1c, 0.052);

  // Runtime half-float framebuffer completeness probe prevents blank canvas on unsupported GPUs.
  const hdrSamples = pickHdrComposerSamples(renderer);

  let pmrem: PMREMGenerator | null = null;
  let envRT: WebGLRenderTarget | null = null;
  let envScene: RoomEnvironment | null = null;
  if (hdrSamples !== null) {
    try {
      pmrem = new PMREMGenerator(renderer);
      envScene = new RoomEnvironment();
      envRT = pmrem.fromScene(envScene, 0.04);
      scene.environment = envRT.texture;
      scene.environmentIntensity = 0.28;
    } catch {
      envRT?.dispose();
      envRT = null;
      pmrem?.dispose();
      pmrem = null;
    } finally {
      envScene?.dispose();
    }
  }

  const camera = new PerspectiveCamera(CAMERA_FOV, width / height, 0.1, 45);
  camera.position.set(0, 1.12, 3.68);
  camera.lookAt(0, 1.04, 0);

  let composer: EffectComposer | null = null;
  let bloomPass: UnrealBloomPass | null = null;
  let outputPass: OutputPass | null = null;
  let composerRT: WebGLRenderTarget | null = null;
  const disposeComposer = () => {
    composer?.dispose();
    composer = null;
    outputPass?.dispose();
    outputPass = null;
    bloomPass?.dispose();
    bloomPass = null;
    composerRT?.dispose();
    composerRT = null;
  };
  let lastComposerDpr = Math.min(
    2,
    typeof window === "undefined" ? 1 : window.devicePixelRatio || 1,
  );
  if (hdrSamples !== null) {
    try {
      composerRT = new WebGLRenderTarget(
        Math.max(1, Math.round(width)),
        Math.max(1, Math.round(height)),
        {
          type: HalfFloatType,
          samples: hdrSamples,
        },
      );
      composer = new EffectComposer(renderer, composerRT);
      composer.setPixelRatio(lastComposerDpr);
      composer.addPass(new RenderPass(scene, camera));
      bloomPass = new UnrealBloomPass(new Vector2(width, height), 0.38, 0.38, 1.72);
      composer.addPass(bloomPass);
      outputPass = new OutputPass();
      composer.addPass(outputPass);
    } catch {
      disposeComposer();
    }
  }

  let lastComposerW = width;
  let lastComposerH = height;
  const syncComposerSize = () => {
    if (!composer) return;
    const w = Math.max(1, Math.round(canvas.clientWidth || container.clientWidth || FALLBACK_WIDTH));
    const h = Math.max(1, Math.round(canvas.clientHeight || container.clientHeight || FALLBACK_HEIGHT));
    const dpr = Math.min(2, typeof window === "undefined" ? 1 : window.devicePixelRatio || 1);
    if (w !== lastComposerW || h !== lastComposerH || dpr !== lastComposerDpr) {
      lastComposerW = w;
      lastComposerH = h;
      lastComposerDpr = dpr;
      composer.setPixelRatio(dpr);
      composer.setSize(w, h);
      bloomPass?.resolution.set(w, h);
    }
  };

  const renderScene = () => {
    syncComposerSize();
    if (composer) composer.render();
    else renderer.render(scene, camera);
  };

  const sky = createSkyDome();
  scene.add(sky.mesh);

  const farRidge = createMountainRidge(
    -8.4,
    24,
    [1.1, 1.9, 1.4, 2.75, 1.85, 3.2, 2.1, 1.5, 2.9, 2.25, 1.6, 2.55, 1.3],
    0x070d21,
  );
  scene.add(farRidge);

  const nearRidge = createMountainRidge(
    -5.4,
    18,
    [0.5, 1.15, 0.85, 1.75, 1.25, 0.95, 1.55, 1.05, 1.85, 1.2, 0.7],
    0x040712,
  );
  scene.add(nearRidge);

  const floorTex = createSlateFloorTextures();
  const floorGeo = new CylinderGeometry(3.4, 3.65, 0.12, 64);
  const floorMat = new MeshStandardMaterial({
    map: floorTex.map ?? undefined,
    roughnessMap: floorTex.roughnessMap ?? undefined,
    color: 0xffffff,
    roughness: 0.32,
    metalness: 0.38,
  });
  const floor = new Mesh(floorGeo, floorMat);
  floor.position.y = -0.06;
  scene.add(floor);

  const goldArcGeo = new RingGeometry(2.65, 2.69, 40, 1, Math.PI * 0.56, Math.PI * 0.88);
  const goldArcMat = new MeshBasicMaterial({
    color: new Color(1.9, 1.42, 0.12),
    side: DoubleSide,
    toneMapped: false,
  });
  const goldArc = new Mesh(goldArcGeo, goldArcMat);
  goldArc.rotation.x = -Math.PI / 2;
  goldArc.position.y = 0.004;
  scene.add(goldArc);

  const redArcGeo = new RingGeometry(2.65, 2.69, 40, 1, -Math.PI * 0.44, Math.PI * 0.88);
  const redArcMat = new MeshBasicMaterial({
    color: new Color(2.1, 0.14, 0.22),
    side: DoubleSide,
    toneMapped: false,
  });
  const redArc = new Mesh(redArcGeo, redArcMat);
  redArc.rotation.x = -Math.PI / 2;
  redArc.position.y = 0.004;
  scene.add(redArc);

  const rig = addSunlitLightingRig(scene, {
    hemi: { skyColor: 0xaecbff, groundColor: 0x161c30, intensity: 0.44 },
    key: { color: 0xfff4df, intensity: 0.85, position: [0.3, 3.4, 3.8] },
    rim: { color: 0xffc800, intensity: 1.15, position: [-2.8, 2.2, -1.5] },
    fill: { color: 0xff1e38, intensity: 1.05, position: [2.8, 1.9, -1.4] },
  });

  const shadowTexture = createContactShadowTexture();
  const shadowGeo = new PlaneGeometry(1.1, 0.88);
  const shadowMat = new MeshBasicMaterial({
    map: shadowTexture ?? undefined,
    transparent: true,
    opacity: shadowTexture ? 0.85 : 0,
    depthWrite: false,
  });
  const rayShadow = new Mesh(shadowGeo, shadowMat);
  rayShadow.rotation.x = -Math.PI / 2;
  rayShadow.position.set(-DUEL_HALF_SPAN, 0.006, 0);
  scene.add(rayShadow);

  const pimpShadow = new Mesh(shadowGeo, shadowMat);
  pimpShadow.rotation.x = -Math.PI / 2;
  pimpShadow.position.set(DUEL_HALF_SPAN, 0.006, 0);
  scene.add(pimpShadow);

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

  const waveGeo = new RingGeometry(0.06, 0.095, 36);
  const waveMat = new MeshBasicMaterial({
    color: new Color(3.2, 2.6, 1.2),
    transparent: true,
    opacity: 0,
    blending: AdditiveBlending,
    side: DoubleSide,
    depthWrite: false,
    toneMapped: false,
  });
  const shockwave = new Mesh(waveGeo, waveMat);
  shockwave.visible = false;
  scene.add(shockwave);

  const clashLight = new PointLight(0xfff4c4, 0, 6.2, 1.35);
  scene.add(clashLight);

  const sparks = createSparkStreaks(scene);
  const lightning = createDarkLightning(scene);
  const solarBeam = createSolarBeam(scene, starTexture);
  const embers = createAmbientEmbers(scene);

  const disposeStaticArena = () => {
    disposeObject(sky.mesh);
    disposeObject(farRidge);
    disposeObject(nearRidge);
    disposeObject(floor);
    disposeObject(goldArc);
    disposeObject(redArc);
    disposeObject(shockwave);
    shadowGeo.dispose();
    disposeMaterial(shadowMat);
    clashMat.dispose();
    starTexture?.dispose();
    sparks.mesh.geometry.dispose();
    disposeMaterial(sparks.mesh.material as MeshBasicMaterial);
    lightning.mesh.geometry.dispose();
    disposeMaterial(lightning.mesh.material as MeshBasicMaterial);
    solarBeam.dispose();
    embers.points.geometry.dispose();
    disposeMaterial(embers.points.material as PointsMaterial);
    embers.texture?.dispose();
    disposeComposer();
    envRT?.dispose();
    pmrem?.dispose();
    renderer.dispose();
  };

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
    disposeStaticArena();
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

  const ALL_CLIPS: FighterClipName[] = [
    "Idle",
    "SlashFlurry",
    "CrossSlash",
    "BladeDance",
    "LungeThrust",
    "StrikeCombo",
    "StrikeHeavy",
    "WhirlwindSlash",
    "SpinAttack",
    "JumpSlash",
    "SolarBeam",
    "GroundSlam",
    "ThrustSlash",
    "DarkCast",
    "Parry",
    "TwoHandParry",
    "RollDodge",
    "HitStagger",
    "BeamBlast",
    "SaberLock",
  ];

  const buildActions = (mixer: AnimationMixer, animations: typeof lightGltf.animations) => {
    const map = new Map<FighterClipName, AnimationAction>();
    for (const name of ALL_CLIPS) {
      const clip = animations.find((c) => c.name === name);
      if (!clip) continue;
      const action = mixer.clipAction(clip);
      if (name === "Idle" || name === "SaberLock") {
        action.setLoop(LoopRepeat, Infinity);
      } else {
        action.setLoop(LoopOnce, 1);
        action.clampWhenFinished = true;
      }
      map.set(name, action);
    }
    if (!map.has("Idle") && animations[0]) {
      const fallback = mixer.clipAction(animations[0]);
      fallback.setLoop(LoopRepeat, Infinity);
      map.set("Idle", fallback);
    }
    return map;
  };

  const rayActions = buildActions(rayMixer, lightGltf.animations);
  const pimpActions = buildActions(pimpMixer, darkGltf.animations);

  const raySaber = createSaberRig("light", scene, RAY_CALIB);
  const pimpSaber = createSaberRig("dark", scene, PIMP_CALIB);

  const rayHand = findBone(rayRoot, /mixamorig:?righthand$/i);
  const rayLeftHand = findBone(rayRoot, /mixamorig:?lefthand$/i);
  const pimpHand = findBone(pimpRoot, /mixamorig:?righthand$/i);
  const pimpLeftHand = findBone(pimpRoot, /mixamorig:?lefthand$/i);
  const pimpSpine = findBone(pimpRoot, /mixamorig:?spine2$/i);
  const rayHips = findBone(rayRoot, /mixamorig:?hips$/i);
  const pimpHips = findBone(pimpRoot, /mixamorig:?hips$/i);
  (rayHand ?? rayRoot).add(raySaber.group);
  (pimpHand ?? pimpRoot).add(pimpSaber.group);

  let rayCurrent: AnimationAction | null = null;
  let pimpCurrent: AnimationAction | null = null;

  const playClip = (
    who: DuelSide,
    name: FighterClipName,
    fade = 0.14,
    timeOffset = 0,
    speed = 1.0,
  ): number => {
    const map = who === "light" ? rayActions : pimpActions;
    const next = map.get(name) ?? map.get("Idle");
    if (!next) return 1.5;
    const prev = who === "light" ? rayCurrent : pimpCurrent;
    next.reset();
    next.time = timeOffset;
    next.timeScale = speed;
    next.enabled = true;
    next.setEffectiveWeight(1);
    next.play();
    if (prev && prev !== next) {
      prev.crossFadeTo(next, fade, false);
    }
    if (who === "light") rayCurrent = next;
    else pimpCurrent = next;
    return next.getClip().duration / Math.max(0.25, speed);
  };

  let activeSide: DuelSide = options.initialSide ?? "light";
  let paused = false;
  let reducedMotion = Boolean(options.initialReducedMotion);
  let simClock = 0;
  let exchangePhase: "idle" | "exchange" | "lock" = reducedMotion ? "lock" : "idle";
  let exchangeElapsed = 0;
  let exchangeDuration = 0.35;
  let impactCursor = 0;
  let scaledImpactTimes: number[] = [];
  let clashPlan: CombatActionPlan | null = null;
  let autoStep = 0;
  const playerMoveCounts: Record<string, number> = {};
  const autoMoveCounts: Record<string, number> = {};
  let clashCount = 0;

  let hitstopTimer = 0;
  let clashFlash = 0;
  let shockwaveAge = 10;
  let camShake = 0;
  let camX = activeSide === "light" ? -0.18 : 0.18;
  let lookX = activeSide === "light" ? -0.05 : 0.05;
  let camZ = 3.68;
  let camFov = CAMERA_FOV;
  let rayX = -DUEL_HALF_SPAN;
  let pimpX = DUEL_HALF_SPAN;
  let rayKnockback = 0;
  let pimpKnockback = 0;
  let rayBladeVis = 1;
  let clashBalance = 0;
  let pointerX = 0;
  let pointerY = 0;
  let lightBias = activeSide === "light" ? 1 : 0;

  const rayBaseWorld = new Vector3();
  const rayTipWorld = new Vector3();
  const pimpBaseWorld = new Vector3();
  const pimpTipWorld = new Vector3();
  const rayHipsWorld = new Vector3();
  const pimpHipsWorld = new Vector3();
  const rayLeftWorld = new Vector3();
  const rayRightWorld = new Vector3();
  const rayHandsMid = new Vector3();
  const pimpChestWorld = new Vector3();
  const pimpCastWorld = new Vector3();
  const rayBladeMid = new Vector3();
  const clashOrbWorld = new Vector3();

  const fireClashImpact = (
    midpoint: Vector3,
    heavy: boolean,
    tint: "mixed" | "gold" | "lightning" = "mixed",
  ) => {
    clashFlash = 1.0;
    shockwaveAge = 0;
    shockwave.position.copy(midpoint);
    shockwave.lookAt(camera.position);
    if (tint === "lightning") waveMat.color.setRGB(3.1, 0.45, 4.2);
    else if (tint === "gold") waveMat.color.setRGB(3.6, 2.8, 0.35);
    else waveMat.color.setRGB(3.2, 2.6, 1.2);
    shockwave.visible = true;
    clashSprite.position.copy(midpoint);
    clashLight.position.copy(midpoint);
    emitSparkStreaks(sparks, midpoint, heavy ? 36 : 24, tint);
    hitstopTimer = heavy ? 0.07 : 0.05;
    camShake = heavy ? 0.036 : 0.024;
  };

  const startExchange = (plan: CombatActionPlan, isPlayer: boolean) => {
    clashPlan = plan;
    exchangePhase = "exchange";
    exchangeElapsed = 0;
    impactCursor = 0;
    if (plan.special === "beam-clash") clashBalance = 0;
    if (plan.special === "light-surge" || plan.special === "beam-clash") {
      rayBladeVis = 0;
    }
    const fade = isPlayer ? 0.08 : 0.12;
    const atkDur = playClip(plan.attacker, plan.attackerClip, fade, 0, plan.playbackScale);
    const defDur = playClip(plan.defender, plan.defenderClip, fade, 0, plan.playbackScale);
    if (plan.special === "light-surge") {
      // Trim trailing crouch-down so the Solar Beam ends right after the heroic full-thrust blast.
      exchangeDuration = 2.38;
    } else if (plan.special === "beam-clash") {
      exchangeDuration = 2.85;
    } else {
      // Let both clips play within the exchange duration cap.
      exchangeDuration = clamp(Math.max(atkDur, defDur), 1.05, 4.2);
    }
    scaledImpactTimes =
      plan.special === "light-surge"
        ? [...plan.impactTimes]
        : plan.impactTimes
            .map((t) => t / plan.playbackScale)
            .filter((t) => t < exchangeDuration - 0.1);
    if (isPlayer) {
      clashCount += 1;
      options.onClashCount?.(clashCount);
    }
  };

  const startBeamClash = (isPlayer: boolean) => {
    startExchange(
      {
        attacker: "light",
        defender: "dark",
        attackerClip: "SolarBeam",
        defenderClip: "DarkCast",
        playbackScale: 1.0,
        impactTimes: [0.82, 1.35, 1.9, 2.4],
        special: "beam-clash",
      },
      isPlayer,
    );
  };

  const enterLockPose = (duration: number, staticPose = false) => {
    exchangePhase = "lock";
    exchangeElapsed = 0;
    exchangeDuration = duration;
    clashPlan = null;
    scaledImpactTimes = [];
    playClip("light", "SaberLock", staticPose ? 0 : 0.16, staticPose ? 0.5 : 0, 1.0);
    playClip("dark", "SaberLock", staticPose ? 0 : 0.16, staticPose ? 0.5 : 0, 1.0);
  };

  const returnToIdle = (duration = 0.6) => {
    exchangePhase = "idle";
    exchangeElapsed = 0;
    exchangeDuration = duration;
    clashPlan = null;
    scaledImpactTimes = [];
    playClip("light", "Idle", 0.22, 0, 1.0);
    playClip("dark", "Idle", 0.22, 0, 1.0);
  };

  if (reducedMotion) {
    enterLockPose(999, true);
    rayMixer.update(0.01);
    pimpMixer.update(0.01);
  } else {
    playClip("light", "Idle", 0, 0, 1.0);
    playClip("dark", "Idle", 0, 0, 1.0);
  }

  const onPointerMove = (e: PointerEvent) => {
    if (reducedMotion || paused) return;
    const rect = container.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    pointerX = ((e.clientX - rect.left) / rect.width - 0.5) * 2;
    pointerY = ((e.clientY - rect.top) / rect.height - 0.5) * 2;
  };
  const onPointerLeave = () => {
    pointerX = 0;
    pointerY = 0;
  };
  container.addEventListener("pointermove", onPointerMove, { passive: true });
  container.addEventListener("pointerleave", onPointerLeave, { passive: true });

  const updatePositionsAndEffects = (dt: number, staticPose = false) => {
    // Independent attacker lunges & defender knockback slides for grounded combat weight.
    let targetRayX = -DUEL_HALF_SPAN;
    let targetPimpX = DUEL_HALF_SPAN;
    if (exchangePhase === "lock") {
      targetRayX = -0.74;
      targetPimpX = 0.74;
    } else if (exchangePhase === "exchange" && clashPlan) {
      if (clashPlan.special === "light-surge" || clashPlan.special === "beam-clash") {
        targetRayX = -1.04;
        targetPimpX = clashPlan.special === "beam-clash" ? 1.04 : 0.96;
      } else if (clashPlan.special === "dark-lightning") {
        targetRayX = -0.92;
        targetPimpX = 0.92;
      } else if (clashPlan.attacker === "light") {
        targetRayX = -0.56;
        targetPimpX = 0.74;
      } else {
        targetRayX = -0.74;
        targetPimpX = 0.56;
      }
    }

    if (dt > 0) {
      const kbDecay = Math.exp(-dt * 4.4);
      rayKnockback *= kbDecay;
      pimpKnockback *= kbDecay;
    }
    const posLerp = staticPose ? 1 : Math.min(1, Math.max(0.05, dt * 7.2));
    rayX += (targetRayX - rayKnockback - rayX) * posLerp;
    pimpX += (targetPimpX + pimpKnockback - pimpX) * posLerp;
    rayRoot.position.x = rayX;
    pimpRoot.position.x = pimpX;

    // Retract Ray's blade cleanly while cupping her two-handed Golden Solar Beam orb.
    const wantBlade =
      exchangePhase === "exchange" &&
      (clashPlan?.special === "light-surge" || clashPlan?.special === "beam-clash")
        ? 0
        : 1;
    rayBladeVis += (wantBlade - rayBladeVis) * (staticPose ? 1 : Math.min(1, Math.max(0.14, dt * 24)));
    for (const bm of raySaber.bladeMeshes) {
      bm.visible = rayBladeVis > 0.04;
      bm.scale.set(rayBladeVis, rayBladeVis, rayBladeVis);
    }

    rayRoot.updateMatrixWorld(true);
    pimpRoot.updateMatrixWorld(true);

    if (rayHips) {
      rayHips.getWorldPosition(rayHipsWorld);
      rayShadow.position.set(rayHipsWorld.x, 0.006, rayHipsWorld.z);
    }
    if (pimpHips) {
      pimpHips.getWorldPosition(pimpHipsWorld);
      pimpShadow.position.set(pimpHipsWorld.x, 0.006, pimpHipsWorld.z);
    }

    raySaber.baseMarker.getWorldPosition(rayBaseWorld);
    raySaber.tipMarker.getWorldPosition(rayTipWorld);
    pimpSaber.baseMarker.getWorldPosition(pimpBaseWorld);
    pimpSaber.tipMarker.getWorldPosition(pimpTipWorld);
    rayBladeMid.lerpVectors(rayBaseWorld, rayTipWorld, 0.5);

    (rayLeftHand ?? rayRoot).getWorldPosition(rayLeftWorld);
    (rayHand ?? rayRoot).getWorldPosition(rayRightWorld);
    rayHandsMid.lerpVectors(rayLeftWorld, rayRightWorld, 0.5);
    if (pimpSpine) {
      pimpSpine.getWorldPosition(pimpChestWorld);
      pimpChestWorld.y += 0.08;
    } else {
      pimpChestWorld.set(pimpX, 1.18, 0);
    }

    const closest = segmentClosestPoints(rayBaseWorld, rayTipWorld, pimpBaseWorld, pimpTipWorld);

    if (staticPose) {
      updateTrailRibbon(raySaber, rayBaseWorld, rayTipWorld, simClock, true);
      updateTrailRibbon(pimpSaber, pimpBaseWorld, pimpTipWorld, simClock, true);
      updateDarkLightning(lightning, false, rayBladeMid, rayBladeMid, camera.position, 0);
      updateSolarBeam(solarBeam, "off", rayHandsMid, pimpChestWorld, 0, 0, false, camera.position, simClock);
      resetSparkStreaks(sparks);
      clashFlash = 0;
      shockwave.visible = false;
      clashSprite.position.copy(closest.midpoint);
      clashSprite.scale.set(0.68, 0.68, 1);
      clashMat.opacity = 0.92;
      clashLight.position.copy(closest.midpoint);
      clashLight.intensity = 5.2;
    } else {
      updateTrailRibbon(
        raySaber,
        rayBaseWorld,
        rayTipWorld,
        simClock,
        wantBlade === 0,
      );
      updateTrailRibbon(pimpSaber, pimpBaseWorld, pimpTipWorld, simClock, false);

      // Hold Ray's heroic two-handed thrust pose during [SOLAR_HOLD_START..SOLAR_HOLD_END]!
      const isSolarActive =
        exchangePhase === "exchange" &&
        (clashPlan?.special === "light-surge" || clashPlan?.special === "beam-clash");
      if (isSolarActive && rayCurrent) {
        const clipT = rayCurrent.time;
        if (clipT >= SOLAR_HOLD_START && clipT <= SOLAR_HOLD_END && exchangeElapsed < exchangeDuration - 0.36) {
          rayCurrent.timeScale = 0.22;
        } else {
          rayCurrent.timeScale = 1.05;
        }
      }

      const isBeamClash = exchangePhase === "exchange" && clashPlan?.special === "beam-clash";
      const isSolarFiring = isSolarActive && exchangeElapsed >= SOLAR_CHARGE_SEC;
      const darkLightningOnly =
        exchangePhase === "exchange" &&
        clashPlan?.special === "dark-lightning" &&
        exchangeElapsed > 0.14 &&
        exchangeElapsed < exchangeDuration - 0.2;
      const lightningActive = isBeamClash || darkLightningOnly;

      // Update head-on Beam Clash orb target & pushback!
      if (isBeamClash) {
        if (dt > 0) {
          clashBalance *= Math.exp(-dt * 1.4);
        }
        const wobble = Math.sin(simClock * 28) * 0.05;
        clashOrbWorld.set(clashBalance * 0.48 + wobble, (rayHandsMid.y + pimpChestWorld.y) * 0.5 + 0.06, 0);
        if (isSolarFiring) {
          updateSolarBeam(
            solarBeam,
            "fire",
            rayHandsMid,
            clashOrbWorld,
            1,
            clamp((exchangeElapsed - SOLAR_CHARGE_SEC) / 0.16, 0, 1),
            true,
            camera.position,
            simClock,
          );
          (pimpLeftHand ?? pimpRoot).getWorldPosition(pimpCastWorld);
          updateDarkLightning(lightning, true, pimpCastWorld, clashOrbWorld, camera.position, dt);
          camShake = Math.max(camShake, 0.028);
          if (dt > 0 && Math.random() < 0.88) {
            emitSparkStreaks(sparks, clashOrbWorld, 5, Math.random() < 0.5 ? "gold" : "lightning");
          }
        } else {
          updateSolarBeam(
            solarBeam,
            "charge",
            rayHandsMid,
            clashOrbWorld,
            exchangeElapsed / SOLAR_CHARGE_SEC,
            0,
            true,
            camera.position,
            simClock,
          );
          (pimpLeftHand ?? pimpRoot).getWorldPosition(pimpCastWorld);
          updateDarkLightning(lightning, true, pimpCastWorld, rayHandsMid, camera.position, dt);
        }
      } else if (isSolarActive) {
        updateDarkLightning(lightning, false, pimpCastWorld, rayBladeMid, camera.position, dt);
        if (isSolarFiring) {
          const outFade =
            exchangeElapsed > exchangeDuration - 0.34
              ? clamp((exchangeDuration - exchangeElapsed) / 0.34, 0, 1)
              : 1;
          const fireFrac = clamp((exchangeElapsed - SOLAR_CHARGE_SEC) / 0.14, 0, 1) * outFade;
          updateSolarBeam(
            solarBeam,
            "fire",
            rayHandsMid,
            pimpChestWorld,
            1,
            fireFrac,
            false,
            camera.position,
            simClock,
          );
          pimpKnockback = Math.max(pimpKnockback, 0.42 * fireFrac);
          camShake = Math.max(camShake, 0.022 * fireFrac);
          if (dt > 0 && Math.random() < 0.86) {
            emitSparkStreaks(sparks, pimpChestWorld, 5, "gold");
          }
        } else {
          updateSolarBeam(
            solarBeam,
            "charge",
            rayHandsMid,
            pimpChestWorld,
            exchangeElapsed / SOLAR_CHARGE_SEC,
            0,
            false,
            camera.position,
            simClock,
          );
        }
      } else {
        updateSolarBeam(solarBeam, "off", rayHandsMid, pimpChestWorld, 0, 0, false, camera.position, simClock);
        // Crackling 3D Dark Lightning bolts from Emperor Pimpletine's hand into Ray's blade!
        if (darkLightningOnly) {
          (pimpLeftHand ?? pimpRoot).getWorldPosition(pimpCastWorld);
          updateDarkLightning(lightning, true, pimpCastWorld, rayBladeMid, camera.position, dt);
          if (dt > 0 && Math.random() < 0.78) {
            emitSparkStreaks(sparks, rayBladeMid, 4, "lightning");
          }
        } else {
          updateDarkLightning(lightning, false, pimpCastWorld, rayBladeMid, camera.position, dt);
        }
      }

      const liveCollide = wantBlade > 0.5 && closest.distance < CLASH_THRESHOLD;
      // Standalone Surge compares raw cues against rayCurrent.time (thrust hold slows clip timeScale).
      const impactClock =
        clashPlan?.special === "light-surge" && rayCurrent ? rayCurrent.time : exchangeElapsed;
      // Fire sparks/shockwave/knockback at EVERY measured impact peak of multi-hit combos!
      if (
        exchangePhase === "exchange" &&
        clashPlan &&
        impactCursor < scaledImpactTimes.length &&
        impactClock >= scaledImpactTimes[impactCursor]!
      ) {
        impactCursor += 1;
        const tint = isBeamClash
          ? "mixed"
          : clashPlan.special === "dark-lightning"
            ? "lightning"
            : clashPlan.special === "light-surge"
              ? "gold"
              : "mixed";
        const impactPt = isBeamClash
          ? clashOrbWorld
          : clashPlan.special === "light-surge"
            ? pimpChestWorld
            : clashPlan.special === "dark-lightning"
              ? rayBladeMid
              : liveCollide
                ? closest.midpoint
                : new Vector3(0, 1.24, -0.02);
        if (clashPlan.special === "none") {
          if (clashPlan.attacker === "light") pimpKnockback = Math.max(pimpKnockback, 0.24);
          else rayKnockback = Math.max(rayKnockback, 0.2);
        }
        fireClashImpact(impactPt, clashPlan.special !== "none", tint);
      } else if (exchangePhase === "lock") {
        clashSprite.position.copy(closest.midpoint);
        clashLight.position.copy(closest.midpoint);
        clashFlash = Math.max(clashFlash, 0.72);
        if (dt > 0 && Math.random() < 0.75) {
          emitSparkStreaks(sparks, closest.midpoint, 3, "mixed");
        }
      } else if (liveCollide && clashFlash < 0.42 && dt > 0 && !lightningActive) {
        fireClashImpact(closest.midpoint, false, "mixed");
      }

      if (dt > 0) {
        clashFlash = Math.max(0, clashFlash - dt * 3.8);
        shockwaveAge += dt;
        camShake = Math.max(0, camShake - dt * 0.16);
        updateSparkStreaks(sparks, dt, camera.position);
      }

      const pulse = 0.85 + Math.sin(simClock * 44) * 0.15;
      const starSize = clashFlash > 0.02 ? (0.28 + clashFlash * 0.62) * pulse : 0.01;
      clashSprite.scale.set(starSize, starSize, 1);
      clashMat.opacity = clashFlash * 0.96;
      clashLight.intensity = clashFlash * 9.5 * pulse;

      if (shockwaveAge < 0.24) {
        const u = shockwaveAge / 0.24;
        const sc = 0.4 + u * 5.6;
        shockwave.scale.set(sc, sc, 1);
        waveMat.opacity = (1 - u) * (1 - u) * 0.9;
        shockwave.visible = true;
      } else {
        shockwave.visible = false;
      }
    }

    raySaber.plasmaShader.uniforms.uTime!.value = simClock;
    pimpSaber.plasmaShader.uniforms.uTime!.value = simClock + 1.7;
    const rHum = 0.93 + Math.sin(simClock * 32) * 0.07;
    const pHum = 0.91 + Math.sin(simClock * 39 + 1.1) * 0.09;
    raySaber.plasmaShader.uniforms.uIntensity!.value = rHum;
    pimpSaber.plasmaShader.uniforms.uIntensity!.value = pHum;
    raySaber.outerHaloMat.opacity = 0.22 * rHum;
    pimpSaber.outerHaloMat.opacity = 0.24 * pHum;
    raySaber.bladeLight.intensity = raySaber.baseIntensity * rHum * rayBladeVis;
    pimpSaber.bladeLight.intensity = pimpSaber.baseIntensity * pHum;

    const ep = embers.points.geometry.getAttribute("position") as BufferAttribute;
    for (let i = 0; i < AMBIENT_EMBERS; i += 1) {
      ep.setY(i, embers.baseY[i]! + Math.sin(simClock * 0.8 + embers.phases[i]!) * 0.14);
    }
    ep.needsUpdate = true;

    const targetBias = activeSide === "light" ? 1 : 0;
    lightBias += (targetBias - lightBias) * (staticPose ? 1 : Math.min(1, Math.max(0.05, dt * 3.5)));
    sky.material.uniforms.uLightBias!.value = lightBias;
    sky.material.uniforms.uTime!.value = simClock;

    const specialZoom =
      exchangePhase === "exchange" &&
      (clashPlan?.special === "light-surge" || clashPlan?.special === "beam-clash");
    const orbitX = staticPose ? 0 : Math.sin(simClock * 0.42) * (specialZoom ? 0.34 : 0.24);
    const targetCamX = (activeSide === "light" ? -0.16 : 0.16) + orbitX + pointerX * 0.22;
    const targetLookX = activeSide === "light" ? -0.05 : 0.05;
    const targetCamZ = exchangePhase === "lock" ? 3.28 : specialZoom ? 3.42 : 3.68;
    const targetFov = staticPose
      ? CAMERA_FOV
      : exchangePhase === "lock"
        ? 31.2
        : specialZoom
          ? 30.2
          : CAMERA_FOV;
    const camLerp = staticPose ? 1 : Math.min(1, Math.max(0.05, dt * 4.2));
    camX += (targetCamX - camX) * camLerp;
    lookX += (targetLookX - lookX) * camLerp;
    camZ += (targetCamZ - camZ) * camLerp;
    if (Math.abs(targetFov - camFov) > 0.01) {
      camFov += (targetFov - camFov) * camLerp;
      camera.fov = camFov;
      camera.updateProjectionMatrix();
    }

    const shakeX = staticPose ? 0 : (Math.random() - 0.5) * camShake;
    const shakeY = staticPose ? 0 : (Math.random() - 0.5) * camShake;
    camera.position.set(camX + shakeX, 1.12 + pointerY * -0.08 + shakeY, camZ);
    camera.lookAt(lookX, 1.04, 0);

    const targetGoldRim = activeSide === "light" ? 1.45 : 0.72;
    const targetRedRim = activeSide === "dark" ? 1.55 : 0.72;
    rig.rim.intensity += (targetGoldRim - rig.rim.intensity) * camLerp;
    rig.fill.intensity += (targetRedRim - rig.fill.intensity) * camLerp;
  };

  updatePositionsAndEffects(0, reducedMotion);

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
      syncComposerSize();
      if (reducedMotion) {
        updatePositionsAndEffects(0, true);
      }
      renderScene();
    },
    onFrame: (rawDt) => {
      let dt = rawDt;
      if (hitstopTimer > 0) {
        hitstopTimer = Math.max(0, hitstopTimer - rawDt);
        dt = rawDt * 0.1;
      }

      simClock += dt;
      exchangeElapsed += dt;

      if (exchangeElapsed >= exchangeDuration) {
        if (exchangePhase === "idle") {
          const cycle = autoStep % 8;
          autoStep += 1;
          if (cycle === 0)
            startExchange(
              resolveCombatAction("light", "strike", nextMoveIndex(autoMoveCounts, "light", "strike")),
              false,
            );
          else if (cycle === 1)
            startExchange(
              resolveCombatAction("dark", "special", nextMoveIndex(autoMoveCounts, "dark", "special")),
              false,
            );
          else if (cycle === 2)
            startExchange(
              resolveCombatAction("light", "aerial", nextMoveIndex(autoMoveCounts, "light", "aerial")),
              false,
            );
          else if (cycle === 3) enterLockPose(1.3, false);
          else if (cycle === 4)
            startExchange(
              resolveCombatAction("light", "special", nextMoveIndex(autoMoveCounts, "light", "special")),
              false,
            );
          else if (cycle === 5)
            startExchange(
              resolveCombatAction("dark", "aerial", nextMoveIndex(autoMoveCounts, "dark", "aerial")),
              false,
            );
          else if (cycle === 6) startBeamClash(false);
          else
            startExchange(
              resolveCombatAction("light", "strike", nextMoveIndex(autoMoveCounts, "light", "strike")),
              false,
            );
        } else if (exchangePhase === "exchange") {
          if (autoStep % 3 === 0) enterLockPose(1.15, false);
          else returnToIdle(0.5);
        } else {
          returnToIdle(0.45);
        }
      }

      rayMixer.update(dt);
      pimpMixer.update(dt);
      updatePositionsAndEffects(dt, false);
      renderScene();
    },
  });

  return {
    setActiveSide(side: DuelSide) {
      activeSide = side;
      if (paused || reducedMotion) {
        updatePositionsAndEffects(0, reducedMotion);
        renderScene();
      }
    },
    setPaused(nextPaused: boolean) {
      paused = nextPaused;
      if (paused) {
        updateTrailRibbon(raySaber, rayBaseWorld, rayTipWorld, simClock, true);
        updateTrailRibbon(pimpSaber, pimpBaseWorld, pimpTipWorld, simClock, true);
      }
      lifecycle.syncLoop();
    },
    setReducedMotion(nextReduced: boolean) {
      reducedMotion = nextReduced;
      if (reducedMotion) {
        enterLockPose(999, true);
        rayMixer.update(0.01);
        pimpMixer.update(0.01);
        updatePositionsAndEffects(0, true);
        renderScene();
      } else {
        returnToIdle(0.45);
      }
      lifecycle.syncLoop();
    },
    setVisible(visible: boolean) {
      lifecycle.setVisible(visible);
    },
    triggerAction(action: DuelAction) {
      if (reducedMotion) return;
      if (paused) {
        paused = false;
        lifecycle.syncLoop();
      }
      if (exchangePhase === "exchange" && clashPlan?.special === "beam-clash") {
        // Player button mashing pushes the oscillating Beam Clash orb toward the opponent!
        clashBalance = clamp(clashBalance + (activeSide === "light" ? 0.24 : -0.24), -1, 1);
        clashCount += 1;
        options.onClashCount?.(clashCount);
        return;
      }
      if (shouldTriggerBeamClash(exchangePhase, clashPlan, activeSide, action)) {
        startBeamClash(true);
        return;
      }
      startExchange(
        resolveCombatAction(activeSide, action, nextMoveIndex(playerMoveCounts, activeSide, action)),
        true,
      );
    },
    dispose() {
      container.removeEventListener("pointermove", onPointerMove);
      container.removeEventListener("pointerleave", onPointerLeave);
      lifecycle.dispose();
      rayMixer.stopAllAction();
      pimpMixer.stopAllAction();
      disposeObject(rayRoot);
      disposeObject(pimpRoot);
      disposeObject(raySaber.trailMesh);
      disposeObject(pimpSaber.trailMesh);
      disposeStaticArena();
      try {
        renderer.getContext?.().getExtension?.("WEBGL_lose_context")?.loseContext?.();
      } catch {
        // Best-effort context release for mobile Safari.
      }
    },
  };
}
