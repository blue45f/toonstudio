/**
 * Studio VRM 포저의 순수 조회·서식·포즈 수학 헬퍼.
 * `StudioVrmPoser.tsx`에서 그대로 옮겨온 모듈 스코프 함수들이다(동작 동일).
 * React·상태 의존이 없어 단위 테스트에서 그대로 부를 수 있다.
 */
import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";

import { planStudio3dInsertCaptureSize } from "../scene-3d/studio-3d-insert-capture-plan";
import { EXTRA_POSE_PRESETS, NATURAL_IDLE_POSES, pickNaturalIdlePose, POSER_FINGER_BONES } from "../studio-pose-presets";
import { isStudioHumanoidBoneName } from "./humanoid-bones";
import { fitStudioVrmPresetToBody, retargetStudioVrmPresetPose } from "./studio-vrm-preset-retarget";

import { STUDIO_VRM_DATA_MISSING_ERROR, STUDIO_VRM_HTML_FALLBACK_ERROR, StudioVrmAssetMissingError } from "./studio-vrm-asset-runtime";
import { poserNotice } from "./studio-vrm-poser-notice-i18n";
import { studioVrmCustomExpressionLabel } from "./studio-vrm-generate-expressions";
import { fitStudioVrmHandPresetEdits } from "./studio-vrm-hand-preset-contact";
import { mirrorStudioVrmFingerRotations } from "./studio-vrm-pose-editing";
import { createRestingHand, createStudioVrmHandPose, type StudioVrmHandPoseType } from "./studio-vrm-hand-poses";
import { StudioVrmPngWorkerError } from "./studio-vrm-png-worker-client";
import { restoreStudioVrmBakedPose } from "./studio-vrm-pose-bake";
import { studioVrmPoseHeightOnFloor } from "./studio-vrm-pose-floor";
import { EMPTY_STUDIO_VRM_POSE_TRANSLATIONS } from "./studio-vrm-pose-translations";
import {
  BONE_CATEGORIES,
  CAMERA_PRESETS,
  EXPRESSION_LABELS,
  EXPRESSION_ORDER,
  NEUTRAL_EXPRESSION_ACTION,
  type ExpressionAction,
} from "./studio-vrm-poser-catalogs";
import {
  applyPoserVisualState,
  POSE_PRESETS,
  stripFingerBones,
  type BodyScale,
  type FingerRotationMap,
  type PoseBoneMap,
  type PosePreset,
  type Vec3,
} from "./studio-vrm-poser-utils";
import { applyStudioVrmRenderedFingers } from "./studio-vrm-rendered-fingers";
import {
  STUDIO_VRM_JOINT_HANDLE_DEFINITIONS,
  type StudioVrmJointHandleBone,
} from "./StudioVrmJointHandles";
import { findVrmActionSilhouettePreset } from "./vrm-action-silhouette-presets";

import type { LinkedCutFrame } from "./studio-vrm-linked-cut-frame";
import type { StudioVrmCameraSettings, StudioVrmPoseTranslations, StudioVrmSceneDocument } from "./studio-vrm-scene-document";
import type { VRM, VRMHumanBoneName } from "@pixiv/three-vrm";

/** 궤도 계산의 배정밀도 잔차는 제외하고 GPU에서 구별되는 카메라 변경을 검출한다. */
export function studioVrmCaptureCameraIdentity(camera: StudioVrmCameraSettings | null): string | null {
  return camera ? JSON.stringify(camera, (_key, value: unknown) => typeof value === "number" ? Math.fround(value) : value) : null;
}

export function studioVrmTexturePaintSceneIdentity(
  scene: StudioVrmSceneDocument | undefined,
): string {
  if (!scene) return "new-scene";
  return JSON.stringify(scene.surfacePaint);
}

export const EXPORT_HEIGHT = 520;
export const FALLBACK_EXPORT_WIDTH = 360;
export const THUMBNAIL_WIDTH = 72;
export const THUMBNAIL_HEIGHT = 96;

const POSE_PRESET_HAND_PAIR: Readonly<
  Record<string, readonly [left: StudioVrmHandPoseType, right: StudioVrmHandPoseType]>
> = {
  peace: ["relaxed", "peace"],
  wave: ["relaxed", "open"],
  cheer: ["fist", "fist"],
  action: ["fist", "fist"],
  point: ["relaxed", "point"],
  heroic: ["fist", "fist"],
  heart: ["open", "open"],
  selfie: ["peace", "phoneGrip"],
  thumbsup: ["relaxed", "thumbsUp"],
  guard: ["fist", "fist"],
  punch: ["fist", "fist"],
  kick: ["fist", "fist"],
  magic: ["open", "open"],
  surprise: ["open", "open"],
  pray: ["open", "open"],
  think: ["relaxed", "cupGrip"],
  thinking: ["cupGrip", "cupGrip"],
  phone: ["relaxed", "phoneGrip"],
  salute: ["relaxed", "open"],
};

