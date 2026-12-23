// @vitest-environment jsdom
import { Group, Object3D, Quaternion, Scene, Vector3 } from "three";
import { describe, expect, it } from "vitest";

import {
  createNpcPropRig,
  isNpcPropId,
  NPC_PROP_IDS,
  NPC_PROP_REGISTRY,
  type NpcBones,
} from "../../../src/components/colympus/npc-props";

function makeBone(name: string, parent: Object3D, pos: [number, number, number]): Object3D {
  const bone = new Object3D();
  bone.name = name;
  bone.position.set(pos[0], pos[1], pos[2]);
  parent.add(bone);
  return bone;
}

function makeMixamoRig() {
  const scene = new Scene();
  const pivot = new Group();
  scene.add(pivot);

  const modelRoot = new Group();
  const scale = 2.0;
  modelRoot.scale.setScalar(scale);
  pivot.add(modelRoot);

  const hips = makeBone("mixamorig:Hips", modelRoot, [0, 0.5, 0]);
  const spine = makeBone("mixamorig:Spine", hips, [0, 0.08, 0]);
  const spine1 = makeBone("mixamorig:Spine1", spine, [0, 0.08, 0]);
  const spine2 = makeBone("mixamorig:Spine2", spine1, [0, 0.08, 0]);
  const neck = makeBone("mixamorig:Neck", spine2, [0, 0.09, 0]);
  const head = makeBone("mixamorig:Head", neck, [0, 0.06, 0]);

  const leftShoulder = makeBone("mixamorig:LeftShoulder", spine2, [0.05, 0.06, 0]);
  const leftArm = makeBone("mixamorig:LeftArm", leftShoulder, [0.07, 0, 0]);
  const leftForeArm = makeBone("mixamorig:LeftForeArm", leftArm, [0.13, 0, 0]);
  const leftHand = makeBone("mixamorig:LeftHand", leftForeArm, [0.13, 0, 0]);
  const leftHandTip = makeBone("mixamorig:LeftHandMiddle4", leftHand, [0.06, 0, 0]);

  const rightShoulder = makeBone("mixamorig:RightShoulder", spine2, [-0.05, 0.06, 0]);
  const rightArm = makeBone("mixamorig:RightArm", rightShoulder, [-0.07, 0, 0]);
  const rightForeArm = makeBone("mixamorig:RightForeArm", rightArm, [-0.13, 0, 0]);
  const rightHand = makeBone("mixamorig:RightHand", rightForeArm, [-0.13, 0, 0]);
  const rightHandTip = makeBone("mixamorig:RightHandMiddle4", rightHand, [-0.06, 0, 0]);

  const leftUpLeg = makeBone("mixamorig:LeftUpLeg", hips, [0.06, -0.04, 0]);
  const leftLeg = makeBone("mixamorig:LeftLeg", leftUpLeg, [0, -0.22, 0]);
  const leftFoot = makeBone("mixamorig:LeftFoot", leftLeg, [0, -0.22, 0]);
  const leftToeBase = makeBone("mixamorig:LeftToeBase", leftFoot, [0, -0.02, 0.06]);

  const rightUpLeg = makeBone("mixamorig:RightUpLeg", hips, [-0.06, -0.04, 0]);
  const rightLeg = makeBone("mixamorig:RightLeg", rightUpLeg, [0, -0.22, 0]);
  const rightFoot = makeBone("mixamorig:RightFoot", rightLeg, [0, -0.22, 0]);
  const rightToeBase = makeBone("mixamorig:RightToeBase", rightFoot, [0, -0.02, 0.06]);

  const bones: NpcBones = {
    hips,
    spine,
    spine1,
    spine2,
    neck,
    head,
    leftShoulder,
    leftArm,
    leftForeArm,
    leftHand,
    leftHandTip,
    rightShoulder,
    rightArm,
    rightForeArm,
    rightHand,
    rightHandTip,
    leftUpLeg,
    leftLeg,
    leftFoot,
    leftToeBase,
    rightUpLeg,
    rightLeg,
    rightFoot,
    rightToeBase,
  };

  const bindQuats = new Map<Object3D, Quaternion>();
  for (const b of Object.values(bones)) {
    if (b) bindQuats.set(b, b.quaternion.clone());
  }
  const bindHipsPos = hips.position.clone();
  scene.updateMatrixWorld(true);

  return { scene, pivot, modelRoot, scale, bones, bindQuats, bindHipsPos };
}

function emptyBones(): NpcBones {
  return {
    hips: null,
    spine: null,
    spine1: null,
    spine2: null,
    neck: null,
    head: null,
    leftShoulder: null,
    leftArm: null,
    leftForeArm: null,
    leftHand: null,
    leftHandTip: null,
    rightShoulder: null,
    rightArm: null,
    rightForeArm: null,
    rightHand: null,
    rightHandTip: null,
    leftUpLeg: null,
    leftLeg: null,
    leftFoot: null,
    leftToeBase: null,
    rightUpLeg: null,
    rightLeg: null,
    rightFoot: null,
    rightToeBase: null,
  };
}

function expectFiniteTransform(obj: Object3D): void {
  for (const v of [obj.position.x, obj.position.y, obj.position.z]) {
    expect(Number.isFinite(v)).toBe(true);
  }
  for (const v of [obj.quaternion.x, obj.quaternion.y, obj.quaternion.z, obj.quaternion.w]) {
    expect(Number.isFinite(v)).toBe(true);
  }
}

