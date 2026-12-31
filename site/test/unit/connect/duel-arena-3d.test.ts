// @vitest-environment jsdom
import { Vector3 } from "three";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  resolveCombatAction,
  segmentClosestPoints,
  selectDuelClip,
} from "../../../src/components/connect/duel-arena-3d";
import { initDuelArena } from "../../../src/components/connect/duel-arena.client";

describe("segmentClosestPoints", () => {
  it("finds exact crossing midpoint for intersecting X blades", () => {
    const res = segmentClosestPoints(
      new Vector3(-1, 0, 0),
      new Vector3(1, 2, 0),
      new Vector3(1, 0, 0),
      new Vector3(-1, 2, 0),
    );
    expect(res.distance).toBeCloseTo(0, 6);
    expect(res.midpoint.x).toBeCloseTo(0, 6);
    expect(res.midpoint.y).toBeCloseTo(1, 6);
    expect(res.midpoint.z).toBeCloseTo(0, 6);
  });

  it("returns perpendicular distance for skew blades separated in Z", () => {
    const res = segmentClosestPoints(
      new Vector3(-1, 1, -0.02),
      new Vector3(1, 1, -0.02),
      new Vector3(0, 0, 0.02),
      new Vector3(0, 2, 0.02),
    );
    expect(res.distance).toBeCloseTo(0.04, 6);
    expect(res.midpoint.x).toBeCloseTo(0, 6);
    expect(res.midpoint.y).toBeCloseTo(1, 6);
    expect(res.midpoint.z).toBeCloseTo(0, 6);
  });

  it("clamps parallel separated blades cleanly", () => {
    const res = segmentClosestPoints(
      new Vector3(-1, 0, 0),
      new Vector3(-1, 1, 0),
      new Vector3(1, 0, 0),
      new Vector3(1, 1, 0),
    );
    expect(res.distance).toBeCloseTo(2, 6);
  });

  it("clamps to closest endpoints when segments do not overlap", () => {
    const res = segmentClosestPoints(
      new Vector3(-2, 0, 0),
      new Vector3(-1, 0, 0),
      new Vector3(1, 0, 0),
      new Vector3(2, 0, 0),
    );
    expect(res.distance).toBeCloseTo(2, 6);
    expect(res.pointA.x).toBeCloseTo(-1, 6);
    expect(res.pointB.x).toBeCloseTo(1, 6);
  });
});

describe("selectDuelClip", () => {
  it("picks each fighter clip by exact name even when other clips appear first", () => {
    const clips = [
      { name: "Idle", duration: 1.67 },
      { name: "StrikeCombo", duration: 4.33 },
      { name: "StrikeHeavy", duration: 2.21 },
      { name: "Parry", duration: 1.83 },
      { name: "SaberLock", duration: 1.0 },
    ];
    expect(selectDuelClip(clips, "StrikeCombo")?.name).toBe("StrikeCombo");
    expect(selectDuelClip(clips, "SaberLock")?.name).toBe("SaberLock");
    expect(selectDuelClip(clips, "Missing")?.name).toBe("Idle");
  });
});

describe("resolveCombatAction", () => {
  it("assigns attacker and defender properly for strike and parry actions", () => {
    const lightStrike = resolveCombatAction("light", "strike", false);
    expect(lightStrike.attacker).toBe("light");
    expect(lightStrike.defender).toBe("dark");
    expect(lightStrike.attackerClip).toBe("StrikeCombo");
    expect(lightStrike.defenderClip).toBe("Parry");

    const lightParry = resolveCombatAction("light", "parry", true);
    expect(lightParry.attacker).toBe("dark");
    expect(lightParry.defender).toBe("light");
    expect(lightParry.attackerClip).toBe("StrikeHeavy");
    expect(lightParry.defenderClip).toBe("Parry");

    const darkStrike = resolveCombatAction("dark", "strike", true);
    expect(darkStrike.attacker).toBe("dark");
    expect(darkStrike.defender).toBe("light");
    expect(darkStrike.attackerClip).toBe("StrikeHeavy");
  });
});