export function extractStudioVrmFingerRotations(
  bones: PoseBoneMap,
  poseId?: string,
): FingerRotationMap {
  const fingers: FingerRotationMap = {};
  for (const boneName of POSER_FINGER_BONES) {
    const rotation = bones[boneName]?.rotation;
    if (!rotation) continue;
    fingers[boneName] = [rotation[0], rotation[1], rotation[2]];
  }
  if (Object.keys(fingers).length > 0) {
    return fingers;
  }
  const actionPreset = poseId ? findVrmActionSilhouettePreset(poseId) : null;
  const [leftPose, rightPose]: readonly [StudioVrmHandPoseType, StudioVrmHandPoseType] =
    actionPreset?.handPair
    ?? (poseId ? POSE_PRESET_HAND_PAIR[poseId] : undefined)
    ?? (["relaxed", "relaxed"] as const);
  return {
    ...createStudioVrmHandPose("left", leftPose),
    ...createStudioVrmHandPose("right", rightPose),
  };
}

/** 전신과 손 카드가 한쪽 손의 각도를 공유한다. 반전하면 최종 손의 체형을 기준으로 접점을 구한다. */
export function resolveStudioVrmPresetFingers(
  vrm: VRM | null,
  preset: Pick<PosePreset, "bones" | "handStyles"> & { readonly id?: string },
  { mirrored = false, lockedBones = [], keptHands }: {
    readonly mirrored?: boolean;
    readonly lockedBones?: readonly string[];
    readonly keptHands?: ReadonlySet<"left" | "right">;
  } = {},
): FingerRotationMap {
  const authored = extractStudioVrmFingerRotations(preset.bones, preset.id);
  const edits = mirrored ? mirrorStudioVrmFingerRotations(authored, "all") : authored;
  for (const side of ["left", "right"] as const) {
    if (keptHands?.has(side) || lockedBones.includes(`${side}Hand`)
      || POSER_FINGER_BONES.some(name => name.startsWith(side) && lockedBones.includes(name))) {
      for (const name of POSER_FINGER_BONES) if (name.startsWith(side)) delete edits[name];
      continue;
    }
    const style = preset.handStyles?.[(side === "left") !== mirrored ? 0 : 1];
    if (style !== "heart" && style !== "fist" && style !== "point") continue;
    const gesture = style === "heart" ? "fingerHeart" : style;
    const incoming = createStudioVrmHandPose(side, gesture);
    Object.assign(edits, fitStudioVrmHandPresetEdits(vrm, side, gesture, incoming));
  }
  return edits;
}

/** 새 모델에 적용하는 자동 포즈는 실제 정규화 뼈대에 있는 몸·손가락 관절만 소유한다. */
export function buildStudioVrmSpawnPose(vrm: VRM, modelId: string) {
  const preset = pickNaturalIdlePose(modelId);
  function supported<T>(values: Partial<Record<VRMHumanBoneName, T>>): Partial<Record<VRMHumanBoneName, T>> {
    return Object.fromEntries(Object.entries(values).filter(([name]) =>
      isStudioHumanoidBoneName(name) && vrm.humanoid.getNormalizedBoneNode(name)));
  }
  const fingerEdits = supported<Vec3>({ ...createRestingHand("left"), ...createRestingHand("right") });
  const bones = fitStudioVrmPresetToBody(vrm, preset, {
    bones: retargetStudioVrmPresetPose(vrm, supported(stripFingerBones(preset.bones))), fingerEdits,
  });
  return { id: preset.id, bones, fingerEdits, yOffset: studioVrmPoseHeightOnFloor(vrm, { bones, fingerEdits }) };
}

export function mergeStudioVrmFingerRotationsIntoBones(
  bones: PoseBoneMap,
  fingerEdits: FingerRotationMap,
): PoseBoneMap {
  const merged: PoseBoneMap = { ...bones };
  for (const boneName of POSER_FINGER_BONES) {
    const rotation = fingerEdits[boneName];
    if (!rotation) continue;
    merged[boneName] = { rotation: [rotation[0], rotation[1], rotation[2]] };
  }
  return merged;
}

/** 모델에서 읽었거나 IK가 푼 자세(XYZ, 화면에 보이는 손가락)를 그대로 다시 입힌다. */
export function applyStudioVrmRotationPose(
  targetVrm: VRM,
  pose: {
    bones: PoseBoneMap;
    yOffset: number;
    translations?: StudioVrmPoseTranslations;
  },
  bodyScale: BodyScale,
) {
  applyPoserVisualState(targetVrm, {
    bones: restoreStudioVrmBakedPose(pose.bones),
    yOffset: pose.yOffset,
    poseTranslations: pose.translations ?? EMPTY_STUDIO_VRM_POSE_TRANSLATIONS,
    bodyScale,
  });
  applyStudioVrmRenderedFingers(targetVrm, pose.bones);
}

