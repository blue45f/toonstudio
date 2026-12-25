/**
 * 스케치 → 소재 추천 (STT 흡수) — 순수 코어.
 *
 * 낙서 스트로크의 기하 특징(닫힘·모서리·곡률·대칭·반경 변동·종횡비)을
 * 추출해 모양 가설을 세우고, 통합 소재 카탈로그(StudioUnifiedAssetItem)를
 * 그 가설과 대조해 닮은 소재를 순위와 "왜 닮았는지" 이유와 함께 돌려준다.
 * 텍스트 검색이 닿지 못하는 "머릿속 모양"을 그어서 찾는 동선이 목적이다.
 *
 * 전부 순수 함수다: 같은 스트로크·카탈로그는 언제나 같은 결과를 낸다
 * (난수·시각 없음). 좌표계는 호출부 자유(캔버스 px 등) — 특징은
 * 바운딩 박스 대각선으로 정규화해 스케일에 흔들리지 않는다.
 *
 * 빈 결과는 실패가 아니라 안내 대상이다: 상태(empty/too-small/no-match)와
 * 함께 `buildStudioSketchSearchGuidance`가 다음 행동(더 크게 그리기,
 * 닫힌 모양으로 그리기, 모양 이름으로 텍스트 검색 전환)을 돌려준다.
 */

import type { StudioUnifiedAssetItem } from "./unified-asset-catalog";
import {
  type StudioSketchPoint,
  type StudioSketchStroke,
  type StudioSketchShapeKind,
  type StudioSketchShapeHypothesis,
  type StudioSketchBounds,
  type StudioSketchFeatures,
  cleanPoints,
  type StrokeAnalysis,
  analyzeStroke,
  midpointVertexRatio,
  radialStats,
  symmetryScore,
  clamp01,
  classify,
} from "./sketch-stroke-shape-classifier";

export { STUDIO_SKETCH_SHAPE_LABELS } from "./sketch-stroke-shape-classifier";
export type {
  StudioSketchPoint,
  StudioSketchStroke,
  StudioSketchShapeKind,
  StudioSketchShapeHypothesis,
  StudioSketchBounds,
  StudioSketchFeatures,
} from "./sketch-stroke-shape-classifier";

export function extractStudioSketchFeatures(
  strokes: readonly StudioSketchStroke[],
): StudioSketchFeatures {
  const analyses = strokes
    .map((stroke) => analyzeStroke(stroke.points))
    .filter((entry): entry is StrokeAnalysis => entry !== null);
  const allPoints = analyses.flatMap((stroke) => [...stroke.points]);
  const pointCount = allPoints.length;
  const totalLength = analyses.reduce((sum, s) => sum + s.length, 0);
  const closedLength = analyses
    .filter((s) => s.closed)
    .reduce((sum, s) => sum + s.length, 0);
  const closedRatio = totalLength > 0 ? closedLength / totalLength : 0;

  let bounds: StudioSketchBounds | null = null;
  if (allPoints.length > 0) {
    let minX = Number.POSITIVE_INFINITY;
    let minY = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let maxY = Number.NEGATIVE_INFINITY;
    for (const point of allPoints) {
      if (point.x < minX) minX = point.x;
      if (point.y < minY) minY = point.y;
      if (point.x > maxX) maxX = point.x;
      if (point.y > maxY) maxY = point.y;
    }
    bounds = {
      minX,
      minY,
      maxX,
      maxY,
      width: maxX - minX,
      height: maxY - minY,
    };
  }
  const diagonal = bounds ? Math.hypot(bounds.width, bounds.height) : 0;
  const radial = radialStats(analyses);
  const pooled = analyses.length === 1
    ? [...analyses[0]!.points]
    : allPoints;
  const centerX = bounds ? (bounds.minX + bounds.maxX) / 2 : 0;
  const centerY = bounds ? (bounds.minY + bounds.maxY) / 2 : 0;

  const base: Omit<StudioSketchFeatures, "hypotheses"> = {
    strokeCount: analyses.length,
    pointCount,
    bounds,
    aspectRatio: bounds && bounds.height > 1e-9
      ? bounds.width / bounds.height
      : 1,
    normalizedLength: diagonal > 0 ? totalLength / diagonal : 0,
    closedRatio,
    isClosed: closedRatio >= 0.6,
    cornerCount: analyses.reduce((sum, s) => sum + s.corners, 0),
    midpointVertexRatio: midpointVertexRatio(analyses, bounds),
    curveRatio: (() => {
      const turns = analyses.reduce((sum, s) => sum + s.sampledTurns, 0);
      const gentle = analyses.reduce((sum, s) => sum + s.gentleTurns, 0);
      return turns > 0 ? gentle / turns : 0;
    })(),
    radialCv: radial ? Math.round(radial.cv * 1000) / 1000 : null,
    radialPeaks: radial ? radial.peaks : 0,
    notchRatio: radial && radial.notchRatio !== null
      ? Math.round(radial.notchRatio * 1000) / 1000
      : null,
    horizontalSymmetry: bounds
      ? symmetryScore(pooled, "x", centerX, diagonal)
      : 0,
    verticalSymmetry: bounds
      ? symmetryScore(pooled, "y", centerY, diagonal)
      : 0,
    dominantDirection: (() => {
      if (!bounds) return "mixed";
      const { width, height } = bounds;
      if (height <= width * 0.35) return "horizontal";
      if (width <= height * 0.35) return "vertical";
      if (analyses.length === 1 && analyses[0]!.points.length >= 2) {
        const pts = analyses[0]!.points;
        const dx = Math.abs(pts[pts.length - 1]!.x - pts[0]!.x);
        const dy = Math.abs(pts[pts.length - 1]!.y - pts[0]!.y);
        if (dx > 0 && dy > 0 && Math.min(dx, dy) / Math.max(dx, dy) >= 0.45) {
          return "diagonal";
        }
      }
      return "mixed";
    })(),
  };
  return { ...base, hypotheses: classify(base) };
}

