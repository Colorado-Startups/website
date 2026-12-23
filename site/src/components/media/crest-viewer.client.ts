// Lightweight click-or-intersect entry controller for lazy 3D crest viewers.
// Keeps `three` strictly behind dynamic import() so up-front JS stays small
// and / never loads any 3D code or GLB asset.
import type { CrestStage3DController, CrestStage3DOptions } from "./crest-stage-3d";

export interface CrestViewerDeps {
  matchMedia: (query: string) => { matches: boolean };
  hasWebGL: () => boolean;
  createObserver: (
    callback: (entries: Array<{ target: Element; isIntersecting: boolean }>) => void,
    options: IntersectionObserverInit,
  ) => {
    observe(target: Element): void;
    unobserve(target: Element): void;
    disconnect(): void;
  };
  loadStage3D: () => Promise<{
    mountCrestStage3D: (
      container: HTMLElement,
      canvas: HTMLCanvasElement,
      modelUrl: string,
      options?: CrestStage3DOptions,
    ) => Promise<CrestStage3DController>;
  }>;
}

const OBSERVER_OPTIONS: IntersectionObserverInit = {
  rootMargin: "0px",
  threshold: 0.25,
};

const KEY_STEP = 0.22;

function defaultHasWebGL(): boolean {
  if (typeof document === "undefined") return false;
  try {
    const probe = document.createElement("canvas");
    return Boolean(probe.getContext("webgl2") || probe.getContext("webgl"));
  } catch {
    return false;
  }
}

function defaultLoadStage3D() {
  return import("./crest-stage-3d");
}

function setStatus(container: HTMLElement, message: string): void {
  const el = container.querySelector<HTMLElement>("[data-crest-status]");
  if (el) el.textContent = message;
}

function syncPauseButton(button: HTMLButtonElement | null, paused: boolean): void {
  if (!button) return;
  button.setAttribute("aria-pressed", paused ? "true" : "false");
  button.textContent = paused ? "Spin" : "Pause spin";
}