export function categoryForStudioVrmJointHandle(bone: StudioVrmJointHandleBone): string | null {
  return BONE_CATEGORIES.find((category) => category.bones.includes(bone))?.id ?? null;
}

export function resolveStudioVrmJointHandleBone(bone: VRMHumanBoneName): StudioVrmJointHandleBone | null {
  return STUDIO_VRM_JOINT_HANDLE_DEFINITIONS.find((definition) => definition.bone === bone)?.bone ?? null;
}

export function cx(...classes: Array<string | false | null | undefined>) {
  return classes.filter(Boolean).join(" ");
}

export function findPoseById(id: string): PosePreset | null {
  // 기본 프리셋 → 확장 팩 → 자연 아이들(스폰 기본) → 웹툰 액션 실루엣 12종 순으로 탐색.
  return (
    POSE_PRESETS.find((pose) => pose.id === id) ??
    EXTRA_POSE_PRESETS.find((pose) => pose.id === id) ??
    NATURAL_IDLE_POSES.find((pose) => pose.id === id) ??
    findVrmActionSilhouettePreset(id) ??
    null
  );
}

export function findPose(id: string): PosePreset {
  return findPoseById(id) ?? POSE_PRESETS[0];
}

export function findCameraPreset(id: string) {
  return CAMERA_PRESETS.find((preset) => preset.id === id) ?? CAMERA_PRESETS[0];
}

export function getExpressionTone(name: string, vrm: VRM) {
  const expressionManager = vrm.expressionManager;
  if (!expressionManager) return "표정";
  if (expressionManager.mouthExpressionNames.includes(name)) return "입모양";
  if (expressionManager.blinkExpressionNames.includes(name)) return "눈";
  if (name.startsWith("look")) return "시선";
  return EXPRESSION_LABELS[name] ? "기본" : "커스텀";
}

