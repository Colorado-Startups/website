// @vitest-environment jsdom
import { Vector3 } from "three";
import { afterEach, describe, expect, it, vi } from "vitest";

import { syncOpenStatePoles } from "../../../src/components/connect/connect-page";
import {
  nextMoveIndex,
  resolveCombatAction,
  segmentClosestPoints,
  selectDuelClip,
  shouldTriggerBeamClash,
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
      { name: "GroundSlam", duration: 3.0 },
      { name: "DarkCast", duration: 2.67 },
      { name: "SaberLock", duration: 1.0 },
    ];
    expect(selectDuelClip(clips, "DarkCast")?.name).toBe("DarkCast");
    expect(selectDuelClip(clips, "GroundSlam")?.name).toBe("GroundSlam");
    expect(selectDuelClip(clips, "Missing")?.name).toBe("Idle");
  });
});

describe("resolveCombatAction", () => {
  it("routes all 4 actions cleanly across Ray's slasher moveset, SolarBeam, and hit reactions", () => {
    const lightStrike = resolveCombatAction("light", "strike", 0);
    expect(lightStrike.attacker).toBe("light");
    expect(lightStrike.defender).toBe("dark");
    expect(lightStrike.attackerClip).toBe("SlashFlurry");
    expect(lightStrike.defenderClip).toBe("HitStagger");
    expect(lightStrike.special).toBe("none");
    expect(lightStrike.impactTimes.length).toBeGreaterThanOrEqual(2);

    const lightCross = resolveCombatAction("light", "strike", 1);
    expect(lightCross.attackerClip).toBe("CrossSlash");
    const lightDance = resolveCombatAction("light", "strike", 2);
    expect(lightDance.attackerClip).toBe("BladeDance");

    const lightWhirl = resolveCombatAction("light", "aerial", 0);
    expect(lightWhirl.attackerClip).toBe("WhirlwindSlash");
    const lightAerial = resolveCombatAction("light", "aerial", 1);
    expect(lightAerial.attackerClip).toBe("SpinAttack");
    const lightJump = resolveCombatAction("light", "aerial", 2);
    expect(lightJump.attackerClip).toBe("JumpSlash");

    const darkAerial = resolveCombatAction("dark", "aerial", 0);
    expect(darkAerial.attackerClip).toBe("GroundSlam");

    const darkSpecial = resolveCombatAction("dark", "special", 0);
    expect(darkSpecial.attacker).toBe("dark");
    expect(darkSpecial.attackerClip).toBe("DarkCast");
    expect(darkSpecial.defenderClip).toBe("Parry");
    expect(darkSpecial.special).toBe("dark-lightning");

    const lightSpecial = resolveCombatAction("light", "special", 0);
    expect(lightSpecial.attacker).toBe("light");
    expect(lightSpecial.attackerClip).toBe("SolarBeam");
    expect(lightSpecial.defenderClip).toBe("BeamBlast");
    expect(lightSpecial.special).toBe("light-surge");

    const lightParry = resolveCombatAction("light", "parry", 2);
    expect(lightParry.attacker).toBe("dark");
    expect(lightParry.defender).toBe("light");

    const darkParry0 = resolveCombatAction("dark", "parry", 0);
    expect(darkParry0.defenderClip).toBe("Parry");
    const darkParry1 = resolveCombatAction("dark", "parry", 1);
    expect(darkParry1.defenderClip).toBe("TwoHandParry");
    const darkParry2 = resolveCombatAction("dark", "parry", 2);
    expect(darkParry2.defenderClip).toBe("RollDodge");
  });

  it("triggers head-on Beam Clash when opposing specials fire mid-exchange", () => {
    expect(
      shouldTriggerBeamClash("exchange", { special: "dark-lightning" }, "light", "special"),
    ).toBe(true);
    expect(
      shouldTriggerBeamClash("exchange", { special: "light-surge" }, "dark", "special"),
    ).toBe(true);
    expect(
      shouldTriggerBeamClash("exchange", { special: "light-surge" }, "light", "special"),
    ).toBe(false);
    expect(
      shouldTriggerBeamClash("idle", { special: "dark-lightning" }, "light", "special"),
    ).toBe(false);
  });

  it("cycles each (side, action) independently so alternating moves reach every variant", () => {
    const counts: Record<string, number> = {};
    const lightSequence = [
      resolveCombatAction("light", "strike", nextMoveIndex(counts, "light", "strike")).attackerClip,
      resolveCombatAction("light", "aerial", nextMoveIndex(counts, "light", "aerial")).attackerClip,
      resolveCombatAction("light", "strike", nextMoveIndex(counts, "light", "strike")).attackerClip,
      resolveCombatAction("light", "aerial", nextMoveIndex(counts, "light", "aerial")).attackerClip,
    ];
    expect(lightSequence[0]).toBe("SlashFlurry");
    expect(lightSequence[1]).toBe("WhirlwindSlash");
    expect(lightSequence[2]).toBe("CrossSlash");
    expect(lightSequence[3]).toBe("SpinAttack");

    const darkAerials = [
      resolveCombatAction("dark", "aerial", nextMoveIndex(counts, "dark", "aerial")).attackerClip,
      resolveCombatAction("dark", "strike", nextMoveIndex(counts, "dark", "strike")).attackerClip,
      resolveCombatAction("dark", "aerial", nextMoveIndex(counts, "dark", "aerial")).attackerClip,
    ];
    expect(darkAerials[0]).toBe("GroundSlam");
    expect(darkAerials[2]).toBe("SpinAttack");
  });
});

