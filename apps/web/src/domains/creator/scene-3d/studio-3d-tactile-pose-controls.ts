/**
 * 3D 포즈 직관 조작기(해부학 핀 고정 IK · 3종 기즈모 · 부위별 빠른 선택 · L↔R 미러 · 파지/렌즈 · AI 연출 추천).
 * Three.js 비의존 순수 데이터/연산 모듈.
 */

import { isGenerativeAiOn } from "@/shared/ai/generative-ai-switch";
import { getUserAiSnapshot } from "@/shared/ai/user-ai-store";
import { analyzeDialogueEmotionDetail } from "../ai/studio-ai-emotion-staging-matcher";
import type { MultiHandGripPresetId } from "../bg3d/studio-head-guide-and-hand-sync";
import type { QuatTuple } from "../vrm/studio-analytical-twist-swing-ik";
import type { LightingMoodId } from "./multi-actor-stage-types";
import { computeStudioMannequinJointFrames, studioMannequinMat3Apply, studioMannequinMat3FromEulerXyz, studioMannequinMat3Multiply, type StudioMannequinMat3 } from "./studio-mannequin-forward-kinematics";
import { STUDIO_HAND_FINGER_ORDER, getStudioMannequinHandPreset, type StudioHandFingerCurl, type StudioMannequinHandSide } from "./studio-mannequin-hand-presets";
import { solveStudioMannequinTwoBoneIk, studioMannequinEulerXyzFromMatrix } from "./studio-mannequin-ik";
import type { StudioMannequinTimeOfDay } from "./studio-mannequin-lighting";
import {
  clampStudioMannequinFingerPose, clampStudioMannequinJointRotation, getStudioMannequinJointLimit,
  studioMannequinFingerPoseFromCurls, type StudioMannequinBodyPresetId, type StudioMannequinFingerPose,
  type StudioMannequinJointId, type StudioMannequinResolvedFingerPose, type StudioMannequinSpec, type StudioMannequinVec3,
} from "./studio-mannequin-model";
import { groundStudioMannequinPoseForSupport, measureStudioMannequinBodyFloor, type StudioMannequinContactRegion } from "./studio-mannequin-pose-ground-contact";
import { mirrorStudioMannequinPose, normalizeStudioMannequinPose, type StudioMannequinPose } from "./studio-mannequin-poses";
import { applyStudioMannequinJointLocks, type StudioMannequinJointLockMap } from "./studio-mannequin-kinematics";
import { solveScreenSpaceJointDrag } from "./studio-mannequin-screen-space-pose";

export type GizmoManipulationMode = "translate" | "rotate" | "screen-drag-ik";
export type QuickBodyRegionId = "head" | "torso" | "left-arm" | "right-arm" | "fingers" | "legs";
export type HandGripQuickPresetId = "phone-grip" | "coffee-cup" | "sword-hilt" | "guitar-neck" | "fist" | "open-hand";
export type QuickCameraLensPresetId = "low-18mm" | "dialogue-35mm" | "tele-85mm" | "birdseye";
export type QuickExpressionPresetId = "calm" | "smile" | "angry" | "sad" | "surprise";

export interface AnatomicalPinState {
  readonly leftFoot: boolean;
  readonly rightFoot: boolean;
  readonly pelvis: boolean;
  readonly leftHand: boolean;
  readonly rightHand: boolean;
}

export const DEFAULT_ANATOMICAL_PIN_STATE: AnatomicalPinState = Object.freeze({
  leftFoot: true, rightFoot: true, pelvis: false, leftHand: false, rightHand: false,
});

export const GIZMO_MODE_OPTIONS = Object.freeze([
  { id: "translate", labelKo: "이동", labelEn: "Translate" },
  { id: "rotate", labelKo: "회전", labelEn: "Rotate" },
  { id: "screen-drag-ik", labelKo: "화면 드래그 IK", labelEn: "Screen Drag IK" },
] as const);

