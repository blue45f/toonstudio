/**
 * 연령 등급 설문 + 성인 미리보기 차단 + 검수 큐 골격 — 순수 판정 모델.
 *
 * 중요: 여기서 산정하는 등급은 내부 설문 규칙에 따른 "제안 등급"일 뿐,
 * 법적 등급 확정(심의 기관의 등급 분류)이 아니다. 결과 타입의
 * `legalDetermination: false`와 disclaimer가 그 경계를 코드로 고정한다.
 * 실제 공개 등급은 서비스 정책과 관련 법령·심의 절차를 따로 확인해야 한다.
 *
 * 재료가 없으면 지어내지 않는다:
 * - 설문 문항에 답이 없으면 등급을 확정하지 않고 incomplete로 돌려준다.
 * - 열람자의 성인 여부가 미상이면 성인 전용 미리보기는 차단 쪽으로 판정한다
 *   (안전 쪽 기본값이며, 그 사유를 reason 코드로 드러낸다).
 */
import type { BilingualLabel } from "../production-labels";

/** 내부 제안 등급 구간. 법적 등급 표기가 아니다. */
export type SuggestedAgeBand = "all-ages" | "teen" | "mature" | "adults-only";

export const SUGGESTED_AGE_BAND_LABELS: Readonly<Record<SuggestedAgeBand, BilingualLabel>> = Object.freeze({
  "all-ages": { ko: "전체 이용가(제안)", en: "All ages (suggested)" },
  teen: { ko: "청소년 이용가(제안)", en: "Teen (suggested)" },
  mature: { ko: "성인 지향(제안)", en: "Mature (suggested)" },
  "adults-only": { ko: "성인 전용(제안)", en: "Adults only (suggested)" },
});

/** 낮을수록 가벼운 구간. 비교·정렬에만 쓴다. */
export const SUGGESTED_AGE_BAND_RANK: Readonly<Record<SuggestedAgeBand, number>> = Object.freeze({
  "all-ages": 0,
  teen: 1,
  mature: 2,
  "adults-only": 3,
});

/** 설문 차원. 작품에 해당 요소가 있는지를 묻는다. */
export type AgeSurveyDimensionId =
  | "violence"
  | "sexual-content"
  | "language"
  | "substances"
  | "gambling"
  | "horror";

export const AGE_SURVEY_DIMENSIONS: readonly AgeSurveyDimensionId[] = Object.freeze([
  "violence",
  "sexual-content",
  "language",
  "substances",
  "gambling",
  "horror",
]);

export const AGE_SURVEY_DIMENSION_LABELS: Readonly<Record<AgeSurveyDimensionId, BilingualLabel>> = Object.freeze({
  violence: { ko: "폭력 묘사", en: "Violence" },
  "sexual-content": { ko: "선정적 묘사", en: "Sexual content" },
  language: { ko: "언어(욕설 등)", en: "Language" },
  substances: { ko: "음주·흡연·약물", en: "Substances" },
  gambling: { ko: "사행성 요소", en: "Gambling" },
  horror: { ko: "공포·혐오 묘사", en: "Horror" },
});

/** 0=없음 · 1=약함 · 2=보통 · 3=강함. 답하지 않은 문항은 키를 생략한다. */
export type AgeSurveyLevel = 0 | 1 | 2 | 3;

export type AgeSurveyAnswers = Partial<Readonly<Record<AgeSurveyDimensionId, AgeSurveyLevel>>>;

/**
 * 차원별 최고 강도를 제안 등급으로 바꾸는 내부 규칙.
 * 정책이 바뀌면 이 매핑만 교체하면 되고, 법적 등급과는 무관하다.
 */
export interface AgeRatingPolicy {
  readonly bandByMaxLevel: Readonly<Record<AgeSurveyLevel, SuggestedAgeBand>>;
}

