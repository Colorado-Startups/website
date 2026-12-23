// Lightweight entry controller for frameless full-body 3D dancing Colympus
// NPCs and their WoW-style quest parchment <dialog>. Deliberately avoids any
// static import of `three` so up-front JS stays minimal.
import type { NpcStage3DController } from "./npc-stage-3d";

export interface NpcStageDeps {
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
  loadStage3D: () => Promise<{
    mountNpcStage3D: (
      container: HTMLElement,
      canvas: HTMLCanvasElement,
      modelUrl: string,
    ) => Promise<NpcStage3DController>;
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
    return Boolean(probe.getContext("webgl2") || probe.getContext("webgl"));
  } catch {
    return false;
  }
}

function defaultLoadStage3D() {
  return import("./npc-stage-3d");
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function openDialog(dialog: HTMLDialogElement): void {
  dialog.hidden = false;
  if (typeof dialog.showModal === "function") {
    if (!dialog.open) dialog.showModal();
  } else {
    dialog.setAttribute("open", "");
  }
}

function closeDialog(dialog: HTMLDialogElement): void {
  if (typeof dialog.close === "function" && dialog.open) {
    dialog.close();
  } else {
    dialog.removeAttribute("open");
  }
  dialog.hidden = true;
}

export function initCharacterNpcs(
  root: ParentNode = document,
  deps: Partial<NpcStageDeps> = {},
): () => void {
  const npcs = [...root.querySelectorAll<HTMLElement>("[data-character-npc]")].filter(
    (el) => el.dataset.npcInit !== "true",
  );
  if (npcs.length === 0) return () => undefined;

  const mm = deps.matchMedia ?? ((q: string) => window.matchMedia(q));
  const motionQuery = mm("(prefers-reduced-motion: reduce)");
  let reduceMotion = motionQuery.matches;
  const hasWebGL = deps.hasWebGL ?? defaultHasWebGL;
  const loadStage3D = deps.loadStage3D ?? defaultLoadStage3D;
  const createObserver =
    deps.createObserver ??
    (typeof IntersectionObserver === "function"
      ? (cb: IntersectionObserverCallback, opts: IntersectionObserverInit) => new IntersectionObserver(cb, opts)
      : undefined);

  const cleanups: Array<() => void> = [];
  const controllers = new Map<HTMLElement, NpcStage3DController>();
  const loadingStages = new Set<HTMLElement>();
  const visibleStages = new Set<HTMLElement>();
  const pausedStages = new Set<HTMLElement>();
  const stageToContainer = new Map<Element, HTMLElement>();
  let disposed = false;

  const stopAll3D = () => {
    for (const [stage, ctrl] of controllers.entries()) {
      ctrl.dispose();
      delete stage.dataset.npc3dReady;
    }
    controllers.clear();
    visibleStages.clear();
  };

  const bootStage = async (stage: HTMLElement) => {
    if (disposed || reduceMotion || loadingStages.has(stage) || controllers.has(stage)) return;
    const modelUrl = stage.dataset.npcModel;
    const canvas = stage.querySelector<HTMLCanvasElement>("canvas");
    if (!modelUrl || !canvas) return;

    loadingStages.add(stage);
    try {
      const mod = await loadStage3D();
      if (disposed || reduceMotion) return;
      const ctrl = await mod.mountNpcStage3D(stage, canvas, modelUrl);
      if (disposed || reduceMotion) {
        ctrl.dispose();
        delete stage.dataset.npc3dReady;
        return;
      }
      ctrl.setPaused(pausedStages.has(stage));
      ctrl.setVisible(visibleStages.has(stage));
      controllers.set(stage, ctrl);
    } catch {
      observer?.unobserve(stage);
      if (!disposed) {
        delete stage.dataset.npc3dReady;
        stage.dataset.npc3dError = "true";
      }
    } finally {
      loadingStages.delete(stage);
    }
  };

  const observer =
    !reduceMotion && createObserver && hasWebGL()
      ? createObserver((entries) => {
          if (reduceMotion) return;
          for (const entry of entries) {
            const stage = stageToContainer.get(entry.target);
            if (!stage) continue;
            const ctrl = controllers.get(stage);
            if (entry.isIntersecting) {
              visibleStages.add(stage);
              if (ctrl) ctrl.setVisible(true);
              else void bootStage(stage);
            } else {
              visibleStages.delete(stage);
              ctrl?.setVisible(false);
            }
          }
        }, OBSERVER_OPTIONS)
      : null;

  const handleMotionChange = (event: { matches: boolean }) => {
    reduceMotion = event.matches;
    if (reduceMotion) {
      observer?.disconnect();
      stopAll3D();
    }
  };
  motionQuery.addEventListener?.("change", handleMotionChange);

  for (const npc of npcs) {
    npc.dataset.npcInit = "true";
    const stage = npc.querySelector<HTMLElement>("[data-npc-model]");
    const dialog = npc.querySelector<HTMLDialogElement>("[data-npc-dialog]");
    const openButtons = [...npc.querySelectorAll<HTMLElement>("[data-npc-open]")];
    const pauseBtn = npc.querySelector<HTMLButtonElement>("[data-npc-pause]");
    const closeButtons = [...npc.querySelectorAll<HTMLButtonElement>("[data-npc-close]")];
    const trackTarget = npc.closest<HTMLElement>(".lp-hero") ?? npc;
    let lastTrigger: HTMLElement | null = null;
    let celebrateTimeout = 0;

    const triggerCelebrate = () => {
      if (!stage || reduceMotion || npc.dataset.npcPaused === "true") return;
      stage.dataset.npcCelebrate = "true";
      controllers.get(stage)?.celebrate();
      if (celebrateTimeout) window.clearTimeout(celebrateTimeout);
      celebrateTimeout = window.setTimeout(() => {
        delete stage.dataset.npcCelebrate;
      }, 600);
    };

    const handleOpen = (event: MouseEvent) => {
      if (
        !dialog ||
        event.defaultPrevented ||
        event.button !== 0 ||
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey ||
        event.altKey
      ) {
        return;
      }
      event.preventDefault();
      lastTrigger = event.currentTarget instanceof HTMLElement ? event.currentTarget : null;
      triggerCelebrate();
      openDialog(dialog);
    };

    const handleClose = () => {
      if (!dialog) return;
      closeDialog(dialog);
      lastTrigger?.focus();
    };

    const handleDialogClick = (event: MouseEvent) => {
      if (event.target === dialog) handleClose();
    };

    const handleDialogCancel = (event: Event) => {
      event.preventDefault();
      handleClose();
    };

    const handleDialogKeydown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        handleClose();
      }
    };

    const handlePointerMove = (event: PointerEvent) => {
      if (reduceMotion || !stage) return;
      const rect = trackTarget.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const nx = clamp(((event.clientX - rect.left) / rect.width) * 2 - 1, -1, 1);
      const ny = clamp(((event.clientY - rect.top) / rect.height) * 2 - 1, -1, 1);
      controllers.get(stage)?.setPointer(nx, ny);
    };

    const handlePointerLeave = () => {
      if (!stage) return;
      controllers.get(stage)?.setPointer(0, 0);
    };

    const handleTogglePause = () => {
      if (!pauseBtn) return;
      const nextPaused = npc.dataset.npcPaused !== "true";
      if (nextPaused) {
        npc.dataset.npcPaused = "true";
        if (stage) pausedStages.add(stage);
      } else {
        delete npc.dataset.npcPaused;
        if (stage) pausedStages.delete(stage);
      }
      pauseBtn.textContent = nextPaused ? "Resume motion" : "Pause motion";
      const label = pauseBtn.getAttribute("aria-label");
      if (label) {
        pauseBtn.setAttribute(
          "aria-label",
          nextPaused
            ? label.replace(/^Pause motion\b/, "Resume motion")
            : label.replace(/^Resume motion\b/, "Pause motion"),
        );
      }
      if (stage) controllers.get(stage)?.setPaused(nextPaused);
    };

    for (const btn of openButtons) btn.addEventListener("click", handleOpen);
    pauseBtn?.addEventListener("click", handleTogglePause);
    for (const btn of closeButtons) btn.addEventListener("click", handleClose);
    if (dialog) {
      dialog.addEventListener("click", handleDialogClick);
      dialog.addEventListener("cancel", handleDialogCancel);
      dialog.addEventListener("keydown", handleDialogKeydown);
    }
    trackTarget.addEventListener("pointermove", handlePointerMove);
    trackTarget.addEventListener("pointerleave", handlePointerLeave);

    if (observer && stage?.dataset.npcModel) {
      stageToContainer.set(stage, stage);
      observer.observe(stage);
    }

    cleanups.push(() => {
      if (celebrateTimeout) window.clearTimeout(celebrateTimeout);
      for (const btn of openButtons) btn.removeEventListener("click", handleOpen);
      pauseBtn?.removeEventListener("click", handleTogglePause);
      for (const btn of closeButtons) btn.removeEventListener("click", handleClose);
      if (dialog) {
        dialog.removeEventListener("click", handleDialogClick);
        dialog.removeEventListener("cancel", handleDialogCancel);
        dialog.removeEventListener("keydown", handleDialogKeydown);
      }
      trackTarget.removeEventListener("pointermove", handlePointerMove);
      trackTarget.removeEventListener("pointerleave", handlePointerLeave);
      delete npc.dataset.npcInit;
    });
  }

  return () => {
    disposed = true;
    motionQuery.removeEventListener?.("change", handleMotionChange);
    observer?.disconnect();
    stopAll3D();
    pausedStages.clear();
    stageToContainer.clear();
    for (const fn of cleanups) fn();
  };
}

export function autoInitCharacterNpcs(): void {
  if (typeof document === "undefined") return;
  initCharacterNpcs(document);
}
