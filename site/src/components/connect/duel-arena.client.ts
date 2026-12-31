// Lightweight lazy entry controller for the /connect/ 3D glowing blade duel
// arena. Zero static `three` import so up-front JS stays minimal.
import type { DuelArena3DController, DuelArena3DOptions, DuelSide } from "./duel-arena-3d";
import {
  acquireWebglSlot,
  enqueueWebglMount,
  releaseWebglSlot,
  touchWebglSlot,
} from "../../lib/three/webgl-pool";

export interface DuelArenaDeps {
  matchMedia: (query: string) => {
    matches: boolean;
    addEventListener?: (type: "change", listener: (e: { matches: boolean }) => void) => void;
    removeEventListener?: (type: "change", listener: (e: { matches: boolean }) => void) => void;
  };
  hasWebGL: () => boolean;
  createObserver: (
    callback: (entries: Array<{ target: Element; isIntersecting: boolean }>) => void,
    options: IntersectionObserverInit,
  ) => {
    observe(target: Element): void;
    unobserve(target: Element): void;
    disconnect(): void;
  };
  loadArena3D: () => Promise<{
    mountDuelArena3D: (
      container: HTMLElement,
      canvas: HTMLCanvasElement,
      options: DuelArena3DOptions,
    ) => Promise<DuelArena3DController>;
  }>;
}

const OBSERVER_OPTIONS: IntersectionObserverInit = {
  rootMargin: "200px 0px",
  threshold: 0.01,
};

function defaultHasWebGL(): boolean {
  if (typeof document === "undefined") return false;
  try {
    const probe = document.createElement("canvas");
    const ctx = probe.getContext("webgl2") || probe.getContext("webgl");
    if (!ctx) return false;
    ctx.getExtension("WEBGL_lose_context")?.loseContext();
    return true;
  } catch {
    return false;
  }
}

function defaultLoadArena3D() {
  return import("./duel-arena-3d");
}

function readSide(banner: HTMLElement | null, arena: HTMLElement): DuelSide {
  const raw = banner?.dataset.activeSide ?? arena.dataset.activeSide;
  return raw === "dark" ? "dark" : "light";
}

