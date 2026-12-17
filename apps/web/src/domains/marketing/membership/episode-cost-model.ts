import {
  CREDIT_COST_POLICIES,
  FREE_ENTRY_POLICY,
  MEMBERSHIP_ECONOMY_POLICY,
} from "@toonstudio/contracts/membership-wallet";

/**
 * 신뢰 규정·회차 단가·무료 진입의 공개 표시 모델.
 * 확정된 규칙과 아직 사업 결정이 필요한 항목을 구분해 표시한다.
 * 확정 안 된 수치는 만들지 않고 "확정 필요"로 남긴다.
 */

export type TrustPolicyStatus = "confirmed" | "needs-decision";

export interface TrustPolicyItem {
  readonly id:
    | "training"
    | "commercial"
    | "credit-expiry"
    | "failure-refund"
    | "shutdown-export";
  readonly titleKo: string;
  readonly status: TrustPolicyStatus;
  readonly bodyKo: string;
}

export const TRUST_POLICY_ITEMS: readonly TrustPolicyItem[] = Object.freeze([
  {
    id: "training",
    titleKo: "입력 학습 미사용",
    status: "confirmed",
    bodyKo:
      "미공개 원고와 입력은 명시적 사전 동의 없이 외부 AI 모델 학습에 제공하지 않아요. 학습 미사용과 처리 후 보관 조건은 서로 달라서, 전송 경로별 조건은 개인정보처리방침에 따로 적어요.",
  },
  {
    id: "commercial",
    titleKo: "상업 이용 범위",
    status: "needs-decision",
    bodyKo:
      "직접 제작·업로드한 창작물의 권리는 창작자에게 남아요. AI 생성 결과와 내장 소재의 상업 연재·출판 범위는 소재별 권리 표시를 따라야 하며, 생성 결과 전반의 상업 이용 보장 범위는 확정 필요예요.",
  },
  {
    id: "credit-expiry",
    titleKo: "크레딧 만료",
    status: "needs-decision",
    bodyKo:
      "아직 유료 충전이 열리지 않았어요. 무상 크레딧과 유료 충전 크레딧의 만료 기간은 약관 문안과 정책 수치가 어긋나지 않게 확정 필요예요. 확정 전에는 만료 기간을 단정해 표시하지 않아요.",
  },
  {
    id: "failure-refund",
    titleKo: "생성 실패 시 자동 환불",
    status: "confirmed",
    bodyKo:
      "생성이 실패하면 예약한 크레딧은 자동으로 해제·환불돼요. 작업 화면에 실제 환불 금액이 정산 데이터로 확인될 때만 숫자로 보여줘요.",
  },
  {
    id: "shutdown-export",
    titleKo: "종료 시 자산 내보내기",
    status: "needs-decision",
    bodyKo:
      "원고와 결과물은 지금도 파일로 내보낼 수 있어요. 서비스 종료 시 내보내기 보장 기간과 공지 시점은 확정 필요예요.",
  },
]);

/** 크레딧 환산 단가. 금액을 함께 보일 때만 쓴다. */
export const EPISODE_CREDIT_KRW = 10;

export interface EpisodeCostEstimate {
  readonly cutCount: number;
  readonly regenerationsPerCut: number;
  /** 컷당 크레딧. 단가 카탈로그 기준값으로 계산한 모델값이며 실측이 아니다. */
  readonly creditsPerCut: number;
  readonly storyboardCredits: number;
  readonly episodeCredits: number;
  readonly episodeKrw: number;
  readonly measured: false;
}

/**
 * 회차 단가 측정 모델. 실제 생성 실측이 쌓이기 전에는 단가 카탈로그의
 * 기준 크레딧으로 계산한 모델값만 보여주고 실측 전으로 표시한다.
 */
export function estimateEpisodeCost(input: {
  readonly cutCount: number;
  readonly regenerationsPerCut?: number;
  readonly includeStoryboard?: boolean;
}): EpisodeCostEstimate {
  const cutCount = Number.isFinite(input.cutCount)
    ? Math.max(1, Math.min(500, Math.round(input.cutCount)))
    : 1;
  const regenerationsPerCut = Number.isFinite(input.regenerationsPerCut)
    ? Math.max(0, Math.min(10, Math.round(input.regenerationsPerCut ?? 0)))
    : 0;
  const imageCredits = CREDIT_COST_POLICIES["ai.image.generate"].baseCredits;
  const creditsPerCut = imageCredits * (1 + regenerationsPerCut);
  const storyboardCredits = input.includeStoryboard === false
    ? 0
    : CREDIT_COST_POLICIES["ai.storyboard.generate"].baseCredits;
  const episodeCredits = storyboardCredits + creditsPerCut * cutCount;
  return {
    cutCount,
    regenerationsPerCut,
    creditsPerCut,
    storyboardCredits,
    episodeCredits,
    episodeKrw: episodeCredits * EPISODE_CREDIT_KRW,
    measured: false,
  };
}

export interface EpisodeCostSample {
  /** 실제 정산에서 확인한 차감 크레딧. 예상값은 넣지 않는다. */
  readonly chargedCredits: number;
  readonly cutCount: number;
}

export interface EpisodeCostMeasurement {
  readonly sampleCount: number;
  readonly medianCreditsPerCut: number;
  readonly medianEpisodeCredits: number;
}

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? (sorted[mid] ?? 0)
    : ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2;
}

/**
 * 실제 정산 표본이 있을 때만 실측 요약을 만든다.
 * 표본이 없으면 null을 돌려주고 화면은 실측 전으로 표시한다.
 */
export function summarizeEpisodeCostMeasurement(
  samples: readonly EpisodeCostSample[],
): EpisodeCostMeasurement | null {
  const valid = samples.filter(
    (sample) =>
      Number.isFinite(sample.chargedCredits)
      && sample.chargedCredits >= 0
      && Number.isInteger(sample.cutCount)
      && sample.cutCount > 0,
  );
  if (valid.length === 0) return null;
  return {
    sampleCount: valid.length,
    medianCreditsPerCut: median(
      valid.map((sample) => sample.chargedCredits / sample.cutCount),
    ),
    medianEpisodeCredits: median(valid.map((sample) => sample.chargedCredits)),
  };
}

export const FREE_ENTRY_DISPLAY = Object.freeze({
  cardRequired: FREE_ENTRY_POLICY.cardRequired,
  planningStageCredits: FREE_ENTRY_POLICY.planningStageCredits,
  monthlyIncludedCredits: FREE_ENTRY_POLICY.monthlyIncludedCredits,
  dailyCreditLimit: FREE_ENTRY_POLICY.dailyCreditLimit,
  generationCooldownSeconds: FREE_ENTRY_POLICY.generationCooldownSeconds,
  paymentsEnabled: MEMBERSHIP_ECONOMY_POLICY.paymentsEnabled,
});