export function initCrestViewers(
  root: ParentNode = document,
  deps: Partial<CrestViewerDeps> = {},
): () => void {
  const viewers = [...root.querySelectorAll<HTMLElement>("[data-crest-viewer]")].filter(
    (el) => el.dataset.crestInit !== "true" && Boolean(el.dataset.crestModel),
  );
  if (viewers.length === 0) return () => undefined;

  const mm = deps.matchMedia ?? ((q: string) => window.matchMedia(q));
  const reduceMotion = mm("(prefers-reduced-motion: reduce)").matches;
  const hasWebGL = deps.hasWebGL ?? defaultHasWebGL;
  const loadStage3D = deps.loadStage3D ?? defaultLoadStage3D;
  const createObserver =
    deps.createObserver ??
    (typeof IntersectionObserver === "function"
      ? (cb: IntersectionObserverCallback, opts: IntersectionObserverInit) => new IntersectionObserver(cb, opts)
      : undefined);

  const cleanups: Array<() => void> = [];
  const controllers = new Map<HTMLElement, CrestStage3DController>();
  const contextLostContainers = new Set<HTMLElement>();
  const loading = new Set<HTMLElement>();
  const failed = new Set<HTMLElement>();
  const visibleMap = new Map<HTMLElement, boolean>();
  const pausedMap = new Map<HTMLElement, boolean>();
  const stageToContainer = new Map<Element, HTMLElement>();
  let disposed = false;

  const boot = async (container: HTMLElement, fromClick = false) => {
    if (disposed || loading.has(container)) return;
    const isRetryAfterLoss = fromClick && contextLostContainers.has(container);
    if (controllers.has(container) && !isRetryAfterLoss) return;

    const modelUrl = container.dataset.crestModel;
    const existingCanvas = container.querySelector<HTMLCanvasElement>("canvas");
    const existingCtrl = isRetryAfterLoss ? controllers.get(container) ?? null : null;
    const activateBtn = container.querySelector<HTMLButtonElement>("[data-crest-activate]");
    const pauseBtn = container.querySelector<HTMLButtonElement>("[data-crest-pause]");
    const resetBtn = container.querySelector<HTMLButtonElement>("[data-crest-reset]");
    if (!modelUrl || !existingCanvas) return;

    if (!hasWebGL()) {
      container.dataset.crest3dError = "true";
      setStatus(container, "3D view unavailable. Showing crest image.");
      return;
    }

    // Mount manual retries after context loss on a fresh canvas so the original
    // canvas and controller stay attached for automatic webglcontextrestored
    // recovery unless the replacement succeeds.
    const targetCanvas = isRetryAfterLoss
      ? (existingCanvas.cloneNode(false) as HTMLCanvasElement)
      : existingCanvas;

    if (fromClick && !isRetryAfterLoss) failed.delete(container);
    loading.add(container);
    if (activateBtn) activateBtn.disabled = true;
    setStatus(container, "Loading 3D crest...");

    const startPaused = reduceMotion;
    const effectiveStartPaused = pausedMap.get(container) ?? startPaused;
    if (!isRetryAfterLoss) pausedMap.set(container, startPaused);
    let mountedCtrl: CrestStage3DController | null = null;
    let retryLost = false;

    const applyFallbackUi = () => {
      delete container.dataset.crest3dReady;
      container.dataset.crest3dError = "true";
      if (activateBtn) {
        activateBtn.disabled = false;
        activateBtn.hidden = false;
      }
      if (pauseBtn) pauseBtn.hidden = true;
      if (resetBtn) resetBtn.hidden = true;
      setStatus(container, "3D view unavailable. Showing crest image.");
    };

    const applyReadyUi = () => {
      if (activateBtn) activateBtn.hidden = true;
      if (pauseBtn) {
        pauseBtn.hidden = false;
        syncPauseButton(pauseBtn, pausedMap.get(container) ?? startPaused);
      }
      if (resetBtn) resetBtn.hidden = false;
      setStatus(container, "3D crest ready. Drag or use arrow keys to rotate.");
    };

    const handleContextLost = () => {
      if (disposed) return;
      if (isRetryAfterLoss && !mountedCtrl) {
        retryLost = true;
        return;
      }
      if (mountedCtrl && controllers.get(container) !== mountedCtrl) return;
      failed.add(container);
      contextLostContainers.add(container);
      applyFallbackUi();
    };

    const handleContextRestored = () => {
      if (disposed) return;
      if (!mountedCtrl || controllers.get(container) !== mountedCtrl) return;
      failed.delete(container);
      contextLostContainers.delete(container);
      applyReadyUi();
      mountedCtrl.setVisible(visibleMap.get(container) ?? true);
    };

    const showFallback = () => {
      if (isRetryAfterLoss) {
        // Keep existingCtrl alive on its original canvas for browser restoration.
        if (!disposed && contextLostContainers.has(container)) applyFallbackUi();
        return;
      }
      failed.add(container);
      contextLostContainers.delete(container);
      const ctrl = controllers.get(container);
      if (ctrl) {
        controllers.delete(container);
        ctrl.dispose();
      }
      if (!disposed) applyFallbackUi();
    };

    try {
      const mod = await loadStage3D();
      if (disposed) return;
      if (isRetryAfterLoss && !contextLostContainers.has(container)) return;

      const ctrl = await mod.mountCrestStage3D(container, targetCanvas, modelUrl, {
        startPaused: effectiveStartPaused,
        onContextLost: handleContextLost,
        onContextRestored: handleContextRestored,
      });
      if (disposed) {
        ctrl.dispose();
        return;
      }
      if (isRetryAfterLoss) {
        // If the original controller recovered while retrying, discard the duplicate
        // and restore ready dataset attributes in case the lost retry touched them.
        if (!contextLostContainers.has(container)) {
          delete container.dataset.crest3dError;
          container.dataset.crest3dReady = "true";
          ctrl.dispose();
          return;
        }
        // If the retry itself came back lost, keep the original controller eligible for restore.
        if (retryLost) {
          ctrl.dispose();
          applyFallbackUi();
          return;
        }
        existingCanvas.replaceWith(targetCanvas);
        existingCtrl?.dispose();
        mountedCtrl = ctrl;
        controllers.set(container, ctrl);
        failed.delete(container);
        contextLostContainers.delete(container);
        ctrl.setVisible(fromClick || (visibleMap.get(container) ?? true));
        applyReadyUi();
        return;
      }

      mountedCtrl = ctrl;
      controllers.set(container, ctrl);
      ctrl.setVisible(fromClick || (visibleMap.get(container) ?? true));
      if (contextLostContainers.has(container) || container.dataset.crest3dError === "true") {
        applyFallbackUi();
      } else {
        applyReadyUi();
      }
    } catch {
      showFallback();
    } finally {
      loading.delete(container);
    }
  };

  const observer =
    !reduceMotion && createObserver && hasWebGL()
      ? createObserver((entries) => {
          for (const entry of entries) {
            const container = stageToContainer.get(entry.target);
            if (!container) continue;
            visibleMap.set(container, entry.isIntersecting);
            const ctrl = controllers.get(container);
            if (entry.isIntersecting) {
              if (ctrl) ctrl.setVisible(true);
              else if (container.dataset.crestAuto !== "false" && !failed.has(container)) void boot(container, false);
            } else {
              ctrl?.setVisible(false);
            }
          }
        }, OBSERVER_OPTIONS)
      : null;

  for (const container of viewers) {
    container.dataset.crestInit = "true";
    const stage = container.querySelector<HTMLElement>("[data-crest-stage]");
    const activateBtn = container.querySelector<HTMLButtonElement>("[data-crest-activate]");
    const pauseBtn = container.querySelector<HTMLButtonElement>("[data-crest-pause]");
    const resetBtn = container.querySelector<HTMLButtonElement>("[data-crest-reset]");

    const onActivate = () => {
      void boot(container, true);
    };

    const onTogglePause = () => {
      if (contextLostContainers.has(container)) return;
      const ctrl = controllers.get(container);
      if (!ctrl) return;
      const next = !(pausedMap.get(container) ?? false);
      pausedMap.set(container, next);
      ctrl.setPaused(next);
      syncPauseButton(pauseBtn, next);
      setStatus(container, next ? "Crest spin paused." : "Crest spin resumed.");
    };

    const onReset = () => {
      if (contextLostContainers.has(container)) return;
      const ctrl = controllers.get(container);
      if (!ctrl) return;
      ctrl.resetView();
      setStatus(container, "View reset.");
    };

    const onKeydown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (contextLostContainers.has(container)) return;
      const ctrl = controllers.get(container);
      if (!ctrl) return;
      if (event.key === "ArrowLeft") {
        event.preventDefault();
        ctrl.nudge(-KEY_STEP, 0);
      } else if (event.key === "ArrowRight") {
        event.preventDefault();
        ctrl.nudge(KEY_STEP, 0);
      } else if (event.key === "ArrowUp") {
        event.preventDefault();
        ctrl.nudge(0, -KEY_STEP);
      } else if (event.key === "ArrowDown") {
        event.preventDefault();
        ctrl.nudge(0, KEY_STEP);
      } else if (event.key === "r" || event.key === "R") {
        event.preventDefault();
        ctrl.resetView();
        setStatus(container, "View reset.");
      }
    };

    activateBtn?.addEventListener("click", onActivate);
    pauseBtn?.addEventListener("click", onTogglePause);
    resetBtn?.addEventListener("click", onReset);
    stage?.addEventListener("keydown", onKeydown);

    if (observer && stage && container.dataset.crestAuto !== "false") {
      stageToContainer.set(stage, container);
      observer.observe(stage);
    }

    cleanups.push(() => {
      activateBtn?.removeEventListener("click", onActivate);
      pauseBtn?.removeEventListener("click", onTogglePause);
      resetBtn?.removeEventListener("click", onReset);
      stage?.removeEventListener("keydown", onKeydown);
      delete container.dataset.crestInit;
    });
  }

  return () => {
    disposed = true;
    observer?.disconnect();
    for (const ctrl of controllers.values()) ctrl.dispose();
    controllers.clear();
    contextLostContainers.clear();
    loading.clear();
    failed.clear();
    visibleMap.clear();
    pausedMap.clear();
    stageToContainer.clear();
    for (const fn of cleanups) fn();
  };
}

export function autoInitCrestViewers(): void {
  if (typeof document === "undefined") return;
  initCrestViewers(document);
}
