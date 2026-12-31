// @vitest-environment jsdom
import { Vector3 } from "three";
import { afterEach, describe, expect, it, vi } from "vitest";

import { segmentClosestPoints, selectDuelClip } from "../../../src/components/connect/duel-arena-3d";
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
  it("picks each fighter clip by name even when the opponent clip is first", () => {
    const rayClips = [
      { name: "Pimp_Armature_DuelAction", duration: 6 },
      { name: "RayDuelLoop", duration: 6 },
    ];
    const pimpClips = [
      { name: "PimpletineDuelLoop", duration: 6 },
      { name: "RayDuelLoop", duration: 6 },
    ];
    expect(selectDuelClip(rayClips, "RayDuelLoop")?.name).toBe("RayDuelLoop");
    expect(selectDuelClip(pimpClips, "PimpletineDuelLoop")?.name).toBe("PimpletineDuelLoop");
    expect(selectDuelClip([{ name: "Fallback", duration: 6 }], "Missing")?.name).toBe("Fallback");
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
        >
          <canvas class="duel-arena__canvas"></canvas>
          <button type="button" data-duel-pause aria-pressed="false">Pause motion</button>
        </div>
      </aside>
    `;
    return {
      banner: document.querySelector<HTMLElement>("[data-open-state-banner]")!,
      arena: document.querySelector<HTMLElement>("[data-duel-arena]")!,
      pauseBtn: document.querySelector<HTMLButtonElement>("[data-duel-pause]")!,
    };
  }

  it("mounts lazily on intersect, toggles Pause/Resume motion, and syncs data-active-side changes", async () => {
    const { banner, arena, pauseBtn } = makeDom();
    const setActiveSide = vi.fn();
    const setPaused = vi.fn();
    const setReducedMotion = vi.fn();
    const setVisible = vi.fn();
    const dispose = vi.fn();

    let observerCb: ((entries: Array<{ target: Element; isIntersecting: boolean }>) => void) | null = null;
    const mountDuelArena3D = vi.fn(async () => ({
      setActiveSide,
      setPaused,
      setReducedMotion,
      setVisible,
      dispose,
    }));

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

    // Toggle pause
    pauseBtn.click();
    expect(pauseBtn.getAttribute("aria-pressed")).toBe("true");
    expect(pauseBtn.textContent).toBe("Resume motion");
    expect(setPaused).toHaveBeenCalledWith(true);

    pauseBtn.click();
    expect(pauseBtn.getAttribute("aria-pressed")).toBe("false");
    expect(pauseBtn.textContent).toBe("Pause motion");
    expect(setPaused).toHaveBeenCalledWith(false);

    // Shift active side via banner attribute mutation
    banner.dataset.activeSide = "dark";
    await vi.waitFor(() => expect(setActiveSide).toHaveBeenCalledWith("dark"));
    expect(arena.dataset.activeSide).toBe("dark");

    cleanup();
    expect(dispose).toHaveBeenCalledTimes(1);
  });

  it("hides Pause motion and mounts with initialReducedMotion: true under prefers-reduced-motion", async () => {
    const { arena, pauseBtn } = makeDom();
    let observerCb: ((entries: Array<{ target: Element; isIntersecting: boolean }>) => void) | null = null;
    const mountDuelArena3D = vi.fn(async () => ({
      setActiveSide: vi.fn(),
      setPaused: vi.fn(),
      setReducedMotion: vi.fn(),
      setVisible: vi.fn(),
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

  it("stops retrying and hides Pause motion after a WebGL mount error", async () => {
    const { arena, pauseBtn } = makeDom();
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

    observerCb!([{ target: arena, isIntersecting: true }]);
    await new Promise((r) => setTimeout(r, 20));
    expect(mountDuelArena3D).toHaveBeenCalledTimes(1);
    cleanup();
  });
});
