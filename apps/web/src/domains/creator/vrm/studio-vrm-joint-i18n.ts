/**
 * 관절 이름과 관절 조작 구역(직접 조작 · 미세 조정 · 3D 핸들)의 ko/en 사전. 구역이 평가될 때 동기 등록한다.
 *
 * 관절 이름의 한국어 정본은 `BONE_LABELS`, 3D 핸들의 짧은 이름은 `STUDIO_VRM_JOINT_HANDLE_DEFINITIONS`다. 영어는 기계 번역의
 * 원문으로도 올려 나머지 언어가 영어에서 번역되게 한다.
 */
import { useMemo } from "react";

import {
  registerI18nEnglishSourceEntries,
  registerI18nLocaleEntries,
  translateNow,
  useI18n,
  useT,
} from "@/shared/lib/i18n";

import {
  STUDIO_VRM_JOINT_HANDLE_DEFINITIONS,
  type StudioVrmJointHandleDefinition,
} from "./studio-vrm-joint-handle-definitions";
import {
  STUDIO_VRM_JOINT_LIMIT_PROXIMITY_LABELS,
  type StudioVrmJointLimitProximitySeverity,
} from "./studio-vrm-joint-limit-proximity";
import {
  BONE_CATEGORIES,
  BONE_LABELS,
  STUDIO_VRM_IK_AXIS_LOCKS,
  STUDIO_VRM_IK_DRAG_MODES,
} from "./studio-vrm-poser-catalogs";

import type { StudioVrmIkAxisLock, StudioVrmIkDragMode } from "./StudioVrmJointHandles";

type Translate = ReturnType<typeof useT>;

export const studioVrmJointNameKey = (bone: string) => `studio.vrmJoint.bones.${bone}`;
export const studioVrmJointHandleNameKey = (bone: string) => `studio.vrmJoint.handles.${bone}`;
export const studioVrmJointCategoryKey = (id: string) => `studio.vrmJoint.categories.${id}`;
export const studioVrmIkDragModeKey = (id: StudioVrmIkDragMode, field: "name" | "hint") => `studio.vrmJoint.dragModes.${id}.${field}`;
export const studioVrmIkAxisLockKey = (id: StudioVrmIkAxisLock, field: "name" | "hint") => `studio.vrmJoint.axisLocks.${id}.${field}`;

/** 상태 문구처럼 화면 밖에서 만드는 글에 넣는 관절 이름. 모르는 관절은 id를 그대로 돌려준다. */
export function studioVrmJointName(bone: string): string {
  return translateNow(studioVrmJointNameKey(bone), BONE_LABELS[bone] ?? bone);
}

const BODY_JOINTS_EN: Readonly<Record<string, string>> = {
  hips: "Hips",
  head: "Head",
  neck: "Neck",
  spine: "Spine",
  chest: "Chest",
  upperChest: "Upper chest",
  leftEye: "Left eye",
  rightEye: "Right eye",
  jaw: "Jaw",
  leftShoulder: "Left collarbone (L Shoulder)",
  rightShoulder: "Right collarbone (R Shoulder)",
  leftUpperArm: "Left shoulder (L Upper Arm)",
  rightUpperArm: "Right shoulder (R Upper Arm)",
  leftLowerArm: "Left elbow (L Lower Arm)",
  rightLowerArm: "Right elbow (R Lower Arm)",
  leftHand: "Left wrist (L Hand)",
  rightHand: "Right wrist (R Hand)",
  leftUpperLeg: "Left hip joint (L Upper Leg)",
  rightUpperLeg: "Right hip joint (R Upper Leg)",
  leftLowerLeg: "Left knee (L Lower Leg)",
  rightLowerLeg: "Right knee (R Lower Leg)",
  leftFoot: "Left ankle (L Foot)",
  rightFoot: "Right ankle (R Foot)",
  leftToes: "Left toes",
  rightToes: "Right toes",
};
const CATEGORIES_EN: Readonly<Record<string, string>> = {
  head: "Head/Neck",
  gaze: "Eyes/Jaw",
  torso: "Hips/Torso",
  rightArm: "Right arm",
  leftArm: "Left arm",
  rightLeg: "Right leg",
  leftLeg: "Left leg",
  leftFingers: "Left fingers",
  rightFingers: "Right fingers",
};
const DRAG_MODES_EN: Readonly<Record<StudioVrmIkDragMode, readonly [name: string, hint: string]>> = {
  screen: ["Screen", "Moves on a plane parallel to the screen"],
  depth: ["Depth", "Drag up to move away, down to come closer"],
};
const AXIS_LOCKS_EN: Readonly<Record<StudioVrmIkAxisLock, readonly [name: string, hint: string]>> = {
  free: ["Free", "No axis limit"],
  x: ["X", "X axis only"],
  y: ["Y", "Y axis only"],
  z: ["Z", "Z axis only"],
};

