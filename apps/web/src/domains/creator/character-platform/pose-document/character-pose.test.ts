import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
  loadScene3dWasmKernelFromBytes,
  resetScene3dWasmKernelCache,
  SCENE3D_WASM64_URL,
  type Scene3dWasmKernel,
} from "../../wasm64/scene3d-accelerator/scene3d-wasm64-loader";
import { migrateCharacterPoseV2ToV3 } from "./character-pose-migrate";
import { solveCharacterGroundBalance } from "./character-ground-balance-solver";
import { limitCharacterSwingTwist } from "./character-swing-twist";
import { solveCharacterTwoBoneIk } from "./character-two-bone-ik";
import {
  buildCharacterSupportPolygon,
  characterCenterOfMass,
  characterSupportMargin,
} from "./character-support-polygon";
import {
  computeSkinWeightHeatmapColor,
  computeGroundedBodyHeightCm,
  computeMultiBoneSelectionPivot,
  computeBodyGarmentMorphAttenuation,
  cyclePosePoleRollMode,
  evaluatePoseKeypointConfidenceGate,
  mirrorPoseEffectorOffset,
  POSE_ESTIMATION_24_KEYPOINTS,
  solveBatchRigTwoBoneIk,
  solveBatchWeightedTwistSlerp,
  solveHalfAngleTwistSlerp,
} from "./character-pose-rig-kinematics";

import type { CharacterPoseCandidateV2 } from "../pose/character-pose";
import { validateCharacterPoseDocumentV3 } from "../../contracts/character-document/character-pose";

const candidate: CharacterPoseCandidateV2 = {
  candidateId: "pose:photo-1",
  generationId: 1,
  source: "photo",
  root: { position: [0, 1, 0], rotation: [0, 0, 0, 1] },
  bones: { leftUpperArm: [0, 0, 0, 1] },
  confidence: { overall: 0.9, regions: {}, joints: { leftUpperArm: 0.9 } },
  contacts: [{
    id: "left-foot-ground",
    kind: "ground",
    bone: "leftFoot",
    target: [0, 0, 0],
    weight: 1,
    tolerance: 0.003,
  }],
  warnings: [],
};

