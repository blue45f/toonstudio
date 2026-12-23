import { Euler, MathUtils, Vector3 } from "three";
import { describe, expect, it } from "vitest";

import {
  EXTREME_PERSPECTIVE_LENS_PRESETS,
  MAX_FORESHORTENING_GAIN,
  MAX_SAFE_CAMERA_PITCH_DEG,
  VRM_HUMANOID_JOINT_LIMITS,
  mirrorHumanoidPoseAcrossVerticalPlane,
  retargetVrmaMotionToMultiCutKeyframes,
  solveExtremePerspectiveCamera,
  type VrmaMotionSegmentInput,
} from "./index";

function vecDot(a: readonly [number, number, number], b: readonly [number, number, number]): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function vecLen(v: readonly [number, number, number]): number {
  return Math.hypot(v[0], v[1], v[2]);
}

function buildActionSegment(id: string, durationSec: number, crossfadeSec = 0): VrmaMotionSegmentInput {
  return {
    segmentId: id,
    durationSec,
    crossfadeSec,
    keyframes: [
      {
        timeSec: 0,
        hipsPosition: [0, 0.92, 0],
        boneRotationsDeg: {
          hips: [0, 10, 0],
          rightUpperArm: [-30, 15, -20],
          rightLowerArm: [-45, 0, 0],
          leftUpperLeg: [-15, 0, 0],
          leftLowerLeg: [20, 0, 0],
        },
      },
      {
        timeSec: durationSec * 0.5,
        hipsPosition: [0.1, 0.85, 0.3],
        boneRotationsDeg: {
          hips: [10, 40, -5],
          rightUpperArm: [110, -25, -45],
          rightLowerArm: [-15, 10, 0],
          leftUpperLeg: [-65, 5, 0],
          leftLowerLeg: [80, 0, 0],
        },
      },
      {
        timeSec: durationSec,
        hipsPosition: [0.15, 0.9, 0.5],
        boneRotationsDeg: {
          hips: [5, 25, 0],
          rightUpperArm: [20, 0, -10],
          rightLowerArm: [-35, 0, 0],
          leftUpperLeg: [-20, 0, 0],
          leftLowerLeg: [25, 0, 0],
        },
      },
    ],
  };
}