/** 손가락 마디의 id는 그대로 영어 이름이다: `leftIndexProximal` → Left index proximal. */
const fingerJointEnglish = (bone: string) => {
  const words = bone.replace(/([A-Z])/gu, " $1").toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
};
const jointEnglish = (bone: string) => BODY_JOINTS_EN[bone] ?? fingerJointEnglish(bone);

registerI18nLocaleEntries("ko", {
  "studio.vrmJoint.control.title": "직접 관절 조작 · 손발 IK",
  "studio.vrmJoint.control.hint": "원형 관절은 끌어서 직접 회전하고, 손·발 마름모는 IK 위치, 주황색 P는 굽힘 방향을 조절해요. 우클릭·길게 누르기로 잠글 수 있어요.",
  "studio.vrmJoint.control.on": "핸들 켜짐",
  "studio.vrmJoint.control.off": "핸들 꺼짐",
  "studio.vrmJoint.control.dragMode": "이동 방식",
  "studio.vrmJoint.control.dragModeLabel": "IK 핸들 이동 방식",
  "studio.vrmJoint.control.axisLock": "축 제한",
  "studio.vrmJoint.control.axisLockLabel": "관절·IK 축 제한",
  "studio.vrmJoint.control.screenChosen": "화면 이동 · 현재 화면과 나란한 평면에서 움직여요.",
  "studio.vrmJoint.control.depthChosen": "깊이 이동 · 위로 끌면 멀리, 아래로 끌면 가까이 이동해요.",
  "studio.vrmJoint.control.axisChosen": "관절 회전은 로컬 축, 손·발 IK는 장면 축 기준의 {mode} 모드예요.",
  "studio.vrmJoint.control.blocked": "실시간 추적 또는 대기 애니메이션을 끄면 관절 핸들을 편집할 수 있어요.",
  "studio.vrmJoint.fine.title": "관절 미세 조정 (Manual Pose)",
  "studio.vrmJoint.fine.syncHint": "방향 기반 프리셋을 현재 보이는 회전값으로 변환하면 슬라이더와 관절 핸들이 정확히 이어져요.",
  "studio.vrmJoint.fine.sync": "현재 자세 동기화",
  "studio.vrmJoint.fine.limits": "관절 안전 범위",
  "studio.vrmJoint.fine.limitsHint": "과회전 방지 · 필요 시 해제",
  "studio.vrmJoint.fine.points": "3D 관절 점 선택",
  "studio.vrmJoint.fine.pointsHint": "뷰포트에서 관절을 눌러 바로 찾기",
  "studio.vrmJoint.fine.wrists": "손목 IK 드래그",
  "studio.vrmJoint.fine.wristsHint": "초록 손목 점을 화면 평면에서 이동",
  "studio.vrmJoint.fine.pointsGuide": "파랑은 선택, 초록 손목은 IK 드래그, 주황은 잠금, 강조색은 현재 선택이에요. 관절 점은 최종 PNG에 포함되지 않아요.",
  "studio.vrmJoint.fine.naturalize": "포즈 자연스럽게",
  "studio.vrmJoint.fine.naturalizeHint": "현재 보이는 자세를 유지하면서 척추, 어깨, 손목의 과도한 꺾임만 완화해요.",
  "studio.vrmJoint.fine.balance": "발 접지·균형 맞춤",
  "studio.vrmJoint.fine.balanceHint": "양발 바닥 높이를 맞추고 상체 무게중심을 두 발의 지지 영역 안쪽으로 보정해요.",
  "studio.vrmJoint.fine.mirrorArms": "팔만 반전",
  "studio.vrmJoint.fine.mirrorLegs": "다리만 반전",
  "studio.vrmJoint.fine.straighten": "상체·목 펴기",
  "studio.vrmJoint.fine.lock": "잠금",
  "studio.vrmJoint.fine.unlock": "잠금 해제",
  "studio.vrmJoint.fine.reset": "초기화",
  "studio.vrmJoint.fine.bend": "앞/뒤:",
  "studio.vrmJoint.fine.bendLabel": "{joint} 앞뒤 회전",
  "studio.vrmJoint.fine.twist": "뒤틀기:",
  "studio.vrmJoint.fine.twistLabel": "{joint} 뒤틀기 회전",
  "studio.vrmJoint.fine.side": "안/밖:",
  "studio.vrmJoint.fine.sideLabel": "{joint} 안팎 회전",
  "studio.vrmJoint.fine.height": "캐릭터 높이 조정 (Y-Offset)",
  "studio.vrmJoint.fine.resetPreset": "현재 프리셋 포즈로 재설정",
  "studio.vrmJoint.fine.resetMaterial": "범용 소재 목록에서 다시 적용",
  "studio.vrmJoint.handle.rotation": "{joint} 관절 미세 조정",
  "studio.vrmJoint.handle.rotationLocked": "{joint} 관절 잠금됨",
  "studio.vrmJoint.handle.rotationHint": "{joint}: 끌어서 미세 조정 · Shift 정밀 조정 · {axis} · 우클릭 또는 길게 눌러 잠금",
  "studio.vrmJoint.handle.rotationTag": "{joint} · 미세 조정",
  "studio.vrmJoint.handle.lockedHint": "{joint}: 잠김 · 우클릭 또는 길게 눌러 잠금 해제",
  "studio.vrmJoint.handle.lockedTag": "{joint} · 잠금",
  "studio.vrmJoint.handle.freeRotation": "자유 회전",
  "studio.vrmJoint.handle.localAxis": "로컬 {axis}축",
  "studio.vrmJoint.handle.target": "{joint} 관절 IK 목표 이동",
  "studio.vrmJoint.handle.targetLocked": "{joint} 관절 IK 목표 이동 잠금됨",
  "studio.vrmJoint.handle.targetHint": "{joint} 목표: {mode} · {axis} · 우클릭 또는 길게 눌러 잠금",
  "studio.vrmJoint.handle.pole": "{joint} IK 폴 방향 이동",
  "studio.vrmJoint.handle.poleLocked": "{joint} IK 폴 방향 이동 잠금됨",
  "studio.vrmJoint.handle.poleHint": "{joint} 폴: {mode} · {axis} · 우클릭 또는 길게 눌러 잠금",
  "studio.vrmJoint.handle.onScreen": "화면 평면 이동",
  "studio.vrmJoint.handle.inDepth": "깊이 이동",
  "studio.vrmJoint.handle.freeAxis": "자유 축",
  "studio.vrmJoint.handle.axisOnly": "{axis}축 제한",
  "studio.vrmJoint.handle.near": STUDIO_VRM_JOINT_LIMIT_PROXIMITY_LABELS.near,
  "studio.vrmJoint.handle.at": STUDIO_VRM_JOINT_LIMIT_PROXIMITY_LABELS.at,
  ...Object.fromEntries(BONE_CATEGORIES.map(({ id, label }) => [studioVrmJointCategoryKey(id), label])),
  ...Object.fromEntries(STUDIO_VRM_IK_DRAG_MODES.flatMap(({ id, label, description }) => [
    [studioVrmIkDragModeKey(id, "name"), label], [studioVrmIkDragModeKey(id, "hint"), description],
  ])),
  ...Object.fromEntries(STUDIO_VRM_IK_AXIS_LOCKS.flatMap(({ id, label, description }) => [
    [studioVrmIkAxisLockKey(id, "name"), label], [studioVrmIkAxisLockKey(id, "hint"), description],
  ])),
  ...Object.fromEntries(Object.entries(BONE_LABELS).map(([bone, label]) => [studioVrmJointNameKey(bone), label])),
  ...Object.fromEntries(STUDIO_VRM_JOINT_HANDLE_DEFINITIONS.map(({ bone, label }) => [studioVrmJointHandleNameKey(bone), label])),
});

