interface MotionQueryLike {
  matches: boolean;
  addEventListener?: (type: "change", listener: (e: { matches: boolean }) => void) => void;
  removeEventListener?: (type: "change", listener: (e: { matches: boolean }) => void) => void;
}

export interface ObserverLike {
  observe(target: Element): void;
  disconnect(): void;
}

export interface PortraitMotionDeps {
  matchMedia?: (query: string) => MotionQueryLike;
  createObserver?: (
    callback: (entries: Array<{ target: Element; isIntersecting: boolean }>) => void,
    options: IntersectionObserverInit,
  ) => ObserverLike;
}

/**
 * Plays muted looping living-portrait videos only while visible on screen.
 * Respects prefers-reduced-motion and wires an optional Pause portrait motion
 * button with static label text and aria-pressed state.
 */
export function initPortraitMotion(
  root: ParentNode = document,
  deps: PortraitMotionDeps = {},
): () => void {
  const host = root instanceof Document ? root.documentElement : (root as HTMLElement);
  const videos = [...root.querySelectorAll<HTMLVideoElement>("[data-portrait-video]")];
  const toggle = root.querySelector<HTMLButtonElement>("[data-portrait-motion-toggle]");

  if (videos.length === 0) {
    if (toggle) toggle.hidden = true;
    return () => undefined;
  }

  if (host.dataset.portraitMotionReady === "true") return () => undefined;
  host.dataset.portraitMotionReady = "true";

  const mm: (query: string) => MotionQueryLike =
    deps.matchMedia ??
    (typeof window !== "undefined" && typeof window.matchMedia === "function"
      ? (q: string) => window.matchMedia(q)
      : () => ({ matches: false }));
  const motionQuery = mm("(prefers-reduced-motion: reduce)");

  let reduceMotion = motionQuery.matches;
  let paused = false;
  const visible = new Set<HTMLVideoElement>();

  const frameOf = (video: HTMLVideoElement): HTMLElement | null =>
    video.closest<HTMLElement>("[data-living-portrait]");

  const stopVideo = (video: HTMLVideoElement) => {
    video.pause();
    delete frameOf(video)?.dataset.portraitPlaying;
  };

  const syncVideo = (video: HTMLVideoElement) => {
    if (reduceMotion || paused || !visible.has(video)) {
      stopVideo(video);
      return;
    }
    video.muted = true;
    video.defaultMuted = true;
    video.playsInline = true;
    const playResult = video.play();
    if (playResult && typeof playResult.then === "function") {
      playResult
        .then(() => {
          if (!reduceMotion && !paused && visible.has(video)) {
            const frame = frameOf(video);
            if (frame) frame.dataset.portraitPlaying = "true";
          } else {
            stopVideo(video);
          }
        })
        .catch(() => {
          delete frameOf(video)?.dataset.portraitPlaying;
        });
    } else {
      const frame = frameOf(video);
      if (frame) frame.dataset.portraitPlaying = "true";
    }
  };

  const syncToggle = () => {
    if (!toggle) return;
    toggle.hidden = reduceMotion;
    toggle.setAttribute("aria-pressed", paused ? "true" : "false");
  };

  const syncAll = () => {
    syncToggle();
    for (const video of videos) syncVideo(video);
  };

  const makeObserver: PortraitMotionDeps["createObserver"] =
    deps.createObserver ??
    ((cb, options) => {
      if (typeof IntersectionObserver === "undefined") {
        return {
          observe() {},
          disconnect() {},
        };
      }
      return new IntersectionObserver(cb, options);
    });

  const observer = makeObserver!(
    (entries) => {
      for (const entry of entries) {
        const video = entry.target as HTMLVideoElement;
        if (entry.isIntersecting) visible.add(video);
        else visible.delete(video);
        syncVideo(video);
      }
    },
    { threshold: 0.25 },
  );

  const playingHandlers = new Map<HTMLVideoElement, () => void>();
  for (const video of videos) {
    const onPlaying = () => {
      if (!reduceMotion && !paused && visible.has(video)) {
        const frame = frameOf(video);
        if (frame) frame.dataset.portraitPlaying = "true";
      }
    };
    playingHandlers.set(video, onPlaying);
    video.addEventListener("playing", onPlaying);
    observer.observe(video);
  }

  const handleToggle = () => {
    if (reduceMotion) return;
    paused = !paused;
    syncAll();
  };
  toggle?.addEventListener("click", handleToggle);

  const handleMotionChange = (event: { matches: boolean }) => {
    reduceMotion = event.matches;
    syncAll();
  };
  motionQuery.addEventListener?.("change", handleMotionChange);

  const doc = root instanceof Document ? root : root.ownerDocument;
  const handleVisibilityChange = () => {
    if (doc?.visibilityState === "visible") {
      syncAll();
    }
  };
  doc?.addEventListener("visibilitychange", handleVisibilityChange);

  syncToggle();

  return () => {
    observer.disconnect();
    for (const [video, handler] of playingHandlers) {
      video.removeEventListener("playing", handler);
    }
    playingHandlers.clear();
    doc?.removeEventListener("visibilitychange", handleVisibilityChange);
    toggle?.removeEventListener("click", handleToggle);
    motionQuery.removeEventListener?.("change", handleMotionChange);
    for (const video of videos) stopVideo(video);
    visible.clear();
    delete host.dataset.portraitMotionReady;
  };
}
