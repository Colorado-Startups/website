// Shared lazy WebGL stage utilities for Colympus 3D NPCs, Quest Givers, and
// 3D crest viewers. Imported strictly by dynamically loaded *-stage-3d.ts
// modules; never import from .client.ts or .astro files.
import {
  ACESFilmicToneMapping,
  type AnimationAction,
  type AnimationClip,
  type AnimationMixer,
  DirectionalLight,
  HemisphereLight,
  LoopOnce,
  Object3D,
  PerspectiveCamera,
  Scene,
  SRGBColorSpace,
  TextureLoader,
  WebGLRenderer,
} from "three";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

declare const __GLB_ASSET_HASHES__: Readonly<Record<string, string>> | undefined;

export const MAX_PIXEL_RATIO = 2;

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

export interface SingleClipLoopPlayer {
  update(dt: number): void;
}

export function startSingleClipLoop(
  mixer: AnimationMixer,
  clip: AnimationClip,
): SingleClipLoopPlayer {
  if (needsLoopCrossfade(clip) && typeof clip.clone === "function") {
    const duration = clip.duration;
    const fade = Math.min(0.35, duration * 0.15);
    const actions: [AnimationAction, AnimationAction] = [
      mixer.clipAction(clip),
      mixer.clipAction(clip.clone()),
    ];
    for (const act of actions) {
      act.setLoop(LoopOnce, 1);
      act.clampWhenFinished = true;
      act.setEffectiveTimeScale(1);
      act.setEffectiveWeight(1);
    }
    let activeIdx: 0 | 1 = 0;
    actions[0].reset().play();
    mixer.update(0);
    return {
      update(dt: number) {
        mixer.update(dt);
        const cur = actions[activeIdx];
        if (cur.time >= Math.max(0, duration - fade)) {
          const nextIdx: 0 | 1 = activeIdx === 0 ? 1 : 0;
          const next = actions[nextIdx]
            .reset()
            .setEffectiveTimeScale(1)
            .setEffectiveWeight(1)
            .play();
          cur.crossFadeTo(next, fade, false);
          activeIdx = nextIdx;
        }
      },
    };
  }

  const action = mixer.clipAction(clip);
  action.play();
  mixer.update(0);
  return {
    update(dt: number) {
      mixer.update(dt);
    },
  };
}

export function versionGlbUrl(
  url: string,
  hashes: Readonly<Record<string, string>> | undefined =
    typeof __GLB_ASSET_HASHES__ !== "undefined" ? __GLB_ASSET_HASHES__ : undefined,
): string {
  if (!hashes || url.includes("?")) return url;
  const hash = hashes[url];
  return hash ? `${url}?v=${hash}` : url;
}

export function measureStageSize(
  canvas: HTMLCanvasElement,
  container: HTMLElement,
  fallbackWidth: number,
  fallbackHeight: number,
): { width: number; height: number } {
  return {
    width: Math.max(1, Math.round(canvas.clientWidth || container.clientWidth || fallbackWidth)),
    height: Math.max(1, Math.round(canvas.clientHeight || container.clientHeight || fallbackHeight)),
  };
}

export interface StageRendererOptions {
  canvas: HTMLCanvasElement;
  container: HTMLElement;
  fallbackWidth: number;
  fallbackHeight: number;
  exposure?: number;
  maxPixelRatio?: number;
}

export function createStageRenderer(options: StageRendererOptions): {
  renderer: WebGLRenderer;
  width: number;
  height: number;
} {
  const { width, height } = measureStageSize(
    options.canvas,
    options.container,
    options.fallbackWidth,
    options.fallbackHeight,
  );
  const maxPixelRatio = options.maxPixelRatio ?? MAX_PIXEL_RATIO;
  const dpr = typeof window === "undefined" ? 1 : window.devicePixelRatio || 1;

  const renderer = new WebGLRenderer({
    canvas: options.canvas,
    alpha: true,
    antialias: true,
    powerPreference: "high-performance",
  });
  renderer.setPixelRatio(Math.min(dpr, maxPixelRatio));
  renderer.setSize(width, height, false);
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = options.exposure ?? 1.12;

  return { renderer, width, height };
}

export interface DirectionalLightSpec {
  color?: number;
  intensity?: number;
  position?: readonly [number, number, number];
}

export interface SunlitLightingRigOptions {
  hemi?: {
    skyColor?: number;
    groundColor?: number;
    intensity?: number;
  };
  key?: DirectionalLightSpec;
  rim?: DirectionalLightSpec;
  fill?: DirectionalLightSpec;
}

