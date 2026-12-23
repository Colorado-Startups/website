// Shared lazy 3D stage helpers for Colympus NPCs, quest givers, and brand
// crest turntables. Never import this module up-front from .astro or .client.ts
// entry scripts so `three` and MeshoptDecoder stay strictly behind dynamic
// import().
import {
  ACESFilmicToneMapping,
  DirectionalLight,
  HemisphereLight,
  Object3D,
  PerspectiveCamera,
  Scene,
  SRGBColorSpace,
  TextureLoader,
  WebGLRenderer,
} from "three";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

export const MAX_PIXEL_RATIO = 2;

export interface StageRendererOptions {
  canvas: HTMLCanvasElement;
  container: HTMLElement;
  defaultWidth: number;
  defaultHeight: number;
  exposure?: number;
}

export interface StageRendererResult {
  renderer: WebGLRenderer;
  width: number;
  height: number;
}

export function createStageRenderer(options: StageRendererOptions): StageRendererResult {
  const { canvas, container, defaultWidth, defaultHeight, exposure = 1.12 } = options;
  const width = Math.max(1, Math.round(canvas.clientWidth || container.clientWidth || defaultWidth));
  const height = Math.max(1, Math.round(canvas.clientHeight || container.clientHeight || defaultHeight));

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
  renderer.toneMappingExposure = exposure;

  return { renderer, width, height };
}

export interface StageLightingOptions {
  hemiSky?: number;
  hemiGround?: number;
  hemiIntensity?: number;
  keyColor?: number;
  keyIntensity?: number;
  keyPos?: readonly [number, number, number];
  rimColor?: number;
  rimIntensity?: number;
  rimPos?: readonly [number, number, number];
  fillColor?: number;
  fillIntensity?: number;
  fillPos?: readonly [number, number, number];
}

// Sunlit Colorado/Olympus lighting rig matching the light-mode website ground.
export function addSunlitLightingRig(scene: Scene, options: StageLightingOptions = {}): void {
  const hemi = new HemisphereLight(
    options.hemiSky ?? 0xebf5fe,
    options.hemiGround ?? 0xfaf3dd,
    options.hemiIntensity ?? 1.45,
  );
  scene.add(hemi);

  const [kx, ky, kz] = options.keyPos ?? [2.2, 3.4, 3.3];
  const keyLight = new DirectionalLight(options.keyColor ?? 0xfff8e7, options.keyIntensity ?? 1.85);
  keyLight.position.set(kx, ky, kz);
  scene.add(keyLight);

  const [rx, ry, rz] = options.rimPos ?? [-2.6, 2.2, -2.0];
  const rimLight = new DirectionalLight(options.rimColor ?? 0xffd100, options.rimIntensity ?? 0.85);
  rimLight.position.set(rx, ry, rz);
  scene.add(rimLight);

  const [fx, fy, fz] = options.fillPos ?? [-2.0, 1.2, 2.1];
  const fillLight = new DirectionalLight(options.fillColor ?? 0xdfe8f7, options.fillIntensity ?? 0.6);
  fillLight.position.set(fx, fy, fz);
  scene.add(fillLight);
}

export function createStageGLTFLoader(): GLTFLoader {
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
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
  return loader;
}

export function disposeMaterial(material: { dispose(): void }): void {
  for (const value of Object.values(material)) {
    const tex = value as { isTexture?: boolean; dispose?: () => void } | null | undefined;
    if (tex?.isTexture && typeof tex.dispose === "function") {
      tex.dispose();
    }
  }
  material.dispose();
}

