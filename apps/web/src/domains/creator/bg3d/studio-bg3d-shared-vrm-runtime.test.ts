import { VRM, VRMSpringBoneJoint, VRMSpringBoneManager } from "@pixiv/three-vrm";
import * as THREE from "three";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { createAuthoringPoseVrm } from "../character-platform/runtime/__fixtures__/character-authoring-vrm";
import { createStudioShared3dSceneSession } from "../workspace/shared-3d-scene-bridge";
import { createAvatarForgeState, serializeAvatarForgeState } from "../vrm/studio-vrm-avatar-forge";
import { inspectStudioVrmGarmentFit } from "../vrm/studio-vrm-garment-fit";
import { applyVrmSpringBonePhysics, PHYSICS_SETTLE_STEPS, settleVrmPhysics } from "../vrm/studio-vrm-physics";
import { studioVrmPoseControlOrder } from "../vrm/studio-vrm-pose-bake";
import { createPropInstance, serializeVrmProps } from "../vrm/studio-vrm-props";
import { createWardrobeEquip, FALLBACK_WARDROBE_METRICS, serializeWardrobe } from "../vrm/studio-vrm-wardrobe";
import {
  createStudioVrmSceneDocument,
  normalizeStudioVrmSceneDocument,
  parseStudioVrmSceneDocument,
  serializeStudioVrmSceneDocument,
  STUDIO_VRM_FINGER_BONES,
  type StudioVrmCanonicalData,
} from "../vrm/studio-vrm-scene-document";

import type { StudioShared3dCharacterSource } from "../workspace/shared-3d-scene-bridge";
import type { PoseBoneMap } from "../vrm/studio-vrm-poser-utils";

const runtimeMocks = vi.hoisted(() => ({
  activeAdapter: null as null | {
    getModelGeneration: () => string | number;
    reapplyAuthoredPose: () => boolean | void;
  },
  applyGeneration: 0,
  bodyScale: vi.fn(),
  contactPasses: vi.fn(),
  runContact: vi.fn(),
  dispose: vi.fn(),
  fingers: vi.fn(),
  grip: vi.fn(() => ({})),
  inspectGrip: vi.fn(() => ({ kind: "ready" })),
  headReliable: true,
  order: [] as string[],
  pose: vi.fn((_bones: PoseBoneMap) => true),
}));

vi.mock("../vrm/studio-vrm-asset-runtime", () => ({
  STUDIO_VRM_BASE_ROTATION_Y_KEY: "studioVrmBaseRotationY",
  loadStudioVrmAsset: vi.fn(),
}));

vi.mock("../vrm/vrm-library", () => ({
  getStoredVrmModelByHash: vi.fn(),
  selectableSampleVrmUrl: vi.fn(),
}));

vi.mock("../vrm/studio-vrm-poser-utils", () => ({
  applyBodyScale: (...args: unknown[]) => {
    runtimeMocks.order.push("legacy-body-scale");
    runtimeMocks.bodyScale(...args);
  },
  applyExpressionWeightsToVrm: vi.fn(),
  applyFingerRotations: (...args: unknown[]) => {
    runtimeMocks.order.push("fingers");
    runtimeMocks.fingers(...args);
  },
  applyPoseToVrm: (_vrm: unknown, bones: PoseBoneMap) => {
    runtimeMocks.order.push("pose");
    return runtimeMocks.pose(bones);
  },
  applyVrmCustomColors: vi.fn(),
  applyVrmMaterialFx: vi.fn(),
}));

vi.mock("../vrm/studio-vrm-prop-rig", () => ({
  createAutoGripFingerOverrides: runtimeMocks.grip,
  inspectAutoGripReadiness: runtimeMocks.inspectGrip,
  scaleVrmPropRigMetrics: (metrics: unknown) => metrics,
}));

vi.mock("../vrm/studio-vrm-grip-contact-passes", () => ({
  createStudioVrmGripContactPasses: (...args: unknown[]) => {
    runtimeMocks.contactPasses(...args);
    return [{ run: runtimeMocks.runContact, release: vi.fn() }];
  },
}));