describe("character pose v3 foundation", () => {
  it("migrates V2 without losing the original candidate or contacts", () => {
    const migrated = migrateCharacterPoseV2ToV3(candidate);
    expect(migrated.schemaVersion).toBe(3);
    expect(migrated.legacySource).toEqual(candidate);
    expect(migrated.legacySource).not.toBe(candidate);
    expect(migrated.contacts[0]).toMatchObject({ mode: "support", bone: "leftFoot" });
  });

  it("deep-clones and freezes nested tuples and legacySource against caller mutation", () => {
    const rootPosition: [number, number, number] = [0, 1, 0];
    const rootRotation: [number, number, number, number] = [0, 0, 0, 1];
    const boneQuat: [number, number, number, number] = [0, 0.5, 0, Math.sqrt(0.75)];
    const effectorTarget: [number, number, number] = [0.4, 1.1, 0.2];
    const effectorRotation: [number, number, number, number] = [0, 0, 0, 1];
    const effectorPole: [number, number, number] = [0, 1, -0.5];
    const contactTarget: [number, number, number] = [0.1, 0, 0];
    const contactNormal: [number, number, number] = [0, 1, 0];
    const legacyPosition: [number, number, number] = [0, 0.9, 0];
    const legacyRotation: [number, number, number, number] = [0, 0, 0, 1];
    const legacyBone: [number, number, number, number] = [0, 0, 0, 1];
    const legacyContactTarget: [number, number, number] = [0.2, 0, 0];
    const legacyWarnings = ["initial-warning"];

    const validated = validateCharacterPoseDocumentV3({
      schemaVersion: 3,
      poseId: "pose:freeze-check",
      generationId: 2,
      source: "manual",
      root: { position: rootPosition, rotation: rootRotation },
      bones: { leftUpperArm: boneQuat },
      confidence: { overall: 1, regions: {}, joints: {} },
      effectors: [{
        id: "eff-hand",
        bone: "leftHand",
        target: effectorTarget,
        rotation: effectorRotation,
        poleTarget: effectorPole,
        weight: 1,
        pinned: true,
      }],
      contacts: [{
        id: "c-foot",
        kind: "ground",
        bone: "leftFoot",
        target: contactTarget,
        normal: contactNormal,
        weight: 1,
        tolerance: 0.01,
        mode: "support",
      }],
      fixedControllers: [],
      regionWeights: {},
      stylization: {
        exaggeration: 0,
        silhouetteWeight: 0,
        preserveFootPlant: true,
        dramaticImbalance: false,
      },
      sourceWarnings: [],
      solveReceipt: null,
      legacySource: {
        candidateId: "pose:legacy",
        generationId: 1,
        source: "manual",
        root: { position: legacyPosition, rotation: legacyRotation },
        bones: { spine: legacyBone },
        confidence: { overall: 1, regions: {}, joints: {} },
        contacts: [{
          id: "lc",
          kind: "ground",
          bone: "leftFoot",
          target: legacyContactTarget,
          weight: 1,
          tolerance: 0.01,
        }],
        warnings: legacyWarnings,
      },
    });

    rootPosition[0] = 99;
    rootRotation[3] = -1;
    boneQuat[0] = 1;
    effectorTarget[1] = 88;
    effectorRotation[2] = 0.5;
    effectorPole[2] = 55;
    contactTarget[0] = 77;
    contactNormal[1] = -1;
    legacyPosition[1] = 66;
    legacyRotation[0] = 1;
    legacyBone[1] = 1;
    legacyContactTarget[0] = 55;
    legacyWarnings.push("mutated-warning");

    expect(validated.root.position).toEqual([0, 1, 0]);
    expect(validated.root.rotation).toEqual([0, 0, 0, 1]);
    expect(validated.bones.leftUpperArm).toEqual([0, 0.5, 0, Math.sqrt(0.75)]);
    expect(validated.effectors[0]!.target).toEqual([0.4, 1.1, 0.2]);
    expect(validated.effectors[0]!.rotation).toEqual([0, 0, 0, 1]);
    expect(validated.effectors[0]!.poleTarget).toEqual([0, 1, -0.5]);
    expect(validated.contacts[0]!.target).toEqual([0.1, 0, 0]);
    expect(validated.contacts[0]!.normal).toEqual([0, 1, 0]);
    expect(validated.legacySource!.root.position).toEqual([0, 0.9, 0]);
    expect(validated.legacySource!.root.rotation).toEqual([0, 0, 0, 1]);
    expect(validated.legacySource!.bones.spine).toEqual([0, 0, 0, 1]);
    expect(validated.legacySource!.contacts[0]!.target).toEqual([0.2, 0, 0]);
    expect(validated.legacySource!.warnings).toEqual(["initial-warning"]);

    expect(Object.isFrozen(validated.root.position)).toBe(true);
    expect(Object.isFrozen(validated.root.rotation)).toBe(true);
    expect(Object.isFrozen(validated.bones.leftUpperArm)).toBe(true);
    expect(Object.isFrozen(validated.effectors[0]!.target)).toBe(true);
    expect(Object.isFrozen(validated.effectors[0]!.rotation)).toBe(true);
    expect(Object.isFrozen(validated.effectors[0]!.poleTarget)).toBe(true);
    expect(Object.isFrozen(validated.contacts[0]!.target)).toBe(true);
    expect(Object.isFrozen(validated.contacts[0]!.normal)).toBe(true);
    expect(Object.isFrozen(validated.legacySource)).toBe(true);
    expect(Object.isFrozen(validated.legacySource!.root.position)).toBe(true);
    expect(Object.isFrozen(validated.legacySource!.root.rotation)).toBe(true);
    expect(Object.isFrozen(validated.legacySource!.bones.spine)).toBe(true);
    expect(Object.isFrozen(validated.legacySource!.contacts[0]!.target)).toBe(true);
    expect(Object.isFrozen(validated.legacySource!.warnings)).toBe(true);
  });

  it("clamps twist and elliptical swing independently", () => {
    const result = limitCharacterSwingTwist(
      [0.6, 0.6, 0.6, 0.2],
      {
        twistAxis: [0, 1, 0],
        maximumPrimarySwingRadians: 0.4,
        maximumSecondarySwingRadians: 0.2,
        minimumTwistRadians: -0.25,
        maximumTwistRadians: 0.25,
      },
    );
    expect(result.twistRadians).toBeLessThanOrEqual(0.25);
    expect(Math.hypot(result.primarySwingRadians / 0.4, result.secondarySwingRadians / 0.2)).toBeLessThanOrEqual(1.000001);
    expect(result.swingClamped || result.twistClamped).toBe(true);
  });

  it("solves a two-bone limb toward a reachable target while preserving lengths", () => {
    const result = solveCharacterTwoBoneIk({
      start: [0, 0, 0],
      joint: [1, 0, 0],
      end: [2, 0, 0],
      target: [1.2, 1.2, 0],
      pole: [0, 0, 1],
      stretch: 1,
    });
    expect(result.reachable).toBe(true);
    expect(result.error).toBeLessThan(1e-5);
    expect(Math.hypot(...result.joint)).toBeCloseTo(1, 5);
    expect(Math.hypot(
      result.end[0] - result.joint[0],
      result.end[1] - result.joint[1],
      result.end[2] - result.joint[2],
    )).toBeCloseTo(1, 5);
  });

  it("clamps degenerate two-bone limbs to reachLimit along target direction with consistent stretch lengths", () => {
    const unstretched = solveCharacterTwoBoneIk({
      start: [0, 0, 0],
      joint: [1, 0, 0],
      end: [1, 0, 0],
      target: [5, 0, 0],
      pole: [0, 0, 1],
      stretch: 1,
    });
    expect(unstretched.degenerate).toBe(true);
    expect(unstretched.reachable).toBe(false);
    expect(unstretched.clamped).toBe(true);
    expect(unstretched.stretchScale).toBe(1);
    expect(unstretched.effectiveUpperLength).toBeCloseTo(1, 6);
    expect(unstretched.effectiveLowerLength).toBe(0);
    expect(unstretched.solvedDistance).toBeCloseTo(1, 6);
    expect(unstretched.end).toEqual([1, 0, 0]);
    expect(unstretched.error).toBeCloseTo(4, 6);

    const stretched = solveCharacterTwoBoneIk({
      start: [0, 0, 0],
      joint: [0, 0, 0],
      end: [0, 2, 0],
      target: [0, 10, 0],
      pole: [0, 0, 1],
      stretch: 1.5,
    });
    expect(stretched.degenerate).toBe(true);
    expect(stretched.stretchScale).toBeCloseTo(1.5, 6);
    expect(stretched.effectiveUpperLength).toBe(0);
    expect(stretched.effectiveLowerLength).toBeCloseTo(3, 6);
    expect(stretched.solvedDistance).toBeCloseTo(3, 6);
    expect(stretched.end[1]).toBeCloseTo(3, 6);
    expect(stretched.error).toBeCloseTo(7, 6);

    const zeroLimb = solveCharacterTwoBoneIk({
      start: [1, 2, 3],
      joint: [1, 2, 3],
      end: [1, 2, 3],
      target: [4, 6, 3],
      pole: [0, 0, 1],
      stretch: 2,
    });
    expect(zeroLimb.degenerate).toBe(true);
    expect(zeroLimb.stretchScale).toBe(1);
    expect(zeroLimb.effectiveUpperLength).toBe(0);
    expect(zeroLimb.effectiveLowerLength).toBe(0);
    expect(zeroLimb.end).toEqual([1, 2, 3]);
    expect(zeroLimb.solvedDistance).toBe(0);
    expect(zeroLimb.error).toBeCloseTo(5, 6);
  });

  it("computes support margin and applies bounded ground/balance correction", () => {
    const polygon = buildCharacterSupportPolygon([[-0.2, -0.1], [0.2, -0.1], [0.2, 0.1], [-0.2, 0.1]]);
    expect(characterSupportMargin([0, 0], polygon)).toBeGreaterThan(0);
    expect(characterCenterOfMass([
      { id: "torso", position: [0.5, 1, 0], mass: 2 },
      { id: "legs", position: [0, 0.5, 0], mass: 2 },
    ])).toEqual([0.25, 0.75, 0]);

    const solved = solveCharacterGroundBalance({
      rootPosition: [0, 0.1, 0],
      groundY: 0,
      contacts: [{ id: "heel", position: [0, 0.02, 0], weight: 1 }],
      supportPoints: polygon,
      massSegments: [{ id: "body", position: [0.5, 1, 0], mass: 1 }],
      dramaticImbalance: false,
      targetMargin: 0.02,
      maximumHorizontalCorrection: 0.4,
    });
    expect(solved.verticalCorrection).toBeCloseTo(-0.02);
    expect(solved.horizontalCorrection[0]).toBeLessThan(0);
    expect(solved.marginAfter).toBeGreaterThan(solved.marginBefore);
  });

  it("evaluates BoneAIManager 24-bone uncertainty < 0.03 confidence gate, cycles FixVector (0->1->2->0), and solves 50% Slerp orientation constraint", () => {
    const uncertainties: Record<string, number> = {};
    for (let i = 0; i < POSE_ESTIMATION_24_KEYPOINTS.length; i += 1) {
      const joint = POSE_ESTIMATION_24_KEYPOINTS[i]!;
      uncertainties[joint] = i < 18 ? 0.015 : 0.05;
    }
    const gatePass = evaluatePoseKeypointConfidenceGate(uncertainties);
    expect(gatePass.accepted).toBe(true);
    expect(gatePass.validJointCount).toBe(18);
    expect(gatePass.rejectedJoints).toHaveLength(6);

    const step1 = cyclePosePoleRollMode(0);
    const step2 = cyclePosePoleRollMode(step1.nextMode);
    const step3 = cyclePosePoleRollMode(step2.nextMode);
    expect(step1).toEqual({ nextMode: 1, rollOffsetDeg: 90, label: "+90° 롤 보정 축 (Mode 1)" });
    expect(step2.rollOffsetDeg).toBe(180);
    expect(step3.nextMode).toBe(0);

    // 90 deg rotation around Z: [0, 0, sin(45°), cos(45°)] => half slerp is 45 deg: [0, 0, sin(22.5°), cos(22.5°)]
    const half = solveHalfAngleTwistSlerp([0, 0, Math.SQRT1_2, Math.SQRT1_2]);
    expect(half[2]).toBeCloseTo(Math.sin(Math.PI / 8), 5);
    expect(half[3]).toBeCloseTo(Math.cos(Math.PI / 8), 5);
  });

  it("computes SHAPER grounded body height in cm, 100/90 blendshape attenuation, Alt-click effector mirroring, multi-bone pivot, and 4*w1^2 heatmap", () => {
    const height = computeGroundedBodyHeightCm({
      headTopY: 1.75,
      leftAnkleY: 0.03,
      rightAnkleY: -0.02,
      soleOffsetMeters: 0.03,
    });
    expect(height.minAnkleY).toBe(-0.02);
    expect(height.groundingOffsetY).toBe(0.05);
    expect(height.heightCm).toBe(180);
    expect(height.formattedBadge).toBe("신장 : 180 cm");

    const att = computeBodyGarmentMorphAttenuation(0.8, 0.5);
    expect(att).toEqual({
      bodyMuscleWeight: 80,
      bodyFatWeight: 50,
      costumeMuscleWeight: 72,
      costumeFatWeight: 45,
      shoeMuscleWeight: 0,
      shoeFatWeight: 0,
    });

    const mirrored = mirrorPoseEffectorOffset("leftHand", [0.15, 0.05, -0.1], {
      leftHand: "rightHand",
      rightHand: "leftHand",
    });
    expect(mirrored).toEqual({
      mirroredBone: "rightHand",
      mirroredOffset: [-0.15, 0.05, -0.1],
      ikYawOffsetDeg: 180,
    });

    const ikPivot = computeMultiBoneSelectionPivot([
      { boneId: "leftHand", position: [-0.4, 1.0, 0], parentDepth: 4 },
      { boneId: "rightHand", position: [0.4, 1.2, 0.2], parentDepth: 4 },
    ], "ik");
    expect(ikPivot.pivotPosition).toEqual([0, 1.1, 0.1]);
    expect(ikPivot.activeGizmos).toEqual(["move", "rotate"]);

    const fkPivot = computeMultiBoneSelectionPivot([
      { boneId: "leftLowerArm", position: [-0.3, 1.1, 0], parentDepth: 3 },
      { boneId: "leftUpperArm", position: [-0.2, 1.4, 0], parentDepth: 2 },
    ], "fk");
    expect(fkPivot.anchorBoneId).toBe("leftUpperArm");
    expect(fkPivot.activeGizmos).toEqual(["rotate"]);

    const heatmap = computeSkinWeightHeatmapColor({
      slot: 1,
      secondaryWeight1: 0.35,
      state: "selected",
    });
    expect(heatmap.amplifiedWeight).toBeCloseTo(0.49, 5);
    expect(heatmap.rgb).toEqual([1, 0.51, 0.51]);
  });
});

