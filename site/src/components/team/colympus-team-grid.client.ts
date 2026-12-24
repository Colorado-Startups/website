const VALID_TRACKS = new Set(["all", "community", "growth", "build"]);

function normalizeTrack(value: string | null | undefined): string {
  return value && VALID_TRACKS.has(value) ? value : "all";
}

function countLabel(visible: number, total: number, track: string): string {
  if (track === "all" && visible === total) return `Showing all ${total} AI teammates`;
  return `Showing ${visible} of ${total} AI teammates`;
}

interface MotionQueryLike {
  matches: boolean;
  addEventListener?: (type: "change", listener: (e: { matches: boolean }) => void) => void;
  removeEventListener?: (type: "change", listener: (e: { matches: boolean }) => void) => void;
}

export interface TeamGridDeps {
  matchMedia?: (query: string) => MotionQueryLike;
  search?: string;
}

/**
 * Wires the 10-teammate Colympus 3D roster controls on /team/:
 * track filter pills, live count announcement, interactive LRU promotion
 * for the first 2 visible filtered cards, and the global motion pause toggle.
 */
export function initColympusTeamGrid(
  root: ParentNode = document,
  deps: TeamGridDeps = {},
): () => void {
  const container = root.querySelector<HTMLElement>("[data-colympus-team-grid]");
  if (!container || container.dataset.teamGridReady === "true") return () => undefined;

  const buttons = [...container.querySelectorAll<HTMLButtonElement>("button[data-team-track]")];
  const cards = [...container.querySelectorAll<HTMLElement>("[data-colympus-teammate]")];
  const counter = container.querySelector<HTMLElement>("[data-team-cast-count]");
  const motionToggle = container.querySelector<HTMLButtonElement>("[data-team-motion-toggle]");
  if (buttons.length === 0 || cards.length === 0) return () => undefined;

  container.dataset.teamGridReady = "true";

  const mm: (query: string) => MotionQueryLike =
    deps.matchMedia ??
    (typeof window !== "undefined" && typeof window.matchMedia === "function"
      ? (q: string) => window.matchMedia(q)
      : () => ({ matches: false }));
  const motionQuery = mm("(prefers-reduced-motion: reduce)");
  let reduceMotion = motionQuery.matches;
  let motionPaused = false;
  let pendingPromote = false;

  const syncMotionToggleUi = () => {
    if (!motionToggle) return;
    motionToggle.hidden = reduceMotion;
    motionToggle.setAttribute("aria-pressed", motionPaused ? "true" : "false");
  };

  const broadcastPause = (paused: boolean) => {
    for (const npc of container.querySelectorAll<HTMLElement>("[data-character-npc]")) {
      npc.dispatchEvent(new CustomEvent("npc-stage:set-paused", { detail: { paused } }));
    }
  };

  const promoteFirstTwoVisible = () => {
    if (reduceMotion || motionPaused) return;
    let promoted = 0;
    for (const card of cards) {
      if (card.hidden) continue;
      const npc = card.querySelector<HTMLElement>("[data-character-npc]");
      if (!npc) continue;
      npc.dispatchEvent(new CustomEvent("npc-stage:promote"));
      promoted += 1;
      if (promoted >= 2) break;
    }
  };

  const applyTrack = (requested: string | null | undefined, promoteVisible: boolean) => {
    const track = normalizeTrack(requested);
    for (const btn of buttons) {
      btn.setAttribute("aria-pressed", btn.dataset.teamTrack === track ? "true" : "false");
    }
    let visible = 0;
    for (const card of cards) {
      const show = track === "all" || card.dataset.teamTrack === track;
      card.hidden = !show;
      if (show) visible += 1;
    }
    if (counter) {
      counter.textContent = countLabel(visible, cards.length, track);
    }
    if (promoteVisible) {
      if (motionPaused && !reduceMotion) {
        pendingPromote = true;
      } else {
        pendingPromote = false;
        promoteFirstTwoVisible();
      }
    }
  };

  const trackListeners: Array<{ btn: HTMLButtonElement; handler: () => void }> = [];
  for (const btn of buttons) {
    const handler = () => applyTrack(btn.dataset.teamTrack, true);
    btn.addEventListener("click", handler);
    trackListeners.push({ btn, handler });
  }

  const handleMotionToggle = () => {
    if (reduceMotion) return;
    motionPaused = !motionPaused;
    syncMotionToggleUi();
    broadcastPause(motionPaused);
    if (!motionPaused && pendingPromote) {
      pendingPromote = false;
      promoteFirstTwoVisible();
    }
  };
  motionToggle?.addEventListener("click", handleMotionToggle);

  const handleMotionChange = (event: { matches: boolean }) => {
    reduceMotion = event.matches;
    if (reduceMotion) pendingPromote = false;
    syncMotionToggleUi();
  };
  motionQuery.addEventListener?.("change", handleMotionChange);

  syncMotionToggleUi();

  const search = deps.search ?? (typeof window !== "undefined" ? window.location.search : "");
  const initialTrack = search ? new URLSearchParams(search).get("track") : null;
  applyTrack(initialTrack, false);

  return () => {
    for (const { btn, handler } of trackListeners) {
      btn.removeEventListener("click", handler);
    }
    motionToggle?.removeEventListener("click", handleMotionToggle);
    motionQuery.removeEventListener?.("change", handleMotionChange);
    delete container.dataset.teamGridReady;
  };
}
