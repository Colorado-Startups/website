// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";

import { initHeroMotion } from "../../../src/components/home/hero-motion.client";

function setupHeroDom() {
  const doc = new DOMParser().parseFromString(
    `<main>
      <div class="hero__stage" data-hero-stage>
        <div data-ambient-clip data-clip-id="photonics"></div>
        <div data-character-npc="gameia" data-npc-instance="home-hero"></div>
        <button type="button" data-hero-motion-toggle aria-pressed="false" hidden>Pause motion</button>
      </div>
    </main>`,
    "text/html",
  );
  const stage = doc.querySelector<HTMLElement>("[data-hero-stage]")!;
  const clip = doc.querySelector<HTMLElement>("[data-ambient-clip]")!;
  const npc = doc.querySelector<HTMLElement>("[data-character-npc]")!;
  const toggle = doc.querySelector<HTMLButtonElement>("[data-hero-motion-toggle]")!;
  return { doc, stage, clip, npc, toggle };
}

describe("initHeroMotion", () => {
  it("shows the unified toggle, coordinates pause/resume across wind arcs, clip, and NPC, and resets on dispose", () => {
    const { doc, stage, clip, npc, toggle } = setupHeroDom();
    const clipEvents: Array<boolean | undefined> = [];
    const npcEvents: Array<boolean | undefined> = [];

    clip.addEventListener("ambient-clip:set-paused", (event) => {
      clipEvents.push((event as CustomEvent<{ paused?: boolean }>).detail?.paused);
    });
    npc.addEventListener("npc-stage:set-paused", (event) => {
      npcEvents.push((event as CustomEvent<{ paused?: boolean }>).detail?.paused);
    });

    const dispose = initHeroMotion(doc, {
      matchMedia: () => ({ matches: false }),
    });

    expect(stage.dataset.heroMotionInit).toBe("true");
    expect(toggle.hidden).toBe(false);
    expect(toggle.getAttribute("aria-pressed")).toBe("false");
    expect(toggle.textContent).toBe("Pause motion");

    // Pause
    toggle.click();
    expect(stage.dataset.heroPaused).toBe("true");
    expect(toggle.getAttribute("aria-pressed")).toBe("true");
    expect(toggle.textContent).toBe("Resume motion");
    expect(clip.dataset.clipHeld).toBe("true");
    expect(npc.dataset.npcPaused).toBe("true");
    expect(clipEvents).toEqual([true]);
    expect(npcEvents).toEqual([true]);

    // Resume
    toggle.click();
    expect(stage.dataset.heroPaused).toBeUndefined();
    expect(toggle.getAttribute("aria-pressed")).toBe("false");
    expect(toggle.textContent).toBe("Pause motion");
    expect(clip.dataset.clipHeld).toBeUndefined();
    expect(npc.dataset.npcPaused).toBeUndefined();
    expect(clipEvents).toEqual([true, false]);
    expect(npcEvents).toEqual([true, false]);

    // Leave paused, then dispose: resets DOM state and detaches listener.
    toggle.click();
    expect(stage.dataset.heroPaused).toBe("true");
    dispose();
    expect(toggle.hidden).toBe(true);
    expect(toggle.getAttribute("aria-pressed")).toBe("false");
    expect(toggle.textContent).toBe("Pause motion");
    expect(stage.dataset.heroPaused).toBeUndefined();
    expect(stage.dataset.heroMotionInit).toBeUndefined();

    toggle.click();
    expect(clipEvents).toEqual([true, false, true]);
    expect(npcEvents).toEqual([true, false, true]);
  });

  it("keeps toggle hidden and omits data-hero-motion-init under prefers-reduced-motion: reduce (initial and dynamic)", () => {
    const initial = setupHeroDom();
    const disposeInitial = initHeroMotion(initial.doc, {
      matchMedia: () => ({ matches: true }),
    });
    expect(initial.toggle.hidden).toBe(true);
    expect(initial.stage.dataset.heroMotionInit).toBeUndefined();
    initial.toggle.click();
    expect(initial.stage.dataset.heroPaused).toBeUndefined();
    disposeInitial();

    const dyn = setupHeroDom();
    let motionListener: ((event: { matches: boolean }) => void) | null = null;
    const removeEventListener = vi.fn();
    const disposeDyn = initHeroMotion(dyn.doc, {
      matchMedia: () => ({
        matches: false,
        addEventListener: (_type, listener) => {
          motionListener = listener;
        },
        removeEventListener,
      }),
    });

    expect(dyn.toggle.hidden).toBe(false);
    expect(dyn.stage.dataset.heroMotionInit).toBe("true");

    motionListener!({ matches: true });
    expect(dyn.toggle.hidden).toBe(true);
    expect(dyn.stage.dataset.heroMotionInit).toBeUndefined();

    dyn.toggle.click();
    expect(dyn.stage.dataset.heroPaused).toBeUndefined();

    motionListener!({ matches: false });
    expect(dyn.toggle.hidden).toBe(false);
    expect(dyn.stage.dataset.heroMotionInit).toBe("true");

    disposeDyn();
    expect(removeEventListener).toHaveBeenCalledTimes(1);
  });
});
