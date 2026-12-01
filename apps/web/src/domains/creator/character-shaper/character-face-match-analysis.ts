/**
 * 얼굴 파츠 추천(G05) — 표식점 → 기술자 + 항목별 신뢰도 + 수동 폴백 판단.
 *
 * FaceLandmarker 는 점마다 신뢰도를 주지 않으므로 기하로 판단한다.
 *  - 얼굴 크기: 눈 사이 거리(픽셀)가 작으면 전체 신뢰도를 낮춘다.
 *  - 고개 돌림: 정규화 좌표에서 코끝이 두 눈 가운데에서 벗어난 만큼 낮춘다(정면이 아니면 폭 · 길이 비가 틀어진다).
 *  - 감은 눈: 눈 세로 비가 아주 작으면 눈 모양 항목을 낮춘다.
 *  - 벌린 입: 안쪽 입술 사이가 벌어졌으면 입술 두께 · 입 너비를 낮춘다.
 *  - 잘린 윤곽: 얼굴 윤곽이 이미지 가장자리에 닿으면 얼굴형 항목을 낮춘다.
 * 수동 6점은 사용자가 직접 찍은 점이라 잴 수 있는 항목만 일정한 신뢰도를 준다. 사진은 여기 들어오지 않는다(점만 받는다).
 */
import {
  extractFaceMatchDescriptors,
  faceMatchFrame,
  toFaceMatchFrame,
  type FaceMatchDescriptorId,
  type FaceMatchDescriptorValues,
  type FaceMatchKeypoints,
} from "./character-face-match-descriptors";
import {
  rankCharacterFaceMatch,
  type CharacterFaceMatchIndex,
  type FaceMatchCategoryResult,
  type FaceMatchConfidence,
  type FaceMatchStyle,
} from "./character-face-match-rank";

export type FaceMatchSource = "detected" | "manual";

export interface FaceMatchAnalysisInput {
  readonly keypoints: FaceMatchKeypoints;
  readonly source: FaceMatchSource;
  readonly imageWidth: number;
  readonly imageHeight: number;
}

export interface FaceMatchAnalysis {
  readonly source: FaceMatchSource;
  readonly descriptors: FaceMatchDescriptorValues;
  readonly confidence: FaceMatchConfidence;
  /** 0..1 — 얼굴 크기 · 고개 돌림으로 본 전체 신뢰도. */
  readonly overall: number;
  /** 사용자에게 보여 줄 측정 주의(해요체). */
  readonly notes: readonly string[];
  /** 검출 결과를 그대로 믿기 어려워 수동 6점을 권하는지. */
  readonly suggestManual: boolean;
}

/** 수동 6점으로 잰 항목의 신뢰도. */
export const FACE_MATCH_MANUAL_CONFIDENCE = 0.7;
/** 검출 전체 신뢰도가 이보다 낮으면 수동 6점을 권한다. */
export const FACE_MATCH_DETECTION_GATE = 0.45;

const IOD_LOW_PX = 24;
const IOD_GOOD_PX = 60;
const YAW_FREE = 0.06;
const YAW_SPAN = 0.22;
const CLOSED_EYE_ASPECT = 0.12;
const OPEN_MOUTH_RATIO = 0.12;
const EDGE_MARGIN = 0.01;

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

const EYE_SHAPE: readonly FaceMatchDescriptorId[] = ["eyeAspect", "eyeTilt", "eyeSize"];
const FACE_SHAPE: readonly FaceMatchDescriptorId[] = ["faceWidth", "jawMid", "jawLower", "chinAngle", "aspect"];