export const DEFAULT_AGE_RATING_POLICY: AgeRatingPolicy = Object.freeze({
  bandByMaxLevel: Object.freeze({
    0: "all-ages",
    1: "teen",
    2: "mature",
    3: "adults-only",
  } satisfies Record<AgeSurveyLevel, SuggestedAgeBand>),
});

export const AGE_RATING_DISCLAIMER: BilingualLabel = Object.freeze({
  ko: "설문 규칙으로 산정한 내부 제안 등급이에요. 법적 등급 확정이 아니에요.",
  en: "Internal suggested rating from survey rules. Not a legal age-rating determination.",
});

export interface AgeRatingResult {
  readonly status: "complete" | "incomplete";
  /** 설문이 완성됐을 때만 채워진다. 미완성이면 null. */
  readonly suggestedBand: SuggestedAgeBand | null;
  /** 답한 문항만으로 본 잠정 구간. 답이 하나도 없으면 null. 확정 등급으로 쓰지 않는다. */
  readonly provisionalBand: SuggestedAgeBand | null;
  /** 등급을 끌어올린 차원들(최고 강도와 같은 차원). 답이 없으면 빈 배열. */
  readonly drivingDimensions: readonly AgeSurveyDimensionId[];
  readonly answeredDimensions: readonly AgeSurveyDimensionId[];
  readonly missingDimensions: readonly AgeSurveyDimensionId[];
  /**
   * 검수 우선순위용 내부 점수(0~100). 최고 강도에 0.7, 평균 강도에 0.3 가중.
   * 설문이 미완성이면 null — 부분 답으로 점수를 지어내지 않는다.
   */
  readonly reviewScore: number | null;
  /** 법적 등급 확정이 아님을 타입으로 고정한다. */
  readonly legalDetermination: false;
  readonly disclaimer: BilingualLabel;
}

function isValidLevel(value: unknown): value is AgeSurveyLevel {
  return value === 0 || value === 1 || value === 2 || value === 3;
}

/** 설문 답으로 내부 제안 등급을 산정한다. 규칙은 policy로 교체할 수 있다. */
export function assessAgeRating(
  answers: AgeSurveyAnswers,
  policy: AgeRatingPolicy = DEFAULT_AGE_RATING_POLICY,
): AgeRatingResult {
  const answeredDimensions = AGE_SURVEY_DIMENSIONS.filter((dimension) => isValidLevel(answers[dimension]));
  const missingDimensions = AGE_SURVEY_DIMENSIONS.filter((dimension) => !isValidLevel(answers[dimension]));
  const complete = missingDimensions.length === 0;

  if (answeredDimensions.length === 0) {
    return {
      status: "incomplete",
      suggestedBand: null,
      provisionalBand: null,
      drivingDimensions: [],
      answeredDimensions,
      missingDimensions,
      reviewScore: null,
      legalDetermination: false,
      disclaimer: AGE_RATING_DISCLAIMER,
    };
  }

  const levels = answeredDimensions.map((dimension) => answers[dimension] as AgeSurveyLevel);
  const maxLevel = Math.max(...levels) as AgeSurveyLevel;
  const provisionalBand = policy.bandByMaxLevel[maxLevel];
  const drivingDimensions = answeredDimensions.filter((dimension) => answers[dimension] === maxLevel);
  const meanLevel = levels.reduce<number>((sum, level) => sum + level, 0) / levels.length;
  const reviewScore = complete
    ? Math.round(100 * (0.7 * (maxLevel / 3) + 0.3 * (meanLevel / 3)))
    : null;

  return {
    status: complete ? "complete" : "incomplete",
    suggestedBand: complete ? provisionalBand : null,
    provisionalBand,
    drivingDimensions,
    answeredDimensions,
    missingDimensions,
    reviewScore,
    legalDetermination: false,
    disclaimer: AGE_RATING_DISCLAIMER,
  };
}

/* ------------------------------------------------------------------ */
/* 성인 미리보기 차단 규칙                                             */
/* ------------------------------------------------------------------ */