export const QUICK_BODY_REGION_OPTIONS: ReadonlyArray<{
  readonly id: QuickBodyRegionId; readonly labelKo: string; readonly labelEn: string;
  readonly primaryJoint: StudioMannequinJointId; readonly joints: readonly StudioMannequinJointId[];
}> = Object.freeze([
  { id: "head", labelKo: "머리", labelEn: "Head", primaryJoint: "head", joints: ["head", "neck"] },
  { id: "torso", labelKo: "몸통", labelEn: "Torso", primaryJoint: "chest", joints: ["pelvis", "spine", "chest"] },
  { id: "left-arm", labelKo: "왼팔", labelEn: "L Arm", primaryJoint: "leftUpperArm", joints: ["leftShoulder", "leftUpperArm", "leftLowerArm", "leftHand"] },
  { id: "right-arm", labelKo: "오른팔", labelEn: "R Arm", primaryJoint: "rightUpperArm", joints: ["rightShoulder", "rightUpperArm", "rightLowerArm", "rightHand"] },
  { id: "fingers", labelKo: "손가락", labelEn: "Fingers", primaryJoint: "rightHand", joints: ["leftHand", "rightHand"] },
  { id: "legs", labelKo: "다리", labelEn: "Legs", primaryJoint: "leftUpperLeg", joints: ["leftUpperLeg", "leftLowerLeg", "leftFoot", "rightUpperLeg", "rightLowerLeg", "rightFoot"] },
]);

export const HAND_GRIP_QUICK_PRESETS: ReadonlyArray<{
  readonly id: HandGripQuickPresetId; readonly labelKo: string; readonly labelEn: string;
  readonly mannequinPresetId: string; readonly multiHandPresetId: MultiHandGripPresetId;
  readonly curlOverride?: Partial<StudioHandFingerCurl>;
}> = Object.freeze([
  { id: "phone-grip", labelKo: "스마트폰 잡기", labelEn: "Phone Grip", mannequinPresetId: "grab", multiHandPresetId: "phone-grip", curlOverride: { thumb: 45, index: 58, middle: 68, ring: 75, little: 80 } },
  { id: "coffee-cup", labelKo: "커피 컵", labelEn: "Coffee Cup", mannequinPresetId: "grab", multiHandPresetId: "coffee-cup", curlOverride: { thumb: 38, index: 62, middle: 66, ring: 70, little: 74 } },
  { id: "sword-hilt", labelKo: "검 자루", labelEn: "Sword Hilt", mannequinPresetId: "sword", multiHandPresetId: "sword-hilt" },
  { id: "guitar-neck", labelKo: "기타 넥", labelEn: "Guitar Neck", mannequinPresetId: "pinch", multiHandPresetId: "guitar-neck", curlOverride: { thumb: 42, index: 72, middle: 74, ring: 76, little: 78 } },
  { id: "fist", labelKo: "주먹", labelEn: "Fist", mannequinPresetId: "fist", multiHandPresetId: "fist" },
  { id: "open-hand", labelKo: "펼친 손", labelEn: "Open Hand", mannequinPresetId: "open", multiHandPresetId: "open-hand" },
]);

export const QUICK_CAMERA_LENS_PRESETS: ReadonlyArray<{
  readonly id: QuickCameraLensPresetId; readonly labelKo: string; readonly labelEn: string;
  readonly fovDeg: number; readonly cameraPreset: "front" | "side" | "back" | "top" | "high" | "low";
  readonly sceneLensId: "manga-18mm-foreshorten" | "standard-35mm-dialogue" | "tele-85mm-portrait";
}> = Object.freeze([
  { id: "low-18mm", labelKo: "18mm 로우 앵글", labelEn: "18mm Low Angle", fovDeg: 64, cameraPreset: "low", sceneLensId: "manga-18mm-foreshorten" },
  { id: "dialogue-35mm", labelKo: "35mm 대화", labelEn: "35mm Dialogue", fovDeg: 42, cameraPreset: "front", sceneLensId: "standard-35mm-dialogue" },
  { id: "tele-85mm", labelKo: "85mm 망원", labelEn: "85mm Telephoto", fovDeg: 22, cameraPreset: "front", sceneLensId: "tele-85mm-portrait" },
  { id: "birdseye", labelKo: "버즈아이", labelEn: "Bird's Eye", fovDeg: 48, cameraPreset: "top", sceneLensId: "standard-35mm-dialogue" },
]);

