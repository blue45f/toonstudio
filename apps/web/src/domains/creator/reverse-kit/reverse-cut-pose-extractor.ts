/**
 * 온디바이스 2D 컷 -> 3D 포즈 · 손 파지 · 표정 자동 추출기 (100% 로컬 · ₩0).
 *
 * - 이미지 확인 후에만 마네킹·VRM 계산을 불러온다. MediaPipe 인식기는 사진 분석에 필요할 때 초기화한다.
 * - 인물이 검출되지 않거나 신뢰도가 부족한 컷에서는 오류로 멈추지 않고 `status: "overlay-only"` 로
 *   안전하게 폴백해 배경 참고 오버레이 기반 수동 보정으로 이어 준다.
 */

import type { SerialReverseAssetRightsInput } from "../assets/serial-reverse-asset-store";
import type {
  HandGripQuickPresetId,
  QuickExpressionPresetId,
} from "../scene-3d/studio-3d-tactile-pose-controls";
import type {
  StudioMannequinJointId,
  StudioMannequinVec3,
} from "../scene-3d/studio-mannequin-model";
import type { StudioMannequinPhotoPoseJointScope } from "../scene-3d/studio-mannequin-photo-pose-apply";
import type { StudioVrmPhotoHandSide } from "../vrm/studio-vrm-photo-hand";
import type { StudioVrmPhotoPoseConfidenceSummary } from "../vrm/studio-vrm-photo-pose";
import type { BoneEulerMap } from "../vrm/studio-vrm-pose-solver";
import type { StudioMediaPipeVisionDelegate } from "../workspace/mediapipe-vision-assets";
import type { StudioMediaPipeVisionFaceLandmarker } from "../workspace/mediapipe-vision-init-arbiter";
import {
  requireConfirmedSourceRights,
  validateSourceDimensions,
  validateSourceImageDataUrl,
} from "./slimsam-prop-extractor";

export type PoseConfidenceGroupId = keyof StudioVrmPhotoPoseConfidenceSummary["groups"];

export interface CutPoseConfidenceSummary {
  readonly overall: number;
  readonly coverage: number;
  readonly quality: "low" | "medium" | "high";
  readonly groups: Readonly<Record<PoseConfidenceGroupId, number>>;
  readonly lowConfidenceGroups: readonly PoseConfidenceGroupId[];
}

export interface ExtractedPoseMetadata {
  readonly status: "extracted" | "overlay-only";
  readonly overallConfidence: number;
  readonly quality: "low" | "medium" | "high";
  readonly lowConfidenceGroups: readonly PoseConfidenceGroupId[];
  readonly mannequinJoints: Readonly<Partial<Record<StudioMannequinJointId, readonly [number, number, number]>>>;
  readonly pelvisOffset?: readonly [number, number, number];
  readonly bones?: Readonly<Record<string, readonly [number, number, number]>>;
  readonly expressionId: QuickExpressionPresetId;
  readonly expressionDetected: boolean;
  /** 요약용 파지와 달리 실제로 감지한 쪽만 포저에 적용한다. */
  readonly handGrips: Readonly<Partial<Record<StudioVrmPhotoHandSide, HandGripQuickPresetId>>>;
  readonly handGripId: HandGripQuickPresetId;
  readonly appliedJointCount: number;
}

export interface ExtractedCut3dPoseResult {
  readonly status: "extracted" | "overlay-only";
  readonly reasonKo: string;
  readonly confidence: CutPoseConfidenceSummary;
  readonly mannequinJoints: Readonly<Partial<Record<StudioMannequinJointId, StudioMannequinVec3>>>;
  readonly pelvisOffset: StudioMannequinVec3;
  readonly appliedJoints: readonly StudioMannequinJointId[];
  readonly bones: BoneEulerMap;
  readonly expressionId: QuickExpressionPresetId;
  readonly expressionDetected: boolean;
  readonly handGripId: HandGripQuickPresetId;
  readonly handDetectedSides: readonly StudioVrmPhotoHandSide[];
  readonly warnings: readonly string[];
}

export type CutPoseExtractStage =
  | "loading-image"
  | "loading-detectors"
  | "detecting-pose"
  | "detecting-hands"
  | "detecting-face"
  | "solving"
  | "done";

export interface Extract3dPoseFromCutInput {
  readonly sourceDataUrl: string;
  readonly sourceRights?: SerialReverseAssetRightsInput | null;
  readonly generationId?: number;
  readonly minimumVisibility?: number;
  readonly jointScope?: StudioMannequinPhotoPoseJointScope;
  readonly delegate?: StudioMediaPipeVisionDelegate;
  readonly signal?: AbortSignal;
  readonly onProgress?: (stage: CutPoseExtractStage) => void;
}