export function initDuelArena(
  root: Document | HTMLElement = document,
  deps: Partial<DuelArenaDeps> = {},
): () => void {
  const arena = root.querySelector<HTMLElement>("[data-duel-arena]");
  if (!arena || arena.dataset.duelInit === "true") return () => undefined;

  const lightModelUrl = arena.dataset.lightModel;
  const darkModelUrl = arena.dataset.darkModel;
  if (!lightModelUrl || !darkModelUrl) return () => undefined;

  const banner = arena.closest<HTMLElement>("[data-open-state-banner]");
  const pauseBtn = arena.querySelector<HTMLButtonElement>("[data-duel-pause]");
  const mm = deps.matchMedia ?? ((q: string) => window.matchMedia(q));
  const motionQuery = mm("(prefers-reduced-motion: reduce)");
  let reduceMotion = motionQuery.matches;
  let userPaused = false;
  let disposed = false;
  let loading = false;
  let visible = false;
  let controller: DuelArena3DController | null = null;
  const poolId = Symbol("duel-arena-webgl");

  arena.dataset.duelInit = "true";
  arena.dataset.activeSide = readSide(banner, arena);

  const syncPauseButton = () => {
    if (!pauseBtn) return;
    pauseBtn.hidden = reduceMotion || arena.dataset.duelError === "true";
    pauseBtn.setAttribute("aria-pressed", userPaused ? "true" : "false");
    pauseBtn.textContent = userPaused ? "Resume motion" : "Pause motion";
  };
  syncPauseButton();

  const hasWebGL = deps.hasWebGL ?? defaultHasWebGL;
  const webglAvailable = hasWebGL();
  if (!webglAvailable) {
    if (pauseBtn) pauseBtn.hidden = true;
    return () => {
      delete arena.dataset.duelInit;
    };
  }

  const loadArena3D = deps.loadArena3D ?? defaultLoadArena3D;

  const teardown = () => {
    if (controller) {
      controller.dispose();
      controller = null;
    }
    releaseWebglSlot(poolId);
    delete arena.dataset.duelReady;
  };

  const boot = async () => {
    if (disposed || loading || controller || arena.dataset.duelError === "true") return;
    const canvas = arena.querySelector<HTMLCanvasElement>("canvas.duel-arena__canvas");
    if (!canvas) return;
    loading = true;
    try {
      const mod = await loadArena3D();
      if (disposed) return;
      await enqueueWebglMount(async () => {
        if (disposed || controller) return;
        const freshCanvas = arena.querySelector<HTMLCanvasElement>("canvas.duel-arena__canvas");
        if (!freshCanvas) return;
        acquireWebglSlot(poolId, {
          isHidden: () => Boolean(arena.closest("[hidden]")),
          isVisible: () => visible && !userPaused && !reduceMotion,
          evict: () => {
            teardown();
            const stale = arena.querySelector<HTMLCanvasElement>("canvas.duel-arena__canvas");
            if (stale) {
              const replacement = stale.ownerDocument.createElement("canvas");
              for (const attr of stale.attributes) {
                replacement.setAttribute(attr.name, attr.value);
              }
              stale.replaceWith(replacement);
            }
          },
        });
        const ctrl = await mod.mountDuelArena3D(arena, freshCanvas, {
          lightModelUrl,
          darkModelUrl,
          initialSide: readSide(banner, arena),
          initialReducedMotion: reduceMotion,
        });
        if (disposed) {
          releaseWebglSlot(poolId);
          ctrl.dispose();
          return;
        }
        controller = ctrl;
        controller.setPaused(userPaused);
        controller.setVisible(visible);
      });
    } catch {
      releaseWebglSlot(poolId);
      observer?.unobserve(arena);
      if (!disposed) {
        delete arena.dataset.duelReady;
        arena.dataset.duelError = "true";
        if (pauseBtn) pauseBtn.hidden = true;
      }
    } finally {
      loading = false;
    }
  };

  const onPauseClick = () => {
    if (reduceMotion) return;
    userPaused = !userPaused;
    syncPauseButton();
    controller?.setPaused(userPaused);
  };
  pauseBtn?.addEventListener("click", onPauseClick);

  const onMotionChange = (event: { matches: boolean }) => {
    reduceMotion = event.matches;
    syncPauseButton();
    controller?.setReducedMotion(reduceMotion);
  };
  motionQuery.addEventListener?.("change", onMotionChange);

  let sideObserver: MutationObserver | null = null;
  if (banner && typeof MutationObserver === "function") {
    sideObserver = new MutationObserver(() => {
      const nextSide = readSide(banner, arena);
      arena.dataset.activeSide = nextSide;
      controller?.setActiveSide(nextSide);
    });
    sideObserver.observe(banner, { attributes: true, attributeFilter: ["data-active-side"] });
  }

  const createObserver =
    deps.createObserver ??
    (typeof IntersectionObserver === "function"
      ? (cb: IntersectionObserverCallback, opts: IntersectionObserverInit) =>
          new IntersectionObserver(cb, opts)
      : undefined);

  const observer = createObserver
    ? createObserver((entries) => {
        for (const entry of entries) {
          if (entry.target !== arena) continue;
          visible = entry.isIntersecting;
          if (visible) {
            if (arena.dataset.duelError === "true") {
              observer?.unobserve(arena);
              continue;
            }
            if (controller) {
              touchWebglSlot(poolId);
              controller.setVisible(true);
            } else {
              void boot();
            }
          } else {
            controller?.setVisible(false);
          }
        }
      }, OBSERVER_OPTIONS)
    : null;

  if (observer) {
    observer.observe(arena);
  } else {
    visible = true;
    void boot();
  }

  return () => {
    disposed = true;
    observer?.disconnect();
    sideObserver?.disconnect();
    motionQuery.removeEventListener?.("change", onMotionChange);
    pauseBtn?.removeEventListener("click", onPauseClick);
    teardown();
    delete arena.dataset.duelInit;
  };
}
