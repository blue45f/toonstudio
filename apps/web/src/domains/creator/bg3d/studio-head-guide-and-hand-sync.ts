/**
 * 3D 두상 얼굴 비율 가이드 · 두상 직접 텍스처 페인트 브러시 연계 · 다중 3D 손 모델 동시 포징 동기화 엔진.
 */
import { STUDIO_BG3D_FACE_GUIDE_VIEWBOX } from "./studio-bg3d-face-guide";
import type { StudioBg3dGlbPaintTargetInfo } from "./studio-bg3d-glb-texture-paint";
import type { StudioBg3dTexturePaintBrush, StudioBg3dTexturePaintStroke } from "./studio-bg3d-texture-paint";
import { applyStagePose, editableStageCharacter, resolveStageHandSupport } from "./studio-stage-character-controls";
import { buildStageHandFingerJointOverrides } from "./studio-stage-proportion-ik-rig";
import type { StageJointDescriptorLike } from "./studio-stage-pose-presets";
import type { StudioUnifiedStageHostLike } from "./studio-unified-stage-inspector-types";
import { createStudioVrmHandPose, type StudioVrmHandPoseType, type StudioVrmHandRotations } from "../vrm/studio-vrm-hand-poses";

import { resolveJosa } from "@/shared/lib/resolve-josa";

export type FacialGuideProportionStyle = "standard-thirds" | "anime-webtoon" | "chibi-sd";
export type MultiHandGripPresetId = "phone-grip" | "coffee-cup" | "sword-hilt" | "guitar-neck" | "fist" | "open-hand";
export type MultiHandSyncMode = "mirrored" | "parallel";

export interface FacialProportionGuideLine {
  readonly id: "hairline" | "brow" | "eye" | "nose" | "mouth" | "chin";
  readonly labelKo: string;
  readonly labelEn: string;
  readonly ratio01: number;
  readonly yPx: number;
}

export interface FacialProportionGridPlan {
  readonly style: FacialGuideProportionStyle;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly midlineX: number;
  readonly horizontalLines: readonly FacialProportionGuideLine[];
  readonly eyeSockets: readonly { readonly id: "left" | "right"; readonly cx: number; readonly cy: number; readonly rx: number; readonly ry: number }[];
}

export interface HeadPaintBrushPreset {
  readonly id: string;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly brush: StudioBg3dTexturePaintBrush;
}

export interface MultiHandGripPreset {
  readonly id: MultiHandGripPresetId;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly vrmHandPose: StudioVrmHandPoseType;
  readonly mannequinPresetId: string;
  readonly curl01: number;
  readonly spread01: number;
  readonly thumbOpposition01: number;
  readonly keepIndexExtended?: boolean;
}

const STYLE_RATIOS: Readonly<Record<FacialGuideProportionStyle, {
  readonly labelKo: string; readonly labelEn: string;
  readonly lines: readonly [number, number, number, number, number, number];
  readonly eyeRx: number; readonly eyeRy: number;
}>> = Object.freeze({
  "standard-thirds": { labelKo: "표준 3등분", labelEn: "Standard 3-Thirds", lines: [0.16, 0.32, 0.40, 0.56, 0.72, 0.90], eyeRx: 14, eyeRy: 9 },
  "anime-webtoon": { labelKo: "웹툰·애니", labelEn: "Webtoon Proportions", lines: [0.15, 0.34, 0.47, 0.63, 0.75, 0.91], eyeRx: 17, eyeRy: 13 },
  "chibi-sd": { labelKo: "데포르메 SD", labelEn: "Chibi SD", lines: [0.14, 0.36, 0.53, 0.67, 0.78, 0.91], eyeRx: 20, eyeRy: 16 },
});

const LINE_META: readonly { readonly id: FacialProportionGuideLine["id"]; readonly labelKo: string; readonly labelEn: string }[] = [
  { id: "hairline", labelKo: "이마선", labelEn: "Hairline" },
  { id: "brow", labelKo: "눈썹", labelEn: "Brow" },
  { id: "eye", labelKo: "눈", labelEn: "Eye Line" },
  { id: "nose", labelKo: "코", labelEn: "Nose" },
  { id: "mouth", labelKo: "입", labelEn: "Mouth" },
  { id: "chin", labelKo: "턱선", labelEn: "Chin" },
];

