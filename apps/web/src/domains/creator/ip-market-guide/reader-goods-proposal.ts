/**
 * 독자가 굿즈를 제안하고 작가가 승인하는 흐름의 예시. 실제 투표, 주문, 제작, 정산은 없다.
 * 화면은 여기 적힌 고정 예시와 계산만 보여 준다.
 */

export type ReaderGoodsProductKind = "acrylic-stand" | "photocard" | "keyring" | "blanket";

export type ReaderGoodsProposalStatus =
  | "voting"
  | "goal-reached"
  | "creator-approved"
  | "in-production";

export interface ReaderGoodsProposal {
  readonly id: string;
  readonly proposerHandle: string;
  readonly episodeNumber: number;
  readonly cutReference: string;
  readonly productKind: ReaderGoodsProductKind;
  readonly productLabelKo: string;
  readonly titleKo: string;
  readonly mockupNoteKo: string;
  readonly voteCount: number;
  readonly voteGoal: number;
  readonly unitPriceKrw: number;
  readonly estimatedOrderQty: number;
  readonly proposerRoyaltyPercent: number;
  readonly proposerPerkKo: string;
  readonly status: ReaderGoodsProposalStatus;
  readonly creatorApprovedAtIso: string | null;
}

export interface CreateReaderGoodsProposalInput {
  readonly id: string;
  readonly proposerHandle: string;
  readonly episodeNumber: number;
  readonly cutReference: string;
  readonly productKind: ReaderGoodsProductKind;
  readonly titleKo: string;
  readonly mockupNoteKo: string;
  readonly voteGoal?: number;
  readonly unitPriceKrw?: number;
  readonly estimatedOrderQty?: number;
  readonly proposerRoyaltyPercent?: number;
}

export interface ReaderGoodsApprovalResult {
  readonly approved: boolean;
  readonly proposal: ReaderGoodsProposal;
  readonly reasonKo: string;
}

export interface ReaderGoodsProposalSettlement {
  readonly proposalId: string;
  readonly grossRevenueKrw: number;
  readonly productionCostKrw: number;
  readonly netProfitKrw: number;
  readonly proposerRoyaltyKrw: number;
  readonly creatorShareKrw: number;
  readonly platformShareKrw: number;
  readonly proposerRoyaltyPercent: number;
  readonly proposerPerkKo: string;
  readonly totalAllocatedNetKrw: number;
  readonly invariantVerified: boolean;
}

export const READER_GOODS_PRODUCT_LABELS: Readonly<Record<ReaderGoodsProductKind, string>> = {
  "acrylic-stand": "아크릴 스탠드",
  photocard: "홀로그램 포토카드",
  keyring: "투명 아크릴 키링",
  blanket: "극세사 장면 담요",
};

export const READER_GOODS_PROPOSAL_PRESETS: readonly ReaderGoodsProposal[] = [
  {
    id: "rgp-rooftop-acrylic",
    proposerHandle: "@rainy_reader",
    episodeNumber: 14,
    cutReference: "EP.14 #38 노을 옥상 우산 고백 컷",
    productKind: "acrylic-stand",
    productLabelKo: READER_GOODS_PRODUCT_LABELS["acrylic-stand"],
    titleKo: "노을 옥상 디오라마 2단 아크릴 스탠드",
    mockupNoteKo: "배경 3D 옥상 난간과 주인공 2인 레이어를 분리한 2단 입체 스탠드 목업",
    voteCount: 300,
    voteGoal: 300,
    unitPriceKrw: 22000,
    estimatedOrderQty: 250,
    proposerRoyaltyPercent: 4,
    proposerPerkKo: "초판 스탠드 1세트 무료 증정 + 순수익 4% 제안자 로열티 정산",
    status: "goal-reached",
    creatorApprovedAtIso: null,
  },
  {
    id: "rgp-ep09-photocard",
    proposerHandle: "@atelier_fan88",
    episodeNumber: 9,
    cutReference: "EP.09 #21 첫 합동 연주 클로즈업 컷",
    productKind: "photocard",
    productLabelKo: READER_GOODS_PRODUCT_LABELS.photocard,
    titleKo: "주인공 듀오 양면 홀로그램 포토카드 4종",
    mockupNoteKo: "앞면 명장면 컬러 + 뒷면 손글씨 대사 스탬프 구성",
    voteCount: 195,
    voteGoal: 200,
    unitPriceKrw: 12000,
    estimatedOrderQty: 400,
    proposerRoyaltyPercent: 3,
    proposerPerkKo: "친필 인쇄 초판 포토카드 팩 증정 + 순수익 3% 제안자 로열티",
    status: "voting",
    creatorApprovedAtIso: null,
  },
  {
    id: "rgp-winter-blanket",
    proposerHandle: "@warm_mint_tea",
    episodeNumber: 22,
    cutReference: "EP.22 #52 한옥 찻집 눈 내리는 창가 컷",
    productKind: "blanket",
    productLabelKo: READER_GOODS_PRODUCT_LABELS.blanket,
    titleKo: "겨울 한옥 찻집 명장면 극세사 담요",
    mockupNoteKo: "파노라마 컷 구도를 100×150cm 무릎 담요 비율로 재단선 3mm 확장",
    voteCount: 142,
    voteGoal: 250,
    unitPriceKrw: 34000,
    estimatedOrderQty: 180,
    proposerRoyaltyPercent: 5,
    proposerPerkKo: "초판 담요 1장 무료 증정 + 순수익 5% 제안자 로열티",
    status: "voting",
    creatorApprovedAtIso: null,
  },
];

