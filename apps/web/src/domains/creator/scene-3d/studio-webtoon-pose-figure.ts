/**
 * 웹툰 포즈 카드의 선 그림 좌표. 적용되는 것과 같은 포즈를 데생 인형 뼈대에 입혀 정면에서 본다.
 * three 없이 관절 위치만 계산하므로 목록에서 카드마다 바로 그릴 수 있다.
 */

import {
  computeStudioMannequinJointFrames,
  studioMannequinMat3Apply,
  studioMannequinVecAdd,
} from "./studio-mannequin-forward-kinematics";
import {
  buildStudioMannequinSpec,
  STUDIO_MANNEQUIN_DEFAULT_BODY_PARAMS,
  type StudioMannequinJointId,
  type StudioMannequinVec3,
} from "./studio-mannequin-model";
import { resolveWebtoonPresetMannequinJoints } from "./studio-webtoon-pose-mannequin-joints";

import type { CharacterFullBodyPosePreset } from "./studio-3d-advanced-poses-library";

export const STUDIO_WEBTOON_POSE_FIGURE_WIDTH = 64;
export const STUDIO_WEBTOON_POSE_FIGURE_HEIGHT = 88;
export const STUDIO_WEBTOON_POSE_FIGURE_HEAD_RADIUS = 6;

const SPEC = buildStudioMannequinSpec(STUDIO_MANNEQUIN_DEFAULT_BODY_PARAMS);
/** 선 굵기의 절반을 더한 여백. */
const MARGIN = 3;
/** 웅크린 포즈도 서 있는 포즈보다 크게 그리지 않는다(그림 단위/m). */
const MAX_SCALE = 44;
/** 이보다 짧게 보이는 팔다리나 몸통은 방향을 읽을 수 없다(실제 길이에 대한 비율). */
const READABLE_LENGTH = 0.35;
const TURN_STEP_DEG = 5;
const FRONT: StudioWebtoonPoseFigureView = { turnDeg: 0, downDeg: 0 };
/** 머리나 발을 보는 사람 쪽에 두고 누운 포즈를 보는 방향. */
const LYING: StudioWebtoonPoseFigureView = { turnDeg: 65, downDeg: 30 };
/** 어깨(골반)보다 평균 이만큼 뒤에 있으면 몸 뒤로 간 팔다리로 본다(m). */
const BEHIND_M = 0.12;

const LIMBS = [
  { upper: "leftUpperArm", lower: "leftLowerArm", end: "leftHand", root: "neck" },
  { upper: "rightUpperArm", lower: "rightLowerArm", end: "rightHand", root: "neck" },
  { upper: "leftUpperLeg", lower: "leftLowerLeg", end: "leftFoot", root: "pelvis" },
  { upper: "rightUpperLeg", lower: "rightLowerLeg", end: "rightFoot", root: "pelvis" },
] as const;

type BoneJoints = readonly [StudioMannequinJointId, StudioMannequinJointId];

const TORSO: BoneJoints = ["pelvis", "neck"];
const BONES: readonly BoneJoints[] = [
  TORSO,
  ...LIMBS.flatMap(({ upper, lower, end }) => [[upper, lower], [lower, end]] as const),
];

/** 정면(0, 0)에서 몸을 화면 왼쪽으로 돌린 각도와 위에서 내려다본 각도. */
export interface StudioWebtoonPoseFigureView {
  readonly turnDeg: number;
  readonly downDeg: number;
}

export interface StudioWebtoonPoseFigurePoint {
  readonly x: number;
  readonly y: number;
}

export interface StudioWebtoonPoseFigureBone {
  readonly from: StudioWebtoonPoseFigurePoint;
  readonly to: StudioWebtoonPoseFigurePoint;
}

export interface StudioWebtoonPoseFigureLimb {
  readonly kind: "arm" | "leg";
  /** 몸 뒤로 간 팔다리. */
  readonly behind: boolean;
  /** 어깨선 또는 골반선. */
  readonly girdle: StudioWebtoonPoseFigureBone;
  readonly upper: StudioWebtoonPoseFigureBone;
  readonly lower: StudioWebtoonPoseFigureBone;
}

export interface StudioWebtoonPoseFigure {
  readonly head: StudioWebtoonPoseFigurePoint;
  readonly torso: StudioWebtoonPoseFigureBone;
  readonly limbs: readonly StudioWebtoonPoseFigureLimb[];
  readonly view: StudioWebtoonPoseFigureView;
}

type FigureJoints = ReadonlyMap<StudioMannequinJointId | "headCenter", StudioMannequinVec3>;

function poseJoints(preset: CharacterFullBodyPosePreset): FigureJoints {
  const frames = computeStudioMannequinJointFrames(SPEC, {
    joints: resolveWebtoonPresetMannequinJoints(preset),
    pelvisOffset: [0, 0, 0],
  });
  const joints = new Map<StudioMannequinJointId | "headCenter", StudioMannequinVec3>();
  for (const [id, frame] of frames) joints.set(id, frame.position);
  const head = frames.get("head");
  if (head) {
    joints.set("headCenter", studioMannequinVecAdd(
      head.position,
      studioMannequinMat3Apply(head.rotation, [0, SPEC.headUnit / 2, 0]),
    ));
  }
  return joints;
}

