// Unified Pause/Resume motion controller for the homepage hero stage.
// Coordinates the looping wind arcs (via data-hero-paused), AmbientClip video
// backdrop (via data-clip-held + ambient-clip:set-paused), and 3D Gameia NPC
// (via data-npc-paused + npc-stage:set-paused) under one WCAG 2.2.2 control.
//
// Zero external imports so up-front JS stays minimal. Uses instanceof
// narrowing to avoid DOM generic type params alongside @cloudflare/workers-types.

export interface MediaQueryLike {
  matches: boolean;
  addEventListener?: (type: "change", listener: (event: { matches: boolean }) => void) => void;
  removeEventListener?: (type: "change", listener: (event: { matches: boolean }) => void) => void;
}

export interface HeroMotionDeps {
  matchMedia: (query: string) => MediaQueryLike;
}

function defaultMatchMedia(query: string): MediaQueryLike {
  return window.matchMedia(query);
}

/** Initializes unified Pause/Resume motion toggles inside root. */
export function initHeroMotion(
  root: ParentNode = document,
  deps: Partial<HeroMotionDeps> = {},
): () => void {
  const mm = deps.matchMedia ?? defaultMatchMedia;
  const stages = [...root.querySelectorAll("[data-hero-stage]")].filter(
    (el): el is HTMLElement => el instanceof HTMLElement && el.dataset.heroMotionInit !== "true",
  );
  if (stages.length === 0) return () => undefined;

  const motionQuery = mm("(prefers-reduced-motion: reduce)");
  let reduceMotion = motionQuery.matches;
  const cleanups: Array<() => void> = [];
  const syncers: Array<() => void> = [];

  const handleMotionChange = (event: { matches: boolean }) => {
    reduceMotion = event.matches;
    for (const sync of syncers) sync();
  };
  motionQuery.addEventListener?.("change", handleMotionChange);

  for (const stage of stages) {
    const toggleNode = stage.querySelector("[data-hero-motion-toggle]");
    const toggle = toggleNode instanceof HTMLButtonElement ? toggleNode : null;
    if (!toggle) continue;

    let paused = false;

    const applyToggleState = () => {
      toggle.setAttribute("aria-pressed", String(paused));
      toggle.textContent = paused ? "Resume motion" : "Pause motion";
    };

    const syncMotionPreference = () => {
      if (reduceMotion) {
        toggle.hidden = true;
        delete stage.dataset.heroMotionInit;
      } else {
        stage.dataset.heroMotionInit = "true";
        toggle.hidden = false;
      }
    };
    syncers.push(syncMotionPreference);
    syncMotionPreference();
    applyToggleState();

    const onClick = () => {
      if (reduceMotion) return;
      paused = !paused;
      if (paused) {
        stage.dataset.heroPaused = "true";
      } else {
        delete stage.dataset.heroPaused;
      }
      applyToggleState();

      for (const clip of stage.querySelectorAll("[data-ambient-clip]")) {
        if (!(clip instanceof HTMLElement)) continue;
        if (paused) {
          clip.dataset.clipHeld = "true";
        } else {
          delete clip.dataset.clipHeld;
        }
        clip.dispatchEvent(new CustomEvent("ambient-clip:set-paused", { detail: { paused } }));
      }

      for (const npc of stage.querySelectorAll("[data-character-npc]")) {
        if (!(npc instanceof HTMLElement)) continue;
        if (paused) {
          npc.dataset.npcPaused = "true";
        } else {
          delete npc.dataset.npcPaused;
        }
        npc.dispatchEvent(new CustomEvent("npc-stage:set-paused", { detail: { paused } }));
      }
    };

    toggle.addEventListener("click", onClick);
    cleanups.push(() => {
      toggle.removeEventListener("click", onClick);
      toggle.hidden = true;
      toggle.setAttribute("aria-pressed", "false");
      toggle.textContent = "Pause motion";
      delete stage.dataset.heroPaused;
      delete stage.dataset.heroMotionInit;
    });
  }

  return () => {
    motionQuery.removeEventListener?.("change", handleMotionChange);
    for (const fn of cleanups) fn();
  };
}

/** Auto-initializes all hero motion controls on the current page. */
export function autoInitHeroMotion(): void {
  if (typeof document === "undefined") return;
  initHeroMotion(document);
}
