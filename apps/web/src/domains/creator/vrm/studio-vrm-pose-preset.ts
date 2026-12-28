import type { StudioPosePreset } from "../studio-pose-presets";
import type { StudioVrmHandOnBody } from "./studio-vrm-hand-on-body";
import type { StudioVrmHandRest } from "./studio-vrm-hand-rest";
import type { StudioVrmHandsTogether } from "./studio-vrm-hands-together";
import type { VRMHumanBoneName } from "@pixiv/three-vrm";

export type Vec3 = readonly [number, number, number];
export type SideAwareDirection = {
  sideX: number;
  y: number;
  z?: number;
};
export type DirectionTarget = Vec3 | SideAwareDirection;
export type PoseBone = {
  direction?: DirectionTarget;
  rotation?: Vec3;
};
export type PoseBoneMap = Partial<Record<VRMHumanBoneName, PoseBone>>;

export type PosePreset = {
  id: string;
  label: string;
  tone: string;
  /** 뛰거나 나는 자세에서 몸의 가장 낮은 곳과 바닥 사이(m). 나머지 자세는 고를 때 캐릭터의 몸을 재서 바닥에 놓는다. */
  clearanceM?: number;
  /** 엉덩이 · 무릎 · 등을 바닥에 대는 자세. 고를 때 두 발과 손 · 머리를 캐릭터의 몸이 놓인 높이에 맞춘다. */
  bodyOnFloor?: boolean;
  /** 두 손이 서로 만나는 자세. 고를 때 캐릭터의 어깨너비와 손 크기에 맞춰 모은다. */
  handsTogether?: StudioVrmHandsTogether;
  /** 손을 얼굴 · 가슴 · 팔에 대는 자세. 고를 때 캐릭터의 몸에서 그 자리를 찾아 손을 댄다. */
  handsOnBody?: readonly StudioVrmHandOnBody[];
  /** 의자에 앉을 때 양손을 각 무릎 위에 얹는다. */
  handsInLap?: boolean;
  /** 손을 몸에 얹는 자세. 고를 때 적힌 자리에서 손이 살갗을 뚫거나 뜨지 않게만 옮긴다. */
  handsRest?: readonly StudioVrmHandRest[];
  handStyles?: StudioPosePreset["handStyles"];
  bones: PoseBoneMap;
};
