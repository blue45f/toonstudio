import {
  handContactPressure, hasStageHeroHandRig, prepareIllustratedHand, prepareNumberedHand,
  STAGE_FLAT_HAND, STAGE_VICTORY_HAND, type IllustratedHandValues,
} from "./studio-stage-illustrated-hands";
import {
  STAGE_POINTING_HAND, STAGE_WAIST_HAND,
  STUDIO_STAGE_HAND_POSE_PRESETS,
  buildStageHandFingerJointOverrides,
  type StageHandFingerPoseSpec,
} from "./studio-stage-proportion-ik-rig";
import type { StageJointDescriptorLike } from "./studio-stage-pose-presets";
import type { StudioBg3dJointPoseOverride } from "./studio-bg3d-scene-document-types";

export type StageHandValues = IllustratedHandValues;
type Hand = Exclude<StageHandFingerPoseSpec["side"], "both">;
type Rotation = StudioBg3dJointPoseOverride["rotationOffset"];
type Fingers = ReturnType<typeof buildStageHandFingerJointOverrides>;
type StageHandRig = NonNullable<ReturnType<typeof stageHandRig>>;
const rest: Rotation = [0, 0, 0, 1];
const neutral = { curl01: 0, spread01: 0, thumbOpposition01: 0 };
const adjustments = ["curl01", "spread01", "thumbOpposition01"] as const;
export const STAGE_OPEN_HAND = {
  ...STUDIO_STAGE_HAND_POSE_PRESETS.find(item => item.id === "open-spread")!.spec, gesture: "open",
} as const satisfies StageHandValues;

/** 같은 회전도 원고 정규화 과정에서 네 성분의 부호가 모두 뒤집힐 수 있다. */
function polarity(a: Rotation, b: Rotation) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3] < 0 ? -1 : 1;
}

function matches(fingers: Fingers, target: readonly Rotation[], tolerance = 0.00001) {
  return fingers.length === target.length && fingers.every(({ rotation }, index) => {
    const expected = target[index];
    if (!expected) return false;
    const sign = polarity(rotation, expected);
    return rotation.every((value, axis) => Math.abs(value - sign * expected[axis]) < tolerance);
  });
}

/** 지원 범위는 관절 수가 아니라 실제로 어느 조절값을 바꿨을 때 손이 움직이는지로 판정한다. */
export function stageHandRig(joints: readonly StageJointDescriptorLike[], side: Hand, verifiedActor = false) {
  const verified = verifiedActor && (joints.length === 65 || hasStageHeroHandRig(joints));
  const illustrated = prepareIllustratedHand(joints, side, verified);
  const numbered = illustrated ? null : prepareNumberedHand(joints, side);
  const hand = illustrated ?? numbered?.pose;
  const inRange = (v: number, min = 0) => Number.isFinite(v) && v >= min && v <= 1;
  const pose = (values: StageHandValues): Fingers => {
    if (hand && inRange(values.curl01) && inRange(values.spread01, -0.3) && inRange(values.thumbOpposition01)) {
      return hand(values);
    }
    return values.gesture ? [] : buildStageHandFingerJointOverrides(joints, { ...values, side });
  };
  const sample = { curl01: 0.6, spread01: 0.5, thumbOpposition01: 0.65 };
  const fingers = pose(sample);
  if (!fingers.length) return null;
  const keys = fingers.map(item => item.jointKey);
  const rotations = fingers.map(item => item.rotation);
  const supports = (change: Partial<StageHandValues>) => !matches(pose({ ...sample, ...change }), rotations);
  const controls = adjustments.filter(key => supports({ [key]: 0 }));
  const point = supports({ keepIndexExtended: true });
  const presets: { spec: StageHandValues; fingers: Fingers }[] =
    STUDIO_STAGE_HAND_POSE_PRESETS.map(({ spec }) => ({ spec, fingers: pose(spec) }));
  const thumbs = new Set<string>(numbered?.thumbKeys);
  if (hand) {
    if (illustrated) {
      for (const joint of joints) if (/thumb/iu.test(joint.name)) thumbs.add(joint.key);
    }
    presets.push({ spec: STAGE_WAIST_HAND, fingers: pose(STAGE_WAIST_HAND) });
    presets.push({ spec: STAGE_POINTING_HAND, fingers: pose(STAGE_POINTING_HAND) });
  }
  // 기존 펼침도 원고에서 그대로 읽는다. 새 손 모양은 기준 관절이 모두 확인된 내장 배역에만 더한다.
  const complete = keys.length === 15 && new Set(keys).size === 15;
  const gestures = illustrated && verified && complete
    ? [STAGE_OPEN_HAND, STAGE_VICTORY_HAND, STAGE_FLAT_HAND] : [];
  for (const spec of gestures) presets.push({ spec, fingers: pose(spec) });
  const withoutContact = (values: StageHandValues) => hand?.(values, 0) ?? [];
  const withPressure = (values: StageHandValues) => hand?.(values, handContactPressure(values)) ?? [];
  const fitStarts: readonly StageHandValues[] = numbered?.fitStarts ?? gestures;
  return { side, keys, complete, pose, controls, point, presets, gestures, fitStarts, thumbs, withoutContact, withPressure };
}

