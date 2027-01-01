// Lightweight entry controller for frameless full-body 3D dancing Colympus
// NPCs and their WoW-style quest parchment <dialog>. Deliberately avoids any
// static import of `three` so up-front JS stays minimal.
import type { NpcStage3DController } from "./npc-stage-3d";
import {
  acquireWebglSlot,
  activeWebglSlotCount,
  activeWebglSlotCountExcluding,
  enqueueWebglMount,
  MAX_ACTIVE_WEBGL_CONTEXTS,
  releaseWebglSlot,
  touchWebglSlot,
} from "../../lib/three/webgl-pool";

export { MAX_ACTIVE_WEBGL_CONTEXTS };

type MovementMode = "greeting" | "dance" | "battle";

function isMovementMode(value: string | undefined): value is MovementMode {
  return value === "greeting" || value === "dance" || value === "battle";
}

export interface NpcStageDeps {
  matchMedia: (query: string) => {
    matches: boolean;
    addEventListener?: (type: "change", listener: (e: { matches: boolean }) => void) => void;
    removeEventListener?: (type: "change", listener: (e: { matches: boolean }) => void) => void;
  };
  hasWebGL: () => boolean;
  maxActiveContexts?: number;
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
    const ctx = probe.getContext("webgl2") || probe.getContext("webgl");
    if (!ctx) return false;
    ctx.getExtension("WEBGL_lose_context")?.loseContext();
    return true;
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
  const webglAvailable = hasWebGL();
  const useGlobalPool = deps.maxActiveContexts === undefined;
  const maxActiveContexts = Math.max(
    1,
    Math.floor(deps.maxActiveContexts ?? MAX_ACTIVE_WEBGL_CONTEXTS),
  );
  const loadStage3D = deps.loadStage3D ?? defaultLoadStage3D;
  const createObserver =
    deps.createObserver ??
    (typeof IntersectionObserver === "function"
      ? (cb: IntersectionObserverCallback, opts: IntersectionObserverInit) => new IntersectionObserver(cb, opts)
      : undefined);

  const cleanups: Array<() => void> = [];
  const controllers = new Map<HTMLElement, NpcStage3DController>();
  const stagePoolIds = new Map<HTMLElement, symbol>();
  const loadingStages = new Set<HTMLElement>();
  const visibleStages = new Set<HTMLElement>();
  const pausedStages = new Set<HTMLElement>();
  const pauseButtons: HTMLButtonElement[] = [];
  const moveGroups: Array<{ group: HTMLElement; hasModel: boolean }> = [];
  const stageToContainer = new Map<Element, HTMLElement>();
  let mountQueue: Promise<void> = Promise.resolve();
  let disposed = false;

  const poolIdFor = (stage: HTMLElement): symbol => {
    let id = stagePoolIds.get(stage);
    if (!id) {
      id = Symbol("npc-webgl");
      stagePoolIds.set(stage, id);
    }
    return id;
  };

  const touchStage = (stage: HTMLElement) => {
    const ctrl = controllers.get(stage);
    if (!ctrl) return;
    controllers.delete(stage);
    controllers.set(stage, ctrl);
    if (useGlobalPool) touchWebglSlot(poolIdFor(stage));
  };

  const replaceCanvas = (stage: HTMLElement) => {
    const canvas =
      stage.querySelector<HTMLCanvasElement>("canvas.npc-stage__canvas") ??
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
    if (useGlobalPool) {
      const id = stagePoolIds.get(stage);
      if (id) releaseWebglSlot(id);
    }
    ctrl.dispose();
    delete stage.dataset.npc3dReady;
    replaceCanvas(stage);
  };

