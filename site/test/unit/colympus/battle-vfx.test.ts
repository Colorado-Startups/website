// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { Group, Object3D, Scene, Vector3 } from "three";

import {
  createBattleVfxRig,
  resolveBattleVfxId,
} from "../../../src/components/colympus/battle-vfx";

describe("resolveBattleVfxId", () => {
  it("resolves mother_earth for Gameia or prism prop only", () => {
    expect(resolveBattleVfxId("gameia", undefined)).toBe("mother_earth");
    expect(resolveBattleVfxId(undefined, "prism")).toBe("mother_earth");
    expect(resolveBattleVfxId("GAMEIA", "other")).toBe("mother_earth");
    expect(resolveBattleVfxId("magelin", "prism_lens")).toBeNull();
    expect(resolveBattleVfxId("linken", "ocarina")).toBeNull();
    expect(resolveBattleVfxId(null, null)).toBeNull();
  });
});

describe("createBattleVfxRig (mother_earth)", () => {
  it("starts hidden, ramps in on activation, tracks hand bones, hides on deactivate, and disposes cleanly", () => {
    const scene = new Scene();
    const pivot = new Group();
    scene.add(pivot);

    const leftHand = new Object3D();
    leftHand.position.set(-0.62, 1.28, 0.25);
    const rightHand = new Object3D();
    rightHand.position.set(0.64, 1.31, 0.22);
    pivot.add(leftHand);
    pivot.add(rightHand);
    pivot.updateMatrixWorld(true);

    const rig = createBattleVfxRig("mother_earth", {
      scene,
      pivot,
      bones: {
        leftHand,
        rightHand,
        hips: null,
      },
      scale: 1,
    });

    const vfxRoot = scene.getObjectByName("mother_earth_battle_vfx");
    expect(vfxRoot).toBeDefined();
    expect(vfxRoot!.visible).toBe(false);
    expect(rig.isActive()).toBe(false);

    // Count added scene children (pivot + vfxRoot + uplight).
    const initialSceneChildren = scene.children.length;
    expect(initialSceneChildren).toBe(3);

    // Updating while inactive keeps root hidden.
    rig.update(0.1, 0.1);
    expect(vfxRoot!.visible).toBe(false);

    // Activate and ramp past RAMP_SEC (0.35s).
    rig.setActive(true);
    expect(rig.isActive()).toBe(true);
    expect(vfxRoot!.visible).toBe(true);
    rig.update(0.4, 0.5);

    const leftWorld = new Vector3();
    leftHand.getWorldPosition(leftWorld);
    const trackedChild = vfxRoot!.children.find(
      (child) =>
        Math.abs(child.position.x - leftWorld.x) < 0.01 &&
        Math.abs(child.position.y - leftWorld.y) < 0.01 &&
        Math.abs(child.position.z - leftWorld.z) < 0.01,
    );
    expect(trackedChild).toBeDefined();

    // Move left hand and verify scene-space orb follows it.
    leftHand.position.set(-0.92, 1.45, 0.08);
    pivot.updateMatrixWorld(true);
    rig.update(0.05, 0.55);
    expect(trackedChild!.position.x).toBeCloseTo(-0.92, 3);
    expect(trackedChild!.position.y).toBeCloseTo(1.45, 3);
    expect(trackedChild!.position.z).toBeCloseTo(0.08, 3);

    // Deactivate and ramp back down to zero.
    rig.setActive(false);
    expect(rig.isActive()).toBe(false);
    rig.update(0.5, 1.05);
    expect(vfxRoot!.visible).toBe(false);

    // Ensure dispose removes vfxRoot and uplight from scene cleanly.
    const spy = vi.spyOn(scene, "remove");
    rig.dispose();
    expect(spy).toHaveBeenCalledTimes(2);
    expect(scene.getObjectByName("mother_earth_battle_vfx")).toBeUndefined();
    expect(scene.children.length).toBe(1);

    // Double dispose and post-dispose calls are idempotent no-ops.
    rig.dispose();
    expect(spy).toHaveBeenCalledTimes(2);
    rig.setActive(true);
    expect(rig.isActive()).toBe(false);
    rig.update(0.2, 1.25);
    expect(scene.children.length).toBe(1);
  });

  it("hides halo sprites when 2D canvas context is unavailable and falls back cleanly with null hands", () => {
    const scene = new Scene();
    const pivot = new Group();
    scene.add(pivot);

    const rig = createBattleVfxRig("mother_earth", {
      scene,
      pivot,
      bones: { leftHand: null, rightHand: null, hips: null },
      scale: 1,
    });

    const vfxRoot = scene.getObjectByName("mother_earth_battle_vfx")!;
    const sprites = vfxRoot.children.filter((child) => child.type === "Sprite");
    expect(sprites).toHaveLength(2);
    for (const sprite of sprites) {
      expect(sprite.visible).toBe(false);
    }

    rig.setActive(true);
    rig.update(0.4, 0.4);

    // Left and right orb cores fall back to (-0.55, 1.15, 0.12) and (0.55, 1.15, 0.12).
    const leftFallback = vfxRoot.children.find(
      (child) =>
        Math.abs(child.position.x - -0.55) < 0.01 &&
        Math.abs(child.position.y - 1.15) < 0.01 &&
        Math.abs(child.position.z - 0.12) < 0.01,
    );
    const rightFallback = vfxRoot.children.find(
      (child) =>
        Math.abs(child.position.x - 0.55) < 0.01 &&
        Math.abs(child.position.y - 1.15) < 0.01 &&
        Math.abs(child.position.z - 0.12) < 0.01,
    );
    expect(leftFallback).toBeDefined();
    expect(rightFallback).toBeDefined();

    rig.dispose();
  });

  it("works safely when document is undefined", () => {
    const origDocument = globalThis.document;
    vi.stubGlobal("document", undefined);
    try {
      const scene = new Scene();
      const pivot = new Group();
      scene.add(pivot);

      const rig = createBattleVfxRig("mother_earth", {
        scene,
        pivot,
        bones: { leftHand: null, rightHand: null, hips: null },
        scale: 1,
      });

      const vfxRoot = scene.getObjectByName("mother_earth_battle_vfx")!;
      const sprites = vfxRoot.children.filter((child) => child.type === "Sprite");
      expect(sprites).toHaveLength(2);
      for (const sprite of sprites) {
        expect(sprite.visible).toBe(false);
      }

      rig.setActive(true);
      rig.update(0.4, 0.4);
      expect(vfxRoot.visible).toBe(true);
      rig.dispose();
      expect(scene.children.length).toBe(1);
    } finally {
      vi.stubGlobal("document", origDocument);
    }
  });
});