/**
 * 원고에는 손의 회전만 저장한다. 부위별 축이 다른 리그에서도 같은 포저로 각 값을 조금씩
 * 바꿔 보며 목표 회전에 접근한다. 1% 단위로 재현되지 않는 수동 포즈는 수치로 단정하지 않는다.
 */
function fitHandValues(
  rig: StageHandRig, target: readonly Rotation[], keepIndexExtended: boolean, start: StageHandValues, pose: StageHandRig["pose"],
) {
  const values = { ...start, keepIndexExtended };
  // 손끝을 모으면 굽힘과 벌림이 서로 영향을 준다. 1% 눈금에 닿도록 두 번 더 허용한다.
  const passes = rig.thumbs.size ? 8 : 6;
  for (let pass = 0; pass < passes; pass++) {
    let movement = 0;
    for (const key of rig.controls) {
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
        const next = Math.min(1, Math.max(min, values[key] + step * slope / magnitude));
        movement = Math.max(movement, Math.abs(next - values[key]));
        values[key] = next;
      }
    }
    // 벌림의 작은 음수 오차가 중립값과 다른 -0으로 남지 않게 한다.
    const spreadPercent = Math.round(values.spread01 * 100);
    const rounded = {
      ...(start.gesture && { gesture: start.gesture }),
      curl01: Math.round(values.curl01 * 100) / 100,
      spread01: spreadPercent === 0 ? 0 : spreadPercent / 100,
      thumbOpposition01: Math.round(values.thumbOpposition01 * 100) / 100,
      keepIndexExtended,
    };
    if (matches(pose(rounded), target)) return rounded;
    if (pass > 0 && movement < 1e-8) break;
  }
  return null;
}

/** 쥐기 0%에서는 검지만 펴도 같은 회전이 된다. 방금 입력한 값은 15마디 전부와 대조한 뒤에만 쓴다. */
export function readStageHand(
  rig: StageHandRig, joints: readonly StudioBg3dJointPoseOverride[], input?: StageHandValues,
) {
  const byKey = new Map(joints.map(joint => [joint.jointKey, joint.rotationOffset]));
  const touched = rig.keys.some(key => byKey.has(key));
  const target = rig.keys.map(key => byKey.get(key) ?? rest);
  let values: StageHandValues | null = neutral;
  let rotationMode: "pose" | "withPressure" | "withoutContact" = "pose";
  if (input && rig.complete && byKey.size === joints.length && rig.keys.every(key => byKey.has(key))
    && matches(rig.pose(input), target, 1e-12)) {
    values = input;
  } else if (touched) {
    const preset = rig.presets.find(candidate => matches(candidate.fingers, target));
    // 손끝을 모으면 각 마디의 운동 범위가 달라진다. 기본 자세에서 풀리지 않을 때만 모은 손에서 다시 맞춘다.
    const fit = (point: boolean, pose = rig.pose) => fitHandValues(rig, target, point, neutral, pose)
      ?? (rig.thumbs.size ? fitHandValues(rig, target, point, STAGE_WAIST_HAND, pose) : null);
    values = preset?.spec ?? fit(false) ?? (rig.point ? fit(true) : null);
    for (const start of rig.fitStarts) {
      if (values) break;
      values = fitHandValues(rig, target, Boolean(start.keepIndexExtended), start, rig.pose);
    }
    // 엄지의 경로를 따라가지 않고 직접 쥔 원고는 압력을 준 경우와 주지 않은 경우를 모두 대조한다.
    if (!values && rig.thumbs.size) {
      for (const mode of ["withPressure", "withoutContact"] as const) {
        values = fit(false, rig[mode]);
        if (!values) continue;
        rotationMode = mode;
        break;
      }
    }
  }
  return { ...rig, values, touched, rotationMode };
}
