// Lightweight client controller for the universal top-of-<main>
// <PageQuestHeader />. Avoids any static `three` or Zod imports so up-front
// JS stays tiny and /account/, /login/, and /oauth/authorize/ remain Zod-free.
import {
  fetchSessionQuests,
  QUESTS_UPDATED_EVENT,
} from "../../lib/auth/session-client";
import {
  acquireWebglSlot,
  enqueueWebglMount,
  releaseWebglSlot,
  touchWebglSlot,
} from "../../lib/three/webgl-pool";
import {
  AUTH_STATE_EVENT,
  hasLoggedInCookie,
} from "../ui/header/account-slot";
import type { QuestStage3DController } from "./quest-stage-3d";

export interface PageQuestHeaderDeps {
  cookie?: string;
  fetchImpl?: typeof fetch;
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

type QuestHeaderState = "pending" | "completed";

const OBSERVER_OPTIONS: IntersectionObserverInit = {
  rootMargin: "160px 0px",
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

function applyHeaderState(
  header: HTMLElement,
  state: QuestHeaderState,
  statusText?: string,
): void {
  header.dataset.questState = state;

  const beacon = header.querySelector<HTMLElement>("[data-pqh-beacon]");
  if (beacon) {
    beacon.textContent = state === "pending" ? "!" : "\u2713";
  }

  const badge = header.querySelector<HTMLElement>("[data-pqh-status]");
  if (badge) {
    if (state === "completed") {
      badge.hidden = false;
      badge.textContent = "Completed";
      badge.className = "hall-badge hall-badge--pine";
    } else {
      badge.hidden = true;
      badge.textContent = "";
      badge.className = "hall-badge";
    }
  }

  const dialogStatus = header.querySelector<HTMLElement>("[data-pqh-dialog-status]");
  if (dialogStatus) {
    if (statusText !== undefined) {
      dialogStatus.textContent = statusText;
      dialogStatus.hidden = statusText.length === 0;
    } else if (state === "completed") {
      dialogStatus.textContent = "Quest completed and verified on your account.";
      dialogStatus.hidden = false;
    } else {
      dialogStatus.textContent = "";
      dialogStatus.hidden = true;
    }
  }
}

export function initPageQuestHeader(
  root: ParentNode = document,
  deps: Partial<PageQuestHeaderDeps> = {},
): () => void {
  const header = root.querySelector<HTMLElement>("[data-page-quest-header]");
  if (!header || header.dataset.pqhInit === "true") return () => undefined;
  header.dataset.pqhInit = "true";

  const stage = header.querySelector<HTMLElement>(".pqh-stage[data-quest-model]");
  const pedestal = header.querySelector<HTMLElement>(".pqh-stage__pedestal");
  const dialog = header.querySelector<HTMLDialogElement>("[data-quest-dialog]");
  const openButtons = [...header.querySelectorAll<HTMLButtonElement>("[data-quest-open]")];
  const closeButtons = [...header.querySelectorAll<HTMLButtonElement>("[data-quest-close]")];
  const ctaLink = header.querySelector<HTMLAnchorElement>("[data-pqh-cta]");

  const questId = header.dataset.questId ?? "";

  const mm = deps.matchMedia ?? ((q: string) => window.matchMedia(q));
  const reduceMotion = mm("(prefers-reduced-motion: reduce)").matches;
  const hasWebGL = deps.hasWebGL ?? defaultHasWebGL;
  const loadStage3D = deps.loadStage3D ?? defaultLoadStage3D;
  const createObserver =
    deps.createObserver ??
    (typeof IntersectionObserver === "function"
      ? (cb: IntersectionObserverCallback, opts: IntersectionObserverInit) => new IntersectionObserver(cb, opts)
      : undefined);

  let disposed = false;
  let lastOpener: HTMLElement | null = null;
  let greetTimeout: number | undefined;
  let ctrl: QuestStage3DController | null = null;
  let loading3d = false;
  let stageVisible = false;
  const poolId = Symbol("page-quest-header-webgl");

  const ensureCanvas = (): HTMLCanvasElement | null => {
    if (!pedestal) return null;
    const existing = pedestal.querySelector<HTMLCanvasElement>("canvas.pqh-stage__canvas");
    if (existing) return existing;
    const canvas = pedestal.ownerDocument.createElement("canvas");
    canvas.className = "pqh-stage__canvas";
    canvas.setAttribute("aria-hidden", "true");
    pedestal.appendChild(canvas);
    return canvas;
  };

  const removeCanvas = () => {
    pedestal?.querySelector("canvas.pqh-stage__canvas")?.remove();
  };

  const evictStage = () => {
    if (!ctrl) return;
    const active = ctrl;
    ctrl = null;
    releaseWebglSlot(poolId);
    active.dispose();
    if (stage) delete stage.dataset.quest3dReady;
    removeCanvas();
  };

  const bootStage = async () => {
    if (!stage || disposed || loading3d || ctrl) return;
    const modelUrl = stage.dataset.questModel;
    if (!modelUrl) return;
    const canvas = ensureCanvas();
    if (!canvas) return;

    loading3d = true;
    try {
      const mod = await loadStage3D();
      if (disposed || ctrl || !stageVisible) return;

      await enqueueWebglMount(async () => {
        if (disposed || ctrl || !stageVisible) return;
        const mountedCanvas = ensureCanvas();
        if (!mountedCanvas) return;

        let acquired = false;
        try {
          acquireWebglSlot(poolId, {
            isHidden: () => Boolean(header.closest("[hidden]")),
            isVisible: () => stageVisible,
            evict: evictStage,
          });
          acquired = true;
          const mounted = await mod.mountQuestStage3D(stage, mountedCanvas, modelUrl);
          if (disposed || !stageVisible) {
            mounted.dispose();
            releaseWebglSlot(poolId);
            delete stage.dataset.quest3dReady;
            removeCanvas();
            return;
          }
          ctrl = mounted;
          stage.dataset.quest3dReady = "true";
          ctrl.setVisible(stageVisible);
          touchWebglSlot(poolId);
        } catch {
          if (acquired) releaseWebglSlot(poolId);
          removeCanvas();
          if (stage) delete stage.dataset.quest3dReady;
        }
      });
    } catch {
      removeCanvas();
    } finally {
      loading3d = false;
    }
  };

  const observer =
    !reduceMotion && hasWebGL() && createObserver && stage?.dataset.questModel
      ? createObserver((entries) => {
          for (const entry of entries) {
            if (entry.target !== stage) continue;
            stageVisible = entry.isIntersecting;
            if (entry.isIntersecting) {
              if (ctrl) {
                touchWebglSlot(poolId);
                ctrl.setVisible(true);
              } else {
                void bootStage();
              }
            } else if (ctrl) {
              ctrl.setVisible(false);
            }
          }
        }, OBSERVER_OPTIONS)
      : undefined;

  if (observer && stage) {
    observer.observe(stage);
  }

  const pulseGreet = () => {
    if (!stage || reduceMotion) return;
    stage.dataset.questGreet = "true";
    ctrl?.greet();
    if (greetTimeout) window.clearTimeout(greetTimeout);
    greetTimeout = window.setTimeout(() => {
      delete stage.dataset.questGreet;
    }, 650);
  };

  const handleOpen = (event: Event) => {
    lastOpener = event.currentTarget instanceof HTMLElement ? event.currentTarget : null;
    pulseGreet();
    if (dialog) openDialog(dialog);
  };

  const handleClose = () => {
    if (dialog) closeDialog(dialog);
    lastOpener?.focus();
    lastOpener = null;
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
    const rect = header.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const nx = clamp(((event.clientX - rect.left) / rect.width) * 2 - 1, -1, 1);
    const ny = clamp(((event.clientY - rect.top) / rect.height) * 2 - 1, -1, 1);
    header.style.setProperty("--quest-tilt-x", nx.toFixed(3));
    header.style.setProperty("--quest-tilt-y", ny.toFixed(3));
    ctrl?.setPointer(nx, ny);
  };

  const handlePointerLeave = () => {
    header.style.setProperty("--quest-tilt-x", "0");
    header.style.setProperty("--quest-tilt-y", "0");
    ctrl?.setPointer(0, 0);
  };

  const hydrateState = async () => {
    if (!questId || disposed) return;
    if (!hasLoggedInCookie(deps.cookie)) {
      applyHeaderState(header, "pending");
      return;
    }

    const sessionOpts =
      deps.cookie !== undefined || deps.fetchImpl !== undefined
        ? { cookie: deps.cookie, fetchImpl: deps.fetchImpl }
        : {};
    const result = await fetchSessionQuests(sessionOpts);
    if (disposed || !result.ok) return;
    const match = result.quests.find((q) => q.quest_id === questId);
    applyHeaderState(header, match?.completed ? "completed" : "pending");
  };

  const handleInPageLinkClick = (event: Event) => {
    const link = event.currentTarget instanceof HTMLAnchorElement ? event.currentTarget : null;
    const href = link?.getAttribute("href") ?? "";
    if (!href) return;
    if (href.startsWith("#")) {
      handleClose();
      return;
    }
    if (typeof window === "undefined") return;
    try {
      const target = new URL(href, window.location.href);
      if (
        target.origin === window.location.origin &&
        target.pathname === window.location.pathname &&
        target.hash
      ) {
        handleClose();
      }
    } catch {
      // Ignore malformed hrefs.
    }
  };

  const handleQuestsUpdated = (event: Event) => {
    if (!questId) return;
    const detail = (event as CustomEvent<{ questIds?: unknown }>).detail;
    if (Array.isArray(detail?.questIds) && detail.questIds.includes(questId)) {
      applyHeaderState(header, "completed");
    }
  };

  const handleAuthState = (event: Event) => {
    const detail = (event as CustomEvent<{ loggedIn?: boolean }>).detail;
    if (detail?.loggedIn === false) {
      applyHeaderState(header, "pending");
    } else if (detail?.loggedIn === true) {
      void hydrateState();
    }
  };

  for (const btn of openButtons) btn.addEventListener("click", handleOpen);
  for (const btn of closeButtons) btn.addEventListener("click", handleClose);
  if (dialog) {
    dialog.addEventListener("click", handleDialogClick);
    dialog.addEventListener("cancel", handleDialogCancel);
    dialog.addEventListener("keydown", handleDialogKeydown);
  }
  if (ctaLink) ctaLink.addEventListener("click", handleInPageLinkClick);
  header.addEventListener("pointermove", handlePointerMove);
  header.addEventListener("pointerleave", handlePointerLeave);
  if (typeof window !== "undefined") {
    window.addEventListener(QUESTS_UPDATED_EVENT, handleQuestsUpdated);
    window.addEventListener(AUTH_STATE_EVENT, handleAuthState);
  }

  void hydrateState();

  return () => {
    disposed = true;
    observer?.disconnect();
    evictStage();
    if (greetTimeout) window.clearTimeout(greetTimeout);
    for (const btn of openButtons) btn.removeEventListener("click", handleOpen);
    for (const btn of closeButtons) btn.removeEventListener("click", handleClose);
    if (dialog) {
      dialog.removeEventListener("click", handleDialogClick);
      dialog.removeEventListener("cancel", handleDialogCancel);
      dialog.removeEventListener("keydown", handleDialogKeydown);
    }
    if (ctaLink) ctaLink.removeEventListener("click", handleInPageLinkClick);
    header.removeEventListener("pointermove", handlePointerMove);
    header.removeEventListener("pointerleave", handlePointerLeave);
    if (typeof window !== "undefined") {
      window.removeEventListener(QUESTS_UPDATED_EVENT, handleQuestsUpdated);
      window.removeEventListener(AUTH_STATE_EVENT, handleAuthState);
    }
    delete header.dataset.pqhInit;
  };
}

export function autoInitPageQuestHeader(): void {
  if (typeof document === "undefined") return;
  initPageQuestHeader(document);
}