  const enforcePoolCap = (incomingStage: HTMLElement, onEvict?: () => void) => {
    if (useGlobalPool) {
      acquireWebglSlot(
        poolIdFor(incomingStage),
        {
          isHidden: () => Boolean(incomingStage.closest("[hidden]")),
          isVisible: () => visibleStages.has(incomingStage) && !pausedStages.has(incomingStage),
          evict: () => {
            onEvict?.();
            evictStage(incomingStage);
          },
        },
        maxActiveContexts,
      );
      return;
    }
    while (controllers.size >= maxActiveContexts) {
      let victim: HTMLElement | null = null;
      for (const active of controllers.keys()) {
        if (active !== incomingStage && active.closest("[hidden]")) {
          victim = active;
          break;
        }
      }
      if (!victim) {
        for (const active of controllers.keys()) {
          if (active !== incomingStage && !visibleStages.has(active)) {
            victim = active;
            break;
          }
        }
      }
      if (!victim) {
        for (const active of controllers.keys()) {
          if (active !== incomingStage) {
            victim = active;
            break;
          }
        }
      }
      if (!victim) break;
      evictStage(victim);
    }
  };

  const stopAll3D = () => {
    for (const stage of [...controllers.keys()]) {
      evictStage(stage);
    }
    controllers.clear();
    visibleStages.clear();
  };

