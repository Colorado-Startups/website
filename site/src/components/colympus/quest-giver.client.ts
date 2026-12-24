// Lightweight entry controller for interactive Colympus Quest Givers and
// their High-Tech Quest Parchment <dialog>. Deliberately avoids any static
// import of `three` so the 75 KB up-front home JS budget stays untouched.
import type { QuestStage3DController } from "./quest-stage-3d";
import {
  acquireWebglSlot,
  activeWebglSlotCount,
  activeWebglSlotCountExcluding,
  enqueueWebglMount,
  MAX_ACTIVE_WEBGL_CONTEXTS,
  releaseWebglSlot,
  touchWebglSlot,
} from "../../lib/three/webgl-pool";

export interface QuestGiverDeps {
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
    mountQuestStage3D: (
      container: HTMLElement,
      canvas: HTMLCanvasElement,
      modelUrl: string,
    ) => Promise<QuestStage3DController>;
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
  return import("./quest-stage-3d");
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

export function initQuestGivers(
  root: ParentNode = document,
  deps: Partial<QuestGiverDeps> = {},
): () => void {
  const encounters = [...root.querySelectorAll<HTMLElement>("[data-colympus-quest]")].filter(
    (el) => el.dataset.questInit !== "true",
  );
  if (encounters.length === 0) return () => undefined;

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
  const controllers = new Map<HTMLElement, QuestStage3DController>();
  const stagePoolIds = new Map<HTMLElement, symbol>();
  const loadingStages = new Set<HTMLElement>();
  const visibleStages = new Set<HTMLElement>();
  const stageToContainer = new Map<Element, HTMLElement>();
  let disposed = false;

  const poolIdFor = (stage: HTMLElement): symbol => {
    let id = stagePoolIds.get(stage);
    if (!id) {
      id = Symbol("quest-webgl");
      stagePoolIds.set(stage, id);
    }
    return id;
  };

  const replaceCanvas = (stage: HTMLElement) => {
    const canvas =
      stage.querySelector<HTMLCanvasElement>("canvas.quest-stage__canvas") ??
      stage.querySelector<HTMLCanvasElement>("canvas");
    if (!canvas) return;
    const fresh = canvas.ownerDocument.createElement("canvas");
    for (const attr of canvas.attributes) {
      fresh.setAttribute(attr.name, attr.value);
    }
    canvas.replaceWith(fresh);
  };

  const evictStage = (stage: HTMLElement) => {
    const ctrl = controllers.get(stage);
    if (!ctrl) return;
    controllers.delete(stage);
    const id = stagePoolIds.get(stage);
    if (id) releaseWebglSlot(id);
    ctrl.dispose();
    delete stage.dataset.quest3dReady;
    replaceCanvas(stage);
  };

  const bootStage = async (stage: HTMLElement) => {
    if (disposed || loadingStages.has(stage) || controllers.has(stage)) return;
    const modelUrl = stage.dataset.questModel;
    const canvas = stage.querySelector<HTMLCanvasElement>("canvas");
    if (!modelUrl || !canvas) return;

    loadingStages.add(stage);
    try {
      const mod = await loadStage3D();
      if (disposed || controllers.has(stage)) return;

      await enqueueWebglMount(async () => {
        if (disposed || controllers.has(stage)) return;
        const poolId = poolIdFor(stage);
        if (!visibleStages.has(stage) && activeWebglSlotCount() >= MAX_ACTIVE_WEBGL_CONTEXTS) {
          return;
        }
        const freshCanvas =
          stage.querySelector<HTMLCanvasElement>("canvas.quest-stage__canvas") ??
          stage.querySelector<HTMLCanvasElement>("canvas");
        if (!freshCanvas) return;

        let evicted = false;
        acquireWebglSlot(poolId, {
          isVisible: () => visibleStages.has(stage),
          evict: () => {
            evicted = true;
            evictStage(stage);
          },
        });
        let ctrl: QuestStage3DController;
        try {
          ctrl = await mod.mountQuestStage3D(stage, freshCanvas, modelUrl);
        } catch (err) {
          releaseWebglSlot(poolId);
          throw err;
        }
        const superseded =
          disposed ||
          evicted ||
          (!visibleStages.has(stage) &&
            activeWebglSlotCountExcluding(poolId) >= MAX_ACTIVE_WEBGL_CONTEXTS);
        if (superseded) {
          releaseWebglSlot(poolId);
          ctrl.dispose();
          delete stage.dataset.quest3dReady;
          replaceCanvas(stage);
          return;
        }
        ctrl.setVisible(visibleStages.has(stage));
        controllers.set(stage, ctrl);
      });
    } catch {
      observer?.unobserve(stage);
      if (!disposed) {
        delete stage.dataset.quest3dReady;
        stage.dataset.quest3dError = "true";
      }
    } finally {
      loadingStages.delete(stage);
    }
  };

  const observer =
    !reduceMotion && createObserver && hasWebGL()
      ? createObserver((entries) => {
          for (const entry of entries) {
            const stage = stageToContainer.get(entry.target);
            if (!stage) continue;
            const ctrl = controllers.get(stage);
            if (entry.isIntersecting) {
              visibleStages.add(stage);
              if (ctrl) {
                touchWebglSlot(poolIdFor(stage));
                ctrl.setVisible(true);
              } else {
                void bootStage(stage);
              }
            } else {
              visibleStages.delete(stage);
              ctrl?.setVisible(false);
            }
          }
        }, OBSERVER_OPTIONS)
      : null;

  for (const encounter of encounters) {
    encounter.dataset.questInit = "true";
    const stage = encounter.querySelector<HTMLElement>("[data-quest-model]") ?? encounter.querySelector<HTMLElement>(".quest-stage");
    const dialog = encounter.querySelector<HTMLDialogElement>("[data-quest-dialog]");
    const openButtons = [...encounter.querySelectorAll<HTMLButtonElement>("[data-quest-open]")];
    const closeButtons = [...encounter.querySelectorAll<HTMLButtonElement>("[data-quest-close]")];
    let lastTrigger: HTMLElement | null = null;
    let greetTimeout = 0;

    const triggerGreet = () => {
      if (!stage || reduceMotion) return;
      stage.dataset.questGreet = "true";
      controllers.get(stage)?.greet();
      if (greetTimeout) window.clearTimeout(greetTimeout);
      greetTimeout = window.setTimeout(() => {
        delete stage.dataset.questGreet;
      }, 600);
    };

    const handleOpen = (event: Event) => {
      if (!dialog) return;
      lastTrigger = event.currentTarget instanceof HTMLElement ? event.currentTarget : null;
      triggerGreet();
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
      if (reduceMotion) return;
      const rect = encounter.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const nx = clamp(((event.clientX - rect.left) / rect.width) * 2 - 1, -1, 1);
      const ny = clamp(((event.clientY - rect.top) / rect.height) * 2 - 1, -1, 1);
      encounter.style.setProperty("--quest-tilt-x", nx.toFixed(3));
      encounter.style.setProperty("--quest-tilt-y", ny.toFixed(3));
      if (stage) controllers.get(stage)?.setPointer(nx, ny);
    };

    const handlePointerLeave = () => {
      encounter.style.setProperty("--quest-tilt-x", "0");
      encounter.style.setProperty("--quest-tilt-y", "0");
      if (stage) controllers.get(stage)?.setPointer(0, 0);
    };

    for (const btn of openButtons) btn.addEventListener("click", handleOpen);
    for (const btn of closeButtons) btn.addEventListener("click", handleClose);
    if (dialog) {
      dialog.addEventListener("click", handleDialogClick);
      dialog.addEventListener("cancel", handleDialogCancel);
      dialog.addEventListener("keydown", handleDialogKeydown);
    }
    encounter.addEventListener("pointermove", handlePointerMove);
    encounter.addEventListener("pointerleave", handlePointerLeave);

    if (observer && stage?.dataset.questModel) {
      stageToContainer.set(stage, stage);
      observer.observe(stage);
    }

    cleanups.push(() => {
      if (greetTimeout) window.clearTimeout(greetTimeout);
      for (const btn of openButtons) btn.removeEventListener("click", handleOpen);
      for (const btn of closeButtons) btn.removeEventListener("click", handleClose);
      if (dialog) {
        dialog.removeEventListener("click", handleDialogClick);
        dialog.removeEventListener("cancel", handleDialogCancel);
        dialog.removeEventListener("keydown", handleDialogKeydown);
      }
      encounter.removeEventListener("pointermove", handlePointerMove);
      encounter.removeEventListener("pointerleave", handlePointerLeave);
      delete encounter.dataset.questInit;
    });
  }

  return () => {
    disposed = true;
    observer?.disconnect();
    for (const stage of [...controllers.keys()]) evictStage(stage);
    controllers.clear();
    visibleStages.clear();
    stageToContainer.clear();
    for (const fn of cleanups) fn();
  };
}

export function autoInitQuestGivers(): void {
  if (typeof document === "undefined") return;
  initQuestGivers(document);
}