vi.mock("../vrm/studio-vrm-proportion-vrm-adapter", () => ({
  createStudioVrmProportionVrmAdapter: (input: {
    getCurrentModelGeneration: () => string | number;
    reapplyAuthoredPose: () => boolean | void;
  }) => {
    runtimeMocks.activeAdapter = {
      getModelGeneration: input.getCurrentModelGeneration,
      reapplyAuthoredPose: input.reapplyAuthoredPose,
    };
    return runtimeMocks.activeAdapter;
  },
  measureStudioVrmProportionHeadLength: () => ({
    version: 1,
    value: 0.2,
    modelHeight: 1.6,
    source: runtimeMocks.headReliable ? "eye-landmarks" : "mesh-bounds-estimate",
    reliable: runtimeMocks.headReliable,
  }),
}));

vi.mock("../vrm/studio-vrm-proportion-fit-transaction", () => ({
  createStudioVrmProportionFitTransaction: (
    _vrm: unknown,
    reapplyAuthoredState: () => boolean | void,
  ) => {
    let measured = false;
    const wardrobe = FALLBACK_WARDROBE_METRICS;
    const props = { missingBones: [] };
    return {
      reapply: () => {
        runtimeMocks.order.push("rest-metrics");
        measured = true;
        return reapplyAuthoredState();
      },
      measurements: () => measured
        ? { wardrobe, props }
        : { wardrobe: null, props: null },
    };
  },
}));

vi.mock("../vrm/studio-vrm-proportion-rig-runtime", () => ({
  createStudioVrmProportionRigRuntime: (adapter: {
    getModelGeneration: () => string | number;
    reapplyAuthoredPose: () => boolean | void;
  }) => {
    const receipt = (operation: "apply" | "dispose") => ({
      ok: true as const,
      runtimeVersion: 1,
      operation,
      modelGeneration: adapter.getModelGeneration(),
      applyGeneration: runtimeMocks.applyGeneration,
      authoredProportions: createAvatarForgeState().proportions,
      runtimeProportions: createAvatarForgeState().proportions,
      presetResolution: null,
      headMeasurement: {
        version: 1,
        source: runtimeMocks.headReliable ? "eye-landmarks" : "mesh-bounds-estimate",
        reliable: runtimeMocks.headReliable,
      },
      targets: [],
      worldPositions: [],
      metrics: {},
      stages: [],
    });
    const runtime = {
      runtimeVersion: 1,
      modelGeneration: adapter.getModelGeneration(),
      snapshot: {},
      disposed: false,
      apply: () => {
        runtimeMocks.applyGeneration += 1;
        runtimeMocks.order.push(
          "proportions",
          "normalized-rebuild",
          "constraint-init",
          "spring-init",
        );
        if (adapter.reapplyAuthoredPose() === false) {
          return {
            ok: false as const,
            runtimeVersion: 1,
            operation: "apply" as const,
            code: "lifecycle-failed",
            modelGeneration: adapter.getModelGeneration(),
            observedModelGeneration: adapter.getModelGeneration(),
            applyGeneration: runtimeMocks.applyGeneration,
            recovery: "restored" as const,
            message: "reapply failed",
          };
        }
        return receipt("apply");
      },
      restore: vi.fn(),
      dispose: () => {
        runtimeMocks.dispose(adapter.getModelGeneration());
        runtimeMocks.applyGeneration += 1;
        return receipt("dispose");
      },
    };
    return { ok: true as const, runtime };
  },
}));

const {
  createStudioBg3dLinkedVrmRuntimeOwner,
} = await import("./studio-bg3d-shared-vrm-runtime");

function sourceWithScene(
  scene = createStudioVrmSceneDocument(),
  positionX = 0,
): StudioShared3dCharacterSource {
  return createStudioShared3dSceneSession([{
    elementId: "shared-character",
    scene,
    stageTransform: { position: [positionX, 0, 0], rotationY: 0 },
  }]).characters[0]!;
}

function runtimeVrm() {
  return {
    scene: new THREE.Group(),
    update: vi.fn(),
  } as never;
}

function actorWithSprings() {
  const { scene, humanoid, meta } = createAuthoringPoseVrm();
  const springBoneManager = new VRMSpringBoneManager();
  const add = (name: string, parent: "head" | "hips") => {
    const bone = new THREE.Bone(), tip = new THREE.Bone();
    bone.name = name;
    tip.position.set(0.04, -0.1, 0);
    bone.add(tip);
    humanoid.getRawBoneNode(parent)!.add(bone);
    const joint = new VRMSpringBoneJoint(bone, tip, { stiffness: 0.6, gravityPower: 0.4, dragForce: 0.4 });
    springBoneManager.addJoint(joint);
    return joint;
  };
  const hair = add("SB_Hair1_back_L2_02", "head"), skirt = add("Skirt", "hips"), pin = add("HairPin_01", "head");
  scene.updateMatrixWorld(true);
  springBoneManager.setInitState();
  const vrm = new VRM({ scene, humanoid, meta, springBoneManager });
  const poseHead = (angle: number) => {
    humanoid.getNormalizedBoneNode("head")!.rotation.z = angle;
    vrm.update(0);
    scene.updateMatrixWorld(true);
  };
  return { vrm, hair, skirt, pin, poseHead };
}