  const bootStage = async (stage: HTMLElement, forceMount = false) => {
    if (disposed || reduceMotion || loadingStages.has(stage) || controllers.has(stage)) return;
    const modelUrl = stage.dataset.npcModel;
    if (!modelUrl) return;
    const hasCanvas = Boolean(
      stage.querySelector<HTMLCanvasElement>("canvas.npc-stage__canvas") ??
        stage.querySelector<HTMLCanvasElement>("canvas"),
    );
    if (!hasCanvas) return;

    loadingStages.add(stage);
    try {
      const mod = await loadStage3D();
      if (disposed || reduceMotion) return;

      const runMount = async () => {
        if (disposed || reduceMotion || controllers.has(stage)) return;
        const poolId = poolIdFor(stage);
        const isVisible = !observer || visibleStages.has(stage);
        const countBefore = useGlobalPool ? activeWebglSlotCount() : controllers.size;
        const skippedBeforeMount =
          ((!forceMount && !isVisible) || pausedStages.has(stage)) &&
          countBefore >= maxActiveContexts;
        if (skippedBeforeMount) return;

        const canvas =
          stage.querySelector<HTMLCanvasElement>("canvas.npc-stage__canvas") ??
          stage.querySelector<HTMLCanvasElement>("canvas");
        if (!canvas) return;

        let evicted = false;
        enforcePoolCap(stage, () => {
          evicted = true;
        });
        let ctrl: NpcStage3DController;
        try {
          ctrl = await mod.mountNpcStage3D(stage, canvas, modelUrl);
        } catch (err) {
          if (useGlobalPool) releaseWebglSlot(poolId);
          throw err;
        }
        const isVisibleAfterMount = !observer || visibleStages.has(stage);
        const otherActive = useGlobalPool
          ? activeWebglSlotCountExcluding(poolId)
          : controllers.size;
        const superseded =
          evicted ||
          (((!forceMount && !isVisibleAfterMount) || pausedStages.has(stage)) &&
            otherActive >= maxActiveContexts);
        if (disposed || reduceMotion || superseded) {
          if (useGlobalPool) releaseWebglSlot(poolId);
          ctrl.dispose();
          delete stage.dataset.npc3dReady;
          replaceCanvas(stage);
          return;
        }
        ctrl.setVisible(isVisibleAfterMount && !pausedStages.has(stage));
        const desiredMove = stage.dataset.npcMovement;
        if (isMovementMode(desiredMove)) {
          ctrl.setMovement?.(desiredMove);
        }
        controllers.set(stage, ctrl);
      };

      if (useGlobalPool) {
        await enqueueWebglMount(runMount);
      } else {
        const task = mountQueue.then(runMount);
        mountQueue = task.catch(() => undefined);
        await task;
      }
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

  const promoteStage = (stage: HTMLElement | null) => {
    if (
      !stage ||
      disposed ||
      reduceMotion ||
      pausedStages.has(stage) ||
      !webglAvailable ||
      stage.dataset.npc3dError === "true" ||
      !stage.dataset.npcModel
    ) {
      return;
    }
    const existing = controllers.get(stage);
    const isVisible = !observer || visibleStages.has(stage);
    if (existing) {
      touchStage(stage);
      existing.setVisible(isVisible);
    } else {
      void bootStage(stage, true);
    }
  };

  const observer =
    !reduceMotion && createObserver && webglAvailable
      ? createObserver((entries) => {
          if (reduceMotion) return;
          for (const entry of entries) {
            const stage = stageToContainer.get(entry.target);
            if (!stage) continue;
            if (entry.isIntersecting) {
              visibleStages.add(stage);
              if (controllers.has(stage)) {
                touchStage(stage);
                controllers.get(stage)?.setVisible(!pausedStages.has(stage));
              } else if (!pausedStages.has(stage) && stage.dataset.npcDefer !== "interaction") {
                void bootStage(stage);
              }
            } else {
              visibleStages.delete(stage);
              controllers.get(stage)?.setVisible(false);
            }
          }
        }, OBSERVER_OPTIONS)
      : null;

  const handleMotionChange = (event: { matches: boolean }) => {
    reduceMotion = event.matches;
    for (const btn of pauseButtons) btn.hidden = reduceMotion;
    for (const item of moveGroups) {
      item.group.hidden = reduceMotion || !webglAvailable || !item.hasModel;
    }
    if (reduceMotion) {
      observer?.disconnect();
      stopAll3D();
    } else if (observer) {
      for (const target of stageToContainer.keys()) {
        observer.observe(target);
      }
    }
  };
  motionQuery.addEventListener?.("change", handleMotionChange);

  for (const npc of npcs) {
    npc.dataset.npcInit = "true";
    const stage = npc.querySelector<HTMLElement>("[data-npc-model]");
    const dialog = npc.querySelector<HTMLDialogElement>("[data-npc-dialog]");
    const openButtons = [...npc.querySelectorAll<HTMLElement>("[data-npc-open]")];
    const closeButtons = [...npc.querySelectorAll<HTMLButtonElement>("[data-npc-close]")];
    const pauseBtn = npc.querySelector<HTMLButtonElement>("[data-npc-pause]");
    const movesGroup = npc.querySelector<HTMLElement>("[data-npc-moves]");
    const moveButtons = [...npc.querySelectorAll<HTMLButtonElement>("button[data-npc-move]")];
    const trackTarget = npc.closest<HTMLElement>(".lp-hero") ?? npc;
    let lastTrigger: HTMLElement | null = null;
    let celebrateTimeout = 0;
    let hoverTimer = 0;
    let userPaused = npc.dataset.npcPaused === "true";
    let externalPaused = false;
    let selectedMovement: MovementMode = isMovementMode(stage?.dataset.npcMovement)
      ? stage.dataset.npcMovement
      : "greeting";
    if (userPaused && stage) pausedStages.add(stage);

    const syncMoveButtons = (mode: MovementMode) => {
      selectedMovement = mode;
      if (stage) stage.dataset.npcMovement = mode;
      for (const btn of moveButtons) {
        btn.setAttribute("aria-pressed", btn.dataset.npcMove === mode ? "true" : "false");
      }
    };

    if (movesGroup) {
      const hasModel = Boolean(stage?.dataset.npcModel);
      moveGroups.push({ group: movesGroup, hasModel });
      movesGroup.hidden = reduceMotion || !webglAvailable || !hasModel;
      if (moveButtons.length > 0) {
        syncMoveButtons(selectedMovement);
      }
    }

    if (pauseBtn) {
      pauseButtons.push(pauseBtn);
      pauseBtn.hidden = reduceMotion;
      if (userPaused) {
        pauseBtn.setAttribute("aria-pressed", "true");
        pauseBtn.textContent = "Resume motion";
      }
    }

    const setUserPaused = (nextPaused: boolean) => {
      if (reduceMotion) return;
      userPaused = nextPaused;
      if (userPaused) {
        npc.dataset.npcPaused = "true";
        pauseBtn?.setAttribute("aria-pressed", "true");
        if (pauseBtn) pauseBtn.textContent = "Resume motion";
        if (stage) {
          pausedStages.add(stage);
          controllers.get(stage)?.setVisible(false);
        }
      } else {
        delete npc.dataset.npcPaused;
        pauseBtn?.setAttribute("aria-pressed", "false");
        if (pauseBtn) pauseBtn.textContent = "Pause motion";
        if (stage) {
          pausedStages.delete(stage);
          if (visibleStages.has(stage)) {
            const ctrl = controllers.get(stage);
            if (ctrl) {
              touchStage(stage);
              ctrl.setVisible(true);
            } else if (observer && stage.dataset.npcModel && stage.dataset.npcDefer !== "interaction") {
              void bootStage(stage);
            }
          }
        }
      }
    };

    const handleTogglePause = () => {
      externalPaused = false;
      setUserPaused(!userPaused);
    };

    const moveClickHandlers: Array<{ btn: HTMLButtonElement; fn: () => void }> = [];
    for (const btn of moveButtons) {
      const fn = () => {
        if (reduceMotion || !webglAvailable || !stage?.dataset.npcModel) return;
        const mode = btn.dataset.npcMove;
        if (!isMovementMode(mode)) return;
        syncMoveButtons(mode);
        const existing = controllers.get(stage);
        if (externalPaused) {
          existing?.setMovement?.(mode);
          return;
        }
        if (userPaused) {
          setUserPaused(false);
        }
        if (existing) {
          touchStage(stage);
          existing.setMovement?.(mode);
          existing.setVisible(!observer || visibleStages.has(stage));
        } else {
          promoteStage(stage);
        }
      };
      btn.addEventListener("click", fn);
      moveClickHandlers.push({ btn, fn });
    }

    const handleExternalPause = (event: Event) => {
      const detail = (event as CustomEvent<{ paused?: boolean }>).detail;
      if (typeof detail?.paused === "boolean") {
        externalPaused = detail.paused;
        setUserPaused(detail.paused);
      }
    };

    const triggerCelebrate = () => {
      if (!stage || reduceMotion || userPaused) return;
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
      const returnId = dialog.dataset.npcReturnFocus;
      delete dialog.dataset.npcReturnFocus;
      const external = returnId ? dialog.ownerDocument.getElementById(returnId) : null;
      lastTrigger =
        external instanceof HTMLElement
          ? external
          : event.currentTarget instanceof HTMLElement
            ? event.currentTarget
            : null;
      promoteStage(stage);
      triggerCelebrate();
      openDialog(dialog);
    };

    const handleClose = () => {
      if (!dialog) return;
      closeDialog(dialog);
      lastTrigger?.focus();
    };

    const handleDialogClose = () => {
      if (dialog && !dialog.open) dialog.hidden = true;
    };

    const handleDialogClick = (event: MouseEvent) => {
      if (dialog && event.target === dialog) {
        if (dialog.open || !dialog.hidden) handleClose();
        return;
      }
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
      const target = event.target instanceof Element ? event.target : null;
      const hashLink = target?.closest<HTMLAnchorElement>('a[href^="#"]');
      const href = hashLink?.getAttribute("href") ?? "";
      if (hashLink && dialog.contains(hashLink) && href.length > 1) {
        closeDialog(dialog);
      }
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
      if (reduceMotion || userPaused || !stage) return;
      const rect = trackTarget.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const nx = clamp(((event.clientX - rect.left) / rect.width) * 2 - 1, -1, 1);
      const ny = clamp(((event.clientY - rect.top) / rect.height) * 2 - 1, -1, 1);
      controllers.get(stage)?.setPointer(nx, ny);
    };

    const clearHoverTimer = () => {
      if (hoverTimer) {
        window.clearTimeout(hoverTimer);
        hoverTimer = 0;
      }
    };

    const handlePointerEnter = (event: PointerEvent) => {
      if (event.pointerType === "touch" || !stage) return;
      clearHoverTimer();
      hoverTimer = window.setTimeout(() => {
        hoverTimer = 0;
        promoteStage(stage);
      }, 120);
    };

    const handleFocusIn = () => {
      promoteStage(stage);
    };

    const handlePromoteEvent = () => {
      promoteStage(stage);
    };

    const handlePointerLeave = () => {
      clearHoverTimer();
      if (!stage) return;
      controllers.get(stage)?.setPointer(0, 0);
    };

    for (const btn of openButtons) {
      btn.addEventListener("click", handleOpen);
      btn.addEventListener("focusin", handleFocusIn);
    }
    for (const btn of closeButtons) btn.addEventListener("click", handleClose);
    pauseBtn?.addEventListener("click", handleTogglePause);
    npc.addEventListener("npc-stage:set-paused", handleExternalPause);
    npc.addEventListener("npc-stage:promote", handlePromoteEvent);
    npc.addEventListener("pointerenter", handlePointerEnter);
    if (dialog) {
      dialog.addEventListener("close", handleDialogClose);
      dialog.addEventListener("click", handleDialogClick);
      dialog.addEventListener("cancel", handleDialogCancel);
      dialog.addEventListener("keydown", handleDialogKeydown);
    }
    trackTarget.addEventListener("pointermove", handlePointerMove);
    trackTarget.addEventListener("pointerleave", handlePointerLeave);
    if (trackTarget !== npc) {
      npc.addEventListener("pointerleave", clearHoverTimer);
    }

    if (observer && stage?.dataset.npcModel) {
      stageToContainer.set(stage, stage);
      observer.observe(stage);
    }

    cleanups.push(() => {
      if (celebrateTimeout) window.clearTimeout(celebrateTimeout);
      clearHoverTimer();
      for (const btn of openButtons) {
        btn.removeEventListener("click", handleOpen);
        btn.removeEventListener("focusin", handleFocusIn);
      }
      for (const btn of closeButtons) btn.removeEventListener("click", handleClose);
      for (const { btn, fn } of moveClickHandlers) btn.removeEventListener("click", fn);
      pauseBtn?.removeEventListener("click", handleTogglePause);
      npc.removeEventListener("npc-stage:set-paused", handleExternalPause);
      npc.removeEventListener("npc-stage:promote", handlePromoteEvent);
      npc.removeEventListener("pointerenter", handlePointerEnter);
      if (dialog) {
        dialog.removeEventListener("close", handleDialogClose);
        dialog.removeEventListener("click", handleDialogClick);
        dialog.removeEventListener("cancel", handleDialogCancel);
        dialog.removeEventListener("keydown", handleDialogKeydown);
      }
      trackTarget.removeEventListener("pointermove", handlePointerMove);
      trackTarget.removeEventListener("pointerleave", handlePointerLeave);
      if (trackTarget !== npc) {
        npc.removeEventListener("pointerleave", clearHoverTimer);
      }
      if (movesGroup) {
        movesGroup.hidden = true;
      }
      if (pauseBtn) {
        pauseBtn.setAttribute("aria-pressed", "false");
        pauseBtn.textContent = "Pause motion";
        pauseBtn.hidden = true;
      }
      if (stage) pausedStages.delete(stage);
      delete npc.dataset.npcPaused;
      delete npc.dataset.npcInit;
    });
  }

  return () => {
    disposed = true;
    motionQuery.removeEventListener?.("change", handleMotionChange);
    observer?.disconnect();
    stopAll3D();
    stageToContainer.clear();
    for (const fn of cleanups) fn();
  };
}

export function autoInitCharacterNpcs(): void {
  if (typeof document === "undefined") return;
  initCharacterNpcs(document);
}