describe("extreme-perspective-and-motion-retarget", () => {
  it("1. 12~24mm 초광각 만화 원근 솔버: FOV 단조 감소·원근 왜곡 배율·포쇼트닝 카메라 전방 과장 및 near 클리핑 차단", () => {
    const ultra12 = solveExtremePerspectiveCamera({
      focalLengthMm: EXTREME_PERSPECTIVE_LENS_PRESETS["ultra-wide-12mm"].focalLengthMm,
      cameraPosition: [0, 1.2, 2.2],
      targetPosition: [0, 1.2, 0],
      limbs: [
        {
          limbId: "rightArm",
          jointWorldPos: [0.3, 1.4, 0.1],
          tipWorldPos: [0.25, 1.3, 1.5],
          exaggerationStrength: 0.9,
        },
        {
          limbId: "leftArm",
          jointWorldPos: [-0.3, 1.4, 0.1],
          tipWorldPos: [-0.35, 1.3, -0.5],
          exaggerationStrength: 0.9,
        },
        {
          limbId: "weaponProp",
          jointWorldPos: [0.2, 1.2, 1.4],
          tipWorldPos: [0.05, 1.2, 2.08],
          exaggerationStrength: 1.0,
        },
      ],
    });
    const wide24 = solveExtremePerspectiveCamera({
      focalLengthMm: 24,
      cameraPosition: [0, 1.2, 2.2],
      targetPosition: [0, 1.2, 0],
    });
    const standard50 = solveExtremePerspectiveCamera({
      focalLengthMm: 50,
      cameraPosition: [0, 1.2, 2.2],
      targetPosition: [0, 1.2, 0],
    });

    expect(ultra12.isExtremeMangaLens).toBe(true);
    expect(wide24.isExtremeMangaLens).toBe(true);
    expect(standard50.isExtremeMangaLens).toBe(false);
    expect(ultra12.verticalFovDeg).toBeGreaterThan(wide24.verticalFovDeg);
    expect(wide24.verticalFovDeg).toBeGreaterThan(standard50.verticalFovDeg);
    expect(ultra12.perspectiveDistortionRatio).toBeCloseTo(50 / 12, 3);
    expect(standard50.perspectiveDistortionRatio).toBeCloseTo(1, 3);

    const punchArm = ultra12.limbForeshortening.find((l) => l.limbId === "rightArm");
    const backArm = ultra12.limbForeshortening.find((l) => l.limbId === "leftArm");
    const closeTip = ultra12.limbForeshortening.find((l) => l.limbId === "weaponProp");
    expect(punchArm?.cameraAlignmentDot).toBeGreaterThan(0.8);
    expect(punchArm?.exaggerationVector[2]).toBeGreaterThan(0.1);
    expect(punchArm?.distalScaleMultiplier).toBeGreaterThan(1.2);
    expect(punchArm?.distalScaleMultiplier).toBeLessThanOrEqual(MAX_FORESHORTENING_GAIN);

    // 카메라 반대 방향 팔은 전방 과장이 0이고 스케일 1.0 유지
    expect(backArm?.cameraAlignmentDot).toBeLessThan(0);
    expect(backArm?.exaggerationVector).toEqual([0, 0, 0]);
    expect(backArm?.distalScaleMultiplier).toBe(1);

    // 카메라 근평면(nearM=0.05) 직전 소품 끝이 near 뒤로 관통하지 않음
    const distFromCam = Math.hypot(
      (closeTip?.adjustedTipWorldPos[0] ?? 0) - 0,
      (closeTip?.adjustedTipWorldPos[1] ?? 0) - 1.2,
      (closeTip?.adjustedTipWorldPos[2] ?? 0) - 2.2,
    );
    expect(distFromCam).toBeGreaterThanOrEqual(ultra12.nearM + 0.019);
  });

  it("2. 짐벌 플립 방지 · 직교 정규 기저 보존 · 음수/NaN 초점거리·겹친 타깃 fail-closed 차단", () => {
    const zenith = solveExtremePerspectiveCamera({
      focalLengthMm: 16,
      cameraPosition: [0, 0, 0],
      targetPosition: [0, 10, 0],
      rollDeg: 30,
    });
    const nadir = solveExtremePerspectiveCamera({
      focalLengthMm: 16,
      cameraPosition: [0, 5, 0],
      targetPosition: [0, -5, 0],
      rollDeg: -25,
    });

    for (const res of [zenith, nadir]) {
      expect(res.gimbalFlipPrevented).toBe(true);
      expect(Math.abs(res.pitchDeg)).toBeLessThanOrEqual(MAX_SAFE_CAMERA_PITCH_DEG);
      expect(vecLen(res.forwardAxis)).toBeCloseTo(1, 3);
      expect(vecLen(res.rightAxis)).toBeCloseTo(1, 3);
      expect(vecLen(res.upAxis)).toBeCloseTo(1, 3);
      expect(Math.abs(vecDot(res.forwardAxis, res.rightAxis))).toBeLessThan(1e-3);
      expect(Math.abs(vecDot(res.forwardAxis, res.upAxis))).toBeLessThan(1e-3);
      expect(Math.abs(vecDot(res.rightAxis, res.upAxis))).toBeLessThan(1e-3);
    }

    expect(() =>
      solveExtremePerspectiveCamera({ focalLengthMm: -12, cameraPosition: [0, 1, 2], targetPosition: [0, 1, 0] }),
    ).toThrow(RangeError);
    expect(() =>
      solveExtremePerspectiveCamera({ focalLengthMm: Number.NaN, cameraPosition: [0, 1, 2], targetPosition: [0, 1, 0] }),
    ).toThrow(RangeError);
    expect(() =>
      solveExtremePerspectiveCamera({ focalLengthMm: 0, cameraPosition: [0, 1, 2], targetPosition: [0, 1, 0] }),
    ).toThrow(RangeError);
    expect(() =>
      solveExtremePerspectiveCamera({ focalLengthMm: 18, cameraPosition: [1, 1, 1], targetPosition: [1, 1, 1] }),
    ).toThrow(RangeError);
    expect(() =>
      solveExtremePerspectiveCamera({
        focalLengthMm: 18,
        cameraPosition: [0, 1, 2],
        targetPosition: [0, 1, 0],
        worldUp: [0, 0, 0],
      }),
    ).toThrow(RangeError);
  });

  it("3. 수직 접지축 포즈 좌우 반전기: 좌우 본 교환·Y/Z 부호 반전·이중 반전 원본 복원·지면 클램핑", () => {
    const first = mirrorHumanoidPoseAcrossVerticalPlane({
      hipsPosition: [0.4, 0.95, -0.2],
      mirrorAxisOriginX: 0.1,
      boneRotationsDeg: {
        hips: [10, 35, -12],
        leftUpperArm: [45, 20, 60],
        rightLowerArm: [-80, -15, 5],
      },
    });
    expect(first.hipsPosition).toEqual([-0.2, 0.95, -0.2]);
    expect(first.groundClamped).toBe(false);
    expect(first.boneRotationsDeg.hips).toEqual([10, -35, 12]);
    expect(first.boneRotationsDeg.rightUpperArm).toEqual([45, -20, -60]);
    expect(first.boneRotationsDeg.leftLowerArm).toEqual([-80, 15, -5]);

    const restored = mirrorHumanoidPoseAcrossVerticalPlane({
      hipsPosition: first.hipsPosition,
      mirrorAxisOriginX: 0.1,
      boneRotationsDeg: first.boneRotationsDeg,
    });
    expect(restored.hipsPosition).toEqual([0.4, 0.95, -0.2]);
    expect(restored.boneRotationsDeg.hips).toEqual([10, 35, -12]);
    expect(restored.boneRotationsDeg.leftUpperArm).toEqual([45, 20, 60]);
    expect(restored.boneRotationsDeg.rightLowerArm).toEqual([-80, -15, 5]);

    const underground = mirrorHumanoidPoseAcrossVerticalPlane({
      hipsPosition: [0, -0.35, 0],
      boneRotationsDeg: { spine: [10, 0, 0] },
    });
    expect(underground.groundClamped).toBe(true);
    expect(underground.hipsPosition[1]).toBe(0);

    expect(() =>
      mirrorHumanoidPoseAcrossVerticalPlane({
        hipsPosition: [0, 0.9, 0],
        boneRotationsDeg: { unknownBone: [10, 0, 0] } as never,
      }),
    ).toThrow(RangeError);
  });

  it("4. 실시간 .vrma 1~5세그먼트 리타게팅: 관절 한계 클램핑·발 접지(Y>=0)·멀티컷 결정론적 해시 추출", () => {
    const segments: VrmaMotionSegmentInput[] = [
      buildActionSegment("seg-01-windup", 1.0, 0),
      buildActionSegment("seg-02-dash", 1.2, 0.2),
      buildActionSegment("seg-03-slash", 0.8, 0.15),
      buildActionSegment("seg-04-recoil", 0.9, 0.1),
      {
        segmentId: "seg-05-landing",
        durationSec: 1.0,
        crossfadeSec: 0.15,
        keyframes: [
          {
            timeSec: 0,
            hipsPosition: [0, 0.88, 0.55],
            boneRotationsDeg: { spine: [8, 0, 0] },
          },
          {
            timeSec: 0.5,
            hipsPosition: [0, 0.25, 0.65],
            boneRotationsDeg: {
              neck: [120, -140, 95],
              leftLowerLeg: [-80, 90, 50],
              rightUpperLeg: [-180, 0, 0],
            },
          },
          {
            timeSec: 1.0,
            hipsPosition: [0, 0.9, 0.8],
            boneRotationsDeg: { spine: [5, 0, 0] },
          },
        ],
      },
    ];

    const runA = retargetVrmaMotionToMultiCutKeyframes({
      clipId: "combo-sword-five-seg",
      segments,
      sourceHipsHeightM: 0.9,
      targetHipsHeightM: 1.08,
      targetCutCount: 6,
      cutSelectionMode: "action-peaks",
      enforceFootGrounding: true,
    });
    const runB = retargetVrmaMotionToMultiCutKeyframes({
      clipId: "combo-sword-five-seg",
      segments,
      sourceHipsHeightM: 0.9,
      targetHipsHeightM: 1.08,
      targetCutCount: 6,
      cutSelectionMode: "action-peaks",
      enforceFootGrounding: true,
    });

    expect(runA.segmentCount).toBe(5);
    expect(runA.hipsScaleRatio).toBeCloseTo(1.2, 4);
    expect(runA.extractedCuts).toHaveLength(6);
    expect(runA.allFeetGrounded).toBe(true);
    expect(runA.clampedJointCount).toBeGreaterThan(0);
    expect(runA.footGroundingCorrectionsCount).toBeGreaterThan(0);
    expect(runA.manifestDigestSha256).toBe(runB.manifestDigestSha256);

    for (let i = 0; i < runA.extractedCuts.length; i += 1) {
      const cut = runA.extractedCuts[i];
      expect(cut?.leftFootY).toBeGreaterThanOrEqual(0);
      expect(cut?.rightFootY).toBeGreaterThanOrEqual(0);
      if (i > 0) {
        expect(cut?.timestampSec ?? -1).toBeGreaterThanOrEqual(runA.extractedCuts[i - 1]?.timestampSec ?? 0);
      }
      const neck = cut?.boneRotationsDeg.neck;
      const knee = cut?.boneRotationsDeg.leftLowerLeg;
      expect(neck?.[0]).toBeLessThanOrEqual(VRM_HUMANOID_JOINT_LIMITS.neck.x[1]);
      expect(knee?.[0]).toBeGreaterThanOrEqual(VRM_HUMANOID_JOINT_LIMITS.leftLowerLeg.x[0]);
    }

    const mirroredUniform = retargetVrmaMotionToMultiCutKeyframes({
      clipId: "single-uniform-mirror",
      segments: [buildActionSegment("seg-only", 1.0)],
      sourceHipsHeightM: 0.95,
      targetHipsHeightM: 0.95,
      targetCutCount: 3,
      cutSelectionMode: "uniform",
      mirrorPose: true,
    });
    expect(mirroredUniform.mirrored).toBe(true);
    expect(mirroredUniform.extractedCuts.map((c) => c.normalizedProgress)).toEqual([0, 0.5, 1]);
  });

  it("5. .vrma 적대적 입력 차단: 0개·6개 세그먼트, 비단조 키프레임, 경로 탈출 ID, 비정수 컷 수 거부", () => {
    const validSeg = buildActionSegment("seg-a", 1.0);
    expect(() =>
      retargetVrmaMotionToMultiCutKeyframes({
        clipId: "empty-seg",
        segments: [],
        sourceHipsHeightM: 0.9,
        targetHipsHeightM: 0.9,
        targetCutCount: 2,
      }),
    ).toThrow(RangeError);
    expect(() =>
      retargetVrmaMotionToMultiCutKeyframes({
        clipId: "six-segs",
        segments: [validSeg, validSeg, validSeg, validSeg, validSeg, validSeg],
        sourceHipsHeightM: 0.9,
        targetHipsHeightM: 0.9,
        targetCutCount: 2,
      }),
    ).toThrow(RangeError);
    expect(() =>
      retargetVrmaMotionToMultiCutKeyframes({
        clipId: "../escape",
        segments: [validSeg],
        sourceHipsHeightM: 0.9,
        targetHipsHeightM: 0.9,
        targetCutCount: 2,
      }),
    ).toThrow(RangeError);
    expect(() =>
      retargetVrmaMotionToMultiCutKeyframes({
        clipId: "bad-order",
        segments: [
          {
            segmentId: "seg-unsorted",
            durationSec: 1.0,
            keyframes: [
              { timeSec: 0.8, boneRotationsDeg: {} },
              { timeSec: 0.2, boneRotationsDeg: {} },
            ],
          },
        ],
        sourceHipsHeightM: 0.9,
        targetHipsHeightM: 0.9,
        targetCutCount: 2,
      }),
    ).toThrow(RangeError);
    expect(() =>
      retargetVrmaMotionToMultiCutKeyframes({
        clipId: "float-cuts",
        segments: [validSeg],
        sourceHipsHeightM: 0.9,
        targetHipsHeightM: 0.9,
        targetCutCount: 2.5,
      }),
    ).toThrow(RangeError);
  });

  it("6. 팔꿈치는 앞으로, 무릎은 뒤로만 접고, 발 높이는 캐릭터에 입힌 다리로 잰다", () => {
    const pose = (boneRotationsDeg: VrmaMotionSegmentInput["keyframes"][number]["boneRotationsDeg"]) => (
      retargetVrmaMotionToMultiCutKeyframes({
        clipId: "one-pose",
        segments: [{ segmentId: "only", durationSec: 1, keyframes: [{ timeSec: 0, hipsPosition: [0, 1.6, 0], boneRotationsDeg }] }],
        sourceHipsHeightM: 1,
        targetHipsHeightM: 1,
        targetCutCount: 1,
      }).extractedCuts[0]!
    );
    const folded = pose({ leftLowerArm: [-120, 0, 0], rightLowerArm: [120, 0, 0], leftLowerLeg: [120, 0, 0], rightLowerLeg: [-120, 0, 0] });
    expect(folded.boneRotationsDeg).toMatchObject({
      leftLowerArm: [-120, 0, 0], rightLowerArm: [10, 0, 0], leftLowerLeg: [120, 0, 0], rightLowerLeg: [-5, 0, 0],
    });

    const [hips, thigh, knee] = [[20, 35, -10], [-60, 50, 40], [70, 0, 0]] as const;
    const turned = (length: number, ...joints: (readonly [number, number, number])[]) => joints.reduce(
      (bone, [x, y, z]) => bone.applyEuler(new Euler(MathUtils.degToRad(x), MathUtils.degToRad(y), MathUtils.degToRad(z), "XYZ")),
      new Vector3(0, -length, 0),
    ).y;
    expect(pose({ hips, leftUpperLeg: thigh, leftLowerLeg: knee }).leftFootY)
      .toBeCloseTo(1.6 + turned(0.48, thigh, hips) + turned(0.44, knee, thigh, hips) - 0.08, 3);
  });
});