function clampNumber(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

/**
 * 독자가 웹툰 명장면 컷을 지정해 아크릴 스탠드·포토카드·키링·담요 목업을 역제안한다.
 */
export function createReaderGoodsProposal(
  input: CreateReaderGoodsProposalInput,
): ReaderGoodsProposal {
  const voteGoal = Math.round(clampNumber(input.voteGoal ?? 200, 20, 10_000));
  const unitPriceKrw = Math.max(5_000, Math.round(input.unitPriceKrw ?? 18_000));
  const estimatedOrderQty = Math.round(clampNumber(input.estimatedOrderQty ?? 200, 10, 50_000));
  const proposerRoyaltyPercent = Number(clampNumber(input.proposerRoyaltyPercent ?? 4, 1, 10).toFixed(2));
  const productLabelKo = READER_GOODS_PRODUCT_LABELS[input.productKind];

  return {
    id: input.id.trim() || `rgp-${input.episodeNumber}-${input.productKind}`,
    proposerHandle: input.proposerHandle.trim() || "@reader",
    episodeNumber: Math.max(1, Math.round(input.episodeNumber)),
    cutReference: input.cutReference.trim() || `EP.${Math.max(1, Math.round(input.episodeNumber))} 명장면 컷`,
    productKind: input.productKind,
    productLabelKo,
    titleKo: input.titleKo.trim() || `${productLabelKo} 독자 제안 목업`,
    mockupNoteKo: input.mockupNoteKo.trim() || "명장면 레이어 분리 및 3mm 재단선 자동 목업",
    voteCount: 1,
    voteGoal,
    unitPriceKrw,
    estimatedOrderQty,
    proposerRoyaltyPercent,
    proposerPerkKo: `초판 ${productLabelKo} 1세트 무료 증정 + 순수익 ${proposerRoyaltyPercent}% 제안자 로열티`,
    status: "voting",
    creatorApprovedAtIso: null,
  };
}

/** 예제에 표를 더하고, 목표를 채우면 `goal-reached`로 바꾼다. */
export function voteReaderGoodsProposal(
  proposal: ReaderGoodsProposal,
  additionalVotes = 1,
): ReaderGoodsProposal {
  const delta = Math.max(1, Math.round(additionalVotes));
  const nextVotes = proposal.voteCount + delta;
  const nextStatus: ReaderGoodsProposalStatus =
    proposal.status === "creator-approved" || proposal.status === "in-production"
      ? proposal.status
      : nextVotes >= proposal.voteGoal
        ? "goal-reached"
        : "voting";

  return { ...proposal, voteCount: nextVotes, status: nextStatus };
}

/** 목표 표를 채운 예제를 승인한 모습으로 바꾼다. */
export function approveReaderGoodsProposalByCreator(
  proposal: ReaderGoodsProposal,
  approvedAtIso: string,
): ReaderGoodsApprovalResult {
  if (proposal.voteCount < proposal.voteGoal) {
    return {
      approved: false,
      proposal,
      reasonKo: `팬 투표 목표(${proposal.voteGoal}표)까지 ${proposal.voteGoal - proposal.voteCount}표가 더 필요해요.`,
    };
  }
  const updated: ReaderGoodsProposal = {
    ...proposal,
    status: "creator-approved",
    creatorApprovedAtIso: approvedAtIso.trim() || "2026-11-23T00:00:00Z",
  };
  return {
    approved: true,
    proposal: updated,
    reasonKo: `${updated.titleKo} 예제를 승인했어요. 실제 제작이나 정산은 시작되지 않아요.`,
  };
}

/**
 * 승인된 독자 역제안 굿즈의 제작 원가·순수익·제안자 로열티·작가/플랫폼 정산을 계산한다(합계 100% 일치 불변식 보장).
 */
export function calculateReaderGoodsProposalSettlement(
  proposal: ReaderGoodsProposal,
  productionCostRatio = 0.42,
): ReaderGoodsProposalSettlement {
  const grossRevenueKrw = Math.max(0, Math.round(proposal.unitPriceKrw * proposal.estimatedOrderQty));
  const safeCostRatio = clampNumber(productionCostRatio, 0.1, 0.8);
  const productionCostKrw = Math.round(grossRevenueKrw * safeCostRatio);
  const netProfitKrw = Math.max(0, grossRevenueKrw - productionCostKrw);
  const proposerRoyaltyKrw = Math.round((netProfitKrw * proposal.proposerRoyaltyPercent) / 100);
  const platformShareKrw = Math.round(netProfitKrw * 0.1);
  const creatorShareKrw = Math.max(0, netProfitKrw - proposerRoyaltyKrw - platformShareKrw);
  const totalAllocatedNetKrw = proposerRoyaltyKrw + creatorShareKrw + platformShareKrw;

  return {
    proposalId: proposal.id,
    grossRevenueKrw,
    productionCostKrw,
    netProfitKrw,
    proposerRoyaltyKrw,
    creatorShareKrw,
    platformShareKrw,
    proposerRoyaltyPercent: proposal.proposerRoyaltyPercent,
    proposerPerkKo: proposal.proposerPerkKo,
    totalAllocatedNetKrw,
    invariantVerified: totalAllocatedNetKrw === netProfitKrw,
  };
}
