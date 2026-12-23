// Dynamically imported 3D WebGL stage for Colympus Quest Givers (pilot:
// Gameia on / and Resourzeus on /ecosystem-canvas/). Kept out of the up-front
// JS bundle via dynamic import() in quest-giver.client.ts.
import {
  ACESFilmicToneMapping,
  AnimationMixer,
  Box3,
  DirectionalLight,
  Group,
  HemisphereLight,
  Object3D,
  PerspectiveCamera,
  Scene,
  SRGBColorSpace,
  TextureLoader,
  Vector3,
  WebGLRenderer,
} from "three";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

export interface QuestStage3DController {
  setPointer(nx: number, ny: number): void;
  greet(): void;
  setVisible(visible: boolean): void;
  dispose(): void;
}

const MAX_PIXEL_RATIO = 2;
const TARGET_HEIGHT = 1.9;
const MAX_YAW = 0.38;
const MAX_PITCH = 0.1;

function disposeMaterial(material: { dispose(): void }): void {
  for (const value of Object.values(material)) {
    const tex = value as { isTexture?: boolean; dispose?: () => void } | null | undefined;
    if (tex?.isTexture && typeof tex.dispose === "function") {
      tex.dispose();
    }
  }
  material.dispose();
}

function disposeObject(root: Group): void {
  root.traverse((obj) => {
    const mesh = obj as {
      geometry?: { dispose(): void };
      material?: { dispose(): void } | Array<{ dispose(): void }>;
    };
    mesh.geometry?.dispose();
    if (Array.isArray(mesh.material)) {
      for (const m of mesh.material) disposeMaterial(m);
    } else if (mesh.material) {
      disposeMaterial(mesh.material);
    }
  });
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
  const width = Math.max(1, Math.round(canvas.clientWidth || container.clientWidth || 112));
  const height = Math.max(1, Math.round(canvas.clientHeight || container.clientHeight || 112));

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
  renderer.toneMappingExposure = 1.15;

  const scene = new Scene();
  const camera = new PerspectiveCamera(30, width / height, 0.1, 20);
  // Hero 3/4 upper-body framing so face, robes, and idle motion read clearly inside the circular stage.
  camera.position.set(0, 1.34, 2.35);
  camera.lookAt(0, 1.24, 0);

  // Sunlit Olympus light-mode lighting rig matching Colorado State Blue + Aspen Gold palette.
  const hemi = new HemisphereLight(0xebf5fe, 0xfaf3dd, 1.4);
  scene.add(hemi);

  const keyLight = new DirectionalLight(0xfff8e7, 1.8);
  keyLight.position.set(2.2, 3.4, 3.2);
  scene.add(keyLight);

  const rimLight = new DirectionalLight(0xffd100, 0.75);
  rimLight.position.set(-2.5, 2.2, -1.8);
  scene.add(rimLight);

  const fillLight = new DirectionalLight(0xdfe8f7, 0.55);
  fillLight.position.set(-1.8, 1.2, 2.0);
  scene.add(fillLight);

  const pivot = new Group();
  scene.add(pivot);

  let disposed = false;
  let contextLost = false;
  let visible = true;
  let docVisible = typeof document === "undefined" ? true : !document.hidden;
  let rafId = 0;
  let lastMs = performance.now();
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
    delete container.dataset.quest3dReady;
    container.dataset.quest3dError = "true";
  };

  if (typeof document !== "undefined") {
    docVisible = !document.hidden;
    document.addEventListener("visibilitychange", onVisibilityChange);
  }
  canvas.addEventListener("webglcontextlost", onContextLost);

  let resizeObserver: ResizeObserver | null = null;
  if (typeof ResizeObserver === "function") {
    resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(canvas);
  }

  const gl = typeof renderer.getContext === "function" ? renderer.getContext() : null;
  if (gl?.isContextLost?.()) {
    contextLost = true;
    delete container.dataset.quest3dReady;
    container.dataset.quest3dError = "true";
  } else {
    renderer.render(scene, camera);
    delete container.dataset.quest3dError;
    container.dataset.quest3dReady = "true";
    startLoop();
  }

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
