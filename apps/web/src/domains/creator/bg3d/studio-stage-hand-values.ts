import { hasIllustratedHands, illustratedFingerTurns } from "./studio-stage-illustrated-hands";
import {
  STAGE_WAIST_HAND,
  STUDIO_STAGE_HAND_POSE_PRESETS,
  buildStageHandFingerJointOverrides,
  type StageHandFingerPoseSpec,
} from "./studio-stage-proportion-ik-rig";
import type { StageJointDescriptorLike } from "./studio-stage-pose-presets";
import type { StudioBg3dJointPoseOverride } from "./studio-bg3d-scene-document-types";

export type StageHandValues = Omit<StageHandFingerPoseSpec, "side">;
type Hand = Exclude<StageHandFingerPoseSpec["side"], "both">;
type Rotation = StudioBg3dJointPoseOverride["rotationOffset"];
type Fingers = ReturnType<typeof buildStageHandFingerJointOverrides>;
type StageHandRig = NonNullable<ReturnType<typeof stageHandRig>>;
const rest: Rotation = [0, 0, 0, 1];
const neutral = { curl01: 0, spread01: 0, thumbOpposition01: 0 };
const adjustments = ["curl01", "spread01", "thumbOpposition01"] as const;

/** 같은 회전도 원고 정규화 과정에서 네 성분의 부호가 모두 뒤집힐 수 있다. */
function polarity(a: Rotation, b: Rotation) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3] < 0 ? -1 : 1;
}

function matches(fingers: Fingers, target: readonly Rotation[]) {
  return fingers.length === target.length && fingers.every(({ rotation }, index) => {
    const expected = target[index];
    if (!expected) return false;
    const sign = polarity(rotation, expected);
    return rotation.every((value, axis) => Math.abs(value - sign * expected[axis]) < 0.00001);
  });
}

/** 지원 범위는 관절 수가 아니라 실제로 어느 조절값을 바꿨을 때 손이 움직이는지로 판정한다. */
export function stageHandRig(joints: readonly StageJointDescriptorLike[], side: Hand) {
  const pose = (values: StageHandValues) => buildStageHandFingerJointOverrides(joints, { ...values, side });
  const sample = { curl01: 0.6, spread01: 0.5, thumbOpposition01: 0.65 };
  const fingers = pose(sample);
  if (!fingers.length) return null;
  const keys = fingers.map(item => item.jointKey);
  const rotations = fingers.map(item => item.rotation);
  const supports = (change: Partial<StageHandValues>) => !matches(pose({ ...sample, ...change }), rotations);
  const controls = adjustments.filter(key => supports({ [key]: 0 }));
  const point = supports({ keepIndexExtended: true });
  const presets = STUDIO_STAGE_HAND_POSE_PRESETS.map(({ spec }) => ({ spec, fingers: pose(spec) }));
  const thumbs = new Set<string>();
  if (hasIllustratedHands(joints) && fingers.length === 15) {
    for (const joint of joints) if (/thumb/iu.test(joint.name)) thumbs.add(joint.key);
    presets.push({ spec: STAGE_WAIST_HAND, fingers: pose(STAGE_WAIST_HAND) });
  }
  const withoutContact = (values: StageHandValues) => illustratedFingerTurns(joints, { ...values, side }, 0) ?? [];
  return { side, keys, pose, controls, point, presets, thumbs, withoutContact };
}

/**
 * 원고에는 손의 회전만 저장한다. 부위별 축이 다른 리그에서도 같은 포저로 각 값을 조금씩
 * 바꿔 보며 목표 회전에 접근한다. 1% 단위로 재현되지 않는 수동 포즈는 수치로 단정하지 않는다.
 */
function fitHandValues(
  rig: StageHandRig, target: readonly Rotation[], keepIndexExtended: boolean, start = neutral, pose = rig.pose,
) {
  const values = { ...start, keepIndexExtended };
  for (let pass = 0; pass < 6; pass++) {
    for (const key of rig.controls) {
      // 모은 손에서는 첫 굽힘 오차가 벌림으로 섞이지 않도록 한 번 굽힌 뒤 벌림을 푼다.
      if (pass === 0 && start === STAGE_WAIST_HAND && key === "spread01") continue;
      const from = pose(values);
      const step = values[key] > 0.98 ? -0.01 : 0.01;
      const to = pose({ ...values, [key]: values[key] + step });
      let slope = 0;
      let magnitude = 0;
      for (let joint = 0; joint < from.length; joint++) {
        // 엄지는 다른 손가락에 맞춰 비키므로 자체 맞섬을 잴 때만 쓴다.
        if (key !== "thumbOpposition01" && rig.thumbs.has(rig.keys[joint])) continue;
        // 접촉 근처에서는 손끝이 펴질 수도 있다. 굽힘은 세 마디 중 첫 번째에서만 읽는다.
        if (key === "curl01" && values.curl01 > 0.92 && rig.thumbs.size && joint % 3 !== 0) continue;
        const a = from[joint]?.rotation;
        const b = to[joint]?.rotation;
        const wanted = target[joint];
        if (!a || !b || !wanted) return null;
        const targetSign = polarity(a, wanted);
        const stepSign = polarity(a, b);
        for (let axis = 0; axis < 4; axis++) {
          const change = b[axis] * stepSign - a[axis];
          slope += change * (wanted[axis] * targetSign - a[axis]);
          magnitude += change * change;
        }
      }
      if (magnitude > 1e-14) {
        const min = key === "spread01" ? -0.3 : 0;
        values[key] = Math.min(1, Math.max(min, values[key] + step * slope / magnitude));
      }
    }
    const rounded = {
      curl01: Math.round(values.curl01 * 100) / 100,
      spread01: Math.round(values.spread01 * 100) / 100,
      thumbOpposition01: Math.round(values.thumbOpposition01 * 100) / 100,
      keepIndexExtended,
    };
    if (matches(pose(rounded), target)) return rounded;
  }
  return null;
}

/** 선택·실행 취소·다시 열기를 모두 똑같이 처리하고, 별도의 편집 이력을 만들지 않는다. */
export function readStageHand(rig: StageHandRig, joints: readonly StudioBg3dJointPoseOverride[]) {
  const byKey = new Map(joints.map(joint => [joint.jointKey, joint.rotationOffset]));
  const touched = rig.keys.some(key => byKey.has(key));
  const target = rig.keys.map(key => byKey.get(key) ?? rest);
  let values: StageHandValues | null = neutral;
  if (touched) {
    const preset = rig.presets.find(candidate => matches(candidate.fingers, target));
    // 손끝을 모으면 각 마디의 운동 범위가 달라진다. 기본 자세에서 풀리지 않을 때만 모은 손에서 다시 맞춘다.
    const fit = (point: boolean) => fitHandValues(rig, target, point)
      ?? (rig.thumbs.size ? fitHandValues(rig, target, point, STAGE_WAIST_HAND) : null);
    values = preset?.spec ?? fit(false) ?? (rig.point ? fit(true) : null);
    // 손끝에 압력을 주지 않고 직접 회전한 원고도 모든 마디가 일치할 때만 수치를 복원한다.
    if (!values && rig.thumbs.size) {
      values = fitHandValues(rig, target, false, neutral, rig.withoutContact)
        ?? fitHandValues(rig, target, false, STAGE_WAIST_HAND, rig.withoutContact);
    }
  }
  return { ...rig, values, touched };
}