/** 열람자 자격. 본인인증 결과 같은 실제 판정은 호출자가 채운다. */
export type ViewerEligibility = "adult-verified" | "minor" | "unknown";

/** 미리보기 표면. public-preview=로그인 전·목록 썸네일 등, full=본편 열람. */
export type PreviewSurface = "public-preview" | "full";

export type PreviewBlockReason =
  | "rating-incomplete"
  | "adult-verification-required"
  | "minor-blocked"
  | "public-preview-restricted";

export interface PreviewAccessInput {
  /** assessAgeRating의 suggestedBand. 설문 미완성이면 null. */
  readonly suggestedBand: SuggestedAgeBand | null;
  readonly viewer: ViewerEligibility;
  readonly surface: PreviewSurface;
}

export interface PreviewAccessPolicy {
  /** mature 구간을 minor 열람자에게 차단할지. 기본 true. */
  readonly blockMinorForMature?: boolean;
  /**
   * public-preview 표면에서 이 구간 이상이면 성인 인증 여부와 무관하게
   * 미리보기를 가릴지. 기본 "adults-only". null이면 가리지 않는다.
   */
  readonly publicPreviewCeiling?: SuggestedAgeBand | null;
}

export interface PreviewAccessDecision {
  readonly allowed: boolean;
  /** 차단 사유. 허용이면 빈 배열. */
  readonly reasons: readonly PreviewBlockReason[];
  /** 법적 등급 확정에 근거한 판정이 아님을 타입으로 고정한다. */
  readonly legalDetermination: false;
}

/**
 * 미리보기/열람 허용 여부를 판정한다.
 * - 등급 미산정(null): 차단(설문 완료 전 공개 금지 쪽 기본값).
 * - adults-only: adult-verified만 허용. unknown·minor는 차단.
 * - mature: minor는 정책에 따라 차단, unknown은 허용(성인 전용이 아니므로).
 * - public-preview 천장 구간 이상: 표면 자체에서 가린다.
 */
export function decidePreviewAccess(
  input: PreviewAccessInput,
  policy: PreviewAccessPolicy = {},
): PreviewAccessDecision {
  const reasons: PreviewBlockReason[] = [];
  if (input.suggestedBand === null) {
    return { allowed: false, reasons: ["rating-incomplete"], legalDetermination: false };
  }
  const band = input.suggestedBand;
  const ceiling = policy.publicPreviewCeiling === undefined ? "adults-only" : policy.publicPreviewCeiling;
  if (
    input.surface === "public-preview" &&
    ceiling !== null &&
    SUGGESTED_AGE_BAND_RANK[band] >= SUGGESTED_AGE_BAND_RANK[ceiling]
  ) {
    reasons.push("public-preview-restricted");
  }
  if (band === "adults-only" && input.viewer !== "adult-verified") {
    reasons.push("adult-verification-required");
  }
  if (band === "mature" && input.viewer === "minor" && (policy.blockMinorForMature ?? true)) {
    reasons.push("minor-blocked");
  }
  return { allowed: reasons.length === 0, reasons, legalDetermination: false };
}

/* ------------------------------------------------------------------ */
/* 검수 큐 골격                                                        */
/* ------------------------------------------------------------------ */

export type ReviewQueueStatus = "pending" | "in-review" | "done" | "dismissed";

export interface ReviewQueueItemInput {
  readonly itemId: string;
  readonly suggestedBand: SuggestedAgeBand | null;
  /** assessAgeRating의 reviewScore. 없으면 null. */
  readonly reviewScore: number | null;
  /** 신고·플래그 수. 모르면 생략(0으로 지어내지 않고 정렬에서 뒤로 둔다). */
  readonly reportCount?: number;
  /** 제출 시각 ISO 문자열. 깨진 값은 정렬에서 가장 뒤로 둔다. */
  readonly submittedAt: string;
  readonly status: ReviewQueueStatus;
}

export type ReviewPriorityTier = "urgent" | "high" | "normal";