function at(joints: FigureJoints, id: StudioMannequinJointId | "headCenter"): StudioMannequinVec3 {
  return joints.get(id) ?? [0, 0, 0];
}

/** 화면 오른쪽(캐릭터의 왼쪽) · 아래 · 보는 사람 쪽이 +다. */
function look([x, y, z]: StudioMannequinVec3, { turnDeg, downDeg }: StudioWebtoonPoseFigureView) {
  const [turn, down] = [(turnDeg * Math.PI) / 180, (downDeg * Math.PI) / 180];
  const toward = x * Math.sin(turn) + z * Math.cos(turn);
  return {
    x: x * Math.cos(turn) - z * Math.sin(turn),
    y: toward * Math.sin(down) - y * Math.cos(down),
    depth: toward * Math.cos(down) + y * Math.sin(down),
  };
}

/** 뼈가 얼마나 길게 보이는지(실제 길이에 대한 비율). */
function shownLength(joints: FigureJoints, [from, to]: BoneJoints, view: StudioWebtoonPoseFigureView): number {
  const [start, end] = [look(at(joints, from), view), look(at(joints, to), view)];
  const shown = Math.hypot(end.x - start.x, end.y - start.y);
  return shown / Math.hypot(shown, end.depth - start.depth);
}

/** 정면이 기본이다. 보는 사람 쪽으로 뻗어 점처럼 보이는 뼈가 있으면 읽힐 때까지만 돌린다. */
function readableView(joints: FigureJoints): StudioWebtoonPoseFigureView {
  if (shownLength(joints, TORSO, FRONT) < READABLE_LENGTH) return LYING;
  let best = { view: FRONT, shortest: 0 };
  for (let turnDeg = 0; turnDeg <= 90; turnDeg += TURN_STEP_DEG) {
    const view = { turnDeg, downDeg: 0 };
    const shortest = Math.min(...BONES.map((bone) => shownLength(joints, bone, view)));
    if (shortest >= READABLE_LENGTH) return view;
    if (shortest > best.shortest) best = { view, shortest };
  }
  return best.view;
}

export function drawStudioWebtoonPoseFigure(preset: CharacterFullBodyPosePreset): StudioWebtoonPoseFigure {
  const joints = poseJoints(preset);
  const view = readableView(joints);
  const seen = (id: StudioMannequinJointId | "headCenter") => look(at(joints, id), view);

  const head = seen("headCenter");
  const radius = STUDIO_WEBTOON_POSE_FIGURE_HEAD_RADIUS;
  const body = BONES.flat().map(seen);
  const bounds = (axis: "x" | "y") => {
    const ends = body.map((point) => point[axis]);
    return { min: Math.min(...ends), max: Math.max(...ends) };
  };
  // 머리는 크기가 정해진 원이라, 축척에 따라 그림 끝이 머리일 수도 팔다리일 수도 있다.
  const fit = (axis: "x" | "y", size: number) => {
    const { min, max } = bounds(axis);
    const room = size - MARGIN * 2;
    const besideHead = Math.max(max - head[axis], head[axis] - min);
    return Math.min(room / (max - min), (room - radius) / besideHead);
  };
  const scale = Math.min(
    MAX_SCALE,
    fit("x", STUDIO_WEBTOON_POSE_FIGURE_WIDTH),
    fit("y", STUDIO_WEBTOON_POSE_FIGURE_HEIGHT),
  );
  const center = (axis: "x" | "y", size: number) => {
    const { min, max } = bounds(axis);
    const low = Math.min(min * scale, head[axis] * scale - radius);
    const high = Math.max(max * scale, head[axis] * scale + radius);
    return (size - low - high) / 2;
  };
  const offsetX = center("x", STUDIO_WEBTOON_POSE_FIGURE_WIDTH);
  const offsetY = center("y", STUDIO_WEBTOON_POSE_FIGURE_HEIGHT);
  const place = (point: { readonly x: number; readonly y: number }): StudioWebtoonPoseFigurePoint => ({
    x: point.x * scale + offsetX,
    y: point.y * scale + offsetY,
  });
  const bone = (from: StudioMannequinJointId, to: StudioMannequinJointId): StudioWebtoonPoseFigureBone => ({
    from: place(seen(from)),
    to: place(seen(to)),
  });

  return {
    head: place(head),
    torso: bone("pelvis", "neck"),
    limbs: LIMBS.map(({ upper, lower, end, root }) => ({
      kind: root === "neck" ? "arm" : "leg",
      behind: (seen(upper).depth + 2 * seen(lower).depth + seen(end).depth) / 4 < seen(root).depth - BEHIND_M,
      girdle: bone(root, upper),
      upper: bone(upper, lower),
      lower: bone(lower, end),
    })),
    view,
  };
}