describe("initDuelArena controller", () => {
  afterEach(() => {
    document.body.innerHTML = "";
    vi.restoreAllMocks();
  });

  function makeDom() {
    document.body.innerHTML = `
      <aside data-open-state-banner data-active-side="light">
        <div
          data-duel-arena
          data-light-model="/art/characters/ray-sunwalker.glb"
          data-dark-model="/art/characters/emperor-pimpletine.glb"
          data-active-side="light"
          tabindex="0"
        >
          <canvas class="duel-arena__canvas"></canvas>
          <span data-duel-clashes hidden></span>
          <button type="button" data-duel-strike hidden>Strike</button>
          <button type="button" data-duel-parry hidden>Parry</button>
          <button type="button" data-duel-pause aria-pressed="false" hidden>Pause motion</button>
        </div>
      </aside>
    `;
    return {
      banner: document.querySelector<HTMLElement>("[data-open-state-banner]")!,
      arena: document.querySelector<HTMLElement>("[data-duel-arena]")!,
      clashBadge: document.querySelector<HTMLElement>("[data-duel-clashes]")!,
      strikeBtn: document.querySelector<HTMLButtonElement>("[data-duel-strike]")!,
      parryBtn: document.querySelector<HTMLButtonElement>("[data-duel-parry]")!,
      pauseBtn: document.querySelector<HTMLButtonElement>("[data-duel-pause]")!,
    };
  }

  it("mounts lazily, triggers Strike/Parry controls, updates clash badge, toggles Pause, and syncs side", async () => {
    const { banner, arena, clashBadge, strikeBtn, parryBtn, pauseBtn } = makeDom();
    const setActiveSide = vi.fn();
    const setPaused = vi.fn();
    const setReducedMotion = vi.fn();
    const setVisible = vi.fn();
    const triggerAction = vi.fn();
    const dispose = vi.fn();
    let emitClash: ((count: number) => void) | undefined;

    let observerCb: ((entries: Array<{ target: Element; isIntersecting: boolean }>) => void) | null = null;
    const mountDuelArena3D = vi.fn(async (_c, _cv, opts) => {
      emitClash = opts.onClashCount;
      return { setActiveSide, setPaused, setReducedMotion, setVisible, triggerAction, dispose };
    });

    const cleanup = initDuelArena(document, {
      hasWebGL: () => true,
      matchMedia: () => ({ matches: false }),
      createObserver: (cb) => {
        observerCb = cb;
        return { observe() {}, unobserve() {}, disconnect() {} };
      },
      loadArena3D: async () => ({ mountDuelArena3D }),
    });

    expect(mountDuelArena3D).not.toHaveBeenCalled();

    observerCb!([{ target: arena, isIntersecting: true }]);
    await vi.waitFor(() => expect(mountDuelArena3D).toHaveBeenCalledTimes(1));

    expect(strikeBtn.hidden).toBe(false);
    expect(parryBtn.hidden).toBe(false);
    expect(pauseBtn.hidden).toBe(false);

    strikeBtn.click();
    expect(triggerAction).toHaveBeenCalledWith("strike");
    emitClash?.(1);
    expect(clashBadge.hidden).toBe(false);
    expect(clashBadge.textContent).toBe("Clash ×1");

    parryBtn.click();
    expect(triggerAction).toHaveBeenCalledWith("parry");

    // Pause then verify Strike unpauses
    pauseBtn.click();
    expect(pauseBtn.getAttribute("aria-pressed")).toBe("true");
    expect(setPaused).toHaveBeenCalledWith(true);

    strikeBtn.click();
    expect(pauseBtn.getAttribute("aria-pressed")).toBe("false");
    expect(pauseBtn.textContent).toBe("Pause motion");

    // Shift active side via banner attribute mutation
    banner.dataset.activeSide = "dark";
    await vi.waitFor(() => expect(setActiveSide).toHaveBeenCalledWith("dark"));
    expect(arena.dataset.activeSide).toBe("dark");

    cleanup();
    expect(dispose).toHaveBeenCalledTimes(1);
  });

  it("hides interactive controls and mounts with initialReducedMotion: true under prefers-reduced-motion", async () => {
    const { arena, strikeBtn, parryBtn, pauseBtn } = makeDom();
    let observerCb: ((entries: Array<{ target: Element; isIntersecting: boolean }>) => void) | null = null;
    const mountDuelArena3D = vi.fn(async () => ({
      setActiveSide: vi.fn(),
      setPaused: vi.fn(),
      setReducedMotion: vi.fn(),
      setVisible: vi.fn(),
      triggerAction: vi.fn(),
      dispose: vi.fn(),
    }));

    const cleanup = initDuelArena(document, {
      hasWebGL: () => true,
      matchMedia: () => ({ matches: true }),
      createObserver: (cb) => {
        observerCb = cb;
        return { observe() {}, unobserve() {}, disconnect() {} };
      },
      loadArena3D: async () => ({ mountDuelArena3D }),
    });

    expect(pauseBtn.hidden).toBe(true);
    expect(strikeBtn.hidden).toBe(true);
    expect(parryBtn.hidden).toBe(true);
    observerCb!([{ target: arena, isIntersecting: true }]);
    await vi.waitFor(() =>
      expect(mountDuelArena3D).toHaveBeenCalledWith(
        arena,
        expect.any(HTMLCanvasElement),
        expect.objectContaining({ initialReducedMotion: true }),
      ),
    );
    cleanup();
  });

  it("stops retrying and hides controls after a WebGL mount error", async () => {
    const { arena, strikeBtn, parryBtn, pauseBtn } = makeDom();
    const unobserve = vi.fn();
    let observerCb: ((entries: Array<{ target: Element; isIntersecting: boolean }>) => void) | null = null;
    const mountDuelArena3D = vi.fn(async () => {
      throw new Error("boom");
    });

    const cleanup = initDuelArena(document, {
      hasWebGL: () => true,
      matchMedia: () => ({ matches: false }),
      createObserver: (cb) => {
        observerCb = cb;
        return { observe() {}, unobserve, disconnect() {} };
      },
      loadArena3D: async () => ({ mountDuelArena3D }),
    });

    observerCb!([{ target: arena, isIntersecting: true }]);
    await vi.waitFor(() => expect(arena.dataset.duelError).toBe("true"));
    expect(unobserve).toHaveBeenCalledWith(arena);
    expect(pauseBtn.hidden).toBe(true);
    expect(strikeBtn.hidden).toBe(true);
    expect(parryBtn.hidden).toBe(true);

    observerCb!([{ target: arena, isIntersecting: true }]);
    await new Promise((r) => setTimeout(r, 20));
    expect(mountDuelArena3D).toHaveBeenCalledTimes(1);
    cleanup();
  });
});