export function disposeObject(root: Object3D): void {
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

export function findHipsBone(root: Object3D): Object3D | null {
  let found: Object3D | null = null;
  root.traverse((obj) => {
    if (!found && /hips$|mixamorig:?hips/i.test(obj.name || "")) {
      found = obj;
    }
  });
  return found;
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
  onFrame: (dt: number, nowMs: number) => void;
  onRenderOnce: () => void;
  shouldLoop?: () => boolean;
  onContextLost?: () => void;
  onContextRestored?: () => void;
}

export interface StageLifecycle {
  startLoop(): void;
  stopLoop(): void;
  renderNow(): void;
  setVisible(nextVisible: boolean): void;
  isDisposed(): boolean;
  isContextLost(): boolean;
  dispose(): void;
}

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
    onRenderOnce,
    shouldLoop = () => true,
    onContextLost,
    onContextRestored,
  } = options;

  let disposed = false;
  let contextLost = false;
  let visible = true;
  let docVisible = typeof document === "undefined" ? true : !document.hidden;
  let rafId = 0;
  let lastMs = performance.now();

  const canAnimate = () => !disposed && !contextLost && visible && docVisible && shouldLoop();

  const stopLoop = () => {
    if (!rafId) return;
    window.cancelAnimationFrame(rafId);
    rafId = 0;
  };

  const renderNow = () => {
    if (disposed || contextLost) return;
    onRenderOnce();
  };

  const tick = (nowMs: number) => {
    if (!canAnimate()) {
      rafId = 0;
      return;
    }
    const dt = Math.min(0.05, Math.max(0, (nowMs - lastMs) / 1000));
    lastMs = nowMs;
    onFrame(dt, nowMs);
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

  const resize = () => {
    if (disposed) return;
    const w = Math.max(1, Math.round(canvas.clientWidth || container.clientWidth || fallbackWidth));
    const h = Math.max(1, Math.round(canvas.clientHeight || container.clientHeight || fallbackHeight));
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h, false);
    if (!contextLost && !rafId) {
      renderNow();
    }
  };

  const onVisibilityChange = () => {
    docVisible = !document.hidden;
    if (docVisible) startLoop();
    else stopLoop();
  };

  const handleContextLost = (event: Event) => {
    event.preventDefault();
    if (disposed) return;
    contextLost = true;
    stopLoop();
    delete container.dataset[readyAttr];
    container.dataset[errorAttr] = "true";
    onContextLost?.();
  };

  const handleContextRestored = () => {
    if (disposed || !contextLost) return;
    const gl = typeof renderer.getContext === "function" ? renderer.getContext() : null;
    if (gl?.isContextLost?.()) return;
    contextLost = false;
    delete container.dataset[errorAttr];
    container.dataset[readyAttr] = "true";
    onContextRestored?.();
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO));
    resize();
    startLoop();
  };

  if (typeof document !== "undefined") {
    document.addEventListener("visibilitychange", onVisibilityChange);
  }
  canvas.addEventListener("webglcontextlost", handleContextLost);
  canvas.addEventListener("webglcontextrestored", handleContextRestored);

  let resizeObserver: ResizeObserver | null = null;
  if (typeof ResizeObserver === "function") {
    resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(canvas);
  }

  const gl = typeof renderer.getContext === "function" ? renderer.getContext() : null;
  if (gl?.isContextLost?.()) {
    contextLost = true;
    delete container.dataset[readyAttr];
    container.dataset[errorAttr] = "true";
    onContextLost?.();
  } else {
    renderNow();
    delete container.dataset[errorAttr];
    container.dataset[readyAttr] = "true";
    startLoop();
  }

  return {
    startLoop,
    stopLoop,
    renderNow,
    setVisible(nextVisible: boolean) {
      visible = nextVisible;
      if (visible) startLoop();
      else stopLoop();
    },
    isDisposed() {
      return disposed;
    },
    isContextLost() {
      return contextLost;
    },
    dispose() {
      disposed = true;
      stopLoop();
      resizeObserver?.disconnect();
      if (typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", onVisibilityChange);
      }
      canvas.removeEventListener("webglcontextlost", handleContextLost);
      canvas.removeEventListener("webglcontextrestored", handleContextRestored);
    },
  };
}
