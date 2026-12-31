// Lightweight lazy entry controller for the /connect/ playable 3D glowing
// blade duel arena. Zero static `three` import so up-front JS stays minimal.
import type {
  DuelAction,
  DuelArena3DController,
  DuelArena3DOptions,
  DuelSide,
} from "./duel-arena-3d";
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
  const strikeBtn = arena.querySelector<HTMLButtonElement>("[data-duel-strike]");
  const aerialBtn = arena.querySelector<HTMLButtonElement>("[data-duel-aerial]");
  const parryBtn = arena.querySelector<HTMLButtonElement>("[data-duel-parry]");
  const specialBtn = arena.querySelector<HTMLButtonElement>("[data-duel-special]");
  const clashBadge = arena.querySelector<HTMLElement>("[data-duel-clashes]");
  const stageHost = arena.querySelector<HTMLElement>(".duel-arena__stage");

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

  const syncControls = () => {
    const hideInteractive = reduceMotion || arena.dataset.duelError === "true";
    const side = readSide(banner, arena);
    if (pauseBtn) {
      pauseBtn.hidden = hideInteractive;
      pauseBtn.setAttribute("aria-pressed", userPaused ? "true" : "false");
      pauseBtn.textContent = userPaused ? "Resume motion" : "Pause motion";
    }
    if (strikeBtn) strikeBtn.hidden = hideInteractive;
    if (aerialBtn) aerialBtn.hidden = hideInteractive;
    if (parryBtn) parryBtn.hidden = hideInteractive;
    if (specialBtn) {
      specialBtn.hidden = hideInteractive;
      specialBtn.textContent = side === "dark" ? "Lightning" : "Surge";
      specialBtn.setAttribute(
        "aria-label",
        side === "dark" ? "Cast Dark Lightning special" : "Trigger Light Surge special",
      );
    }
    if (clashBadge && hideInteractive) clashBadge.hidden = true;
  };
  syncControls();

  const hasWebGL = deps.hasWebGL ?? defaultHasWebGL;
  if (!hasWebGL()) {
    if (pauseBtn) pauseBtn.hidden = true;
    if (strikeBtn) strikeBtn.hidden = true;
    if (aerialBtn) aerialBtn.hidden = true;
    if (parryBtn) parryBtn.hidden = true;
    if (specialBtn) specialBtn.hidden = true;
    if (clashBadge) clashBadge.hidden = true;
    return () => {
      delete arena.dataset.duelInit;
    };
  }

  const loadArena3D = deps.loadArena3D ?? defaultLoadArena3D;

  const trigger = (action: DuelAction) => {
    if (reduceMotion || !controller) return;
    if (userPaused) {
      userPaused = false;
      syncControls();
    }
    controller.triggerAction(action);
  };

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
          onClashCount(count) {
            if (!clashBadge || reduceMotion) return;
            clashBadge.hidden = false;
            clashBadge.textContent = `Clash ×${count}`;
          },
        });
        if (disposed) {
          releaseWebglSlot(poolId);
          ctrl.dispose();
          return;
        }
        controller = ctrl;
        controller.setPaused(userPaused);
        controller.setVisible(visible);
        syncControls();
      });
    } catch {
      releaseWebglSlot(poolId);
      observer?.unobserve(arena);
      if (!disposed) {
        delete arena.dataset.duelReady;
        arena.dataset.duelError = "true";
        syncControls();
      }
    } finally {
      loading = false;
    }
  };

  const onPauseClick = () => {
    if (reduceMotion) return;
    userPaused = !userPaused;
    syncControls();
    controller?.setPaused(userPaused);
  };
  const onStrikeClick = () => trigger("strike");
  const onAerialClick = () => trigger("aerial");
  const onParryClick = () => trigger("parry");
  const onSpecialClick = () => trigger("special");
  const onStageClick = (e: MouseEvent) => {
    if ((e.target as HTMLElement | null)?.closest("button")) return;
    trigger("strike");
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (reduceMotion || !controller) return;
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === "BUTTON" && e.key === " ") return;
    if (e.key === " " || e.key === "j" || e.key === "J") {
      e.preventDefault();
      if (!e.repeat) trigger("strike");
    } else if (e.key === "l" || e.key === "L" || e.key === "u" || e.key === "U") {
      e.preventDefault();
      if (!e.repeat) trigger("aerial");
    } else if (e.key === "k" || e.key === "K") {
      e.preventDefault();
      if (!e.repeat) trigger("parry");
    } else if (e.key === "o" || e.key === "O") {
      e.preventDefault();
      if (!e.repeat) trigger("special");
    }
  };

  pauseBtn?.addEventListener("click", onPauseClick);
  strikeBtn?.addEventListener("click", onStrikeClick);
  aerialBtn?.addEventListener("click", onAerialClick);
  parryBtn?.addEventListener("click", onParryClick);
  specialBtn?.addEventListener("click", onSpecialClick);
  stageHost?.addEventListener("click", onStageClick);
  arena.addEventListener("keydown", onKeyDown);

  const onMotionChange = (event: { matches: boolean }) => {
    reduceMotion = event.matches;
    syncControls();
    controller?.setReducedMotion(reduceMotion);
  };
  motionQuery.addEventListener?.("change", onMotionChange);

  let sideObserver: MutationObserver | null = null;
  if (banner && typeof MutationObserver === "function") {
    sideObserver = new MutationObserver(() => {
      const nextSide = readSide(banner, arena);
      arena.dataset.activeSide = nextSide;
      syncControls();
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
    strikeBtn?.removeEventListener("click", onStrikeClick);
    aerialBtn?.removeEventListener("click", onAerialClick);
    parryBtn?.removeEventListener("click", onParryClick);
    specialBtn?.removeEventListener("click", onSpecialClick);
    stageHost?.removeEventListener("click", onStageClick);
    arena.removeEventListener("keydown", onKeyDown);
    teardown();
    delete arena.dataset.duelInit;
  };
}