/** 이마·눈썹·눈·코·입·턱선 및 정중선 비율 격자를 생성한다. */
export function buildFacialProportionGrid(style: FacialGuideProportionStyle = "standard-thirds"): FacialProportionGridPlan {
  const cfg = STYLE_RATIOS[style] ?? STYLE_RATIOS["standard-thirds"];
  const { width, height } = STUDIO_BG3D_FACE_GUIDE_VIEWBOX;
  const horizontalLines = LINE_META.map((meta, idx) => {
    const ratio01 = cfg.lines[idx] ?? 0.5;
    return { ...meta, ratio01, yPx: Math.round(ratio01 * height * 10) / 10 };
  });
  const eyeY = horizontalLines[2]?.yPx ?? height * 0.42;
  return {
    style,
    labelKo: cfg.labelKo,
    labelEn: cfg.labelEn,
    midlineX: width / 2,
    horizontalLines,
    eyeSockets: [
      { id: "left", cx: width * 0.35, cy: eyeY, rx: cfg.eyeRx, ry: cfg.eyeRy },
      { id: "right", cx: width * 0.65, cy: eyeY, rx: cfg.eyeRx, ry: cfg.eyeRy },
    ],
  };
}

/** 3D 두상 얼굴 가이드와 연계해 바로 쓰는 텍스처 페인트 브러시 프리셋. */
export const HEAD_PAINT_BRUSH_PRESETS: readonly HeadPaintBrushPreset[] = Object.freeze([
  { id: "eyeliner", labelKo: "아이라인·눈동자", labelEn: "Eye Liner", brush: { color: "#111827", size: 0.025, opacity: 0.95 } },
  { id: "blush", labelKo: "볼 홍조", labelEn: "Cheek Blush", brush: { color: "#e11d48", size: 0.09, opacity: 0.35 } },
  { id: "lip-tint", labelKo: "입술 틴트", labelEn: "Lip Tint", brush: { color: "#f97316", size: 0.04, opacity: 0.7 } },
  { id: "skin-shade", labelKo: "코·턱 음영", labelEn: "Nose & Jaw Shade", brush: { color: "#c2957a", size: 0.065, opacity: 0.3 } },
]);

/** 텍스처 UV 획을 정중선(u=0.5) 기준으로 좌우 대칭 복제한다. */
export function mirrorHeadPaintStrokeAcrossMidline(stroke: StudioBg3dTexturePaintStroke): StudioBg3dTexturePaintStroke {
  return {
    ...stroke,
    points: stroke.points.map((pt) => [Math.max(0, Math.min(1, Number((1 - pt[0]).toFixed(4)))), pt[1]] as const),
  };
}

/** 3D 두상 모델/스킨 대상에 맞는 텍스처 페인트 안내를 반환한다. */
export function resolveHeadTexturePaintHint(
  target: StudioBg3dGlbPaintTargetInfo | null | undefined,
  modelName?: string,
): { readonly isHeadOrSkin: boolean; readonly noteKo: string; readonly noteEn: string } {
  const isHead = Boolean(target?.skinned || /head|두상|얼굴|캐릭터|lumi|루미|에리카|로버트/iu.test(modelName ?? ""));
  return isHead
    ? { isHeadOrSkin: true, noteKo: "두상·스킨 정중선 가이드가 연결됐어요. 얼굴 브러시로 눈·볼·입을 바로 칠할 수 있어요.", noteEn: "Facial proportion guide linked to skin UV paint." }
    : { isHeadOrSkin: false, noteKo: "일반 모델 텍스처 대상이에요. 두상 가이드 참고용으로 켜고 그릴 수 있어요.", noteEn: "General GLB texture target with optional facial guide." };
}

/** 6종 웹툰 손가락 파지 프리셋 (스마트폰·커피·검·기타·주먹·펼친 손). */
export const HAND_QUICK_GRIP_PRESETS: readonly MultiHandGripPreset[] = Object.freeze([
  { id: "phone-grip", labelKo: "스마트폰 잡기", labelEn: "Smartphone Grip", vrmHandPose: "phoneGrip", mannequinPresetId: "phone", curl01: 0.56, spread01: 0.08, thumbOpposition01: 0.64 },
  { id: "coffee-cup", labelKo: "커피 컵", labelEn: "Coffee Cup", vrmHandPose: "cupGrip", mannequinPresetId: "ball", curl01: 0.48, spread01: 0.05, thumbOpposition01: 0.52 },
  { id: "sword-hilt", labelKo: "검 자루", labelEn: "Sword Hilt", vrmHandPose: "holding", mannequinPresetId: "sword", curl01: 0.84, spread01: -0.06, thumbOpposition01: 0.85 },
  { id: "guitar-neck", labelKo: "기타 넥", labelEn: "Guitar Neck", vrmHandPose: "holding", mannequinPresetId: "grab", curl01: 0.68, spread01: 0.14, thumbOpposition01: 0.72 },
  { id: "fist", labelKo: "주먹", labelEn: "Fist", vrmHandPose: "fist", mannequinPresetId: "fist", curl01: 0.95, spread01: -0.15, thumbOpposition01: 0.9 },
  { id: "open-hand", labelKo: "펼친 손", labelEn: "Open Hand", vrmHandPose: "open", mannequinPresetId: "open", curl01: 0.02, spread01: 0.9, thumbOpposition01: 0.05 },
]);

