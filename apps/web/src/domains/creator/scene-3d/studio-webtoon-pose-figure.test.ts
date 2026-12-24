import { describe, expect, it } from "vitest";

import {
  ADVANCED_WEBTOON_POSES,
  getWebtoonPosePresetById,
  type CharacterFullBodyPosePreset,
} from "./studio-3d-advanced-poses-library";
import { computeStudioMannequinJointFrames } from "./studio-mannequin-forward-kinematics";
import {
  buildStudioMannequinSpec,
  STUDIO_MANNEQUIN_DEFAULT_BODY_PARAMS,
  type StudioMannequinJointId,
} from "./studio-mannequin-model";
import { resolveStudioMannequinWebtoonPresetPose } from "./studio-mannequin-preset-application";
import {
  drawStudioWebtoonPoseFigure,
  STUDIO_WEBTOON_POSE_FIGURE_HEAD_RADIUS,
  STUDIO_WEBTOON_POSE_FIGURE_HEIGHT,
  STUDIO_WEBTOON_POSE_FIGURE_WIDTH,
  type StudioWebtoonPoseFigureBone,
} from "./studio-webtoon-pose-figure";

const SPEC = buildStudioMannequinSpec(STUDIO_MANNEQUIN_DEFAULT_BODY_PARAMS);
const LIMB_JOINTS = [
  ["leftUpperArm", "leftLowerArm", "leftHand"],
  ["rightUpperArm", "rightLowerArm", "rightHand"],
  ["leftUpperLeg", "leftLowerLeg", "leftFoot"],
  ["rightUpperLeg", "rightLowerLeg", "rightFoot"],
] as const;

type NamedBone = readonly [StudioMannequinJointId, StudioMannequinJointId, StudioWebtoonPoseFigureBone];

function namedBones(preset: CharacterFullBodyPosePreset): NamedBone[] {
  const { torso, limbs } = drawStudioWebtoonPoseFigure(preset);
  return [
    ["pelvis", "neck", torso],
    ...limbs.flatMap((limb, index): NamedBone[] => {
      const [upper, lower, end] = LIMB_JOINTS[index]!;
      return [[upper, lower, limb.upper], [lower, end, limb.lower]];
    }),
  ];
}

const degrees = (radians: number) => (radians * 180) / Math.PI;
const wrapped = (angle: number) => Math.abs(((angle + 540) % 360) - 180);

describe("웹툰 포즈 카드의 선 그림", () => {
  it("몸통과 팔다리가 실제로 적용되는 포즈와 같은 쪽을 향한다", () => {
    const different = ADVANCED_WEBTOON_POSES.flatMap((preset) => {
      const pose = resolveStudioMannequinWebtoonPresetPose(preset, STUDIO_MANNEQUIN_DEFAULT_BODY_PARAMS);
      const turn = (drawStudioWebtoonPoseFigure(preset).view.turnDeg * Math.PI) / 180;
      const frames = computeStudioMannequinJointFrames(SPEC, pose, [0, 0, 0], -turn);
      return namedBones(preset).flatMap(([from, to, bone]) => {
        const [a, b] = [frames.get(from)!.position, frames.get(to)!.position];
        const worn = degrees(Math.atan2(a[1] - b[1], b[0] - a[0]));
        const drawn = degrees(Math.atan2(bone.to.y - bone.from.y, bone.to.x - bone.from.x));
        const off = wrapped(worn - drawn);
        return off > 1 ? [`${preset.id} ${from} ${off.toFixed(0)}°`] : [];
      });
    });
    expect(different).toEqual([]);
  });

  it("그대로 읽히는 포즈는 정면에서, 앞뒤로 뻗은 포즈만 조금 돌려서 본다", () => {
    const turnOf = (id: string) => drawStudioWebtoonPoseFigure(getWebtoonPosePresetById(id)!).view.turnDeg;
    for (const id of ["daily-standing-casual", "daily-phone-call", "sitting-floor-cross-legged", "action-spell-cast"]) {
      expect(turnOf(id), id).toBe(0);
    }
    for (const id of ["action-magic-burst", "daily-sitting-chair", "sitting-mech-pilot", "dramatic-kneeling-despair"]) {
      expect(turnOf(id), id).toBeGreaterThan(0);
    }
    expect(Math.max(...ADVANCED_WEBTOON_POSES.map(({ id }) => turnOf(id)))).toBeLessThanOrEqual(35);
    expect(ADVANCED_WEBTOON_POSES.filter((preset) => drawStudioWebtoonPoseFigure(preset).view.downDeg !== 0)).toEqual([]);
  });

  it("누운 포즈도 몸이 점으로 뭉치지 않고 그림 안에 든다", () => {
    const lying = (...hips: [number, number, number]): CharacterFullBodyPosePreset => ({
      ...getWebtoonPosePresetById("daily-standing-casual")!,
      id: `lying-${hips.join()}`,
      jointRotations: [{ joint: "hips", rotationEulerDeg: hips }],
    });
    for (const preset of [...ADVANCED_WEBTOON_POSES, lying(-90, 0, 0), lying(90, 0, 0), lying(0, 0, 90)]) {
      const { head } = drawStudioWebtoonPoseFigure(preset);
      const bones = namedBones(preset).map(([, , bone]) => bone);
      const spine = bones[0]!;
      expect(Math.hypot(spine.to.x - spine.from.x, spine.to.y - spine.from.y), preset.id).toBeGreaterThan(9);
      for (const { from, to } of bones) {
        expect(Math.hypot(to.x - from.x, to.y - from.y), preset.id).toBeGreaterThan(3);
      }
      const points = bones.flatMap(({ from, to }) => [from, to]);
      const reach = STUDIO_WEBTOON_POSE_FIGURE_HEAD_RADIUS;
      const xs = [...points.map(({ x }) => x), head.x - reach, head.x + reach];
      const ys = [...points.map(({ y }) => y), head.y - reach, head.y + reach];
      expect(Math.min(...xs), preset.id).toBeGreaterThanOrEqual(2);
      expect(Math.max(...xs), preset.id).toBeLessThanOrEqual(STUDIO_WEBTOON_POSE_FIGURE_WIDTH - 2);
      expect(Math.min(...ys), preset.id).toBeGreaterThanOrEqual(2);
      expect(Math.max(...ys), preset.id).toBeLessThanOrEqual(STUDIO_WEBTOON_POSE_FIGURE_HEIGHT - 2);
    }
  });
});