export function addSunlitLightingRig(
  scene: Scene,
  options: SunlitLightingRigOptions = {},
): {
  hemi: HemisphereLight;
  key: DirectionalLight;
  rim: DirectionalLight;
  fill: DirectionalLight;
} {
  // Sunlit Colorado Olympus light-mode rig matching Colorado State Blue + Aspen Gold.
  const hemi = new HemisphereLight(
    options.hemi?.skyColor ?? 0xebf5fe,
    options.hemi?.groundColor ?? 0xfaf3dd,
    options.hemi?.intensity ?? 1.45,
  );
  scene.add(hemi);

  const key = new DirectionalLight(
    options.key?.color ?? 0xfff8e7,
    options.key?.intensity ?? 1.85,
  );
  const keyPos = options.key?.position ?? [2.4, 3.2, 3.4];
  key.position.set(keyPos[0], keyPos[1], keyPos[2]);
  scene.add(key);

  const rim = new DirectionalLight(
    options.rim?.color ?? 0xffd100,
    options.rim?.intensity ?? 0.85,
  );
  const rimPos = options.rim?.position ?? [-2.6, 2.0, -2.0];
  rim.position.set(rimPos[0], rimPos[1], rimPos[2]);
  scene.add(rim);

  const fill = new DirectionalLight(
    options.fill?.color ?? 0xdfe8f7,
    options.fill?.intensity ?? 0.6,
  );
  const fillPos = options.fill?.position ?? [-2.0, 1.0, 2.2];
  fill.position.set(fillPos[0], fillPos[1], fillPos[2]);
  scene.add(fill);

  return { hemi, key, rim, fill };
}

export function createCspGltfLoader(): GLTFLoader {
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  // Use HTMLImageElement-backed TextureLoader instead of ImageBitmapLoader so
  // embedded GLB textures decode via img-src blob: without fetch(blob:) against
  // connect-src 'self'.
  loader.register((parser) => {
    const textureLoader = new TextureLoader(parser.options.manager);
    // Override parser.textureLoader so built-in extensions registered earlier
    // (EXT_texture_webp, EXT_texture_avif) also decode via img-src blob:
    // instead of ImageBitmapLoader fetch(blob:) against connect-src 'self'.
    (parser as unknown as { textureLoader: TextureLoader }).textureLoader = textureLoader;
    return {
      name: "cs-csp-texture",
      loadTexture(textureIndex: number) {
        const textureDef = parser.json.textures?.[textureIndex];
        const source =
          textureDef?.source ??
          (textureDef?.extensions?.EXT_texture_webp as { source?: number } | undefined)?.source;
        if (source === undefined) return null;
        return parser.loadTextureImage(textureIndex, source, textureLoader);
      },
    };
  });
  return loader;
}

export interface DisposableMaterial {
  dispose(): void;
}

export function disposeMaterial(material: DisposableMaterial): void {
  for (const value of Object.values(material)) {
    const tex = value as { isTexture?: boolean; dispose?: () => void } | null | undefined;
    if (tex?.isTexture && typeof tex.dispose === "function") {
      tex.dispose();
    }
  }
  material.dispose();
}

export function disposeObject(root: Object3D): void {
  const disposedMaterials = new Set<DisposableMaterial>();
  root.traverse((obj) => {
    const mesh = obj as {
      geometry?: { dispose(): void };
      material?: DisposableMaterial | DisposableMaterial[];
      skeleton?: { dispose(): void };
    };
    mesh.skeleton?.dispose?.();
    mesh.geometry?.dispose();
    if (Array.isArray(mesh.material)) {
      for (const m of mesh.material) {
        if (!disposedMaterials.has(m)) {
          disposedMaterials.add(m);
          disposeMaterial(m);
        }
      }
    } else if (mesh.material && !disposedMaterials.has(mesh.material)) {
      disposedMaterials.add(mesh.material);
      disposeMaterial(mesh.material);
    }
  });
}

export function guardContextLossDuringLoad(canvas: HTMLCanvasElement): () => void {
  const onContextLost = (event: Event) => {
    event.preventDefault();
  };
  canvas.addEventListener("webglcontextlost", onContextLost);
  return () => {
    canvas.removeEventListener("webglcontextlost", onContextLost);
  };
}

export interface StageLifecycleOptions {
  container: HTMLElement;
  canvas: HTMLCanvasElement;
  renderer: WebGLRenderer;
  camera: PerspectiveCamera;
  fallbackWidth: number;
  fallbackHeight: number;
  readyAttr: string;
  errorAttr: string;
  onFrame: (dt: number) => void;
  onRender: () => void;
  shouldAnimate?: () => boolean;
  onContextLost?: () => void;
  onContextRestored?: () => void;
}