export interface MultiHandSyncTargetInput {
  readonly actorId: string;
  readonly actorLabel?: string;
  readonly side: "left" | "right" | "both";
  readonly joints?: readonly StageJointDescriptorLike[];
}

export interface MultiHandSyncedTargetPlan {
  readonly actorId: string;
  readonly side: "left" | "right" | "both";
  readonly effectivePose: StudioVrmHandPoseType;
  readonly vrmLeftRotations: StudioVrmHandRotations;
  readonly vrmRightRotations: StudioVrmHandRotations;
  readonly stageJointOverrides: readonly { readonly jointKey: string; readonly rotation: readonly [number, number, number, number] }[];
}

/** 다중 3D 손 모델(주인공·상대·스테이지 다인물)에 동일한 손 파지 포즈를 동시 동기화한다. */
export function syncMultiHandPoseTargets(input: {
  readonly presetId: MultiHandGripPresetId;
  readonly targets: readonly MultiHandSyncTargetInput[];
  readonly syncMode?: MultiHandSyncMode;
}): {
  readonly preset: MultiHandGripPreset;
  readonly syncMode: MultiHandSyncMode;
  readonly plans: readonly MultiHandSyncedTargetPlan[];
  readonly syncedActorCount: number;
  readonly summaryKo: string;
  readonly summaryEn: string;
} {
  const preset = HAND_QUICK_GRIP_PRESETS.find((item) => item.id === input.presetId) ?? HAND_QUICK_GRIP_PRESETS[0]!;
  const syncMode = input.syncMode ?? "mirrored";
  const plans: MultiHandSyncedTargetPlan[] = input.targets.map((target) => {
    const vrmLeftRotations = target.side === "right" ? {} : createStudioVrmHandPose("left", preset.vrmHandPose);
    const vrmRightRotations = target.side === "left" ? {} : createStudioVrmHandPose("right", preset.vrmHandPose);
    const stageJointOverrides = target.joints && target.joints.length > 0
      ? buildStageHandFingerJointOverrides(target.joints, {
          curl01: preset.curl01,
          spread01: syncMode === "mirrored" ? preset.spread01 : Math.abs(preset.spread01),
          thumbOpposition01: preset.thumbOpposition01,
          side: target.side,
          keepIndexExtended: preset.keepIndexExtended,
        })
      : [];
    return { actorId: target.actorId, side: target.side, effectivePose: preset.vrmHandPose, vrmLeftRotations, vrmRightRotations, stageJointOverrides };
  });
  const modeKo = syncMode === "mirrored" ? "대칭" : "동일";
  const modeEn = syncMode === "mirrored" ? "mirrored" : "parallel";
  return {
    preset,
    syncMode,
    plans,
    syncedActorCount: plans.length,
    summaryKo: resolveJosa(`${plans.length}개 손 대상에 “${preset.labelKo}” (${modeKo} 동기화)을(를) 적용했어요.`),
    summaryEn: `Synced "${preset.labelEn}" (${modeEn}) across ${plans.length} hand target(s).`,
  };
}

/** 다른 출연진의 관절 키가 선택 모델과 같다는 보장이 없으므로 현재 인물만 변경한다. */
export function applyMultiHandSyncToStageHost(
  host: StudioUnifiedStageHostLike,
  presetId: MultiHandGripPresetId,
  side: "left" | "right" | "both" = "both",
  syncMode: MultiHandSyncMode = "mirrored",
) {
  const joints = host.selectedModelJoints ?? [];
  const actor = editableStageCharacter(host);
  const targets = actor && resolveStageHandSupport(joints)[side]
    ? [{ actorId: actor.id, actorLabel: actor.name, side, joints }] : [];
  const synced = syncMultiHandPoseTargets({ presetId, targets, syncMode });
  const plan = synced.plans[0];
  if (plan && plan.stageJointOverrides.length) {
    const keys = new Set(plan.stageJointOverrides.map(item => item.jointKey));
    if (applyStagePose(host, plan.actorId, current => ({
      joints: [...current.joints.filter(item => !keys.has(item.jointKey)), ...plan.stageJointOverrides],
    }))) return {
      ...synced,
      summaryKo: `${actor?.name || "선택한 인물"} · ${synced.preset.labelKo} 포즈를 적용했어요.`,
      summaryEn: `Applied “${synced.preset.labelEn}” to the selected character.`,
    };
  }
  return {
    ...synced, plans: [], syncedActorCount: 0,
    summaryKo: "손 포즈를 바꾸지 않았어요. 선택한 인물의 잠금과 손가락 관절을 확인해 주세요.",
    summaryEn: "Hand pose unchanged. Check the character’s lock and finger joints.",
  };
}
