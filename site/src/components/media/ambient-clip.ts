// Client-side lazy playback controller for AmbientClip.astro.
// Honors prefers-reduced-motion (never plays or loads video bytes), pauses
// offscreen, and supports an optional Pause/Play toggle button.

export interface ClipObserverLike {
  observe(target: Element): void;
  unobserve(target: Element): void;
  disconnect(): void;
}

export interface AmbientClipDeps {
  matchMedia: (query: string) => { matches: boolean };
  createObserver: (
    callback: (entries: Array<{ target: Element; isIntersecting: boolean }>) => void,
    options: IntersectionObserverInit,
  ) => ClipObserverLike;
  isHidden?: (el: HTMLElement) => boolean;
  shouldDefer?: boolean;
  scheduleIdle?: (cb: () => void) => () => void;
}

const OBSERVER_OPTIONS: IntersectionObserverInit = {
  rootMargin: "150px 0px",
  threshold: 0.1,
};

/** Returns true when ambient clips may auto-play on intersection. */
export function shouldPlayAmbientClip(
  matchMediaFn: (query: string) => { matches: boolean } = (q) => window.matchMedia(q),
): boolean {
  if (matchMediaFn("(prefers-reduced-motion: reduce)").matches) return false;
  if (typeof navigator !== "undefined") {
    const conn = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
    if (conn?.saveData) return false;
    if (conn?.effectiveType === "slow-2g" || conn?.effectiveType === "2g") return false;
  }
  return true;
}

function defaultIsHidden(el: HTMLElement): boolean {
  return typeof getComputedStyle === "function" && getComputedStyle(el).display === "none";
}

function defaultScheduleIdle(cb: () => void): () => void {
  let cancelled = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let idleId: number | undefined;
  const run = () => {
    if (cancelled) return;
    const win = window as Window & {
      requestIdleCallback?: (fn: () => void, opts?: { timeout?: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    if (typeof win.requestIdleCallback === "function") {
      idleId = win.requestIdleCallback(() => {
        if (!cancelled) cb();
      }, { timeout: 2000 });
    } else {
      timer = setTimeout(() => {
        if (!cancelled) cb();
      }, 1500);
    }
  };
  const onLoad = () => run();
  if (document.readyState === "complete") {
    run();
  } else {
    window.addEventListener("load", onLoad, { once: true });
  }
  return () => {
    cancelled = true;
    window.removeEventListener("load", onLoad);
    if (timer !== undefined) clearTimeout(timer);
    if (idleId !== undefined) {
      const win = window as Window & { cancelIdleCallback?: (id: number) => void };
      win.cancelIdleCallback?.(idleId);
    }
  };
}

/** Observes [data-ambient-clip] containers inside root and manages lazy playback. */
export function initAmbientClips(
  root: ParentNode = document,
  deps: Partial<AmbientClipDeps> = {},
): () => void {
  const mm = deps.matchMedia ?? ((q: string) => window.matchMedia(q));
  if (!shouldPlayAmbientClip(mm)) return () => undefined;

  const containers = [...root.querySelectorAll<HTMLElement>("[data-ambient-clip]")].filter(
    (el) => el.dataset.clipInit !== "true",
  );
  if (containers.length === 0) return () => undefined;

  const createObserver =
    deps.createObserver ??
    (typeof IntersectionObserver === "function"
      ? (cb: IntersectionObserverCallback, opts: IntersectionObserverInit) => new IntersectionObserver(cb, opts)
      : undefined);
  if (!createObserver) return () => undefined;

  interface ClipState {
    container: HTMLElement;
    video: HTMLVideoElement;
    toggle: HTMLButtonElement | null;
    held: boolean;
    onScreen: boolean;
    onToggleClick?: () => void;
  }

  const states = new Map<Element, ClipState>();
  const isHidden = deps.isHidden ?? defaultIsHidden;
  let ready = !deps.shouldDefer;

  const sync = (state: ClipState) => {
    if (state.held || !state.onScreen || !ready || isHidden(state.container)) {
      state.video.pause();
      delete state.container.dataset.clipPlaying;
      return;
    }
    const result = state.video.play();
    if (result && typeof result.then === "function") {
      result
        .then(() => {
          if (!state.held && state.onScreen) {
            state.container.dataset.clipPlaying = "true";
          }
        })
        .catch(() => undefined);
    } else {
      state.container.dataset.clipPlaying = "true";
    }
  };

  const observer = createObserver((entries) => {
    for (const entry of entries) {
      const state = states.get(entry.target);
      if (!state) continue;
      state.onScreen = entry.isIntersecting;
      sync(state);
    }
  }, OBSERVER_OPTIONS);

  for (const container of containers) {
    const video = container.querySelector<HTMLVideoElement>("video");
    if (!video) continue;
    container.dataset.clipInit = "true";
    const toggle = container.querySelector<HTMLButtonElement>("[data-ambient-clip-toggle]");
    const state: ClipState = { container, video, toggle, held: false, onScreen: false };
    if (toggle) {
      const onToggleClick = () => {
        state.held = !state.held;
        toggle.textContent = state.held ? "Play" : "Pause";
        toggle.setAttribute("aria-pressed", String(state.held));
        sync(state);
      };
      state.onToggleClick = onToggleClick;
      toggle.addEventListener("click", onToggleClick);
    }
    states.set(container, state);
    observer.observe(container);
  }

  const cancelIdle = deps.shouldDefer
    ? (deps.scheduleIdle ?? defaultScheduleIdle)(() => {
        ready = true;
        for (const state of states.values()) sync(state);
      })
    : undefined;

  return () => {
    cancelIdle?.();
    observer.disconnect();
    for (const state of states.values()) {
      if (state.toggle && state.onToggleClick) {
        state.toggle.removeEventListener("click", state.onToggleClick);
      }
      state.video.pause();
      delete state.container.dataset.clipPlaying;
    }
    states.clear();
  };
}

/** Auto-initializes all ambient clips on the current page. */
export function autoInitAmbientClips(): void {
  if (typeof document === "undefined") return;
  initAmbientClips(document, { shouldDefer: true });
}
