/**
 * 얼굴 파츠 추천(G05) 결과 → STC 특징 프로필(`StcFaceFeatureProfile`).
 *
 * STC 안내 흐름의 첫 분석 제공자가 쓰는 순수 변환이다. 기하로 잴 수 있는 얼굴형 · 눈 · 코 · 입만 채우고, 헤어 · 색은
 * 재지 않으므로 기본값에 신뢰도 0 을 붙여 사용자가 확인하게 한다(지어내지 않는다). 수준(작게 · 보통 · 크게)은 화풍
 * 평균 대비 표준 점수로 가르고, 코 높이는 정면에서 잰 코 길이로 읽는다(적응형 조형에서 코를 높이면 코끝이 올라가
 * 정면 코 길이가 짧아진다).
 */
import { createManualStcProfile, STC_FACE_SHAPE_ENTRY_IDS } from "./stc-guided-flow";

import type { FaceMatchReport } from "./character-face-match-analysis";
import type { FaceMatchDescriptorId } from "./character-face-match-descriptors";
import { faceMatchStyleZ } from "./character-face-match-rank";
import type { StcEyeTilt, StcFaceFeatureProfile, StcFaceShapeKind, StcFeatureKey, StcTriLevel } from "./stc-guided-flow";

const LEVEL_Z = 0.6;

function level(z: number | null): StcTriLevel {
  if (z === null) return "medium";
  return z >= LEVEL_Z ? "high" : z <= -LEVEL_Z ? "low" : "medium";
}

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

export function stcProfileFromFaceMatchReport(report: FaceMatchReport): StcFaceFeatureProfile {
  const base = createManualStcProfile();
  const { descriptors } = report.analysis;
  const z = (id: FaceMatchDescriptorId): number | null => {
    const value = descriptors[id];
    return typeof value === "number" ? faceMatchStyleZ(report.style, id, value) : null;
  };
  const category = (id: string) => report.categories.find((item) => item.category === id);
  const confidenceOf = (id: string) => category(id)?.confidence ?? 0;

  const shapeKinds = Object.entries(STC_FACE_SHAPE_ENTRY_IDS) as [StcFaceShapeKind, string][];
  const faceCandidates = category("face-shape")?.candidates ?? [];
  const faceShape = faceCandidates
    .map((candidate) => shapeKinds.find(([, entryId]) => entryId === candidate.entryId)?.[0])
    .find((kind): kind is StcFaceShapeKind => Boolean(kind)) ?? "balanced";
  const tiltZ = z("eyeTilt");
  const eyeTilt: StcEyeTilt = tiltZ === null ? "neutral" : tiltZ >= LEVEL_Z ? "up" : tiltZ <= -LEVEL_Z ? "down" : "neutral";
  const noseLengthZ = z("noseLength");
  const chinZ = z("chinAngle");
  const cheekZ = z("faceWidth");

  const confidence: Partial<Record<StcFeatureKey, number>> = {
    faceShape: confidenceOf("face-shape"),
    eyeSize: confidenceOf("eyes"),
    eyeSpacing: confidenceOf("eyes"),
    eyeTilt: confidenceOf("eyes"),
    noseHeight: confidenceOf("nose"),
    noseWidth: confidenceOf("nose"),
    mouthWidth: confidenceOf("mouth"),
    lipFullness: confidenceOf("mouth"),
    // 기하로 재지 않는 항목 — 기본값이므로 꼭 확인하게 한다.
    hairStyle: 0,
    hairColor: 0,
    irisColor: 0,
    skinTone: 0,
  };
  return Object.freeze({
    ...base,
    faceShape,
    cheekFullness: cheekZ === null ? base.cheekFullness : clamp01(0.35 + cheekZ * 0.12),
    chinPointedness: chinZ === null ? base.chinPointedness : clamp01(0.5 - chinZ * 0.15),
    eyeSize: level(z("eyeSize")),
    eyeSpacing: level(z("eyeSpacing")),
    eyeTilt,
    noseHeight: level(noseLengthZ === null ? null : -noseLengthZ),
    noseWidth: level(z("noseWidth")),
    mouthWidth: level(z("mouthWidth")),
    lipFullness: level(z("lipRatio")),
    source: "provider",
    confidence: Object.freeze(confidence),
  });
}
