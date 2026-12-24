// @vitest-environment jsdom
import { describe, expect, it } from "vitest";

import { initColympusTeamGrid } from "../../../src/components/team/colympus-team-grid.client";

function makeGridDom() {
  const doc = new DOMParser().parseFromString(
    `<div id="colympus-team" data-colympus-team-grid>
      <div role="group" aria-label="Filter AI teammates by track">
        <button type="button" data-team-track="all" aria-pressed="true">All</button>
        <button type="button" data-team-track="community" aria-pressed="false">Community</button>
        <button type="button" data-team-track="growth" aria-pressed="false">Growth</button>
        <button type="button" data-team-track="build" aria-pressed="false">Build</button>
      </div>
      <p data-team-cast-count aria-live="polite">Showing all 6 AI teammates</p>
      <button type="button" data-team-motion-toggle aria-pressed="false">Pause 3D motion</button>
      <ul>
        <li data-colympus-teammate="a" data-team-track="build"><div data-character-npc="a"></div></li>
        <li data-colympus-teammate="b" data-team-track="community"><div data-character-npc="b"></div></li>
        <li data-colympus-teammate="c" data-team-track="growth"><div data-character-npc="c"></div></li>
        <li data-colympus-teammate="d" data-team-track="community"><div data-character-npc="d"></div></li>
        <li data-colympus-teammate="e" data-team-track="community"><div data-character-npc="e"></div></li>
        <li data-colympus-teammate="f" data-team-track="growth"><div data-character-npc="f"></div></li>
      </ul>
    </div>`,
    "text/html",
  );
  return {
    document: doc,
    container: doc.querySelector<HTMLElement>("[data-colympus-team-grid]")!,
    counter: doc.querySelector<HTMLElement>("[data-team-cast-count]")!,
    motionToggle: doc.querySelector<HTMLButtonElement>("[data-team-motion-toggle]")!,
    buttons: [...doc.querySelectorAll<HTMLButtonElement>("button[data-team-track]")],
    cards: [...doc.querySelectorAll<HTMLElement>("[data-colympus-teammate]")],
    npcs: [...doc.querySelectorAll<HTMLElement>("[data-character-npc]")],
  };
}

describe("initColympusTeamGrid", () => {
  it("filters cards by track, updates live count, and promotes the first 2 visible NPCs", () => {
    const { document, buttons, cards, counter, npcs } = makeGridDom();
    const promoted: string[] = [];
    for (const npc of npcs) {
      npc.addEventListener("npc-stage:promote", () => {
        promoted.push(npc.dataset.characterNpc!);
      });
    }

    const dispose = initColympusTeamGrid(document, {
      matchMedia: () => ({ matches: false }),
      search: "",
    });

    expect(counter.textContent).toBe("Showing all 6 AI teammates");
    expect(promoted).toEqual([]);

    buttons.find((b) => b.dataset.teamTrack === "community")!.click();
    expect(counter.textContent).toBe("Showing 3 of 6 AI teammates");
    expect(cards.filter((c) => !c.hidden).map((c) => c.dataset.colympusTeammate)).toEqual(["b", "d", "e"]);
    expect(promoted).toEqual(["b", "d"]);
    expect(buttons.find((b) => b.dataset.teamTrack === "community")!.getAttribute("aria-pressed")).toBe("true");
    expect(buttons.find((b) => b.dataset.teamTrack === "all")!.getAttribute("aria-pressed")).toBe("false");

    promoted.length = 0;
    buttons.find((b) => b.dataset.teamTrack === "growth")!.click();
    expect(counter.textContent).toBe("Showing 2 of 6 AI teammates");
    expect(promoted).toEqual(["c", "f"]);

    promoted.length = 0;
    buttons.find((b) => b.dataset.teamTrack === "all")!.click();
    expect(counter.textContent).toBe("Showing all 6 AI teammates");
    expect(promoted).toEqual(["a", "b"]);

    dispose();
  });

  it("honors initial ?track= query param without auto-promoting on load", () => {
    const { document, cards, counter, npcs } = makeGridDom();
    const promoted: string[] = [];
    for (const npc of npcs) {
      npc.addEventListener("npc-stage:promote", () => promoted.push(npc.dataset.characterNpc!));
    }

    const dispose = initColympusTeamGrid(document, {
      matchMedia: () => ({ matches: false }),
      search: "?track=build",
    });

    expect(counter.textContent).toBe("Showing 1 of 6 AI teammates");
    expect(cards.filter((c) => !c.hidden).map((c) => c.dataset.colympusTeammate)).toEqual(["a"]);
    expect(promoted).toEqual([]);

    dispose();
  });

  it("broadcasts npc-stage:set-paused with stable button text and suppresses promote while paused", () => {
    const { document, buttons, motionToggle, npcs } = makeGridDom();
    const events: Array<{ id: string; paused: boolean }> = [];
    const promoted: string[] = [];
    for (const npc of npcs) {
      npc.addEventListener("npc-stage:set-paused", (e) => {
        events.push({
          id: npc.dataset.characterNpc!,
          paused: (e as CustomEvent<{ paused: boolean }>).detail.paused,
        });
      });
      npc.addEventListener("npc-stage:promote", () => promoted.push(npc.dataset.characterNpc!));
    }

    const dispose = initColympusTeamGrid(document, {
      matchMedia: () => ({ matches: false }),
      search: "",
    });

    expect(motionToggle.hidden).toBe(false);
    expect(motionToggle.textContent?.trim()).toBe("Pause 3D motion");
    expect(motionToggle.getAttribute("aria-pressed")).toBe("false");

    motionToggle.click();
    expect(motionToggle.textContent?.trim()).toBe("Pause 3D motion");
    expect(motionToggle.getAttribute("aria-pressed")).toBe("true");
    expect(events).toHaveLength(6);
    expect(events.every((e) => e.paused === true)).toBe(true);

    buttons.find((b) => b.dataset.teamTrack === "community")!.click();
    expect(promoted).toEqual([]);

    events.length = 0;
    motionToggle.click();
    expect(motionToggle.getAttribute("aria-pressed")).toBe("false");
    expect(events).toHaveLength(6);
    expect(events.every((e) => e.paused === false)).toBe(true);
    // Filter selected while paused is replayed on resume.
    expect(promoted).toEqual(["b", "d"]);

    // Plain pause -> resume with no filter change does NOT promote deferred cards.
    promoted.length = 0;
    motionToggle.click();
    motionToggle.click();
    expect(promoted).toEqual([]);

    dispose();
  });

  it("hides global pause button under prefers-reduced-motion: reduce initially and on change", () => {
    const initial = makeGridDom();
    const disposeInitial = initColympusTeamGrid(initial.document, {
      matchMedia: () => ({ matches: true }),
      search: "",
    });
    expect(initial.motionToggle.hidden).toBe(true);
    disposeInitial();

    const dyn = makeGridDom();
    let listener: ((e: { matches: boolean }) => void) | null = null;
    const disposeDyn = initColympusTeamGrid(dyn.document, {
      matchMedia: () => ({
        matches: false,
        addEventListener: (_t, l) => {
          listener = l;
        },
        removeEventListener: () => undefined,
      }),
      search: "",
    });
    expect(dyn.motionToggle.hidden).toBe(false);
    listener!({ matches: true });
    expect(dyn.motionToggle.hidden).toBe(true);
    disposeDyn();
  });
});