describe("initDuelArena controller & pole switcher", () => {
  afterEach(() => {
    document.body.innerHTML = "";
    vi.restoreAllMocks();
  });

  function makeDom() {
    document.body.innerHTML = `
      <aside data-open-state-banner data-active-side="light">
        <button type="button" data-open-state-pole="light" aria-pressed="true">Light Side</button>
        <button type="button" data-open-state-pole="dark" aria-pressed="false">Dark Side</button>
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
          <button type="button" data-duel-aerial hidden>Spin</button>
          <button type="button" data-duel-parry hidden>Parry</button>
          <button type="button" data-duel-special hidden>Surge</button>
          <button type="button" data-duel-pause aria-pressed="false" hidden>Pause motion</button>
        </div>
      </aside>
    `;
    return {
      banner: document.querySelector<HTMLElement>("[data-open-state-banner]")!,
      lightPole: document.querySelector<HTMLButtonElement>('[data-open-state-pole="light"]')!,
      darkPole: document.querySelector<HTMLButtonElement>('[data-open-state-pole="dark"]')!,
      arena: document.querySelector<HTMLElement>("[data-duel-arena]")!,
      clashBadge: document.querySelector<HTMLElement>("[data-duel-clashes]")!,
      strikeBtn: document.querySelector<HTMLButtonElement>("[data-duel-strike]")!,
      aerialBtn: document.querySelector<HTMLButtonElement>("[data-duel-aerial]")!,
      parryBtn: document.querySelector<HTMLButtonElement>("[data-duel-parry]")!,
      specialBtn: document.querySelector<HTMLButtonElement>("[data-duel-special]")!,
      pauseBtn: document.querySelector<HTMLButtonElement>("[data-duel-pause]")!,
    };
  }

  it("mounts lazily, triggers all 4 moves, ignores held key repeat, and syncs top Light/Dark poles", async () => {
    const { banner, lightPole, darkPole, arena, clashBadge, strikeBtn, aerialBtn, parryBtn, specialBtn, pauseBtn } = makeDom();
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
    expect(aerialBtn.hidden).toBe(false);
    expect(parryBtn.hidden).toBe(false);
    expect(specialBtn.hidden).toBe(false);
    expect(specialBtn.textContent).toBe("Surge");
    expect(pauseBtn.hidden).toBe(false);

    strikeBtn.click();
    aerialBtn.click();
    parryBtn.click();
    specialBtn.click();
    expect(triggerAction.mock.calls).toEqual([["strike"], ["aerial"], ["parry"], ["special"]]);

    emitClash?.(4);
    expect(clashBadge.hidden).toBe(false);
    expect(clashBadge.textContent).toBe("Clash ×4");

    // Held key repeat must NOT restart the duel exchange
    triggerAction.mockClear();
    arena.dispatchEvent(new KeyboardEvent("keydown", { key: "j", repeat: true, bubbles: true }));
    expect(triggerAction).not.toHaveBeenCalled();
    arena.dispatchEvent(new KeyboardEvent("keydown", { key: "o", repeat: false, bubbles: true }));
    expect(triggerAction).toHaveBeenCalledWith("special");

    // Sync top Light/Dark poles -> updates Special button label to Lightning
    syncOpenStatePoles(document, "dark");
    expect(lightPole.getAttribute("aria-pressed")).toBe("false");
    expect(darkPole.getAttribute("aria-pressed")).toBe("true");
    await vi.waitFor(() => expect(setActiveSide).toHaveBeenCalledWith("dark"));
    expect(arena.dataset.activeSide).toBe("dark");
    expect(specialBtn.textContent).toBe("Lightning");
    expect(banner.dataset.activeSide).toBe("dark");

    cleanup();
    expect(dispose).toHaveBeenCalledTimes(1);
  });

  it("hides all interactive controls under prefers-reduced-motion", async () => {
    const { arena, strikeBtn, aerialBtn, parryBtn, specialBtn, pauseBtn } = makeDom();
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
    expect(aerialBtn.hidden).toBe(true);
    expect(parryBtn.hidden).toBe(true);
    expect(specialBtn.hidden).toBe(true);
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

  it("stops retrying and hides all controls after a WebGL mount error", async () => {
    const { arena, strikeBtn, aerialBtn, parryBtn, specialBtn, pauseBtn } = makeDom();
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
    expect(aerialBtn.hidden).toBe(true);
    expect(parryBtn.hidden).toBe(true);
    expect(specialBtn.hidden).toBe(true);

    observerCb!([{ target: arena, isIntersecting: true }]);
    await new Promise((r) => setTimeout(r, 20));
    expect(mountDuelArena3D).toHaveBeenCalledTimes(1);
    cleanup();
  });
});