export const QUICK_EXPRESSION_PRESETS: ReadonlyArray<{ readonly id: QuickExpressionPresetId; readonly labelKo: string; readonly labelEn: string }> = Object.freeze([
  { id: "calm", labelKo: "차분", labelEn: "Calm" }, { id: "smile", labelKo: "미소", labelEn: "Smile" },
  { id: "angry", labelKo: "분노", labelEn: "Angry" }, { id: "sad", labelKo: "슬픔", labelEn: "Sad" }, { id: "surprise", labelKo: "놀람", labelEn: "Surprise" },
]);

export const QUICK_BODY_PRESETS: ReadonlyArray<{ readonly id: StudioMannequinBodyPresetId; readonly labelKo: string; readonly labelEn: string }> = Object.freeze([
  { id: "neutral", labelKo: "표준 7등신", labelEn: "Standard 7H" }, { id: "male", labelKo: "남성 7.4등신", labelEn: "Male 7.4H" },
  { id: "female", labelKo: "여성 6.8등신", labelEn: "Female 6.8H" }, { id: "hero", labelKo: "히어로 8등신", labelEn: "Hero 8H" },
  { id: "chibi3", labelKo: "SD 3등신", labelEn: "SD 3H" }, { id: "slender", labelKo: "슬림 체형", labelEn: "Slender" },
]);

export interface AiSceneStagingRecommendation {
  readonly source: "local-heuristic" | "gemini-free-tier";
  readonly summaryKo: string;
  readonly summaryEn: string;
  readonly posePresetId: string;
  readonly expressionId: QuickExpressionPresetId;
  readonly handGripId: HandGripQuickPresetId;
  readonly cameraLensId: QuickCameraLensPresetId;
  readonly lightingMoodId: LightingMoodId;
  readonly mannequinTimeOfDay: StudioMannequinTimeOfDay;
}

const LEFT_RIGHT_JOINT_PAIRS: ReadonlyArray<readonly [StudioMannequinJointId, StudioMannequinJointId]> = Object.freeze([
  ["leftShoulder", "rightShoulder"], ["leftUpperArm", "rightUpperArm"], ["leftLowerArm", "rightLowerArm"],
  ["leftHand", "rightHand"], ["leftUpperLeg", "rightUpperLeg"], ["leftLowerLeg", "rightLowerLeg"], ["leftFoot", "rightFoot"],
]);

const transpose3 = (m: StudioMannequinMat3): StudioMannequinMat3 => [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]];

function mat3ToQuat(m: StudioMannequinMat3): QuatTuple {
  const tr = m[0] + m[4] + m[8];
  if (tr > 0) { const s = Math.sqrt(tr + 1) * 2; return [(m[7] - m[5]) / s, (m[2] - m[6]) / s, (m[3] - m[1]) / s, 0.25 * s]; }
  if (m[0] > m[4] && m[0] > m[8]) { const s = Math.sqrt(1 + m[0] - m[4] - m[8]) * 2; return [0.25 * s, (m[1] + m[3]) / s, (m[2] + m[6]) / s, (m[7] - m[5]) / s]; }
  if (m[4] > m[8]) { const s = Math.sqrt(1 + m[4] - m[0] - m[8]) * 2; return [(m[1] + m[3]) / s, 0.25 * s, (m[5] + m[7]) / s, (m[2] - m[6]) / s]; }
  const s = Math.sqrt(1 + m[8] - m[0] - m[4]) * 2;
  return [(m[2] + m[6]) / s, (m[5] + m[7]) / s, 0.25 * s, (m[3] - m[1]) / s];
}