registerI18nEnglishSourceEntries({
  "studio.vrmJoint.control.title": "Direct joint control · Hand and foot IK",
  "studio.vrmJoint.control.hint": "Drag a round joint to rotate it. Diamonds on the hands and feet move their IK position, and the orange P sets the bend direction. Right-click or press and hold to lock.",
  "studio.vrmJoint.control.on": "Handles on",
  "studio.vrmJoint.control.off": "Handles off",
  "studio.vrmJoint.control.dragMode": "Movement",
  "studio.vrmJoint.control.dragModeLabel": "How IK handles move",
  "studio.vrmJoint.control.axisLock": "Axis limit",
  "studio.vrmJoint.control.axisLockLabel": "Joint and IK axis limit",
  "studio.vrmJoint.control.screenChosen": "Screen move · Moves on a plane parallel to the current screen.",
  "studio.vrmJoint.control.depthChosen": "Depth move · Drag up to move farther, down to move closer.",
  "studio.vrmJoint.control.axisChosen": "Joint rotation uses local axes, and hand and foot IK uses the scene axes. Current mode: {mode}.",
  "studio.vrmJoint.control.blocked": "Turn off live tracking or the idle animation to edit the joint handles.",
  "studio.vrmJoint.fine.title": "Fine-tune joints (Manual Pose)",
  "studio.vrmJoint.fine.syncHint": "Converting a direction-based preset into the rotations on screen lines up the sliders and the joint handles exactly.",
  "studio.vrmJoint.fine.sync": "Sync this pose",
  "studio.vrmJoint.fine.limits": "Safe joint range",
  "studio.vrmJoint.fine.limitsHint": "Prevents over-rotation · Turn off if needed",
  "studio.vrmJoint.fine.points": "Pick joints in 3D",
  "studio.vrmJoint.fine.pointsHint": "Press a joint in the view to find it",
  "studio.vrmJoint.fine.wrists": "Drag wrists with IK",
  "studio.vrmJoint.fine.wristsHint": "Move the green wrist dots on the screen plane",
  "studio.vrmJoint.fine.pointsGuide": "Blue dots can be picked, green wrists can be dragged with IK, orange dots are locked, and the accent color marks the current selection. Joint dots are not included in the final PNG.",
  "studio.vrmJoint.fine.naturalize": "Smooth the pose",
  "studio.vrmJoint.fine.naturalizeHint": "Keeps the pose on screen and eases only the excessive bends of the spine, shoulders, and wrists.",
  "studio.vrmJoint.fine.balance": "Plant the feet and balance",
  "studio.vrmJoint.fine.balanceHint": "Levels both feet with the floor and brings the weight of the upper body inside the area the feet support.",
  "studio.vrmJoint.fine.mirrorArms": "Mirror arms only",
  "studio.vrmJoint.fine.mirrorLegs": "Mirror legs only",
  "studio.vrmJoint.fine.straighten": "Straighten the torso and neck",
  "studio.vrmJoint.fine.lock": "Lock",
  "studio.vrmJoint.fine.unlock": "Unlock",
  "studio.vrmJoint.fine.reset": "Reset",
  "studio.vrmJoint.fine.bend": "Front/back:",
  "studio.vrmJoint.fine.bendLabel": "{joint}: rotate front and back",
  "studio.vrmJoint.fine.twist": "Twist:",
  "studio.vrmJoint.fine.twistLabel": "{joint}: twist",
  "studio.vrmJoint.fine.side": "In/out:",
  "studio.vrmJoint.fine.sideLabel": "{joint}: rotate in and out",
  "studio.vrmJoint.fine.height": "Character height (Y-Offset)",
  "studio.vrmJoint.fine.resetPreset": "Reset to the current preset pose",
  "studio.vrmJoint.fine.resetMaterial": "Apply again from the shared pose materials",
  "studio.vrmJoint.handle.rotation": "{joint}: fine-tune the joint",
  "studio.vrmJoint.handle.rotationLocked": "{joint}: joint locked",
  "studio.vrmJoint.handle.rotationHint": "{joint}: Drag to fine-tune · Shift for precision · {axis} · Right-click or press and hold to lock",
  "studio.vrmJoint.handle.rotationTag": "{joint} · Fine-tune",
  "studio.vrmJoint.handle.lockedHint": "{joint}: Locked · Right-click or press and hold to unlock",
  "studio.vrmJoint.handle.lockedTag": "{joint} · Locked",
  "studio.vrmJoint.handle.freeRotation": "Free rotation",
  "studio.vrmJoint.handle.localAxis": "Local {axis} axis",
  "studio.vrmJoint.handle.target": "{joint}: move the IK target",
  "studio.vrmJoint.handle.targetLocked": "{joint}: move the IK target (locked)",
  "studio.vrmJoint.handle.targetHint": "{joint} target: {mode} · {axis} · Right-click or press and hold to lock",
  "studio.vrmJoint.handle.pole": "{joint}: move the IK pole direction",
  "studio.vrmJoint.handle.poleLocked": "{joint}: move the IK pole direction (locked)",
  "studio.vrmJoint.handle.poleHint": "{joint} pole: {mode} · {axis} · Right-click or press and hold to lock",
  "studio.vrmJoint.handle.onScreen": "Moves on the screen plane",
  "studio.vrmJoint.handle.inDepth": "Moves in depth",
  "studio.vrmJoint.handle.freeAxis": "Free axis",
  "studio.vrmJoint.handle.axisOnly": "{axis} axis only",
  "studio.vrmJoint.handle.near": "Close to the joint limit",
  "studio.vrmJoint.handle.at": "At the joint limit",
  ...Object.fromEntries(BONE_CATEGORIES.map(({ id }) => [studioVrmJointCategoryKey(id), CATEGORIES_EN[id] ?? id])),
  ...Object.fromEntries(STUDIO_VRM_IK_DRAG_MODES.flatMap(({ id }) => [
    [studioVrmIkDragModeKey(id, "name"), DRAG_MODES_EN[id][0]], [studioVrmIkDragModeKey(id, "hint"), DRAG_MODES_EN[id][1]],
  ])),
  ...Object.fromEntries(STUDIO_VRM_IK_AXIS_LOCKS.flatMap(({ id }) => [
    [studioVrmIkAxisLockKey(id, "name"), AXIS_LOCKS_EN[id][0]], [studioVrmIkAxisLockKey(id, "hint"), AXIS_LOCKS_EN[id][1]],
  ])),
  ...Object.fromEntries(Object.keys(BONE_LABELS).map((bone) => [studioVrmJointNameKey(bone), jointEnglish(bone)])),
  // 핸들은 화면 위 좁은 자리라 괄호 속 리그 이름을 뺀다.
  ...Object.fromEntries(STUDIO_VRM_JOINT_HANDLE_DEFINITIONS.map(({ bone }) => [
    studioVrmJointHandleNameKey(bone), jointEnglish(bone).replace(/ \(.+\)$/u, ""),
  ])),
});