export type CutPoseDetectableImage =
  | HTMLImageElement
  | HTMLCanvasElement
  | ImageBitmap
  | ImageData
  | { readonly width: number; readonly height: number };

export interface CutPoseDetectorHandle<TResult = unknown> {
  detect(image: CutPoseDetectableImage): TResult | Promise<TResult>;
  close?: () => void;
}

export interface Extract3dPoseFromCutDeps {
  readonly decodeImage?: (dataUrl: string) => Promise<CutPoseDetectableImage>;
  readonly detectPose?: (image: CutPoseDetectableImage) => Promise<unknown>;
  readonly detectHands?: (image: CutPoseDetectableImage) => Promise<unknown>;
  readonly detectFace?: (image: CutPoseDetectableImage) => Promise<unknown>;
  readonly loadPoseDetector?: () => Promise<CutPoseDetectorHandle>;
  readonly loadHandDetector?: () => Promise<CutPoseDetectorHandle>;
  readonly loadFaceDetector?: () => Promise<CutPoseDetectorHandle>;
}

let cachedPhotoFaceLandmarker: StudioMediaPipeVisionFaceLandmarker | null = null;
let cachedPhotoFaceDelegate: StudioMediaPipeVisionDelegate | null = null;
let initPhotoFacePromise: Promise<StudioMediaPipeVisionFaceLandmarker> | null = null;
let initPhotoFaceDelegate: StudioMediaPipeVisionDelegate | null = null;
let photoFaceGeneration = 0;

/**
 * 정지 컷 표정 분석용 IMAGE 모드 MediaPipe FaceLandmarker 싱글턴.
 * 전역 `runStudioMediaPipeVisionTaskCreation({ owner: "vrm-photo-face" })` 큐로 초기화 충돌을 막는다.
 */
export async function initPhotoFaceLandmarker(options: {
  readonly delegate?: StudioMediaPipeVisionDelegate;
  readonly signal?: AbortSignal;
} = {}): Promise<StudioMediaPipeVisionFaceLandmarker> {
  const delegate = options.delegate ?? "GPU";
  if (cachedPhotoFaceLandmarker) {
    if (cachedPhotoFaceDelegate !== delegate) {
      throw new Error("Photo face landmarker singleton is already owned by another delegate.");
    }
    return cachedPhotoFaceLandmarker;
  }
  if (initPhotoFacePromise) {
    if (initPhotoFaceDelegate !== delegate) {
      throw new Error("Photo face landmarker initialization is already running with another delegate.");
    }
    return initPhotoFacePromise;
  }

  const generation = photoFaceGeneration;
  const pending = (async () => {
    const { createCutFaceLandmarker } = await import("./reverse-cut-face-landmarker");
    const landmarker = await createCutFaceLandmarker(delegate, options.signal);
    if (generation !== photoFaceGeneration) {
      try {
        landmarker.close();
      } catch (closeErr) {
        void closeErr;
      }
      throw new Error("Photo face landmarker initialization was disposed.");
    }
    cachedPhotoFaceLandmarker = landmarker;
    cachedPhotoFaceDelegate = delegate;
    return landmarker;
  })();

  initPhotoFacePromise = pending;
  initPhotoFaceDelegate = delegate;
  try {
    return await pending;
  } finally {
    if (initPhotoFacePromise === pending) {
      initPhotoFacePromise = null;
      initPhotoFaceDelegate = null;
    }
  }
}

export function disposePhotoFaceLandmarker(): void {
  photoFaceGeneration += 1;
  const active = cachedPhotoFaceLandmarker;
  cachedPhotoFaceLandmarker = null;
  cachedPhotoFaceDelegate = null;
  initPhotoFacePromise = null;
  initPhotoFaceDelegate = null;
  if (!active) return;
  try {
    active.close();
  } catch (closeErr) {
    void closeErr;
  }
}

function roundVec3(vec: readonly [number, number, number]): readonly [number, number, number] {
  return Object.freeze([
    Math.round(vec[0] * 10_000) / 10_000,
    Math.round(vec[1] * 10_000) / 10_000,
    Math.round(vec[2] * 10_000) / 10_000,
  ]);
}

/**
 * VRM 표정 가중치에서 포저 빠른 표정 프리셋(`calm`/`smile`/`angry`/`sad`/`surprise`)을 고른다.
 */