/** 패널·접근성 문구용 한 줄 요약의 구조화 형태(코드+params). 증거가 없으면 null. */
export interface StudioSketchFeatureSummary { readonly code: "summary"; readonly params: Readonly<Record<string, string>> }

export function describeStudioSketchFeatures(
  features: StudioSketchFeatures,
): StudioSketchFeatureSummary | null {
  const primary = features.hypotheses[0];
  if (!primary) return null;
  return {
    code: "summary",
    params: {
      openness: features.isClosed ? "closed" : "open",
      cornerCount: String(features.cornerCount),
      labelCode: primary.kind,
      label: primary.label,
    },
  };
}

/** SVG path 문자열 (패널 미리보기 렌더 공용). */
export function studioSketchStrokePath(
  points: readonly StudioSketchPoint[],
): string {
  const cleaned = cleanPoints(points);
  if (cleaned.length === 0) return "";
  return cleaned
    .map((point, index) =>
      `${index === 0 ? "M" : "L"}${round2(point.x)},${round2(point.y)}`)
    .join(" ");
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

// ---------------------------------------------------------------------------
// 카탈로그 대조·추천
// ---------------------------------------------------------------------------

/** 모양 가설 → 카탈로그 텍스트에서 찾을 동의어 집합 (한국어·영어). */
export const STUDIO_SKETCH_SHAPE_LEXICON: Readonly<
  Record<StudioSketchShapeKind, readonly string[]>
> = Object.freeze({
  // 주의: 한 글자 부분 문자열("구")은 "구름" 같은 무관한 단어에 걸려 뺐다.
  circle: ["원", "동그라미", "원형", "circle", "ring", "링", "고리", "ball"],
  ellipse: ["타원", "ellipse", "oval", "알약", "pill", "capsule"],
  rectangle: [
    "사각", "네모", "직사각", "정사각", "rect", "box", "상자",
    "프레임", "frame", "창", "window", "문", "door", "책", "book",
    "티켓", "ticket", "카드", "card", "폴라로이드", "액자",
  ],
  triangle: ["삼각", "triangle", "산", "mountain", "지붕", "roof", "깃발", "flag"],
  diamond: ["마름모", "다이아", "diamond", "보석", "gem", "rhombus"],
  star: ["별", "star", "반짝", "sparkle", "별점"],
  heart: ["하트", "heart", "사랑", "love"],
  line: ["선", "라인", "line", "구분선", "밑줄", "화살표", "arrow", "꺾쇠"],
  blob: ["모양", "도형", "shape", "스티커", "장식", "decor"],
  "open-curve": ["곡선", "물결", "wave", "언덕", "hill", "구름", "cloud", "무지개", "rainbow"],
  scribble: ["낙서", "자유", "손그림", "doodle", "스케치"],
});

function normalizeText(value: string): string {
  return value.normalize("NFKC").trim().toLocaleLowerCase("ko-KR");
}

function itemHaystack(item: StudioUnifiedAssetItem): string {
  return normalizeText([
    item.id,
    item.title,
    item.description,
    item.categoryLabel,
    ...item.keywords,
    ...item.badges,
  ].join(" "));
}

/**
 * 아이템이 어떤 모양을 담고 있는지 추정한다.
 * 요소(element) 소스는 카탈로그 카테고리·id 접두가 정본 신호이고,
 * 그 외 소스는 키워서·제목의 모양 단어로 판정한다.
 */
export function studioSketchShapeKindsOfItem(
  item: StudioUnifiedAssetItem,
): ReadonlySet<StudioSketchShapeKind> {
  const kinds = new Set<StudioSketchShapeKind>();
  const haystack = itemHaystack(item);
  for (const kind of Object.keys(STUDIO_SKETCH_SHAPE_LEXICON) as StudioSketchShapeKind[]) {
    const terms = STUDIO_SKETCH_SHAPE_LEXICON[kind];
    if (terms.some((term) => haystack.includes(normalizeText(term)))) {
      kinds.add(kind);
    }
  }
  if (item.source.kind === "element") {
    const category = item.source.value.category;
    if (category === "shape") {
      // 도형 요소는 세부 id가 가설과 직접 닿지 않아도 blob 가설과는 닿는다.
      kinds.add("blob");
    }
    if (category === "frame") kinds.add("rectangle");
    if (category === "arrow") kinds.add("line");
    if (category === "line") kinds.add("line");
    if (category === "bubble") kinds.add("blob");
  }
  if (item.category === "scene") kinds.add("rectangle");
  return kinds;
}

/** 아이템 자체의 종횡비 (알 수 있는 소스만). 없으면 null. */
function itemAspectRatio(item: StudioUnifiedAssetItem): number | null {
  const source = item.source;
  if (source.kind === "element") {
    return source.value.height > 0
      ? source.value.width / source.value.height
      : null;
  }
  if (source.kind === "background") {
    return source.value.width && source.value.height
      ? source.value.width / source.value.height
      : null;
  }
  if (source.kind === "local") {
    return source.value.height > 0
      ? source.value.width / source.value.height
      : null;
  }
  if (source.kind === "builtin-raster") {
    return source.value.height > 0
      ? source.value.width / source.value.height
      : null;
  }
  return null;
}

export interface StudioSketchRecommendationReason { readonly code: "matchedShape" | "aspect" | "closedShape"; readonly params?: Readonly<Record<string, string>> }

export interface StudioSketchAssetRecommendation {
  readonly item: StudioUnifiedAssetItem;
  /** 0..1 종합 점수. */
  readonly score: number;
  /** 가장 강하게 닿은 모양 가설. */
  readonly matchedShape: StudioSketchShapeHypothesis;
  /** 구조화 이유 (최대 3개, 점수 기여 순) — 표시는 리졸버 sketch 구간이 해석한다. */
  readonly reasons: readonly StudioSketchRecommendationReason[];
}

export type StudioSketchRecommendStatus =
  | "empty"
  | "too-small"
  | "ok"
  | "no-match";

export interface StudioSketchRecommendResult {
  readonly status: StudioSketchRecommendStatus;
  readonly features: StudioSketchFeatures;
  readonly recommendations: readonly StudioSketchAssetRecommendation[];
}

export interface RecommendStudioAssetsForSketchInput {
  readonly strokes?: readonly StudioSketchStroke[];
  /** strokes 대신 이미 추출한 특징을 직접 줄 수도 있다. */
  readonly features?: StudioSketchFeatures;
  readonly catalog: readonly StudioUnifiedAssetItem[];
  readonly limit?: number;
  /** 이 점수 미만은 추천에서 제외한다 (기본 0.28). */
  readonly minScore?: number;
}

const HYPOTHESIS_RANK_WEIGHTS = [1, 0.55, 0.3] as const;

export function recommendStudioAssetsForSketch(
  input: RecommendStudioAssetsForSketchInput,
): StudioSketchRecommendResult {
  const features = input.features
    ?? extractStudioSketchFeatures(input.strokes ?? []);
  const limit = Math.max(1, Math.min(24, Math.floor(input.limit ?? 8)));
  const minScore = input.minScore ?? 0.28;

  if (features.strokeCount === 0 || features.pointCount === 0) {
    return { status: "empty", features, recommendations: [] };
  }
  if (features.pointCount < 3 || features.normalizedLength < 0.3) {
    return { status: "too-small", features, recommendations: [] };
  }
  const primary = features.hypotheses[0];
  if (!primary) {
    return { status: "no-match", features, recommendations: [] };
  }

  const scored: StudioSketchAssetRecommendation[] = [];
  for (const item of input.catalog) {
    const kinds = studioSketchShapeKindsOfItem(item);
    let shapeScore = 0;
    let matched: StudioSketchShapeHypothesis | null = null;
    for (let rank = 0; rank < features.hypotheses.length; rank += 1) {
      const hypothesis = features.hypotheses[rank]!;
      if (!kinds.has(hypothesis.kind)) continue;
      const contribution = 0.62
        * (HYPOTHESIS_RANK_WEIGHTS[rank] ?? 0.2)
        * (0.45 + hypothesis.confidence * 0.55);
      if (contribution > 0) {
        shapeScore += contribution;
        if (matched === null) matched = hypothesis;
      }
    }
    if (!matched) continue;

    const reasons: StudioSketchRecommendationReason[] = [
      {
        code: "matchedShape",
        params: { labelCode: matched.kind, label: matched.label },
      },
    ];
    let score = shapeScore;
    // 제목 자체가 모양 이름이면 동점에서 이긴다 ("원" vs "구름"의 원 매치 등).
    if (normalizeText(item.title) === normalizeText(matched.label)) {
      score += 0.06;
    }

    const itemAspect = itemAspectRatio(item);
    if (itemAspect !== null && features.bounds) {
      const diff = Math.abs(
        Math.log(Math.max(1e-6, itemAspect) / Math.max(1e-6, features.aspectRatio)),
      );
      const aspectBonus = Math.max(0, 0.12 - diff * 0.1);
      if (aspectBonus > 0) {
        score += aspectBonus;
        if (aspectBonus >= 0.07) reasons.push({ code: "aspect" });
      }
    }
    if (features.isClosed && item.category === "element") {
      score += 0.03;
      reasons.push({ code: "closedShape" });
    }
    if (item.discoverability === "featured") score += 0.04;
    if (item.discoverability === "caution") score -= 0.05;
    score += Math.min(1000, Math.max(0, item.sortPriority)) / 1000 * 0.02;
    score = Math.round(clamp01(score) * 1000) / 1000;
    if (score < minScore) continue;
    scored.push({
      item,
      score,
      matchedShape: matched,
      reasons: Object.freeze(reasons.slice(0, 3)),
    });
  }

  scored.sort((a, b) =>
    b.score - a.score
    || b.item.sortPriority - a.item.sortPriority
    || a.item.title.localeCompare(b.item.title, "ko"));
  const recommendations = Object.freeze(scored.slice(0, limit));
  return {
    status: recommendations.length > 0 ? "ok" : "no-match",
    features,
    recommendations,
  };
}

// ---------------------------------------------------------------------------
// 빈 결과 안내
// ---------------------------------------------------------------------------

export type StudioSketchGuidanceCode = "guidanceEmpty" | "guidanceTooSmall" | "guidanceNoMatch" | "guidanceMatched";

export interface StudioSketchSearchGuidance {
  /** A4 D4 (R15): headline·tips 표시 문구 대신 코드+params만 싣는다. */
  readonly code: StudioSketchGuidanceCode;
  readonly params: Readonly<Record<string, string>>;
  /** 텍스트 검색으로 전환할 때 쓸 쿼리. 모양 가설이 있을 때만 있다. */
  readonly fallbackQuery: string | null;
}

/** 받침 유무에 따라 "과/와"를 고른다 (원→과, 하트→와). */
function withGwaParticle(label: string): string {
  const last = label[label.length - 1];
  if (!last) return `${label}와`;
  const code = last.charCodeAt(0);
  const hasFinal = code >= 0xac00 && code <= 0xd7a3 && (code - 0xac00) % 28 !== 0;
  return `${label}${hasFinal ? "과" : "와"}`;
}

export function buildStudioSketchSearchGuidance(
  result: StudioSketchRecommendResult,
): StudioSketchSearchGuidance {
  const primary = result.features.hypotheses[0];
  switch (result.status) {
    case "empty":
      return { code: "guidanceEmpty", params: {}, fallbackQuery: null };
    case "too-small":
      return { code: "guidanceTooSmall", params: {}, fallbackQuery: null };
    case "no-match":
      return {
        code: "guidanceNoMatch",
        params: primary
          ? { labelCode: primary.kind, label: primary.label }
          : {},
        fallbackQuery: primary ? primary.label : null,
      };
    case "ok":
      return {
        code: "guidanceMatched",
        params: primary
          ? {
              labelCode: primary.kind,
              label: primary.label,
              labelWithParticle: withGwaParticle(primary.label),
            }
          : {},
        fallbackQuery: primary ? primary.label : null,
      };
  }
}