function quatToMat3([x, y, z, w]: QuatTuple): StudioMannequinMat3 {
  return [
    1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w),
    2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w),
    2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y),
  ];
}

export function pinStateToJointLockMap(pins: AnatomicalPinState): StudioMannequinJointLockMap {
  return Object.freeze({
    ...(pins.leftFoot ? { leftFoot: true } : {}), ...(pins.rightFoot ? { rightFoot: true } : {}),
    ...(pins.pelvis ? { pelvis: true } : {}), ...(pins.leftHand ? { leftHand: true } : {}), ...(pins.rightHand ? { rightHand: true } : {}),
  });
}

export const resolveTargetJointsForBodyRegion = (region: QuickBodyRegionId): readonly StudioMannequinJointId[] =>
  QUICK_BODY_REGION_OPTIONS.find((item) => item.id === region)?.joints ?? ["head"];

function pinFootToWorldTarget(spec: StudioMannequinSpec, pose: StudioMannequinPose, chainId: "leftLeg" | "rightLeg", targetWorld: StudioMannequinVec3): StudioMannequinPose {
  const chain = spec.chains[chainId];
  const upperSpec = spec.joints.find((j) => j.id === chain.rootJointId);
  const pelvis = computeStudioMannequinJointFrames(spec, pose).get("pelvis");
  if (!upperSpec || !pelvis) return pose;
  const targetLocal = studioMannequinMat3Apply(transpose3(pelvis.rotation), [targetWorld[0] - pelvis.position[0], targetWorld[1] - pelvis.position[1], targetWorld[2] - pelvis.position[2]]);
  const span = chain.upperLength + chain.lowerLength;
  const uLim = getStudioMannequinJointLimit(chain.rootJointId);
  const lLim = getStudioMannequinJointLimit(chain.midJointId);
  const solved = solveStudioMannequinTwoBoneIk(
    { root: upperSpec.offset, target: targetLocal, pole: [upperSpec.offset[0] + chain.poleHint[0] * span, upperSpec.offset[1] + chain.poleHint[1] * span, upperSpec.offset[2] + chain.poleHint[2] * span], upperLength: chain.upperLength, lowerLength: chain.lowerLength, hingeSign: chain.hingeSign },
    { upper: { x: uLim.x, y: uLim.y, z: uLim.z }, lower: { x: lLim.x, y: lLim.y, z: lLim.z } },
  );
  return normalizeStudioMannequinPose({ joints: { ...pose.joints, [chain.rootJointId]: solved.upperEuler, [chain.midJointId]: solved.lowerEuler }, pelvisOffset: pose.pelvisOffset });
}

export function applyPinPreservingPoseEdit(spec: StudioMannequinSpec, basePose: StudioMannequinPose, nextPose: StudioMannequinPose, pins: AnatomicalPinState): StudioMannequinPose {
  const locked = applyStudioMannequinJointLocks(basePose, nextPose, pinStateToJointLockMap(pins), { lockPelvisTranslation: pins.pelvis });
  const contacts: StudioMannequinContactRegion[] = [
    ...(pins.leftFoot ? ["leftFoot" as const] : []), ...(pins.rightFoot ? ["rightFoot" as const] : []),
    ...(pins.leftHand ? ["leftHand" as const] : []), ...(pins.rightHand ? ["rightHand" as const] : []),
  ];
  if (contacts.length === 0) return locked;
  const baseFrames = computeStudioMannequinJointFrames(spec, basePose);
  const baseFloor = measureStudioMannequinBodyFloor(spec, basePose);
  let solved = locked;
  for (const [enabled, jointId, chainId, region] of [
    [pins.leftFoot, "leftFoot", "leftLeg", "leftFoot"],
    [pins.rightFoot, "rightFoot", "rightLeg", "rightFoot"],
  ] as const) {
    const pos = enabled ? baseFrames.get(jointId)?.position : undefined;
    if (pos) solved = pinFootToWorldTarget(spec, solved, chainId, [pos[0], Math.max(0.02, pos[1] - Math.min(0, baseFloor.regionLowestY[region])), pos[2]]);
  }
  return groundStudioMannequinPoseForSupport(spec, solved, { support: "standing", contacts });
}