export function selectDominantQuickExpression(
  expressions: Readonly<Record<string, number>>,
): { readonly expressionId: QuickExpressionPresetId; readonly score: number } {
  const candidates: readonly (readonly [QuickExpressionPresetId, number])[] = [
    ["smile", Number.isFinite(expressions.happy) ? expressions.happy! : 0],
    ["angry", Number.isFinite(expressions.angry) ? expressions.angry! : 0],
    ["sad", Number.isFinite(expressions.sad) ? expressions.sad! : 0],
    ["surprise", Number.isFinite(expressions.surprised) ? expressions.surprised! : 0],
  ];
  let bestId: QuickExpressionPresetId = "calm";
  let bestScore = 0;
  for (const [id, score] of candidates) {
    if (score > bestScore) {
      bestId = id;
      bestScore = score;
    }
  }
  if (bestScore < 0.28) {
    return { expressionId: "calm", score: Math.max(0, 1 - bestScore) };
  }
  return { expressionId: bestId, score: bestScore };
}

/**
 * 손가락 본 회전 맵의 평균 굴곡 각도로 포저 빠른 손 파지 프리셋을 고른다.
 */
export function inferHandGripPresetFromFingerEdits(
  fingerEdits: Readonly<Record<string, readonly [number, number, number]>>,
  detectedSides: readonly StudioVrmPhotoHandSide[],
): HandGripQuickPresetId {
  return readDetectedHandGrip(fingerEdits, detectedSides) ?? "open-hand";
}

function readDetectedHandGrip(
  fingerEdits: Readonly<BoneEulerMap>,
  detectedSides: readonly StudioVrmPhotoHandSide[],
): HandGripQuickPresetId | undefined {
  if (!detectedSides.length) return undefined;
  let curlSum = 0;
  let curlCount = 0;
  let thumbCurlSum = 0;
  let thumbCount = 0;
  for (const [boneName, rot] of Object.entries(fingerEdits)) {
    if (!detectedSides.some(side => boneName.startsWith(side))) continue;
    if (!rot.every(Number.isFinite)) continue;
    const curl = Math.abs(rot[2]);
    if (/Thumb/iu.test(boneName)) {
      thumbCurlSum += Math.max(curl, Math.abs(rot[1] ?? 0));
      thumbCount += 1;
    } else if (/Index|Middle|Ring|Little/iu.test(boneName)) {
      curlSum += curl;
      curlCount += 1;
    }
  }
  if (!curlCount) return undefined;
  const avgFingerCurl = curlSum / curlCount;
  const avgThumbCurl = thumbCount > 0 ? thumbCurlSum / thumbCount : 0;
  if (avgFingerCurl >= 1.05) return "fist";
  if (avgFingerCurl >= 0.72) return "sword-hilt";
  if (avgFingerCurl >= 0.42 || avgThumbCurl >= 0.55) return "phone-grip";
  return "open-hand";
}

function createOverlayOnlyFallback(
  reasonKo: string,
  warnings: readonly string[] = [],
  confidence?: CutPoseConfidenceSummary,
): ExtractedCut3dPoseResult {
  return Object.freeze({
    status: "overlay-only",
    reasonKo,
    confidence: confidence ?? Object.freeze({
      overall: 0,
      coverage: 0,
      quality: "low",
      groups: Object.freeze({
        torso: 0,
        leftArm: 0,
        rightArm: 0,
        leftLeg: 0,
        rightLeg: 0,
      }),
      lowConfidenceGroups: Object.freeze([
        "torso",
        "leftArm",
        "rightArm",
        "leftLeg",
        "rightLeg",
      ] as const),
    }),
    mannequinJoints: Object.freeze({}),
    pelvisOffset: Object.freeze([0, 0, 0] as const),
    appliedJoints: Object.freeze([]),
    bones: Object.freeze({}),
    expressionId: "calm",
    expressionDetected: false,
    handGripId: "open-hand",
    handDetectedSides: Object.freeze([]),
    warnings: Object.freeze([...warnings]),
  });
}

async function defaultDecodeCutImage(dataUrl: string): Promise<HTMLImageElement> {
  if (typeof Image === "undefined") {
    throw new Error("이 환경에서는 컷 이미지를 디코딩할 수 없어요.");
  }
  const image = await new Promise<HTMLImageElement | null>((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = dataUrl;
  });
  if (!image) throw new Error("컷 이미지를 불러오지 못했어요.");
  validateSourceDimensions(image.naturalWidth, image.naturalHeight);
  return image;
}

