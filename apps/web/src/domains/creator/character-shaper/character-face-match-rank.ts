/**
 * 얼굴 파츠 추천(G05) — 범주별 가중 거리로 상위 3개 고르기.
 *
 * 참고 얼굴과 프리셋은 서로 다른 세계(사람 · 웹툰 그림 대 자체 중립 두상)라 기술자 값을 그대로 비교하지 않는다.
 *  - 참고: 화풍별 평균 · 퍼짐(`FACE_MATCH_STYLE_NORMS`)에 대한 표준 점수 z_r.
 *  - 프리셋: 중립 두상(모든 슬롯 중립) 대비 차이를 카탈로그 안 퍼짐으로 나눈 z_p(색인에 미리 계산된 값으로).
 * 거리 = √(Σ w·c·(z_r − z_p)² / Σ w·c). w 는 기술자 가중치, c 는 그 기술자의 측정 신뢰도다. 카탈로그 안에서 거의
 * 변하지 않는 기술자(퍼짐 < minSpread)는 그 범주의 순위에 쓰지 않는다. 같은 거리면 카탈로그 순서가 앞선다.
 *
 * 화풍 평균은 일반적인 정면 얼굴 비율에서 잡은 출발값이다(사람: 인체 계측 문헌의 대략값, 웹툰: 큰 눈 · 작은 코와 입).
 * 동의받은 사진 · 자체 그림 평가 세트로 다시 맞춰야 한다(증거 원장 G05 설계 7항).
 */
import {
  FACE_MATCH_CATEGORIES,
  FACE_MATCH_CATEGORY_LABELS,
  FACE_MATCH_DESCRIPTORS,
  faceMatchDescriptorsOf,
  type FaceMatchCategory,
  type FaceMatchDescriptorId,
  type FaceMatchDescriptorValues,
} from "./character-face-match-descriptors";

export const FACE_MATCH_INDEX_SCHEMA = "toonstudio.character-face-match-index" as const;

export interface CharacterFaceMatchIndexCategory {
  /** 카탈로그 안 기술자별 표준편차. */
  readonly spread: Readonly<Record<string, number>>;
  readonly entries: readonly { readonly id: string; readonly d: Readonly<Record<string, number>> }[];
}

export interface CharacterFaceMatchIndex {
  readonly schema: typeof FACE_MATCH_INDEX_SCHEMA;
  readonly version: 1;
  readonly extractorVersion: number;
  readonly neutralHead: string;
  /** SHA-256(카탈로그 서명). 프리셋이 바뀌었는데 색인을 다시 만들지 않으면 시험이 실패한다. */
  readonly catalogHash: string;
  /** 모든 슬롯이 중립인 두상의 기술자. */
  readonly neutral: Readonly<Record<string, number>>;
  readonly categories: Readonly<Record<FaceMatchCategory, CharacterFaceMatchIndexCategory>>;
}

/** photo = 실사 사진, drawing = 웹툰 · 만화 그림, calibration = 중립 두상 자체(시험 · 진단용). */
export type FaceMatchStyle = "photo" | "drawing" | "calibration";

export const FACE_MATCH_STYLE_LABELS: Readonly<Record<Exclude<FaceMatchStyle, "calibration">, string>> = Object.freeze({
  photo: "사진",
  drawing: "웹툰 그림",
});

type Norm = readonly [mean: number, spread: number];

export const FACE_MATCH_STYLE_NORMS: Readonly<Record<Exclude<FaceMatchStyle, "calibration">, Readonly<Record<FaceMatchDescriptorId, Norm>>>> = Object.freeze({
  photo: {
    faceWidth: [2.2, 0.12], jawMid: [0.9, 0.05], jawLower: [0.66, 0.07], chinAngle: [104, 8], aspect: [0.87, 0.07], lowerFace: [1.9, 0.15],
    eyeAspect: [0.33, 0.06], eyeTilt: [4, 4], eyeSize: [0.48, 0.04], eyeSpacing: [0.53, 0.045],
    noseLength: [0.72, 0.07], noseWidth: [0.55, 0.06],
    mouthWidth: [0.8, 0.07], lipRatio: [0.36, 0.08],
  },
  drawing: {
    faceWidth: [1.9, 0.15], jawMid: [0.85, 0.06], jawLower: [0.55, 0.08], chinAngle: [95, 10], aspect: [0.75, 0.09], lowerFace: [1.4, 0.2],
    eyeAspect: [0.7, 0.15], eyeTilt: [3, 6], eyeSize: [0.6, 0.08], eyeSpacing: [0.72, 0.09],
    noseLength: [0.55, 0.1], noseWidth: [0.25, 0.1],
    mouthWidth: [0.5, 0.12], lipRatio: [0.25, 0.12],
  },
});