type HandleJoint = Pick<StudioVrmJointHandleDefinition, "bone" | "label">;

function createHandleText(t: Translate) {
  const nameOf = ({ bone, label }: HandleJoint) => t(studioVrmJointHandleNameKey(bone), label);
  return {
    /** 원형 관절 핸들: 읽어 주는 이름, 도움말, 고른 관절 위에 뜨는 이름표. */
    rotation(joint: HandleJoint, { locked, limit, axisLock }: {
      readonly locked: boolean;
      readonly limit: StudioVrmJointLimitProximitySeverity | undefined;
      readonly axisLock: StudioVrmIkAxisLock;
    }) {
      const name = nameOf(joint);
      const suffix = limit ? ` · ${t(`studio.vrmJoint.handle.${limit}`)}` : "";
      const axis = axisLock === "free"
        ? t("studio.vrmJoint.handle.freeRotation")
        : t("studio.vrmJoint.handle.localAxis", { axis: axisLock.toUpperCase() });
      return {
        label: `${t(locked ? "studio.vrmJoint.handle.rotationLocked" : "studio.vrmJoint.handle.rotation", { joint: name })}${suffix}`,
        title: `${t(locked ? "studio.vrmJoint.handle.lockedHint" : "studio.vrmJoint.handle.rotationHint", { joint: name, axis })}${suffix}`,
        tag: `${t(locked ? "studio.vrmJoint.handle.lockedTag" : "studio.vrmJoint.handle.rotationTag", { joint: name })}${suffix}`,
      };
    },
    /** 손·발의 IK 목표와 굽힘 방향(폴) 핸들. */
    ik(joint: HandleJoint, { pole, locked, dragMode, axisLock }: {
      readonly pole: boolean;
      readonly locked: boolean;
      readonly dragMode: StudioVrmIkDragMode;
      readonly axisLock: StudioVrmIkAxisLock;
    }) {
      const name = nameOf(joint);
      const kind = pole ? "pole" : "target";
      return {
        label: t(`studio.vrmJoint.handle.${kind}${locked ? "Locked" : ""}`, { joint: name }),
        title: locked
          ? t("studio.vrmJoint.handle.lockedHint", { joint: name })
          : t(`studio.vrmJoint.handle.${kind}Hint`, {
            joint: name,
            mode: t(dragMode === "screen" ? "studio.vrmJoint.handle.onScreen" : "studio.vrmJoint.handle.inDepth"),
            axis: axisLock === "free"
              ? t("studio.vrmJoint.handle.freeAxis")
              : t("studio.vrmJoint.handle.axisOnly", { axis: axisLock.toUpperCase() }),
          }),
      };
    },
  };
}

export type StudioVrmJointHandleText = ReturnType<typeof createHandleText>;

/**
 * 3D 핸들이 쓰는 문구. 언어나 번역 묶음이 바뀔 때만 새로 만들어, 끄는 동안 핸들이 문구 때문에 다시 그려지지 않는다.
 * React Compiler가 이 훅을 기억하면 늦게 도착한 번역을 놓치므로 끈다.
 */
export function useStudioVrmJointHandleText(): StudioVrmJointHandleText {
  "use no memo";
  const t = useT();
  const revision = useI18n((state) => state.translationBundleRevision);
  return useMemo(() => ({ revision, ...createHandleText(t) }), [t, revision]);
}