export interface StageLifecycle {
  setVisible(visible: boolean): void;
  startLoop(): void;
  stopLoop(): void;
  syncLoop(): void;
  resize(): void;
  isDisposed(): boolean;
  isContextLost(): boolean;
  dispose(): void;
}

// Note: createStageRenderer MUST run before createStageLifecycle so Three.js's
// own internal webglcontextrestored listener reinitializes WebGL state before
// our onContextRestored callback renders.
export function createStageLifecycle(options: StageLifecycleOptions): StageLifecycle {
  const {
    container,
    canvas,
    renderer,
    camera,
    fallbackWidth,
    fallbackHeight,
    readyAttr,
    errorAttr,
    onFrame,
    onRender,
    shouldAnimate,
    onContextLost,
    onContextRestored,
  } = options;

  let disposed = false;
  let contextLost = false;
  let visible = true;
  let docVisible = typeof document === "undefined" ? true : !document.hidden;
  let rafId = 0;
  let lastMs = performance.now();

  const canAnimate = () =>
    !disposed &&
    !contextLost &&
    visible &&
    docVisible &&
    (shouldAnimate ? shouldAnimate() : true);

  const stopLoop = () => {
    if (!rafId) return;
    window.cancelAnimationFrame(rafId);
    rafId = 0;
  };

  const tick = (nowMs: number) => {
    if (!canAnimate()) {
      rafId = 0;
      return;
    }
    const dt = Math.min(0.05, Math.max(0, (nowMs - lastMs) / 1000));
    lastMs = nowMs;
    onFrame(dt);
    if (canAnimate()) {
      rafId = window.requestAnimationFrame(tick);
    } else {
      rafId = 0;
    }
  };

  const startLoop = () => {
    if (!canAnimate() || rafId) return;
    lastMs = performance.now();
    rafId = window.requestAnimationFrame(tick);
  };

  const syncLoop = () => {
    if (canAnimate()) startLoop();
    else stopLoop();
  };

  const applySize = () => {
    const { width, height } = measureStageSize(
      canvas,
      container,
      fallbackWidth,
      fallbackHeight,
    );
    const dpr = typeof window === "undefined" ? 1 : window.devicePixelRatio || 1;
    renderer.setPixelRatio(Math.min(dpr, MAX_PIXEL_RATIO));
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    renderer.setSize(width, height, false);
  };

  const resize = () => {
    if (disposed) return;
    applySize();
    if (!contextLost && !rafId) {
      onRender();
    }
  };

  const markLost = () => {
    contextLost = true;
    stopLoop();
    delete container.dataset[readyAttr];
    container.dataset[errorAttr] = "true";
    onContextLost?.();
  };

  const onVisibilityChange = () => {
    docVisible = !document.hidden;
    syncLoop();
  };

  const handleContextLost = (event: Event) => {
    event.preventDefault();
    if (disposed) return;
    markLost();
  };

  const handleContextRestored = () => {
    if (disposed) return;
    const gl = typeof renderer.getContext === "function" ? renderer.getContext() : null;
    if (gl?.isContextLost?.()) return;
    contextLost = false;
    try {
      applySize();
      onRender();
    } catch {
      markLost();
      return;
    }
    delete container.dataset[errorAttr];
    container.dataset[readyAttr] = "true";
    onContextRestored?.();
    syncLoop();
  };

  if (typeof document !== "undefined") {
    docVisible = !document.hidden;
    document.addEventListener("visibilitychange", onVisibilityChange);
  }
  canvas.addEventListener("webglcontextlost", handleContextLost);
  canvas.addEventListener("webglcontextrestored", handleContextRestored);

  let resizeObserver: ResizeObserver | null = null;
  if (typeof ResizeObserver === "function") {
    resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(canvas);
  }

  const initialGl = typeof renderer.getContext === "function" ? renderer.getContext() : null;
  if (initialGl?.isContextLost?.()) {
    markLost();
  } else {
    onRender();
    delete container.dataset[errorAttr];
    container.dataset[readyAttr] = "true";
    startLoop();
  }

  return {
    setVisible(nextVisible: boolean) {
      visible = nextVisible;
      syncLoop();
    },
    startLoop,
    stopLoop,
    syncLoop,
    resize,
    isDisposed: () => disposed,
    isContextLost: () => contextLost,
    dispose() {
      if (disposed) return;
      disposed = true;
      stopLoop();
      resizeObserver?.disconnect();
      resizeObserver = null;
      if (typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", onVisibilityChange);
      }
      canvas.removeEventListener("webglcontextlost", handleContextLost);
      canvas.removeEventListener("webglcontextrestored", handleContextRestored);
    },
  };
}
