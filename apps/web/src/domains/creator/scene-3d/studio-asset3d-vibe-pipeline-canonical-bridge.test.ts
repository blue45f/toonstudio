import { describe, expect, it } from "vitest";

import { STUDIO_ASSET3D_CHARACTER_LAB_MODULAR_ITEMS } from "./studio-asset3d-character-lab-diorama-catalog";
import {
  STUDIO_ASSET3D_12VIEW_CAMERA_RING,
  STUDIO_ASSET3D_ANIMATION_LIBRARY_SUMMARY,
  STUDIO_ASSET3D_POINT_POLICIES,
  STUDIO_ASSET3D_PREPARATION_PLANS,
  planAsset3dPartBinding,
  evaluateAsset3dPointPolicyReservation,
  planAsset3dTextureView,
} from "./studio-asset3d-vibe-pipeline-canonical-bridge";

describe("studio-asset3d-vibe-pipeline-canonical-bridge", () => {
  it("모든 부품의 고정 위치를 계획하되 모델 파일·검수·권리를 합성하지 않는다", () => {
    for (const item of STUDIO_ASSET3D_CHARACTER_LAB_MODULAR_ITEMS) {
      const plan = planAsset3dPartBinding(item);
      expect(plan).toMatchObject({ id: item.id, availability: "plan-only", rightsStatus: "unverified" });
      for (const field of ["source", "thumbnail", "quality", "provenance", "lods"]) {
        expect(plan).not.toHaveProperty(field);
      }
      expect(JSON.stringify(plan)).not.toMatch(/sha256|\.glb|https?:|\/api\/objects|CC-BY|commercialUse|redistribution/iu);
    }
    const wigItem = STUDIO_ASSET3D_CHARACTER_LAB_MODULAR_ITEMS.find(
      (item) => item.id === "charlab_wig_rofan_hime_wave",
    )!;
    const swordItem = STUDIO_ASSET3D_CHARACTER_LAB_MODULAR_ITEMS.find(
      (item) => item.id === "charlab_weapon_paladin_greatsword",
    )!;
    const wingsItem = STUDIO_ASSET3D_CHARACTER_LAB_MODULAR_ITEMS.find(
      (item) => item.id === "charlab_wings_archangel_six",
    )!;

    const wigDesc = planAsset3dPartBinding(wigItem);
    expect(wigDesc.slot).toBe("hair");
    expect(wigDesc.binding.kind).toBe("skinned-transplant");
    expect(wigDesc.binding.targetBone).toBe("head");
    expect(wigDesc.fitting.hideTargetPart).toBe(true);
    expect(wigDesc.semanticLayers).toEqual(["hair-front", "hair-back"]);
    expect(wigDesc.fitting.drivers[0]?.measurement).toBe("headWidth");

    const swordDesc = planAsset3dPartBinding(swordItem);
    expect(swordDesc.slot).toBe("accessory");
    expect(swordDesc.binding.kind).toBe("socket");
    expect(swordDesc.binding.targetSocket).toBe("rightHandGrip");
    expect(swordDesc.fitting.hideTargetPart).toBe(false);

    const wingsDesc = planAsset3dPartBinding(wingsItem);
    expect(wingsDesc.binding.kind).toBe("rigid-follow");
    expect(wingsDesc.binding.targetBone).toBe("upperChest");
  });

  it("12방향과 재질별 준비 계획에 외부 결과 URL이나 작업 완료·가격 표기가 없다", () => {
    expect(STUDIO_ASSET3D_12VIEW_CAMERA_RING).toHaveLength(12);
    expect(STUDIO_ASSET3D_PREPARATION_PLANS).toHaveLength(11);
    expect(new Set(STUDIO_ASSET3D_PREPARATION_PLANS.map((plan) => plan.id)).size).toBe(11);
    expect(JSON.stringify(STUDIO_ASSET3D_PREPARATION_PLANS)).not.toMatch(/taskId|무료|완료|\d+pt|\bhttps?:/iu);
    for (const angle of STUDIO_ASSET3D_12VIEW_CAMERA_RING) {
      for (const mapFamily of ["mvImages", "mvAlbedo", "mvOrm"] as const) {
        const view = planAsset3dTextureView({ angle, mapFamily });
        expect(view).toMatchObject({ angle, mapFamily, isSecondaryElevationRing: angle.endsWith("2") });
        expect(view).not.toHaveProperty("objectUrl");
        expect(STUDIO_ASSET3D_12VIEW_CAMERA_RING[view.ringIndex]).toBe(angle);
      }
    }
    const albedoFront = planAsset3dTextureView({
      angle: "front",
      mapFamily: "mvAlbedo",
    });
    expect(albedoFront.ringIndex).toBe(0);
    expect(albedoFront.isSecondaryElevationRing).toBe(false);
    expect(albedoFront.pipelineStageKey).toBe("pipeline:diffuse-to-albedo");

    const ormBack2 = planAsset3dTextureView({
      angle: "back2",
      mapFamily: "mvOrm",
    });
    expect(ormBack2.ringIndex).toBe(8);
    expect(ormBack2.isSecondaryElevationRing).toBe(true);
    expect(ormBack2.pipelineStageKey).toBe("pipeline:orm-multiview-generator");
  });

  it("단가와 병렬 수를 직접 입력하는 계산에서 외부 계정의 요금을 추정하지 않는다", () => {
    expect(STUDIO_ASSET3D_POINT_POLICIES).toHaveLength(33);
    for (const policy of STUDIO_ASSET3D_POINT_POLICIES) {
      expect(policy).not.toHaveProperty("pointCost");
      expect(policy.labelKo).not.toMatch(/무료|무제한|\d+pt/iu);
    }

    const zeroPointRig = evaluateAsset3dPointPolicyReservation({
      targetKey: "task:AI_RIG",
      unitPoints: 0,
      quantity: 54,
      remainingPoints: 0,
      runningStudioTaskCount: 6,
    });
    expect(zeroPointRig.totalPointCost).toBe(0);
    expect(zeroPointRig.hasSufficientPoints).toBe(true);
    expect(zeroPointRig.errorCode).toBe("OK");
    expect(zeroPointRig.availableParallelSlots).toBe(24);
    expect(zeroPointRig.immediateBatchSize).toBe(24);

    const queueSaturated = evaluateAsset3dPointPolicyReservation({
      targetKey: "task:ANIMATE",
      unitPoints: 0,
      quantity: 5,
      remainingPoints: 0,
      runningStudioTaskCount: 30,
    });
    expect(queueSaturated.errorCode).toBe("QUEUE_CAPACITY_EXCEEDED");
    expect(queueSaturated.immediateBatchSize).toBe(0);

    const insufficientMesh = evaluateAsset3dPointPolicyReservation({
      targetKey: "task:GENERATE_TEXTURED_MESH",
      unitPoints: 450,
      quantity: 1,
      remainingPoints: 0,
      runningStudioTaskCount: 0,
    });
    expect(insufficientMesh.errorCode).toBe("INSUFFICIENT_POINT");
    expect(insufficientMesh.totalPointCost).toBe(450);
    for (const unitPoints of [Number.NaN, -1, Number.POSITIVE_INFINITY]) {
      expect(() => evaluateAsset3dPointPolicyReservation({
        targetKey: "task:AI_RIG", unitPoints, quantity: 1, remainingPoints: 0, runningStudioTaskCount: 0,
      })).toThrow(RangeError);
    }

    const vibeWorldUnconstrained = evaluateAsset3dPointPolicyReservation({
      targetKey: "instant:VIBE_WORLD_COARSE_MESH",
      unitPoints: 20,
      quantity: 40,
      remainingPoints: 1000,
      runningStudioTaskCount: 30,
    });
    expect(vibeWorldUnconstrained.errorCode).toBe("OK");
    expect(vibeWorldUnconstrained.immediateBatchSize).toBe(40);
  });

  it("분류표의 참고 수치는 598종으로 유지하고 현재 사용 가능한 파일로 보지 않는다", () => {
    const categorySum = Object.values(STUDIO_ASSET3D_ANIMATION_LIBRARY_SUMMARY.categoryCounts).reduce(
      (sum, count) => sum + count,
      0,
    );
    expect(categorySum).toBe(598);
    expect(
      STUDIO_ASSET3D_ANIMATION_LIBRARY_SUMMARY.plusClips +
        STUDIO_ASSET3D_ANIMATION_LIBRARY_SUMMARY.freeClips,
    ).toBe(598);

    expect(STUDIO_ASSET3D_ANIMATION_LIBRARY_SUMMARY).not.toHaveProperty("sourceTaskId");
  });
});