describe("npc-props registry", () => {
  it("registers all 10 Wave 0 + Wave 1 + Wave 2 + Wave 3 prop IDs and validates them with isNpcPropId", () => {
    expect(NPC_PROP_IDS).toEqual(["ocarina", "ledger", "astrolabe", "staff", "spyglass", "scroll", "trident", "prism", "scales", "coin"]);
    for (const id of NPC_PROP_IDS) {
      expect(isNpcPropId(id)).toBe(true);
      expect(typeof NPC_PROP_REGISTRY[id]).toBe("function");
    }
    expect(isNpcPropId(undefined)).toBe(false);
    expect(isNpcPropId("sword")).toBe(false);
    expect(isNpcPropId("")).toBe(false);
  });

  for (const id of NPC_PROP_IDS) {
    it(`${id}: attaches, updates cleanly with finite bone transforms, and disposes without orphans`, () => {
      const rigEnv = makeMixamoRig();
      const baseSceneChildren = rigEnv.scene.children.length;
      const basePivotChildren = rigEnv.pivot.children.length;
      const baseHeadChildren = rigEnv.bones.head!.children.length;
      const baseSpine2Children = rigEnv.bones.spine2!.children.length;

      const prop = createNpcPropRig(id);
      expect(prop.id).toBe(id);
      expect(prop.attach(rigEnv.bones, rigEnv.scale, rigEnv.scene, rigEnv.pivot)).toBe(true);

      for (const t of [0, 1.5, 4.0]) {
        for (const celebrateEnergy of [0, 1]) {
          prop.update({
            t,
            celebrateEnergy,
            scale: rigEnv.scale,
            bones: rigEnv.bones,
            bindQuats: rigEnv.bindQuats,
            bindHipsPos: rigEnv.bindHipsPos,
            pivot: rigEnv.pivot,
            modelRoot: rigEnv.modelRoot,
            scene: rigEnv.scene,
          });
          for (const bone of Object.values(rigEnv.bones)) {
            if (bone) expectFiniteTransform(bone);
          }
        }
      }

      prop.dispose();
      expect(rigEnv.scene.children.length).toBe(baseSceneChildren);
      expect(rigEnv.pivot.children.length).toBe(basePivotChildren);
      expect(rigEnv.bones.head!.children.length).toBe(baseHeadChildren);
      expect(rigEnv.bones.spine2!.children.length).toBe(baseSpine2Children);
    });

    it(`${id}: returns false cleanly when required bones are missing`, () => {
      const rigEnv = makeMixamoRig();
      const prop = createNpcPropRig(id);
      expect(prop.attach(emptyBones(), rigEnv.scale, rigEnv.scene, rigEnv.pivot)).toBe(false);
      prop.dispose();
    });
  }

  it("compensates for quantized bone world scale on bone-attached props", () => {
    const quantizedCases: Array<{ id: "prism" | "scales" | "coin" | "ocarina"; boneKey: "spine2" | "head" }> = [
      { id: "prism", boneKey: "spine2" },
      { id: "scales", boneKey: "spine2" },
      { id: "coin", boneKey: "spine2" },
      { id: "ocarina", boneKey: "head" },
    ];

    for (const { id, boneKey } of quantizedCases) {
      const baseEnv = makeMixamoRig();
      const baseBone = baseEnv.bones[boneKey]!;
      const baseProp = createNpcPropRig(id);
      expect(baseProp.attach(baseEnv.bones, baseEnv.scale, baseEnv.scene, baseEnv.pivot)).toBe(true);
      const baseAttached = baseBone.children[baseBone.children.length - 1]!;
      baseProp.update({
        t: 0,
        celebrateEnergy: 0,
        scale: baseEnv.scale,
        bones: baseEnv.bones,
        bindQuats: baseEnv.bindQuats,
        bindHipsPos: baseEnv.bindHipsPos,
        pivot: baseEnv.pivot,
        modelRoot: baseEnv.modelRoot,
        scene: baseEnv.scene,
      });
      baseEnv.scene.updateMatrixWorld(true);

      const qEnv = makeMixamoRig();
      const qBone = qEnv.bones[boneKey]!;
      // Simulate KHR_mesh_quantization inverseBindMatrices scale baked into the bone (~2.1x after skeleton.pose()).
      qBone.scale.setScalar(2.104);
      qEnv.scene.updateMatrixWorld(true);
      const qProp = createNpcPropRig(id);
      expect(qProp.attach(qEnv.bones, qEnv.scale, qEnv.scene, qEnv.pivot)).toBe(true);
      const qAttached = qBone.children[qBone.children.length - 1]!;
      qProp.update({
        t: 0,
        celebrateEnergy: 0,
        scale: qEnv.scale,
        bones: qEnv.bones,
        bindQuats: qEnv.bindQuats,
        bindHipsPos: qEnv.bindHipsPos,
        pivot: qEnv.pivot,
        modelRoot: qEnv.modelRoot,
        scene: qEnv.scene,
      });
      qEnv.scene.updateMatrixWorld(true);

      const baseWorldScale = new Vector3();
      const qWorldScale = new Vector3();
      baseAttached.getWorldScale(baseWorldScale);
      qAttached.getWorldScale(qWorldScale);
      expect(qWorldScale.distanceTo(baseWorldScale)).toBeLessThan(0.001);

      const baseBonePos = new Vector3();
      const qBonePos = new Vector3();
      baseBone.getWorldPosition(baseBonePos);
      qBone.getWorldPosition(qBonePos);

      const baseOffset = new Vector3();
      const qOffset = new Vector3();
      baseAttached.getWorldPosition(baseOffset).sub(baseBonePos);
      qAttached.getWorldPosition(qOffset).sub(qBonePos);
      expect(qOffset.distanceTo(baseOffset)).toBeLessThan(0.001);

      baseProp.dispose();
      qProp.dispose();
    }
  });
});
