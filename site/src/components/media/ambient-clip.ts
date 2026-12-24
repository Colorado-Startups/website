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
  scheduleIdle: (cb: () => void) => () => void;
  isHidden: (el: Element) => boolean;
}

const OBSERVER_OPTIONS: IntersectionObserverInit = {
  rootMargin: "150px 0px",
  threshold: 0.1,
};

function defaultIsHidden(el: Element): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.getComputedStyle === "function" &&
    window.getComputedStyle(el).display === "none"
  );
}

function defaultScheduleIdle(cb: () => void): () => void {
  let cancelled = false;
  let idleId: number | undefined;
  let timerId: ReturnType<typeof setTimeout> | undefined;
  let onLoad: (() => void) | undefined;

  const schedule = () => {
    if (cancelled) return;
    if (typeof window !== "undefined" && typeof window.requestIdleCallback === "function") {
      idleId = window.requestIdleCallback(
        () => {
          if (!cancelled) cb();
        },
        { timeout: 2000 },
      );
    } else {
      timerId = setTimeout(() => {
        if (!cancelled) cb();
      }, 1500);
    }
  };

  if (typeof document !== "undefined" && document.readyState !== "complete" && typeof window !== "undefined") {
    onLoad = () => {
      onLoad = undefined;
      schedule();
    };
    window.addEventListener("load", onLoad, { once: true });
  } else {
    schedule();
  }

  return () => {
    cancelled = true;
    if (onLoad && typeof window !== "undefined") {
      window.removeEventListener("load", onLoad);
    }
    if (idleId !== undefined && typeof window !== "undefined" && typeof window.cancelIdleCallback === "function") {
      window.cancelIdleCallback(idleId);
    }
    if (timerId !== undefined) {
      clearTimeout(timerId);
    }
  };
}

/** Returns true when ambient clips may auto-play on intersection. */
export function shouldPlayAmbientClip(
  matchMediaFn: (query: string) => { matches: boolean } = (q) => window.matchMedia(q),
): boolean {
  if (matchMediaFn("(prefers-reduced-motion: reduce)").matches) return false;
  if (typeof navigator !== "undefined") {
    const conn = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
    if (conn?.saveData === true) return false;
  }
  return true;
}

/** Observes [data-ambient-clip] containers inside root and manages lazy playback. */
export function initAmbientClips(
  root: ParentNode = document,
  deps: Partial<AmbientClipDeps> = {},
): () => void {
  const mm = deps.matchMedia ?? ((q: string) => window.matchMedia(q));
  if (!shouldPlayAmbientClip(mm)) {
    for (const toggle of root.querySelectorAll<HTMLElement>("[data-ambient-clip-toggle]")) {
      toggle.hidden = true;
    }
    return () => undefined;
  }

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

  const scheduleIdle = deps.scheduleIdle ?? defaultScheduleIdle;
  const isHidden = deps.isHidden ?? defaultIsHidden;

  interface ClipState {
    container: HTMLElement;
    video: HTMLVideoElement;
    toggle: HTMLButtonElement | null;
    held: boolean;
    onScreen: boolean;
    onToggleClick?: () => void;
    onSetPaused?: (event: Event) => void;
  }

  const states = new Map<Element, ClipState>();
  const cancelSchedules: Array<() => void> = [];

  const sync = (state: ClipState) => {
    if (state.held || !state.onScreen || isHidden(state.container)) {
      state.video.pause();
      delete state.container.dataset.clipPlaying;
      return;
    }
    const result = state.video.play();
    if (result && typeof result.then === "function") {
      result
        .then(() => {
          if (!state.held && state.onScreen && !isHidden(state.container)) {
            state.container.dataset.clipPlaying = "true";
          } else {
            state.video.pause();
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
    const state: ClipState = {
      container,
      video,
      toggle,
      held: container.dataset.clipHeld === "true",
      onScreen: false,
    };
    const setHeld = (nextHeld: boolean) => {
      state.held = nextHeld;
      if (nextHeld) {
        container.dataset.clipHeld = "true";
      } else {
        delete container.dataset.clipHeld;
      }
      if (toggle) {
        toggle.textContent = nextHeld ? "Play" : "Pause";
        toggle.setAttribute("aria-pressed", String(nextHeld));
      }
      sync(state);
    };
    if (toggle) {
      if (state.held) {
        toggle.textContent = "Play";
        toggle.setAttribute("aria-pressed", "true");
      }
      const onToggleClick = () => {
        setHeld(!state.held);
      };
      state.onToggleClick = onToggleClick;
      toggle.addEventListener("click", onToggleClick);
    }
    const onSetPaused = (event: Event) => {
      const detail = (event as CustomEvent<{ paused?: boolean }>).detail;
      if (typeof detail?.paused === "boolean") setHeld(detail.paused);
    };
    state.onSetPaused = onSetPaused;
    container.addEventListener("ambient-clip:set-paused", onSetPaused);
    states.set(container, state);
    if (container.dataset.clipDefer === "true") {
      cancelSchedules.push(
        scheduleIdle(() => {
          if (states.has(container)) observer.observe(container);
        }),
      );
    } else {
      observer.observe(container);
    }
  }

  return () => {
    for (const cancel of cancelSchedules) cancel();
    cancelSchedules.length = 0;
    observer.disconnect();
    for (const state of states.values()) {
      if (state.toggle && state.onToggleClick) {
        state.toggle.removeEventListener("click", state.onToggleClick);
      }
      if (state.onSetPaused) {
        state.container.removeEventListener("ambient-clip:set-paused", state.onSetPaused);
      }
      state.video.pause();
      delete state.container.dataset.clipHeld;
      delete state.container.dataset.clipPlaying;
    }
    states.clear();
  };
}

/** Auto-initializes all ambient clips on the current page. */
export function autoInitAmbientClips(): void {
  if (typeof document === "undefined") return;
  initAmbientClips(document);
}
