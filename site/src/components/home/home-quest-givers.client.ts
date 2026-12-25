// Motion toggle controller for the 5 full-body 3D homepage bottom quest givers.
// Zero external imports so up-front JS stays minimal.

interface MotionQueryLike {
  matches: boolean;
  addEventListener?: (type: "change", listener: (e: { matches: boolean }) => void) => void;
  removeEventListener?: (type: "change", listener: (e: { matches: boolean }) => void) => void;
}

export interface HomeQuestGiversDeps {
  matchMedia?: (query: string) => MotionQueryLike;
}

export function initHomeQuestGivers(
  root: ParentNode = document,
  deps: HomeQuestGiversDeps = {},
): () => void {
  const section = root.querySelector<HTMLElement>("[data-home-quest-givers]");
  if (!section || section.dataset.hqgReady === "true") return () => undefined;

  const toggle = section.querySelector<HTMLButtonElement>("[data-hqg-motion-toggle]");
  if (!toggle) return () => undefined;

  section.dataset.hqgReady = "true";

  const mm: (query: string) => MotionQueryLike =
    deps.matchMedia ??
    (typeof window !== "undefined" && typeof window.matchMedia === "function"
      ? (q: string) => window.matchMedia(q)
      : () => ({ matches: false }));
  const motionQuery = mm("(prefers-reduced-motion: reduce)");
  let reduceMotion = motionQuery.matches;
  let paused = false;

  const syncUi = () => {
    toggle.hidden = reduceMotion;
    toggle.setAttribute("aria-pressed", paused ? "true" : "false");
  };

  const broadcastPause = (nextPaused: boolean) => {
    for (const npc of section.querySelectorAll<HTMLElement>("[data-character-npc]")) {
      npc.dispatchEvent(new CustomEvent("npc-stage:set-paused", { detail: { paused: nextPaused } }));
    }
  };

  const handleToggle = () => {
    if (reduceMotion) return;
    paused = !paused;
    syncUi();
    broadcastPause(paused);
  };

  const handleMotionChange = (event: { matches: boolean }) => {
    reduceMotion = event.matches;
    syncUi();
  };

  toggle.addEventListener("click", handleToggle);
  motionQuery.addEventListener?.("change", handleMotionChange);
  syncUi();

  return () => {
    toggle.removeEventListener("click", handleToggle);
    motionQuery.removeEventListener?.("change", handleMotionChange);
    delete section.dataset.hqgReady;
  };
}

export function autoInitHomeQuestGivers(): void {
  if (typeof document === "undefined") return;
  initHomeQuestGivers(document);
}