export function formatExpressionLabel(name: string) {
  // 아바타 조형에서 만든 커스텀 표정(윙크·게슴츠레 …)은 키가 ASCII 라 한글 템플릿 라벨로 보여 준다.
  return EXPRESSION_LABELS[name]
    ?? studioVrmCustomExpressionLabel(name)
    ?? name.replace(/[_-]+/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

export function getAvailableExpressionActions(vrm: VRM | null) {
  const expressionManager = vrm?.expressionManager;
  if (!expressionManager) return [];

  const expressionNames = expressionManager.expressions
    .map((expression) => expression.expressionName)
    .filter((name) => name !== "neutral")
    .sort((a, b) => {
      const aIndex = EXPRESSION_ORDER.indexOf(a);
      const bIndex = EXPRESSION_ORDER.indexOf(b);
      if (aIndex !== -1 || bIndex !== -1) {
        return (aIndex === -1 ? Number.MAX_SAFE_INTEGER : aIndex) - (bIndex === -1 ? Number.MAX_SAFE_INTEGER : bIndex);
      }
      return a.localeCompare(b);
    });

  return [
    NEUTRAL_EXPRESSION_ACTION,
    ...expressionNames.map<ExpressionAction>((name) => ({
      id: name,
      label: formatExpressionLabel(name),
      name,
      tone: getExpressionTone(name, vrm),
    })),
  ];
}

// three-vrm의 VRMExpressionManager.customExpressionMap은 VRM1 expressions.custom과,
export function getExpressionCategory(action: ExpressionAction): "emotion" | "eye" | "mouth" | "custom" {
  const name = action.name;
  if (!name) return "emotion";
  const tone = action.tone;
  if (tone === "눈" || tone === "시선" || name.startsWith("blink") || name.startsWith("look")) {
    return "eye";
  }
  if (tone === "입모양" || ["aa", "ih", "ou", "ee", "oh"].includes(name)) {
    return "mouth";
  }
  if (["happy", "sad", "relaxed", "angry", "surprised"].includes(name) || tone === "기본") {
    return "emotion";
  }
  return "custom";
}

export function roundExportSize(canvas: HTMLCanvasElement) {
  if (canvas.width <= 0 || canvas.height <= 0) {
    return { width: FALLBACK_EXPORT_WIDTH, height: EXPORT_HEIGHT };
  }

  const aspect = canvas.width / canvas.height;
  return { width: Math.round(EXPORT_HEIGHT * aspect), height: EXPORT_HEIGHT };
}

export function vrmInsertCaptureSize(canvas: HTMLCanvasElement, frame?: LinkedCutFrame) {
  // Display size = the legacy logical export size (stable placement on the document);
  // the raster renders denser so the insert stays crisp at 100% zoom on HiDPI and
  // survives a moderate scale-up. Budget failures fall back to display-density capture.
  const { width: displayWidth, height: displayHeight } = frame?.source.render ?? roundExportSize(canvas);
  const capturePlan = frame?.pixels ?? planStudio3dInsertCaptureSize({
    displayWidth,
    displayHeight,
    devicePixelRatio: globalThis.devicePixelRatio || 1,
  });
  const width = capturePlan?.width ?? displayWidth;
  const height = capturePlan?.height ?? displayHeight;
  return { displayWidth, displayHeight, width, height };
}

export function roundThumbnailCaptureSize(canvas: HTMLCanvasElement) {
  if (canvas.width <= 0 || canvas.height <= 0) {
    return { width: Math.round(THUMBNAIL_HEIGHT * FALLBACK_EXPORT_WIDTH / EXPORT_HEIGHT), height: THUMBNAIL_HEIGHT };
  }
  const scale = Math.min(THUMBNAIL_WIDTH / canvas.width, THUMBNAIL_HEIGHT / canvas.height);
  return {
    width: Math.max(1, Math.round(canvas.width * scale)),
    height: Math.max(1, Math.round(canvas.height * scale)),
  };
}

export function createCharacterThumbnail(
  rgba: Uint8ClampedArray,
  sourceWidth: number,
  sourceHeight: number,
) {
  const sourceCanvas = document.createElement("canvas");
  sourceCanvas.width = sourceWidth;
  sourceCanvas.height = sourceHeight;
  const thumbnailCanvas = document.createElement("canvas");
  thumbnailCanvas.width = THUMBNAIL_WIDTH;
  thumbnailCanvas.height = THUMBNAIL_HEIGHT;

  const sourceContext = sourceCanvas.getContext("2d");
  const context = thumbnailCanvas.getContext("2d");
  if (
    !sourceContext || !context ||
    sourceWidth <= 0 || sourceHeight <= 0 ||
    rgba.byteLength !== sourceWidth * sourceHeight * 4
  ) {
    sourceCanvas.width = 1;
    sourceCanvas.height = 1;
    thumbnailCanvas.width = 1;
    thumbnailCanvas.height = 1;
    return null;
  }

  const imageData = sourceContext.createImageData(sourceWidth, sourceHeight);
  imageData.data.set(rgba);
  sourceContext.putImageData(imageData, 0, 0);
  const scale = Math.min(THUMBNAIL_WIDTH / sourceWidth, THUMBNAIL_HEIGHT / sourceHeight);
  const drawWidth = Math.round(sourceWidth * scale);
  const drawHeight = Math.round(sourceHeight * scale);
  const drawX = Math.round((THUMBNAIL_WIDTH - drawWidth) / 2);
  const drawY = Math.round((THUMBNAIL_HEIGHT - drawHeight) / 2);

  context.clearRect(0, 0, THUMBNAIL_WIDTH, THUMBNAIL_HEIGHT);
  context.drawImage(sourceCanvas, drawX, drawY, drawWidth, drawHeight);
  const dataUrl = thumbnailCanvas.toDataURL("image/png");
  sourceCanvas.width = 1;
  sourceCanvas.height = 1;
  thumbnailCanvas.width = 1;
  thumbnailCanvas.height = 1;
  return dataUrl;
}

export function getErrorMessage(caughtError: unknown, fallback: string) {
  if (caughtError instanceof StudioVrmPngWorkerError && caughtError.phase === "startup")
    return translateBilingualPair("vrm.png", "PNG 저장 도구를 제시간에 열지 못했어요. 현재 포즈에서 다시 시도해 주세요.", "The PNG encoder took too long to start. Try again with the current pose.");
  if (caughtError instanceof StudioVrmPngWorkerError && caughtError.phase === "encode")
    return translateBilingualPair("vrm.png", "캐릭터 PNG 변환 시간이 초과됐어요. 현재 포즈에서 다시 시도해 주세요.", "Encoding the character PNG took too long. Try again with the current pose.");
  return caughtError instanceof Error ? caughtError.message : fallback;
}

export function getVrmLoadErrorMessage(caughtError: unknown) {
  if (caughtError instanceof StudioVrmAssetMissingError) return poserNotice("modelFileMissing", { status: caughtError.status });
  const message = getErrorMessage(caughtError, poserNotice("modelUnloaded"));
  if (message === STUDIO_VRM_DATA_MISSING_ERROR) return poserNotice("modelDataMissing");
  return message === STUDIO_VRM_HTML_FALLBACK_ERROR || /Unexpected token '<'|<!doctype/i.test(message)
    ? poserNotice("modelIsWebPage")
    : message;
}