export function toExtractedPoseMetadata(
  result: ExtractedCut3dPoseResult,
): ExtractedPoseMetadata {
  const mannequinJoints: Partial<Record<StudioMannequinJointId, readonly [number, number, number]>> = {};
  for (const [key, value] of Object.entries(result.mannequinJoints)) {
    if (!value) continue;
    mannequinJoints[key as StudioMannequinJointId] = roundVec3(value);
  }
  // 정규화 과정에서 생략된 0도도 실제로 읽은 관절이면 기존 굽힘을 펴야 한다.
  for (const joint of result.appliedJoints) mannequinJoints[joint] ??= [0, 0, 0];
  const handGrips: Partial<Record<StudioVrmPhotoHandSide, HandGripQuickPresetId>> = {};
  for (const side of result.handDetectedSides) {
    const grip = readDetectedHandGrip(result.bones, [side]);
    if (grip) handGrips[side] = grip;
  }
  const bones: Record<string, readonly [number, number, number]> = {};
  for (const [key, value] of Object.entries(result.bones)) {
    bones[key] = roundVec3(value);
  }
  return Object.freeze({
    status: result.status,
    overallConfidence: result.confidence.overall,
    quality: result.confidence.quality,
    lowConfidenceGroups: Object.freeze([...result.confidence.lowConfidenceGroups]),
    mannequinJoints: Object.freeze(mannequinJoints),
    pelvisOffset: roundVec3(result.pelvisOffset),
    ...(Object.keys(bones).length > 0 ? { bones: Object.freeze(bones) } : {}),
    expressionId: result.expressionId,
    expressionDetected: result.expressionDetected,
    handGrips: Object.freeze(handGrips),
    handGripId: result.handGripId,
    appliedJointCount: result.appliedJoints.length,
  });
}

function assertNotAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new Error("3D 포즈 추출을 취소했어요.");
  }
}

/**
 * 2D 컷 이미지에서 온디바이스 MediaPipe로 3D 포즈·손 파지·표정을 추출한다.
 * 인물이 없거나 포즈 검출이 불가능하면 `status: "overlay-only"` 폴백을 돌려준다.
 */
export async function extract3dPoseFromCutImage(
  input: Extract3dPoseFromCutInput,
  deps: Extract3dPoseFromCutDeps = {},
): Promise<ExtractedCut3dPoseResult> {
  if (input.sourceRights !== undefined) {
    requireConfirmedSourceRights(input.sourceRights);
  }
  validateSourceImageDataUrl(input.sourceDataUrl);
  assertNotAborted(input.signal);

  input.onProgress?.("loading-image");
  const decodeImage = deps.decodeImage ?? defaultDecodeCutImage;
  const image = await decodeImage(input.sourceDataUrl);
  assertNotAborted(input.signal);
  if ("naturalWidth" in image && "naturalHeight" in image && image.naturalWidth > 0 && image.naturalHeight > 0) {
    validateSourceDimensions(image.naturalWidth, image.naturalHeight);
  } else if ("width" in image && "height" in image && image.width > 0 && image.height > 0) {
    validateSourceDimensions(image.width, image.height);
  }

  input.onProgress?.("loading-detectors");
  assertNotAborted(input.signal);
  const { inferCutPose } = await import("./reverse-cut-pose-inference");
  assertNotAborted(input.signal);

  const delegate = input.delegate ?? "GPU";
  const estimate = await inferCutPose(image, deps, {
    delegate,
    generationId: input.generationId,
    minimumVisibility: input.minimumVisibility,
    jointScope: input.jointScope,
    onProgress: stage => input.onProgress?.(stage),
    assertActive: () => assertNotAborted(input.signal),
    loadFace: () => initPhotoFaceLandmarker({ delegate, signal: input.signal }),
  });
  assertNotAborted(input.signal);
  if (estimate.status === "overlay-only") {
    input.onProgress?.("done");
    return createOverlayOnlyFallback(estimate.reasonKo, estimate.warnings);
  }
  const { applyPlan, confidence, handInference, expressions, bones, warnings } = estimate;
  if (applyPlan.appliedJoints.length === 0) {
    warnings.push("가시 관절 수가 부족해 자동 적용을 생략했어요.");
    input.onProgress?.("done");
    return createOverlayOnlyFallback(
      "인물 관절이 많이 가려져 있어 배경 참고 오버레이만 전달해요.",
      warnings,
      confidence,
    );
  }

  const handGripId = inferHandGripPresetFromFingerEdits(
    handInference.fingerEdits,
    handInference.detectedSides,
  );
  const expressionId = expressions ? selectDominantQuickExpression(expressions).expressionId : "calm";
  const lowGroupNotice = confidence.lowConfidenceGroups.length > 0
    ? ` (보정 권장 부위: ${confidence.lowConfidenceGroups.join(", ")})`
    : "";
  input.onProgress?.("done");
  return Object.freeze({
    status: "extracted",
    reasonKo: `3D 관절 ${applyPlan.appliedJoints.length}개를 추출했어요 · 신뢰도 ${Math.round(confidence.overall * 100)}%${lowGroupNotice}`,
    confidence,
    mannequinJoints: Object.freeze({ ...applyPlan.pose.joints }),
    pelvisOffset: applyPlan.pose.pelvisOffset,
    appliedJoints: applyPlan.appliedJoints,
    bones,
    expressionId,
    expressionDetected: !!expressions,
    handGripId,
    handDetectedSides: handInference.detectedSides,
    warnings: Object.freeze(warnings),
  });
}