export function applyScreenSpaceDragToJoint(input: {
  readonly pose: StudioMannequinPose; readonly jointId: StudioMannequinJointId;
  readonly deltaX: number; readonly deltaY: number; readonly spec: StudioMannequinSpec; readonly pins: AnatomicalPinState;
}): StudioMannequinPose {
  if (pinStateToJointLockMap(input.pins)[input.jointId]) return input.pose;
  const curMat = studioMannequinMat3FromEulerXyz(input.pose.joints[input.jointId] ?? [0, 0, 0]);
  const drag = solveScreenSpaceJointDrag({
    mode: "view-plane-swing", jointScreenPx: [0, 0], pointerStartPx: [42, -58],
    pointerCurrentPx: [42 + input.deltaX, -58 + input.deltaY], currentRotation: mat3ToQuat(curMat),
    camera: { forward: [0, 0, -1], right: [1, 0, 0], up: [0, 1, 0] }, sensitivity: 1.5,
  });
  const nextEuler = clampStudioMannequinJointRotation(input.jointId, studioMannequinEulerXyzFromMatrix(studioMannequinMat3Multiply(quatToMat3(drag.deltaRotation), curMat)));
  return applyPinPreservingPoseEdit(input.spec, input.pose, normalizeStudioMannequinPose({ joints: { ...input.pose.joints, [input.jointId]: nextEuler }, pelvisOffset: input.pose.pelvisOffset }), input.pins);
}

export function mirrorPoseAndHands(pose: StudioMannequinPose, fingerPose: StudioMannequinFingerPose): { readonly pose: StudioMannequinPose; readonly fingerPose: StudioMannequinResolvedFingerPose } {
  const clamped = clampStudioMannequinFingerPose(fingerPose);
  return { pose: mirrorStudioMannequinPose(pose), fingerPose: Object.freeze({ left: clamped.right, right: clamped.left }) };
}

export function copyPoseSideMirrored(pose: StudioMannequinPose, fingerPose: StudioMannequinFingerPose, direction: "left-to-right" | "right-to-left"): { readonly pose: StudioMannequinPose; readonly fingerPose: StudioMannequinResolvedFingerPose } {
  const joints: Partial<Record<StudioMannequinJointId, StudioMannequinVec3>> = { ...pose.joints };
  for (const [leftId, rightId] of LEFT_RIGHT_JOINT_PAIRS) {
    const src = pose.joints[direction === "left-to-right" ? leftId : rightId] ?? [0, 0, 0];
    const dstId = direction === "left-to-right" ? rightId : leftId;
    joints[dstId] = clampStudioMannequinJointRotation(dstId, [src[0], -src[1], -src[2]]);
  }
  const resolved = clampStudioMannequinFingerPose(fingerPose);
  const copiedHand = direction === "left-to-right" ? resolved.left : resolved.right;
  return { pose: normalizeStudioMannequinPose({ joints, pelvisOffset: pose.pelvisOffset }), fingerPose: Object.freeze({ left: copiedHand, right: copiedHand }) };
}

export function resolveHandGripQuickPreset(id: HandGripQuickPresetId, side: StudioMannequinHandSide | "both") {
  const meta = HAND_GRIP_QUICK_PRESETS.find((item) => item.id === id) ?? HAND_GRIP_QUICK_PRESETS[5];
  const base = getStudioMannequinHandPreset(meta.mannequinPresetId) ?? getStudioMannequinHandPreset("open");
  const curl = Object.fromEntries(STUDIO_HAND_FINGER_ORDER.map((f) => [f, meta.curlOverride?.[f] ?? base?.curl[f] ?? 0])) as unknown as StudioHandFingerCurl;
  const wrist = base?.wrist ?? [0, 0, 0];
  return {
    angles: {
      ...(side === "left" || side === "both" ? { leftHand: wrist } : {}),
      ...(side === "right" || side === "both" ? { rightHand: [wrist[0], -wrist[1], -wrist[2]] as StudioMannequinVec3 } : {}),
    } as Partial<Record<StudioMannequinJointId, StudioMannequinVec3>>,
    fingerPose: studioMannequinFingerPoseFromCurls({ ...(side === "left" || side === "both" ? { left: curl } : {}), ...(side === "right" || side === "both" ? { right: curl } : {}) }),
    splayDeg: base?.splayDeg ?? {},
    multiHandPresetId: meta.multiHandPresetId,
  };
}