export interface ReviewQueueItem extends ReviewQueueItemInput {
  readonly tier: ReviewPriorityTier;
}

export interface ReviewQueuePolicy {
  /** 이 점수 이상이면 urgent. 기본 80. */
  readonly urgentScore?: number;
  /** 이 점수 이상이면 high. 기본 50. */
  readonly highScore?: number;
  /** 이 신고 수 이상이면 점수와 무관하게 urgent. 기본 10. */
  readonly urgentReportCount?: number;
}

function tierOf(item: ReviewQueueItemInput, policy: Required<ReviewQueuePolicy>): ReviewPriorityTier {
  const score = item.reviewScore;
  if (
    item.suggestedBand === "adults-only" ||
    (score !== null && score >= policy.urgentScore) ||
    (item.reportCount !== undefined && item.reportCount >= policy.urgentReportCount)
  ) {
    return "urgent";
  }
  if (score !== null && score >= policy.highScore) return "high";
  return "normal";
}

const TIER_RANK: Readonly<Record<ReviewPriorityTier, number>> = Object.freeze({
  urgent: 0,
  high: 1,
  normal: 2,
});

function submittedTime(item: ReviewQueueItemInput): number {
  const time = Date.parse(item.submittedAt);
  return Number.isNaN(time) ? Number.POSITIVE_INFINITY : time;
}

/**
 * 검수 큐를 우선순위 순으로 정렬한다. pending·in-review만 남긴다.
 * 순서: tier → 등급 구간(높은 쪽 먼저, 미산정은 뒤) → 점수(높은 쪽 먼저,
 * 없음은 뒤) → 신고 수(많은 쪽 먼저, 모름은 뒤) → 오래된 제출 먼저.
 * 입력을 바꾸지 않는다.
 */
export function prioritizeReviewQueue(
  items: readonly ReviewQueueItemInput[],
  policy: ReviewQueuePolicy = {},
): readonly ReviewQueueItem[] {
  const resolved: Required<ReviewQueuePolicy> = {
    urgentScore: policy.urgentScore ?? 80,
    highScore: policy.highScore ?? 50,
    urgentReportCount: policy.urgentReportCount ?? 10,
  };
  // 제출 시각은 동점 비교에 실제로 닿은 항목만 한 번씩 파싱해 캐시한다.
  // 비교 함수 안에서 매번 Date.parse를 부르면 동점이 많은 큐에서 비교
  // 횟수만큼 같은 문자열을 다시 파싱하고, 전부 미리 파싱하면 동점이
  // 없는 큐에서도 쓰지 않을 파싱 비용을 치른다.
  const submittedOf = (entry: { item: ReviewQueueItem; submitted: number | null }): number => {
    if (entry.submitted === null) entry.submitted = submittedTime(entry.item);
    return entry.submitted;
  };
  return items
    .filter((item) => item.status === "pending" || item.status === "in-review")
    .map((item) => ({
      item: { ...item, tier: tierOf(item, resolved) } as ReviewQueueItem,
      submitted: null as number | null,
    }))
    .sort((a, b) => {
      const byTier = TIER_RANK[a.item.tier] - TIER_RANK[b.item.tier];
      if (byTier !== 0) return byTier;
      const bandA = a.item.suggestedBand === null ? -1 : SUGGESTED_AGE_BAND_RANK[a.item.suggestedBand];
      const bandB = b.item.suggestedBand === null ? -1 : SUGGESTED_AGE_BAND_RANK[b.item.suggestedBand];
      if (bandA !== bandB) return bandB - bandA;
      const scoreA = a.item.reviewScore ?? -1;
      const scoreB = b.item.reviewScore ?? -1;
      if (scoreA !== scoreB) return scoreB - scoreA;
      const reportsA = a.item.reportCount ?? -1;
      const reportsB = b.item.reportCount ?? -1;
      if (reportsA !== reportsB) return reportsB - reportsA;
      return submittedOf(a) - submittedOf(b);
    })
    .map((entry) => entry.item);
}
