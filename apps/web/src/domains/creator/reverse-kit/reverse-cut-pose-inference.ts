import type { FaceLandmarkerResult, ImageSource } from "@mediapipe/tasks-vision";

import { createStudioMannequinPhotoPoseApplyPlan } from "../scene-3d/studio-mannequin-photo-pose-apply";
import {
  createStudioVrmPhotoHandInferenceResult,
  createStudioVrmPhotoHandUnavailableResult,
} from "../vrm/studio-vrm-photo-hand";
import {
  createStudioVrmPhotoPoseInferenceResult,
  StudioVrmPhotoPoseError,
  type StudioVrmPhotoPoseInferenceResult,
} from "../vrm/studio-vrm-photo-pose";
import {
  convertChannelsToVrmData,
  initPhotoHandLandmarker,
  initPhotoPoseLandmarker,
  processTrackingResult,
  type VrmTrackingData,
} from "../vrm/studio-vrm-webcam-tracking";
import type { StudioMediaPipeVisionDelegate } from "../workspace/mediapipe-vision-assets";
import type {
  CutPoseConfidenceSummary,
  CutPoseDetectableImage,
  Extract3dPoseFromCutDeps,
  Extract3dPoseFromCutInput,
} from "./reverse-cut-pose-extractor";

type PhotoImage = Extract<CutPoseDetectableImage, ImageSource>;
type LoadLandmarker = () => Promise<{ detect(image: PhotoImage): unknown }>;
type Options = Pick<Extract3dPoseFromCutInput, "generationId" | "jointScope" | "minimumVisibility" | "onProgress"> & {
  readonly delegate: StudioMediaPipeVisionDelegate;
  readonly assertActive: () => void;
  readonly loadFace: LoadLandmarker;
};

/** 권리와 크기를 확인한 이미지 한 장에서 인물과 손을 같은 미러 설정으로 계산한다. */
export async function inferCutPose(
  image: CutPoseDetectableImage,
  deps: Extract3dPoseFromCutDeps,
  options: Options,
) {
  const { delegate, assertActive, onProgress } = options;
  const minimumVisibility = options.minimumVisibility ?? 0.35;
  const warnings: string[] = [];
  // 포즈 인식기를 주입한 호출에서는 명시한 보조 인식기만 사용한다.
  const useDefaultDetectors = !deps.detectPose && !deps.loadPoseDetector;
  async function detect(
    direct: Extract3dPoseFromCutDeps["detectPose"],
    load: Extract3dPoseFromCutDeps["loadPoseDetector"],
    loadDefault: LoadLandmarker,
  ) {
    assertActive();
    if (direct) return direct.call(deps, image);
    if (load) {
      const detector = await load.call(deps);
      assertActive();
      return detector.detect(image);
    }
    if (!useDefaultDetectors) return null;
    const detector = await loadDefault();
    assertActive();
    // 크기만 있는 대역은 주입 인식기용이다. 기본 디코더는 HTMLImageElement를 반환한다.
    return detector.detect(image as PhotoImage);
  }

  onProgress?.("detecting-pose");
  let rawPose: unknown;
  try {
    rawPose = await detect(deps.detectPose, deps.loadPoseDetector, () => initPhotoPoseLandmarker({ delegate }));
  } catch (cause) {
    assertActive();
    warnings.push(cause instanceof Error ? cause.message : "포즈 인식기를 불러오지 못했어요.");
    return {
      status: "overlay-only" as const,
      reasonKo: "온디바이스 포즈 인식기를 준비하지 못해 배경 참고 오버레이 모드로 열었어요.",
      warnings,
    };
  }
  assertActive();
  let poseInference: StudioVrmPhotoPoseInferenceResult;
  try {
    poseInference = createStudioVrmPhotoPoseInferenceResult(
      options.generationId ?? 1, rawPose, { mirror: false, minimumVisibility },
    );
  } catch (cause) {
    warnings.push(
      cause instanceof StudioVrmPhotoPoseError && cause.code === "no-pose"
        ? "컷 안에서 한 사람의 전신·상체 포즈를 찾지 못했어요."
        : (cause instanceof Error ? cause.message : "포즈 랜드마크를 해석하지 못했어요."),
    );
    return {
      status: "overlay-only" as const,
      reasonKo: "컷에서 인물을 찾지 못해 배경 참고 오버레이만 전달해요. 포저에서 직접 자세를 맞춰 주세요.",
      warnings,
    };
  }

  assertActive();
  onProgress?.("detecting-hands");
  let handInference = createStudioVrmPhotoHandUnavailableResult("model-unavailable");
  try {
    const rawHands = await detect(deps.detectHands, deps.loadHandDetector, () => initPhotoHandLandmarker({ delegate }));
    assertActive();
    if (rawHands !== null && rawHands !== undefined) {
      handInference = createStudioVrmPhotoHandInferenceResult(rawHands, {
        mirror: false,
        bodyLandmarks: poseInference.normalizedLandmarks,
      });
    }
  } catch (cause) {
    assertActive();
    warnings.push(cause instanceof Error ? cause.message : "손 모양 추출을 건너뛰었어요.");
    handInference = createStudioVrmPhotoHandUnavailableResult("inference-failed");
  }
  assertActive();

  onProgress?.("detecting-face");
  let face: VrmTrackingData | undefined;
  try {
    const rawFace = await detect(deps.detectFace, deps.loadFaceDetector, options.loadFace);
    assertActive();
    if (rawFace && typeof rawFace === "object") {
      const channels = processTrackingResult(rawFace as FaceLandmarkerResult);
      if (channels) {
        face = convertChannelsToVrmData(channels, {
          gazeLock: false,
          mirrorMode: false,
          sensitivity: 1,
          smoothing: 1,
          fingerTracking: false,
          resolveExpressionConflicts: true,
        });
      }
    }
  } catch (cause) {
    assertActive();
    warnings.push(cause instanceof Error ? cause.message : "표정 추출을 건너뛰었어요.");
  }
  assertActive();

  onProgress?.("solving");
  assertActive();
  const applyPlan = createStudioMannequinPhotoPoseApplyPlan({
    mediaPipeLandmarks: poseInference.worldLandmarks,
    handDetections: handInference.detections.map(({ side, handedness, worldLandmarks }) => ({
      side, handedness, worldLandmarks,
    })),
    mirrorMode: false,
    minimumVisibility,
    jointScope: options.jointScope ?? "full",
  });
  const confidence: CutPoseConfidenceSummary = Object.freeze({
    overall: poseInference.confidence.overall,
    coverage: poseInference.confidence.coverage,
    quality: poseInference.confidence.quality,
    groups: Object.freeze({ ...poseInference.confidence.groups }),
    lowConfidenceGroups: Object.freeze([...poseInference.confidence.lowConfidenceGroups]),
  });
  const bones = Object.freeze({
    ...poseInference.bones,
    ...face?.bones,
    ...handInference.fingerEdits,
  });
  return { status: "solved" as const, applyPlan, confidence, handInference, expressions: face?.expressions, bones, warnings };
}