describe("character-pose-rig-kinematics WASM64 배치 IK · 트위스트 패리티 검증", () => {
  let kernel64: Scene3dWasmKernel | null = null;

  beforeAll(async () => {
    const wasmPath = path.join(
      path.resolve(process.cwd()),
      "apps/web/public/wasm/studio-wasm64-scene3d-kernels-memory64.wasm",
    );
    expect(existsSync(wasmPath)).toBe(true);
    const raw = readFileSync(wasmPath);
    const bytes = new Uint8Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
    kernel64 = await loadScene3dWasmKernelFromBytes(bytes, {
      expectMemory64: true,
      resolvedUrl: SCENE3D_WASM64_URL,
      registerReady: false,
    });
  });

  afterAll(() => {
    resetScene3dWasmKernelCache(null);
    kernel64?.dispose();
    kernel64 = null;
  });

  it("반각 및 가중 Slerp 트위스트 분배가 WASM64와 TS 폴백 사이 1e-4 이하 패리티를 만족한다", () => {
    const items = [
      { quat: [0, 0, Math.SQRT1_2, Math.SQRT1_2] as const, weight: 0.5 },
      { quat: [0.25, -0.45, 0.15, -0.84] as const, weight: 0.5 },
      { quat: [0.3, 0.4, -0.2, 0.84] as const, weight: 0.25 },
      { quat: [-0.5, 0.1, 0.3, 0.8] as const, weight: 0.75 },
      { quat: [0, 0, 0, 1] as const, weight: 0.4 },
    ];
    const tsBatch = solveBatchWeightedTwistSlerp(items, null);
    const wasmBatch = solveBatchWeightedTwistSlerp(items, kernel64);
    expect(tsBatch.backend).toBe("ts-fallback");
    expect(wasmBatch.backend).toBe("wasm64");
    for (let i = 0; i < items.length; i += 1) {
      for (let k = 0; k < 4; k += 1) {
        expect(Math.abs(wasmBatch.twistQuats[i]![k]! - tsBatch.twistQuats[i]![k]!)).toBeLessThanOrEqual(1e-4);
      }
    }

    // 싱글턴 예열 상태에서도 solveHalfAngleTwistSlerp가 WASM64를 사용해 정밀도를 유지한다.
    resetScene3dWasmKernelCache(kernel64);
    const halfWasm = solveHalfAngleTwistSlerp([0, 0, Math.SQRT1_2, Math.SQRT1_2]);
    resetScene3dWasmKernelCache(null);
    const halfTs = solveHalfAngleTwistSlerp([0, 0, Math.SQRT1_2, Math.SQRT1_2]);
    for (let k = 0; k < 4; k += 1) {
      expect(Math.abs(halfWasm[k]! - halfTs[k]!)).toBeLessThanOrEqual(1e-4);
    }
  });

  it("다중 사지 Two-Bone IK 배치(폴 롤 0/1/2·바닥 접지·소프트 신장)가 WASM64와 TS 사이 1e-4 이하 패리티를 만족한다", () => {
    const limbs = Array.from({ length: 32 }, (_, idx) => {
      const actor = Math.floor(idx / 4);
      const limbSlot = idx % 4;
      const side = limbSlot % 2 === 0 ? 1 : -1;
      const isLeg = limbSlot >= 2;
      return {
        root: [actor * 1.4 + side * 0.12, isLeg ? 0.96 : 1.42, 0] as const,
        pole: [actor * 1.4 + side * 0.18, isLeg ? 0.52 : 1.12, isLeg ? 0.45 : -0.35] as const,
        target: [
          actor * 1.4 + side * (0.16 + (actor % 3) * 0.04),
          isLeg ? -0.05 + (actor % 2) * 0.15 : 1.08 + (actor % 3) * 0.06,
          isLeg ? 0.12 : 0.34,
        ] as const,
        upperLen: isLeg ? 0.45 : 0.31,
        lowerLen: isLeg ? 0.44 : 0.28,
        poleRollMode: (idx % 3) as 0 | 1 | 2,
        floorY: 0,
        footSoleOffset: 0.08,
        clampFloor: isLeg,
        softExtensionRatio: 0.995,
      };
    });

    const tsIk = solveBatchRigTwoBoneIk(limbs, null);
    const wasmIk = solveBatchRigTwoBoneIk(limbs, kernel64);
    expect(tsIk.backend).toBe("ts-fallback");
    expect(wasmIk.backend).toBe("wasm64");
    expect(wasmIk.limbs).toHaveLength(32);

    for (let i = 0; i < limbs.length; i += 1) {
      const w = wasmIk.limbs[i]!;
      const t = tsIk.limbs[i]!;
      expect(w.statusBits).toBe(t.statusBits);
      expect(w.reachable).toBe(t.reachable);
      expect(w.floorClamped).toBe(t.floorClamped);
      expect(Math.abs(w.bendAngleRad - t.bendAngleRad)).toBeLessThanOrEqual(1e-4);
      expect(Math.abs(w.targetError - t.targetError)).toBeLessThanOrEqual(1e-4);
      expect(Math.abs(w.clampedTargetY - t.clampedTargetY)).toBeLessThanOrEqual(1e-4);
      for (let a = 0; a < 3; a += 1) {
        expect(Math.abs(w.mid[a]! - t.mid[a]!)).toBeLessThanOrEqual(1e-4);
        expect(Math.abs(w.end[a]! - t.end[a]!)).toBeLessThanOrEqual(1e-4);
      }
      // q와 -q는 동일 회전을 나타내므로 부호를 정렬해 비교한다.
      const uDot = w.upperQuat[0] * t.upperQuat[0] + w.upperQuat[1] * t.upperQuat[1]
        + w.upperQuat[2] * t.upperQuat[2] + w.upperQuat[3] * t.upperQuat[3];
      const lDot = w.lowerQuat[0] * t.lowerQuat[0] + w.lowerQuat[1] * t.lowerQuat[1]
        + w.lowerQuat[2] * t.lowerQuat[2] + w.lowerQuat[3] * t.lowerQuat[3];
      expect(Math.abs(uDot)).toBeGreaterThan(1 - 1e-4);
      expect(Math.abs(lDot)).toBeGreaterThan(1 - 1e-4);
    }
  });

  it("validates exhaustive CharacterPoseRegion keys and rejects unknown or prototype keys", () => {
    const base = migrateCharacterPoseV2ToV3(candidate);
    const valid = validateCharacterPoseDocumentV3({
      ...base,
      confidence: {
        overall: 0.9,
        regions: {
          head: 0.9,
          torso: 0.85,
          "left-arm": 0.8,
          "right-arm": 0.8,
          "left-leg": 0.8,
          "right-leg": 0.8,
          "left-hand": 0.8,
          "right-hand": 0.8,
        },
        joints: { leftUpperArm: 0.9 },
      },
      regionWeights: { head: 1, "right-hand": 0.5 },
    });
    expect(valid.confidence.regions.head).toBe(0.9);
    expect(valid.regionWeights?.["right-hand"]).toBe(0.5);

    const protoPoison = JSON.parse('{"toString":0.5}') as Record<string, number>;
    expect(() => validateCharacterPoseDocumentV3({
      ...base,
      confidence: { ...base.confidence, regions: { invalidRegion: 0.5 } as unknown as typeof base.confidence.regions },
    })).toThrow(/영역/u);
    expect(() => validateCharacterPoseDocumentV3({
      ...base,
      confidence: { ...base.confidence, regions: protoPoison as unknown as typeof base.confidence.regions },
    })).toThrow(/영역/u);
    expect(() => validateCharacterPoseDocumentV3({
      ...base,
      regionWeights: { invalidRegion: 0.5 } as unknown as NonNullable<typeof base.regionWeights>,
    })).toThrow(/영역/u);
  });
});