describe("Studio BG3D linked VRM proportion owner", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    runtimeMocks.activeAdapter = null;
    runtimeMocks.applyGeneration = 0;
    runtimeMocks.headReliable = true;
    runtimeMocks.order.length = 0;
    runtimeMocks.pose.mockReturnValue(true);
  });

  it("prepares proportions and rebuilt-rest fit before pose, fingers, and legacy bodyScale", () => {
    const source = sourceWithScene();
    const created = createStudioBg3dLinkedVrmRuntimeOwner(
      runtimeVrm(),
      source.modelRuntimeKey,
    );
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const result = created.owner.prepare(source, "appearance-a");

    expect(result.ok).toBe(true);
    expect(runtimeMocks.order).toEqual([
      "proportions",
      "normalized-rebuild",
      "constraint-init",
      "spring-init",
      "rest-metrics",
      "pose",
      "fingers",
      "legacy-body-scale",
    ]);
    if (result.ok) {
      expect(result.prepared.preparedIdentityKey).toContain("appearance-a");
      expect(result.prepared.rigRevision).toBe(1);
    }
  });

  it("포즈가 정해지면 머리카락은 작업실과 같은 각도로 정착하고 옷과 머리핀은 그대로 둔다", () => {
    const base = createStudioVrmSceneDocument(), forge = createAvatarForgeState();
    const motion = { motionStiffness: 0.5, motionGravity: 2, motionDrag: 0.25 };
    const avatarForge = serializeAvatarForgeState({ ...forge, hair: { ...forge.hair, ...motion } });
    const saved = serializeStudioVrmSceneDocument({
      ...base, appearance: { ...base.appearance, avatarForge },
      pose: { ...base.pose, bones: { head: { rotation: [0, 0, 0.8] } } },
    });
    const scene = saved && parseStudioVrmSceneDocument(saved);
    if (!scene) throw new Error("머리 배율을 저장한 컷을 읽지 못했습니다.");
    const source = sourceWithScene(scene);
    expect(source.compatibility.previewOmissions).toEqual([]);
    const actor = actorWithSprings(), editor = actorWithSprings();
    const advance = vi.spyOn(actor.hair, "update");
    const steps = () => advance.mock.calls.filter(([delta]) => delta > 0).length;
    const created = createStudioBg3dLinkedVrmRuntimeOwner(actor.vrm, source.modelRuntimeKey);
    if (!created.ok) throw new Error(created.detail);
    const prepare = (next: StudioShared3dCharacterSource) => {
      const result = created.owner.prepare(next, next.runtimeKey);
      if (!result.ok) throw new Error(result.detail);
      return result.prepared.settleHair;
    };
    const first = prepare(source);
    expect(steps()).toBe(0);
    actor.poseHead(0.8);
    editor.poseHead(0.8);
    applyVrmSpringBonePhysics(editor.vrm, scene.physics, motion);
    settleVrmPhysics(editor.vrm);
    expect(first?.()).toBe(true);
    expect(actor.hair.bone.quaternion.angleTo(editor.hair.bone.quaternion)).toBeLessThan(1e-6);
    expect(actor.hair.bone.quaternion.angleTo(new THREE.Quaternion())).toBeGreaterThan(0.01);
    expect(actor.skirt.bone.quaternion.toArray()).toEqual([0, 0, 0, 1]);
    expect(actor.pin.bone.quaternion.toArray()).toEqual([0, 0, 0, 1]);
    expect(actor.hair.settings).toMatchObject({ stiffness: 0.6, gravityPower: 0.4, dragForce: 0.4 });
    expect(first?.()).toBe(true);
    const reframed = sourceWithScene({ ...scene, camera: { ...scene.camera, fovDegrees: 45 } }, 1.2);
    expect(prepare(reframed)?.()).toBe(true);
    expect(steps()).toBe(PHYSICS_SETTLE_STEPS);
    const turned = sourceWithScene({ ...scene, pose: { ...scene.pose, bones: {} } });
    const next = prepare(turned);
    actor.poseHead(0);
    editor.poseHead(0);
    settleVrmPhysics(editor.vrm);
    expect(next?.()).toBe(true);
    expect(first?.()).toBe(false);
    expect(steps()).toBe(2 * PHYSICS_SETTLE_STEPS);
    expect(actor.hair.bone.quaternion.angleTo(editor.hair.bone.quaternion)).toBeLessThan(1e-6);
    expect(prepare(sourceWithScene(base))).toBeUndefined();
    expect(actor.hair.bone.quaternion.toArray()).toEqual([0, 0, 0, 1]);
    expect(prepare(source)?.()).toBe(true);
    const resized = sourceWithScene({ ...scene, appearance: { ...scene.appearance, avatarForge: {
      ...avatarForge, proportions: { ...avatarForge.proportions, legLength: 1.12 },
    } } });
    const afterRebuild = prepare(resized);
    expect(actor.hair.bone.quaternion.toArray()).toEqual([0, 0, 0, 1]);
    expect(afterRebuild?.()).toBe(true);
    expect(steps()).toBe(4 * PHYSICS_SETTLE_STEPS);
    created.owner.dispose();
    expect(afterRebuild?.()).toBe(false);
    expect(actor.hair.bone.quaternion.toArray()).toEqual([0, 0, 0, 1]);
    expect(serializeStudioVrmSceneDocument(source.scene)).toBe(saved);
  });

  it("머리 움직임을 100%로 되돌려도 고개를 기울인 컷은 원래 중력으로 한 번만 정착한다", () => {
    const base = createStudioVrmSceneDocument(), forge = createAvatarForgeState();
    const tilted = (motionGravity: number, replaceOriginal = false) => sourceWithScene({
      ...base, pose: { ...base.pose, bones: { head: { rotation: [0, 0, 0.8] } } },
      appearance: { ...base.appearance, avatarForge: serializeAvatarForgeState({
        ...forge, hair: { ...forge.hair, replaceOriginal, motionGravity },
      }) },
    });
    const standard = tilted(1), saved = serializeStudioVrmSceneDocument(standard.scene);
    const actor = actorWithSprings(), editor = actorWithSprings();
    const advance = vi.spyOn(actor.hair, "update");
    const created = createStudioBg3dLinkedVrmRuntimeOwner(actor.vrm, standard.modelRuntimeKey);
    if (!created.ok) throw new Error(created.detail);
    const prepare = (source: StudioShared3dCharacterSource) => {
      const result = created.owner.prepare(source, source.runtimeKey);
      if (!result.ok) throw new Error(result.detail);
      return result.prepared.settleHair;
    };
    expect(prepare(sourceWithScene({
      ...base, pose: { ...base.pose, bones: { head: { rotation: [1e-10, 0, 0] }, leftHand: { rotation: [0, 0, 0.5] } } },
    }))).toBeUndefined();
    const custom = prepare(tilted(0.5));
    actor.poseHead(0.8);
    expect(custom?.()).toBe(true);
    const settle = prepare(standard);
    expect(custom?.()).toBe(false);
    expect(actor.hair.bone.quaternion.toArray()).toEqual([0, 0, 0, 1]);
    actor.poseHead(0.8);
    editor.poseHead(0.8);
    settleVrmPhysics(editor.vrm);
    expect(settle?.()).toBe(true);
    expect(actor.hair.bone.quaternion.angleTo(editor.hair.bone.quaternion)).toBeLessThan(1e-6);
    expect(actor.hair.bone.quaternion.angleTo(new THREE.Quaternion())).toBeGreaterThan(0.01);
    expect(settle?.()).toBe(true);
    expect(prepare(sourceWithScene(standard.scene, 1.2))?.()).toBe(true);
    expect(advance.mock.calls.filter(([delta]) => delta > 0)).toHaveLength(2 * PHYSICS_SETTLE_STEPS);
    expect(actor.skirt.bone.quaternion.toArray()).toEqual([0, 0, 0, 1]);
    expect(actor.pin.bone.quaternion.toArray()).toEqual([0, 0, 0, 1]);
    expect(prepare(tilted(1, true))).toBeUndefined();
    expect(actor.hair.bone.quaternion.toArray()).toEqual([0, 0, 0, 1]);
    expect(serializeStudioVrmSceneDocument(standard.scene)).toBe(saved);
    created.owner.dispose();
  });

  it("원본을 감추면 정착을 생략하고 표시할 관절이 없는 배우는 명시한 배율이 있을 때만 준비를 거절한다", () => {
    const base = createStudioVrmSceneDocument(), forge = createAvatarForgeState();
    const source = (replaceOriginal: boolean) => sourceWithScene({
      ...base, appearance: { ...base.appearance, avatarForge: serializeAvatarForgeState({
        ...forge, hair: { ...forge.hair, replaceOriginal, motionGravity: 0 },
      }) },
    });
    const actor = createStudioBg3dLinkedVrmRuntimeOwner(runtimeVrm(), source(false).modelRuntimeKey);
    if (!actor.ok) throw new Error(actor.detail);
    const tilted = actor.owner.prepare(sourceWithScene({
      ...base, pose: { ...base.pose, bones: { neck: { rotation: [0.5, 0, 0] } } },
    }), "tilted");
    if (!tilted.ok) throw new Error(tilted.detail);
    expect(tilted.prepared.settleHair).toBeUndefined();
    const hidden = actor.owner.prepare(source(true), "hidden");
    const shown = actor.owner.prepare(source(false), "shown");
    if (!hidden.ok || !shown.ok) throw new Error("배우의 원본 머리를 준비하지 못했습니다.");
    expect(hidden.prepared.settleHair).toBeUndefined();
    expect(shown.prepared.settleHair?.()).toBe(false);
    actor.owner.dispose();
  });

  it("저장된 팔의 복합 회전으로 작업실과 같은 품을 계산하고 손·카메라만 바뀌면 재단을 재사용한다", () => {
    const base = createStudioVrmSceneDocument();
    const sweater = createWardrobeEquip("sweater");
    if (!sweater) throw new Error("스웨터가 없습니다.");
    const saved = serializeStudioVrmSceneDocument({
      ...base, appearance: { ...base.appearance, wardrobe: serializeWardrobe({ top: sweater }) },
    });
    const scene = saved && parseStudioVrmSceneDocument(saved);
    if (!scene) throw new Error("스웨터를 입힌 원고를 복원하지 못했습니다.");
    const rest = sourceWithScene(scene);
    const created = createStudioBg3dLinkedVrmRuntimeOwner(runtimeVrm(), rest.modelRuntimeKey);
    if (!created.ok) throw new Error(created.detail);
    const prepare = (source: StudioShared3dCharacterSource) => {
      const result = created.owner.prepare(source, source.runtimeKey);
      if (!result.ok) throw new Error(result.detail);
      return result.prepared.wardrobe;
    };

    const original = prepare(rest);
    const bones = { leftUpperArm: { rotation: [0.65, 0.85, 0.2] as const } };
    const raised = sourceWithScene({ ...scene, pose: { ...scene.pose, bones } });
    const changed = prepare(raised);
    const controls = runtimeMocks.pose.mock.calls.at(-1)?.[0];
    if (!controls) throw new Error("장면에서 팔 회전이 누락됐습니다.");
    const expected = inspectStudioVrmGarmentFit({ top: sweater }, FALLBACK_WARDROBE_METRICS, { bones: controls });
    const unconverted = inspectStudioVrmGarmentFit({ top: sweater }, FALLBACK_WARDROBE_METRICS, { bones });
    expect(changed.fit).toEqual(expected);
    expect(changed.fit?.poseSignature).not.toBe(unconverted.poseSignature);
    expect(changed.fit?.slots.top?.effectiveFit).toBeGreaterThan(sweater.fit);
    expect(changed.state.top).toEqual(sweater);

    const reframed = sourceWithScene({ ...raised.scene, camera: { ...raised.scene.camera, fovDegrees: 47 } });
    expect(reframed.runtimeKey).not.toBe(raised.runtimeKey);
    expect(prepare(reframed).fit).toBe(changed.fit);
    const hand = sourceWithScene({
      ...reframed.scene,
      pose: {
        ...reframed.scene.pose,
        bones: { ...bones, leftHand: { rotation: [0.3, -0.1, 0.5] } },
        fingerOverrides: { leftIndexProximal: [0, -0.2, -0.67] },
      },
    });
    expect(prepare(hand).fit).toBe(changed.fit);
    expect(runtimeMocks.pose.mock.calls.at(-1)?.[0].leftHand).toBeDefined();
    expect(runtimeMocks.fingers.mock.calls.at(-1)?.[1]).toEqual(hand.scene.pose.fingerOverrides);
    expect(prepare(rest)).toEqual(original);
    expect(original.fit?.slots.top?.effectiveFit).toBe(sweater.fit);
    expect(runtimeMocks.applyGeneration).toBe(1);
    created.owner.dispose();
  });

  it("자동 보정이 필요한 자세도 직접 맞춘 스웨터 품은 유지한다", () => {
    const base = createStudioVrmSceneDocument();
    const sweater = createWardrobeEquip("sweater");
    if (!sweater) throw new Error("스웨터가 없습니다.");
    const top = { ...sweater, fitMode: "manual", fit: 0.91 } as const;
    const saved = serializeStudioVrmSceneDocument({
      ...base, pose: { ...base.pose, bones: { rightUpperArm: { rotation: [0, 0, 1.5] } } },
      appearance: { ...base.appearance, wardrobe: serializeWardrobe({ top }) },
    });
    const scene = saved && parseStudioVrmSceneDocument(saved);
    if (!scene) throw new Error("직접 맞춘 스웨터를 복원하지 못했습니다.");
    const source = sourceWithScene(scene);
    const created = createStudioBg3dLinkedVrmRuntimeOwner(runtimeVrm(), source.modelRuntimeKey);
    if (!created.ok) throw new Error(created.detail);
    const result = created.owner.prepare(source, source.runtimeKey);
    if (!result.ok) throw new Error(result.detail);
    const { state, fit } = result.prepared.wardrobe;
    expect(fit?.slots.top?.suggestedFit).toBeGreaterThan(top.fit);
    expect(fit?.slots.top?.effectiveFit).toBe(top.fit);
    expect(state.top).toEqual(top);
    expect(serializeStudioVrmSceneDocument(source.scene)).toBe(saved);
    created.owner.dispose();
  });

  it("새 장면과 재개방한 장면에서 양팔·손목 복합 회전과 별도 저작한 손가락을 그대로 재생한다", () => {
    const scene = createStudioVrmSceneDocument();
    const bones = {
      leftUpperArm: { rotation: [0.4, 0.7, -0.3] }, rightUpperArm: { rotation: [-0.8, 0.35, 0.6] },
      leftLowerArm: { rotation: [-0.3, 0.5, -0.1] }, rightLowerArm: { rotation: [0.6, -0.4, 0.3] },
      leftHand: { rotation: [0.55, -0.21, 0.28] }, rightHand: { rotation: [-0.7, 0.4, -0.2] },
      head: { rotation: [0.18, 0.34, -0.12] },
    } as const;
    const fingerOverrides = {
      leftIndexProximal: [0, -0.19, -0.67], rightThumbMetacarpal: [0.41, 0.35, 0.29],
    } as const;
    const original = sourceWithScene({ ...scene, pose: { ...scene.pose, bones, fingerOverrides } });
    const created = createStudioBg3dLinkedVrmRuntimeOwner(runtimeVrm(), original.modelRuntimeKey);
    if (!created.ok) throw new Error("장면에 놓을 인물을 준비하지 못했습니다.");
    for (const source of [original, sourceWithScene(original.scene, 1.25)]) {
      expect(created.owner.prepare(source, source.placementHash).ok).toBe(true);
      const controls = runtimeMocks.pose.mock.calls.at(-1)?.[0];
      if (!controls) throw new Error("장면의 본 회전이 누락됐습니다.");
      expect(Object.keys(controls).sort()).toEqual(Object.keys(bones).sort());
      for (const name of ["leftUpperArm", "rightUpperArm", "leftLowerArm", "rightLowerArm", "leftHand", "rightHand", "head"] as const) {
        const rotation = controls[name]?.rotation;
        if (!rotation) throw new Error("관절의 회전이 누락됐습니다. " + name);
        const [x, y, z] = bones[name].rotation;
        const expected = new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z, "XYZ"));
        const actual = new THREE.Quaternion().setFromEuler(new THREE.Euler(...rotation, studioVrmPoseControlOrder(name)));
        expect(actual.angleTo(expected), name).toBeLessThan(1e-6);
      }
      expect(runtimeMocks.fingers.mock.calls.at(-1)?.[1]).toEqual(fingerOverrides);
      expect(source.scene.pose.bones).toEqual(bones);
    }
    created.owner.dispose();
  });

  it("원고의 머리·몸 장식은 손가락을 건드리지 않고, 한 손에 든 컵만 자동 파지를 계산한다", () => {
    const scene = createStudioVrmSceneDocument();
    const worn = [createPropInstance("glasses", "eyes")!, createPropInstance("backpack", "bag")!];
    const cup = createPropInstance("mug", "cup")!;
    const pose = { ...scene.pose, fingerOverrides: { leftIndexProximal: [0.2, 0, 0] as const } };
    const prepareSource = (withCup: boolean) => sourceWithScene({
      ...scene, pose,
      props: serializeVrmProps(withCup ? [...worn, cup] : worn) as unknown as StudioVrmCanonicalData,
    });
    const source = prepareSource(false);
    const created = createStudioBg3dLinkedVrmRuntimeOwner(runtimeVrm(), source.modelRuntimeKey);
    if (!created.ok) throw new Error("원고 모델을 준비하지 못했어요.");
    expect(created.owner.prepare(source, "only-worn").ok).toBe(true);
    expect(runtimeMocks.grip).not.toHaveBeenCalled();
    expect(runtimeMocks.inspectGrip).not.toHaveBeenCalled();
    expect(runtimeMocks.fingers.mock.calls.at(-1)?.[1]).toEqual(pose.fingerOverrides);

    const hand = Object.fromEntries(STUDIO_VRM_FINGER_BONES.filter(key => key.startsWith("right"))
      .map(key => [key, [0.35, 0, 0]]));
    runtimeMocks.grip.mockReturnValueOnce(hand);
    expect(created.owner.prepare(prepareSource(true), "with-cup").ok).toBe(true);
    expect(runtimeMocks.inspectGrip).toHaveBeenCalledExactlyOnceWith(cup, [cup], expect.any(Function), expect.any(Object));
    expect(runtimeMocks.grip).toHaveBeenCalledExactlyOnceWith([cup], expect.any(Function), expect.any(Object));
    expect(runtimeMocks.fingers.mock.calls.at(-1)?.[1]).toEqual({ ...pose.fingerOverrides, ...hand });
    expect(runtimeMocks.pose).toHaveBeenCalledTimes(2);
    created.owner.dispose();
  });

  it("체형을 적용한 후 손가락을 맞추고 같은 배경에서 이동할 때만 이전 접촉 계산을 재사용한다", () => {
    const phone = createPropInstance("smartphone", "phone");
    if (!phone) throw new Error("휴대폰을 장착하지 못했습니다.");
    const base = createStudioVrmSceneDocument();
    const scene = normalizeStudioVrmSceneDocument({ ...base, props: serializeVrmProps([phone]) });
    const created = createStudioBg3dLinkedVrmRuntimeOwner(createAuthoringPoseVrm(), sourceWithScene(scene).modelRuntimeKey);
    if (!created.ok) throw new Error(created.detail);
    const { owner } = created;
    const hand = Object.fromEntries(STUDIO_VRM_FINGER_BONES.filter(name => name.startsWith("right"))
      .map(name => [name, [0, 0, 0.4]]));
    function place(cut: typeof scene, x = 0) {
      const source = sourceWithScene(cut, x);
      if (cut.props) runtimeMocks.grip.mockReturnValueOnce(hand);
      expect(owner.prepare(source, source.placementHash).ok).toBe(true);
    }
    place(scene);
    expect(runtimeMocks.bodyScale).toHaveBeenCalledBefore(runtimeMocks.runContact);
    expect(runtimeMocks.contactPasses).toHaveBeenCalledWith(owner.vrm, [phone], expect.any(Object), [], hand);
    place(scene, 1.2);
    expect(runtimeMocks.contactPasses).toHaveBeenCalledTimes(1);
    expect(runtimeMocks.runContact).toHaveBeenCalledTimes(2);
    const scaled = { ...scene, appearance: { ...scene.appearance, bodyScale: { height: 1.12, width: 1 } } };
    place(scaled);
    expect(runtimeMocks.contactPasses).toHaveBeenCalledTimes(2);
    const forge = createAvatarForgeState();
    const changed = { ...scaled, appearance: { ...scaled.appearance, avatarForge: serializeAvatarForgeState({
      ...forge, proportions: { ...forge.proportions, legLength: 1.08 },
    }) } };
    place(changed);
    expect(runtimeMocks.contactPasses).toHaveBeenCalledTimes(3);
    place({ ...changed, props: null });
    expect(runtimeMocks.runContact).toHaveBeenCalledTimes(4);
    place(changed);
    expect(runtimeMocks.contactPasses).toHaveBeenCalledTimes(4);
    expect(runtimeMocks.grip).toHaveBeenCalledTimes(5);
    owner.dispose();
  });

  it("reuses one committed rest cache for a placement-only identity and keeps rigRevision stable", () => {
    const first = sourceWithScene();
    const second = sourceWithScene(first.scene, 1.25);
    const created = createStudioBg3dLinkedVrmRuntimeOwner(
      runtimeVrm(),
      first.modelRuntimeKey,
    );
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const { vrm } = created.owner;
    vrm.scene.name = "Root";
    const firstResult = created.owner.prepare(first, "appearance-a");
    expect(firstResult.ok).toBe(true);
    runtimeMocks.order.length = 0;

    const secondResult = created.owner.prepare(second, "appearance-b");

    expect(secondResult.ok).toBe(true);
    expect(vrm.scene.name).toBe("Root");
    expect(vrm.scene.userData.studioShared3dCharacterElementId).toBe(second.elementId);
    expect(runtimeMocks.order).toEqual(["pose", "fingers", "legacy-body-scale"]);
    if (firstResult.ok && secondResult.ok) {
      expect(secondResult.prepared.rigRevision).toBe(firstResult.prepared.rigRevision);
      expect(secondResult.prepared.preparedIdentityKey)
        .not.toBe(firstResult.prepared.preparedIdentityKey);
    }
  });

  it("rebuilds the normalized rig and republishes fit metrics for a changed proportion authority", () => {
    const neutral = createAvatarForgeState();
    const baseScene = createStudioVrmSceneDocument();
    const first = sourceWithScene({
      ...baseScene,
      appearance: { ...baseScene.appearance, avatarForge: neutral },
    });
    const second = sourceWithScene({
      ...baseScene,
      appearance: {
        ...baseScene.appearance,
        avatarForge: {
          ...neutral,
          proportions: { ...neutral.proportions, legLength: 1.12 },
        },
      },
    });
    const created = createStudioBg3dLinkedVrmRuntimeOwner(
      runtimeVrm(),
      first.modelRuntimeKey,
    );
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const firstResult = created.owner.prepare(first, "appearance-a");
    expect(firstResult.ok).toBe(true);
    runtimeMocks.order.length = 0;

    const secondResult = created.owner.prepare(second, "appearance-b");

    expect(secondResult.ok).toBe(true);
    expect(runtimeMocks.order).toEqual([
      "proportions",
      "normalized-rebuild",
      "constraint-init",
      "spring-init",
      "rest-metrics",
      "pose",
      "fingers",
      "legacy-body-scale",
    ]);
    if (firstResult.ok && secondResult.ok) {
      expect(secondResult.prepared.rigRevision).toBeGreaterThan(
        firstResult.prepared.rigRevision,
      );
    }
  });

  it("preserves a model-specific preset with the same explicit estimated-head provenance", () => {
    runtimeMocks.headReliable = false;
    const neutral = createAvatarForgeState();
    const scene = createStudioVrmSceneDocument();
    const source = sourceWithScene({
      ...scene,
      appearance: {
        ...scene.appearance,
        avatarForge: {
          ...neutral,
          proportions: {
            ...neutral.proportions,
            presetId: "webtoon-7",
            headBodyRatio: 1.166667,
          },
        },
      },
    });
    const created = createStudioBg3dLinkedVrmRuntimeOwner(
      runtimeVrm(),
      source.modelRuntimeKey,
    );
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const result = created.owner.prepare(source, "estimated-preset");
    expect(result).toMatchObject({
      ok: true,
      prepared: {
        receipt: {
          headMeasurement: {
            source: "mesh-bounds-estimate",
            reliable: false,
          },
        },
      },
    });
    expect(runtimeMocks.order).toEqual([
      "proportions",
      "normalized-rebuild",
      "constraint-init",
      "spring-init",
      "rest-metrics",
      "pose",
      "fingers",
      "legacy-body-scale",
    ]);
  });

  it("disposes while its generation is current, then invalidates stale callbacks", () => {
    const source = sourceWithScene();
    const created = createStudioBg3dLinkedVrmRuntimeOwner(
      runtimeVrm(),
      source.modelRuntimeKey,
    );
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const generation = created.owner.modelGeneration;

    expect(created.owner.dispose().ok).toBe(true);
    expect(runtimeMocks.dispose).toHaveBeenCalledWith(generation);
    expect(runtimeMocks.activeAdapter?.getModelGeneration()).toBe(`${generation}:disposed`);
    expect(created.owner.prepare(source, "late-source")).toMatchObject({
      ok: false,
      code: "disposed",
    });
  });
});