export function analyzeFaceMatchKeypoints(input: FaceMatchAnalysisInput): FaceMatchAnalysis | null {
  const descriptors = extractFaceMatchDescriptors(input.keypoints);
  const frame = faceMatchFrame(input.keypoints);
  if (!descriptors || !frame) return null;
  const confidence: Partial<Record<FaceMatchDescriptorId, number>> = {};
  const notes: string[] = [];

  if (input.source === "manual") {
    for (const id of Object.keys(descriptors) as FaceMatchDescriptorId[]) confidence[id] = FACE_MATCH_MANUAL_CONFIDENCE;
    notes.push("직접 찍은 점 6개로 잰 값이에요. 눈 모양 · 코 너비 · 입술 두께 · 턱선은 점 6개로 잴 수 없어요.");
    return Object.freeze({
      source: "manual",
      descriptors,
      confidence: Object.freeze(confidence),
      overall: FACE_MATCH_MANUAL_CONFIDENCE,
      notes: Object.freeze(notes),
      suggestManual: false,
    });
  }

  const sizeFactor = clamp01((frame.iod - IOD_LOW_PX) / (IOD_GOOD_PX - IOD_LOW_PX)) * 0.7 + (frame.iod >= IOD_LOW_PX ? 0.3 : 0);
  if (frame.iod < IOD_GOOD_PX) notes.push("얼굴이 작게 나와서 값이 덜 정확해요. 얼굴을 크게 자른 이미지가 좋아요.");
  const noseOffset = Math.abs(toFaceMatchFrame(frame, input.keypoints.noseTip).x);
  const yawFactor = clamp01(1 - (noseOffset - YAW_FREE) / YAW_SPAN);
  if (noseOffset > YAW_FREE + YAW_SPAN * 0.35) notes.push("고개가 옆으로 돌아 있어요. 정면 얼굴일수록 정확해요.");
  const overall = Math.round(sizeFactor * yawFactor * 100) / 100;
  for (const id of Object.keys(descriptors) as FaceMatchDescriptorId[]) confidence[id] = overall;

  if (typeof descriptors.eyeAspect === "number" && descriptors.eyeAspect < CLOSED_EYE_ASPECT) {
    for (const id of EYE_SHAPE) if (confidence[id] !== undefined) confidence[id] = confidence[id]! * 0.35;
    notes.push("눈을 감은 것처럼 보여 눈 모양 값은 참고만 해 주세요.");
  }
  const { lipInnerTop, lipInnerBottom } = input.keypoints;
  if (lipInnerTop && lipInnerBottom && typeof descriptors.mouthWidth === "number" && descriptors.mouthWidth > 0) {
    const gap = Math.abs(toFaceMatchFrame(frame, lipInnerBottom).y - toFaceMatchFrame(frame, lipInnerTop).y) / descriptors.mouthWidth;
    if (gap > OPEN_MOUTH_RATIO) {
      if (confidence.lipRatio !== undefined) confidence.lipRatio *= 0.4;
      if (confidence.mouthWidth !== undefined) confidence.mouthWidth *= 0.8;
      notes.push("입을 벌리고 있어 입술 두께는 참고만 해 주세요.");
    }
  }
  const contour = input.keypoints.contour ?? [];
  const touchesEdge = contour.some(([point]) =>
    point.x <= input.imageWidth * EDGE_MARGIN || point.x >= input.imageWidth * (1 - EDGE_MARGIN)
    || point.y <= input.imageHeight * EDGE_MARGIN || point.y >= input.imageHeight * (1 - EDGE_MARGIN));
  if (touchesEdge) {
    for (const id of FACE_SHAPE) if (confidence[id] !== undefined) confidence[id] = confidence[id]! * 0.3;
    notes.push("얼굴 윤곽이 이미지 밖으로 잘려 얼굴형 값은 참고만 해 주세요.");
  }
  for (const id of Object.keys(confidence) as FaceMatchDescriptorId[]) confidence[id] = Math.round(confidence[id]! * 100) / 100;
  return Object.freeze({
    source: "detected",
    descriptors,
    confidence: Object.freeze(confidence),
    overall,
    notes: Object.freeze(notes),
    suggestManual: overall < FACE_MATCH_DETECTION_GATE,
  });
}

export interface FaceMatchReport {
  readonly analysis: FaceMatchAnalysis;
  readonly style: Exclude<FaceMatchStyle, "calibration">;
  readonly categories: readonly FaceMatchCategoryResult[];
}

export function buildFaceMatchReport(
  index: CharacterFaceMatchIndex,
  analysis: FaceMatchAnalysis,
  style: Exclude<FaceMatchStyle, "calibration">,
): FaceMatchReport {
  return Object.freeze({ analysis, style, categories: rankCharacterFaceMatch(index, analysis.descriptors, analysis.confidence, style) });
}