/** 참고 z 점수 상한(사진 · 그림). 기형 측정이 한 기술자로 순위를 뒤집지 않게. */
const Z_LIMIT = 3;
/** 범주 신뢰도가 이보다 낮으면 후보를 내지 않는다. */
export const FACE_MATCH_CATEGORY_GATE = 0.25;
/** 근거 문구에 올리는 최소 |z|. */
const REASON_Z = 0.5;
const TOP_K = 3;

export interface FaceMatchCandidate {
  readonly entryId: string;
  readonly distance: number;
  /** 0..100 — exp(−d²/2). */
  readonly similarity: number;
}

export interface FaceMatchCategoryResult {
  readonly category: FaceMatchCategory;
  readonly label: string;
  /** ranked = 후보 있음, uncertain = 신뢰도가 문턱보다 낮음, unmeasured = 잴 수 있는 기술자가 없음. */
  readonly status: "ranked" | "uncertain" | "unmeasured";
  readonly confidence: number;
  readonly candidates: readonly FaceMatchCandidate[];
  /** 미리 고른 후보(1위). 후보가 없으면 null. */
  readonly preselectedId: string | null;
  /** 측정 근거(예: "눈꼬리 +8°"). */
  readonly reasons: readonly string[];
  /** 이 범주에서 잰 기술자 수 / 쓸 수 있는 기술자 수. */
  readonly measured: number;
  readonly informative: number;
}

export type FaceMatchConfidence = Readonly<Partial<Record<FaceMatchDescriptorId, number>>>;

function informativeIds(index: CharacterFaceMatchIndex, category: FaceMatchCategory): FaceMatchDescriptorId[] {
  return faceMatchDescriptorsOf(category).filter((id) => (index.categories[category].spread[id] ?? 0) >= FACE_MATCH_DESCRIPTORS[id].minSpread);
}

function referenceZ(index: CharacterFaceMatchIndex, style: FaceMatchStyle, id: FaceMatchDescriptorId, value: number, category: FaceMatchCategory): number {
  const [mean, spread] = style === "calibration"
    ? [index.neutral[id] ?? 0, index.categories[category].spread[id] ?? 1]
    : FACE_MATCH_STYLE_NORMS[style][id];
  const z = (value - mean) / Math.max(1e-6, spread);
  // 중립 두상 자체(calibration)는 프리셋과 같은 공간이라 자르지 않는다.
  return style === "calibration" ? z : Math.max(-Z_LIMIT, Math.min(Z_LIMIT, z));
}

/** 화풍 평균 · 퍼짐에 대한 참고 측정값의 표준 점수(잘림 포함). STC 특징 수준 판정에 쓴다. */
export function faceMatchStyleZ(style: Exclude<FaceMatchStyle, "calibration">, id: FaceMatchDescriptorId, value: number): number {
  const [mean, spread] = FACE_MATCH_STYLE_NORMS[style][id];
  return Math.max(-Z_LIMIT, Math.min(Z_LIMIT, (value - mean) / Math.max(1e-6, spread)));
}

function presetZ(index: CharacterFaceMatchIndex, category: FaceMatchCategory, id: FaceMatchDescriptorId, value: number): number {
  return (value - (index.neutral[id] ?? 0)) / Math.max(1e-6, index.categories[category].spread[id] ?? 1);
}

function signed(value: number): string {
  const rounded = Math.round(value);
  return rounded > 0 ? `+${rounded}` : `${rounded}`;
}