const STAGING_HEURISTIC_TABLE: ReadonlyArray<{ readonly match: (clean: string, emotion: string) => boolean; readonly rec: Omit<AiSceneStagingRecommendation, "source"> }> = [
  { match: (s) => /검|전투|싸움|sword|combat|attack|돌진/iu.test(s), rec: { posePresetId: "action-block", expressionId: "angry", handGripId: "sword-hilt", cameraLensId: "low-18mm", lightingMoodId: "sunset-backlight", mannequinTimeOfDay: "dusk", summaryKo: "전투·액션 대사에 맞춰 방어 자세·18mm 로우 앵글·역광 조명을 추천했어요.", summaryEn: "Recommended action block pose, 18mm low angle, and backlight." } },
  { match: (s, e) => /비|눈물|절망|우울|슬픔|밤|rain|sad|cry/iu.test(s) || e === "sorrow", rec: { posePresetId: "emotion-despair-kneel", expressionId: "sad", handGripId: "open-hand", cameraLensId: "birdseye", lightingMoodId: "night-neon", mannequinTimeOfDay: "night", summaryKo: "상실감 장면에 맞춰 무릎 꿇기 자세·버즈아이 구도·밤 조명을 추천했어요.", summaryEn: "Recommended kneeling pose, bird's-eye angle, and cool night light." } },
  { match: (s, e) => /분노|화|소리|긴장|angry|shout/iu.test(s) || e === "anger", rec: { posePresetId: "emotion-anger-stomp", expressionId: "angry", handGripId: "fist", cameraLensId: "low-18mm", lightingMoodId: "sunset-backlight", mannequinTimeOfDay: "dusk", summaryKo: "격앙된 감정에 맞춰 발 구르기 포즈·주먹·18mm 로우 앵글을 추천했어요.", summaryEn: "Recommended anger stomp pose, clenched fist, and 18mm low angle." } },
  { match: (s) => /스마트폰|문자|전화|phone/iu.test(s), rec: { posePresetId: "sit-chair", expressionId: "calm", handGripId: "phone-grip", cameraLensId: "dialogue-35mm", lightingMoodId: "morning-sun", mannequinTimeOfDay: "noon", summaryKo: "모바일 확인 장면에 맞춰 착석 포즈·스마트폰 파지·35mm 대화 렌즈를 추천했어요.", summaryEn: "Recommended seated pose, phone grip, and 35mm dialogue lens." } },
  { match: (s) => /카페|커피|음료|coffee|cafe/iu.test(s), rec: { posePresetId: "sit-chair", expressionId: "calm", handGripId: "coffee-cup", cameraLensId: "dialogue-35mm", lightingMoodId: "morning-sun", mannequinTimeOfDay: "noon", summaryKo: "카페 대화 장면에 맞춰 착석 포즈·커피 컵 파지·아침 햇살 조명을 추천했어요.", summaryEn: "Recommended seated pose, coffee grip, and morning sunlight." } },
  { match: (s, e) => e === "joy" || /웃음|기쁨|반갑|smile|happy/iu.test(s), rec: { posePresetId: "emotion-joy-leap", expressionId: "smile", handGripId: "open-hand", cameraLensId: "tele-85mm", lightingMoodId: "morning-sun", mannequinTimeOfDay: "dawn", summaryKo: "밝은 장면에 맞춰 활기찬 점프 포즈·미소·85mm 인물 망원 렌즈를 추천했어요.", summaryEn: "Recommended joyful pose, smile, and 85mm portrait lens." } },
];

