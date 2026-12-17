import {
  CREDIT_COST_POLICIES,
  FREE_ENTRY_POLICY,
  MEMBERSHIP_ECONOMY_POLICY,
} from "@toonstudio/contracts/membership-wallet";

/**
 * 신뢰 규정·회차 단가·무료 진입의 공개 표시 모델.
 * 지금은 정식 서비스 전, 상업화 이전의 베타·시범 서비스 기간이라 실결제가 없다.
 * 아래 규정은 2026-12-17 확정된 정식 서비스 기준 규정이다.
 */

export type TrustPolicyStatus = "confirmed" | "needs-decision";

export interface TrustPolicyItem {
  readonly id:
    | "training"
    | "commercial"
    | "credit-expiry"
    | "failure-refund"
    | "shutdown-export"
    | "market-split"
    | "api-limits";
  readonly titleKo: string;
  readonly titleEn: string;
  readonly status: TrustPolicyStatus;
  readonly bodyKo: string;
  readonly bodyEn: string;
}

export const TRUST_POLICY_ITEMS: readonly TrustPolicyItem[] = Object.freeze([
  {
    id: "training",
    titleKo: "입력 학습 미사용",
    titleEn: "Inputs are not used for training",
    status: "confirmed",
    bodyKo:
      "입력은 학습에 쓰지 않는 것이 원칙이에요. 명시 동의한 경우에만 쓰고, 동의를 철회하면 원본 삭제와 다음 학습부터의 제외, 해당 데이터로 만든 개인 모델 폐기를 30일 안에 처리해요.",
    bodyEn:
      "Inputs are not used for training by default. Only with explicit consent, and on withdrawal we delete originals, exclude them from future training, and dispose of personal models made from them within 30 days.",
  },
  {
    id: "commercial",
    titleKo: "상업 이용 범위",
    titleEn: "Commercial use",
    status: "confirmed",
    bodyKo:
      "정식 서비스 기준 규정으로, 무료·유료 플랜 모두 생성물의 상업 이용을 허용해요. 플랫폼별 AI 정책 확인과 회차별 AI 사용 기록 제출은 이용자 책임이고, 배경·폰트 등 소재 권리는 소재별 라이선스를 따라요. 지금은 베타 기간이라 실결제가 없어요.",
    bodyEn:
      "Under the formal-service rules, generated outputs may be used commercially on free and paid plans. Checking each platform's AI policy and submitting per-episode AI-use records is the user's responsibility; material rights follow each material's licence. No payment is taken during the beta.",
  },
  {
    id: "credit-expiry",
    titleKo: "크레딧 만료",
    titleEn: "Credit expiry",
    status: "confirmed",
    bodyKo:
      "정식 서비스 기준 규정으로, 구매한 크레딧은 만료되지 않고 구독에 포함된 크레딧은 90일 이월 후 만료돼요. 지금은 베타·시범 서비스 기간이라 크레딧 충전과 실결제가 없어요.",
    bodyEn:
      "Under the formal-service rules, purchased credits never expire; subscription credits roll over for 90 days, then expire. During the beta there is no credit top-up or payment.",
  },
  {
    id: "failure-refund",
    titleKo: "생성 실패 시 자동 환불",
    titleEn: "Automatic refund on failure",
    status: "confirmed",
    bodyKo:
      "생성이 실패하면 예약한 크레딧은 자동으로 해제·환불돼요. 작업 화면에 실제 환불 금액이 정산 데이터로 확인될 때만 숫자로 보여줘요.",
    bodyEn:
      "If generation fails, reserved credits are released and refunded automatically. Amounts are shown only when settlement data confirms them.",
  },
  {
    id: "shutdown-export",
    titleKo: "종료 시 자산 내보내기",
    titleEn: "Export if the service ends",
    status: "confirmed",
    bodyKo:
      "정식 서비스 기준 규정으로, 서비스를 종료할 때는 90일 전에 공지하고 종료 후 180일간 작품·캐릭터·소재 내보내기를 제공해요. 미사용 구매 크레딧은 환불해요.",
    bodyEn:
      "Under the formal-service rules, shutdown is announced 90 days ahead, with 180 days to export works, characters and materials afterwards. Unused purchased credits are refunded.",
  },
  {
    id: "market-split",
    titleKo: "소재 마켓 배분",
    titleEn: "Material market split",
    status: "confirmed",
    bodyKo:
      "정식 서비스 기준 규정으로, 소재 마켓 판매 금액은 창작자 70%, 플랫폼 30%로 배분해요. 플랫폼 몫에는 검수·결제·정산 비용이 포함돼요. 베타 기간에는 마켓 거래가 없어요.",
    bodyEn:
      "Under the formal-service rules, material market sales split 70% to the creator and 30% to the platform, covering review, payment and settlement. There are no market transactions during the beta.",
  },
  {
    id: "api-limits",
    titleKo: "API 한도",
    titleEn: "API limits",
    status: "confirmed",
    bodyKo:
      "정식 서비스 기준 규정으로, API는 Free 플랜에는 제공하지 않고 개인 플랜은 분당 10회·일 200회, 팀 플랜은 분당 60회·일 2,000회까지 제공해요. 제작사 플랜은 협의로 정하고, 모든 호출은 크레딧 견적·승인 게이트를 거쳐요.",
    bodyEn:
      "Under the formal-service rules, API access is not offered on the free tier; personal plans allow 10/minute and 200/day, team plans 60/minute and 2,000/day, and studio plans are by agreement. Every call passes a credit estimate and approval gate.",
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