/** 측정값을 화풍 평균과 비교한 근거 문구. 차이가 작으면 "평균에 가까워요". */
export function faceMatchReason(id: FaceMatchDescriptorId, value: number, style: FaceMatchStyle, index: CharacterFaceMatchIndex): string {
  const meta = FACE_MATCH_DESCRIPTORS[id];
  const mean = style === "calibration" ? (index.neutral[id] ?? value) : FACE_MATCH_STYLE_NORMS[style][id][0];
  if (meta.unit === "deg") return `${meta.label} ${signed(value - mean)}°`;
  return `${meta.label} ${signed(((value / Math.max(1e-6, mean)) - 1) * 100)}%`;
}

export function rankFaceMatchCategory(
  index: CharacterFaceMatchIndex,
  category: FaceMatchCategory,
  descriptors: FaceMatchDescriptorValues,
  confidence: FaceMatchConfidence,
  style: FaceMatchStyle,
): FaceMatchCategoryResult {
  const ids = informativeIds(index, category);
  const measuredIds = ids.filter((id) => typeof descriptors[id] === "number" && (confidence[id] ?? 0) > 0);
  const totalWeight = ids.reduce((sum, id) => sum + FACE_MATCH_DESCRIPTORS[id].weight, 0);
  const usedWeight = measuredIds.reduce((sum, id) => sum + FACE_MATCH_DESCRIPTORS[id].weight * (confidence[id] ?? 0), 0);
  const categoryConfidence = totalWeight > 0 ? usedWeight / totalWeight : 0;
  const zr = new Map(measuredIds.map((id) => [id, referenceZ(index, style, id, descriptors[id]!, category)] as const));
  const reasons = [...zr.entries()]
    .filter(([, z]) => Math.abs(z) >= REASON_Z)
    .sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]))
    .slice(0, 2)
    .map(([id]) => faceMatchReason(id, descriptors[id]!, style, index));
  const base = {
    category,
    label: FACE_MATCH_CATEGORY_LABELS[category],
    confidence: Math.round(categoryConfidence * 100) / 100,
    measured: measuredIds.length,
    informative: ids.length,
    reasons: Object.freeze(reasons.length > 0 || measuredIds.length === 0 ? reasons : ["평균에 가까워요"]),
  };
  if (measuredIds.length === 0 || usedWeight <= 0) {
    return Object.freeze({ ...base, status: "unmeasured", candidates: Object.freeze([]), preselectedId: null });
  }
  const candidates = index.categories[category].entries.map((entry, order) => {
    let sum = 0;
    for (const id of measuredIds) {
      const preset = entry.d[id];
      if (typeof preset !== "number") continue;
      const weight = FACE_MATCH_DESCRIPTORS[id].weight * (confidence[id] ?? 0);
      sum += weight * (zr.get(id)! - presetZ(index, category, id, preset)) ** 2;
    }
    const distance = Math.sqrt(sum / usedWeight);
    return { entryId: entry.id, distance, order };
  });
  candidates.sort((a, b) => a.distance - b.distance || a.order - b.order);
  const top = candidates.slice(0, TOP_K).map(({ entryId, distance }) => Object.freeze({
    entryId,
    distance: Math.round(distance * 1e4) / 1e4,
    similarity: Math.round(100 * Math.exp(-(distance ** 2) / 2)),
  }));
  if (categoryConfidence < FACE_MATCH_CATEGORY_GATE) {
    return Object.freeze({ ...base, status: "uncertain", candidates: Object.freeze(top), preselectedId: null });
  }
  return Object.freeze({ ...base, status: "ranked", candidates: Object.freeze(top), preselectedId: top[0]?.entryId ?? null });
}

export function rankCharacterFaceMatch(
  index: CharacterFaceMatchIndex,
  descriptors: FaceMatchDescriptorValues,
  confidence: FaceMatchConfidence,
  style: FaceMatchStyle,
): readonly FaceMatchCategoryResult[] {
  return Object.freeze(FACE_MATCH_CATEGORIES.map((category) => rankFaceMatchCategory(index, category, descriptors, confidence, style)));
}

/** 신뢰도 표시 문구. */
export function faceMatchConfidenceLabel(value: number): "높음" | "보통" | "낮음" {
  if (value >= 0.65) return "높음";
  if (value >= 0.4) return "보통";
  return "낮음";
}