export function recommendSceneStagingFromText(input: string): AiSceneStagingRecommendation {
  const clean = input.trim();
  const detail = analyzeDialogueEmotionDetail(clean);
  const hit = STAGING_HEURISTIC_TABLE.find((entry) => entry.match(clean, detail.kind));
  if (hit) return { source: "local-heuristic", ...hit.rec };
  return {
    source: "local-heuristic", posePresetId: "dialogue-question", expressionId: detail.kind === "surprise" ? "surprise" : "calm",
    handGripId: "open-hand", cameraLensId: "dialogue-35mm", lightingMoodId: "indoor-fluorescent", mannequinTimeOfDay: "noon",
    summaryKo: "대화 장면에 맞춰 질문 제스처·35mm 표준 화각·실내 조명을 추천했어요.", summaryEn: "Recommended conversational pose, 35mm lens, and indoor lighting.",
  };
}

function isTrustedGeminiBaseUrl(baseUrl: string): boolean {
  try {
    const parsed = new URL(baseUrl);
    return (
      parsed.protocol === "https:" &&
      !parsed.username &&
      !parsed.password &&
      parsed.hostname.toLowerCase() === "generativelanguage.googleapis.com"
    );
  } catch {
    return false;
  }
}

export async function requestFreeGeminiSceneStaging(input: string, fetchImpl: typeof fetch = fetch): Promise<AiSceneStagingRecommendation> {
  const fallback = recommendSceneStagingFromText(input);
  const clean = input.trim();
  const conn = clean
    ? getUserAiSnapshot().configuration.connections.find(
        (c) =>
          c.enabled !== false &&
          c.costPolicy === "provider-free-tier" &&
          c.apiKey.trim() &&
          isTrustedGeminiBaseUrl(c.baseUrl),
      )
    : undefined;
  if (!conn || !isGenerativeAiOn()) return fallback;
  try {
    const res = await fetchImpl(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(conn.apiKey.trim())}`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ contents: [{ parts: [{ text: `JSON only with keys posePresetId,expressionId,handGripId,cameraLensId,lightingMoodId,summaryKo for scene: ${clean}` }] }], generationConfig: { temperature: 0.2, maxOutputTokens: 220 } }),
    });
    if (!res.ok) return fallback;
    const body = (await res.json()) as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> };
    const match = /\{[\s\S]*\}/u.exec(body.candidates?.[0]?.content?.parts?.[0]?.text ?? "");
    if (!match) return fallback;
    const p = JSON.parse(match[0]) as Partial<AiSceneStagingRecommendation>;
    return {
      source: "gemini-free-tier",
      posePresetId: typeof p.posePresetId === "string" && p.posePresetId ? p.posePresetId : fallback.posePresetId,
      expressionId: QUICK_EXPRESSION_PRESETS.some((e) => e.id === p.expressionId) ? p.expressionId! : fallback.expressionId,
      handGripId: HAND_GRIP_QUICK_PRESETS.some((g) => g.id === p.handGripId) ? p.handGripId! : fallback.handGripId,
      cameraLensId: QUICK_CAMERA_LENS_PRESETS.some((l) => l.id === p.cameraLensId) ? p.cameraLensId! : fallback.cameraLensId,
      lightingMoodId: (["morning-sun", "sunset-backlight", "night-neon", "indoor-fluorescent"] as const).includes(p.lightingMoodId as LightingMoodId) ? (p.lightingMoodId as LightingMoodId) : fallback.lightingMoodId,
      mannequinTimeOfDay: fallback.mannequinTimeOfDay,
      summaryKo: typeof p.summaryKo === "string" && p.summaryKo.trim() ? p.summaryKo.trim() : fallback.summaryKo,
      summaryEn: fallback.summaryEn,
    };
  } catch { return fallback; }
}
