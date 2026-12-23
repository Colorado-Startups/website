// Shared lazy Three.js helpers for Colorado Startups 3D stages (NPCs, Quest
// Givers, and Crest viewers). Keep this module strictly behind dynamic import()
// in *-stage-3d.ts modules; never import it from *.client.ts or .astro files.
import {
  ACESFilmicToneMapping,
  DirectionalLight,
  HemisphereLight,
  type Object3D,
  type Scene,
  SRGBColorSpace,
  TextureLoader,
  WebGLRenderer,
} from "three";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

export const MAX_PIXEL_RATIO = 2;

export type StageReadyKey = "npc3dReady" | "quest3dReady" | "crest3dReady";
export type StageErrorKey = "npc3dError" | "quest3dError" | "crest3dError";

export interface SunlitLightsOptions {
  hemiSky?: number;
  hemiGround?: number;
  hemiIntensity?: number;
  keyColor?: number;
  keyIntensity?: number;
  keyPos?: [number, number, number];
  rimColor?: number;
  rimIntensity?: number;
  rimPos?: [number, number, number];
  fillColor?: number;
  fillIntensity?: number;
  fillPos?: [number, number, number];
}

export interface StageLifecycleOptions {
  container: HTMLElement;
  canvas: HTMLCanvasElement;
  renderer: WebGLRenderer;
  readyKey: StageReadyKey;
  errorKey: StageErrorKey;
  onResize: () => void;
  onStartLoop: () => void;
  onStopLoop: () => void;
  onRenderOnce: () => void;
  onContextLost?: () => void;
  onContextRestored?: () => void;
}

export interface StageLifecycleHandle {
  isContextLost(): boolean;
  isDocVisible(): boolean;
  isDisposed(): boolean;
  dispose(): void;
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

export function createSunlitRenderer(
  canvas: HTMLCanvasElement,
  width: number,
  height: number,
  exposure: number,
): WebGLRenderer {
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
  return renderer;
}

export function addSunlitOlympusLights(scene: Scene, opts: SunlitLightsOptions = {}): void {
  const hemi = new HemisphereLight(
    opts.hemiSky ?? 0xebf5fe,
    opts.hemiGround ?? 0xfaf3dd,
    opts.hemiIntensity ?? 1.45,
  );
  scene.add(hemi);

  const keyPos = opts.keyPos ?? [2.2, 3.6, 3.4];
  const keyLight = new DirectionalLight(opts.keyColor ?? 0xfff8e7, opts.keyIntensity ?? 1.85);
  keyLight.position.set(keyPos[0], keyPos[1], keyPos[2]);
  scene.add(keyLight);

  const rimPos = opts.rimPos ?? [-2.6, 2.4, -2.0];
  const rimLight = new DirectionalLight(opts.rimColor ?? 0xffd100, opts.rimIntensity ?? 0.85);
  rimLight.position.set(rimPos[0], rimPos[1], rimPos[2]);
  scene.add(rimLight);

  const fillPos = opts.fillPos ?? [-2.0, 1.4, 2.2];
  const fillLight = new DirectionalLight(opts.fillColor ?? 0xdfe8f7, opts.fillIntensity ?? 0.6);
  fillLight.position.set(fillPos[0], fillPos[1], fillPos[2]);
  scene.add(fillLight);
}

export function createCspGltfLoader(): GLTFLoader {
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

export function bindStageLifecycle(opts: StageLifecycleOptions): StageLifecycleHandle {
  const {
    container,
    canvas,
    renderer,
    readyKey,
    errorKey,
    onResize,
    onStartLoop,
    onStopLoop,
    onRenderOnce,
    onContextLost,
    onContextRestored,
  } = opts;

  let disposed = false;
  let docVisible = typeof document === "undefined" ? true : !document.hidden;
  const gl = typeof renderer.getContext === "function" ? renderer.getContext() : null;
  let contextLost = Boolean(gl?.isContextLost?.());

  const onVisibilityChange = () => {
    if (disposed) return;
    docVisible = !document.hidden;
    if (docVisible && !contextLost) onStartLoop();
    else onStopLoop();
  };

  const handleContextLost = (event: Event) => {
    event.preventDefault();
    if (disposed) return;
    contextLost = true;
    onStopLoop();
    delete container.dataset[readyKey];
    container.dataset[errorKey] = "true";
    onContextLost?.();
  };

  const handleContextRestored = () => {
    if (disposed) return;
    contextLost = false;
    delete container.dataset[errorKey];
    container.dataset[readyKey] = "true";
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO));
    onResize();
    onRenderOnce();
    onContextRestored?.();
    if (docVisible) onStartLoop();
  };

  if (typeof document !== "undefined") {
    docVisible = !document.hidden;
    document.addEventListener("visibilitychange", onVisibilityChange);
  }
  canvas.addEventListener("webglcontextlost", handleContextLost);
  canvas.addEventListener("webglcontextrestored", handleContextRestored);

  let resizeObserver: ResizeObserver | null = null;
  if (typeof ResizeObserver === "function") {
    resizeObserver = new ResizeObserver(() => {
      if (!disposed) onResize();
    });
    resizeObserver.observe(canvas);
  }

  if (contextLost) {
    delete container.dataset[readyKey];
    container.dataset[errorKey] = "true";
    onContextLost?.();
  } else {
    delete container.dataset[errorKey];
    container.dataset[readyKey] = "true";
    onRenderOnce();
    if (docVisible) onStartLoop();
  }

  return {
    isContextLost: () => contextLost,
    isDocVisible: () => docVisible,
    isDisposed: () => disposed,
    dispose() {
      if (disposed) return;
      disposed = true;
      resizeObserver?.disconnect();
      if (typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", onVisibilityChange);
      }
      canvas.removeEventListener("webglcontextlost", handleContextLost);
      canvas.removeEventListener("webglcontextrestored", handleContextRestored);
    },
  };
}
