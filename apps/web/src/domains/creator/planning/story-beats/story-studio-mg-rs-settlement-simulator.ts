/**
 * 한국 웹툰 연재 스튜디오 25화 MG(최소보장금 · 후차감/선차감) vs RS(유료 미리보기·쿠키 배분) 초과수익 전환점(Crossover) ·
 * 어시스턴트 외주 인건비 및 사업소득 3.3%(소득세 3% + 지방소득세 0.3%) 원천징수 후 작가 실수령 정산 시뮬레이터(`.settlement.tsv`).
 *
 * - 선할당 `Float64Array(25 * 6)` 워터폴 테이블 위에서 누적 미상각 MG 차감 잔액과 RS 초과 정산 개시 회차를 정확히 산출한다.
 */
import type { PlotrDocumentState } from "./story-beat-types";
import { estimateEpisodeProductionWorkload } from "./story-production-workload-estimator";

export interface StudioMgRsContractParams {
  readonly episodeCount?: number;
  readonly mgPerEpisodeKrw?: number;
  readonly creatorRsShareRatio?: number;
  readonly paidPreviewPriceKrw?: number;
  readonly initialPaidReaders?: number;
  readonly weeklyReaderGrowthRatio?: number;
  readonly assistantHourlyRateKrw?: number;
}

export interface EpisodeSettlementRow {
  readonly episodeNumber: number;
  readonly grossPaidRevenueKrw: number;
  readonly creatorRsEarnedKrw: number;
  readonly mgGuaranteedKrw: number;
  readonly unrecoupedMgBalanceKrw: number;
  readonly grossPayoutBeforeCostKrw: number;
  readonly assistantOutsourcingCostKrw: number;
  readonly withholdingTax33Krw: number;
  readonly netCreatorTakeHomeKrw: number;
}

export interface StudioMgRsSettlementReport {
  readonly rows: readonly EpisodeSettlementRow[];
  readonly mgPerEpisodeKrw: number;
  readonly creatorRsShareRatio: number;
  readonly rsCrossoverEpisode: number | null;
  readonly seasonGrossPayoutKrw: number;
  readonly seasonAssistantCostKrw: number;
  readonly seasonNetTakeHomeKrw: number;
  readonly operatingMarginPct: number;
  readonly summaryKo: string;
}

const WITHHOLDING_TAX_RATE = 0.033;

export function simulateStudioMgRsSettlement(
  doc: PlotrDocumentState,
  params?: StudioMgRsContractParams,
): StudioMgRsSettlementReport {
  const workload = estimateEpisodeProductionWorkload(doc);
  const episodeCount = Math.max(4, Math.min(52, params?.episodeCount ?? 25));
  const mgPerEpisodeKrw = Math.max(0, Math.round(params?.mgPerEpisodeKrw ?? 1_500_000));
  const creatorRsShareRatio = Math.max(
    0.3,
    Math.min(0.9, params?.creatorRsShareRatio ?? 0.65),
  );
  const paidPreviewPriceKrw = Math.max(100, params?.paidPreviewPriceKrw ?? 300);
  const assistantHourlyRateKrw = Math.max(
    12_000,
    params?.assistantHourlyRateKrw ?? 18_500,
  );

  // 어시스턴트 위임 비중(선화 보조·밑색·3D 배경 정리 약 42% 공수 위임)
  const delegatedHoursPerEp = Number((workload.totalManHours * 0.42).toFixed(2));
  const assistantCostPerEp = Math.round(delegatedHoursPerEp * assistantHourlyRateKrw);

  // 컷 밀도·후크 완성도에 따른 기본 유료 미리보기 독자 모수 추정
  const hookBonusReaders = Math.min(4_500, doc.cuts.length * 420);
  const basePaidReaders = Math.max(
    1_000,
    params?.initialPaidReaders ?? 6_200 + hookBonusReaders,
  );
  const growth = params?.weeklyReaderGrowthRatio ?? 0.032;

  // 선할당 Float64Array(episodeCount * 6):
  // [grossRev, rsEarned, unrecoupedBalance, grossPayout, tax33, netTakeHome]
  const table = new Float64Array(episodeCount * 6);
  let unrecoupedMg = 0;
  let rsCrossoverEpisode: number | null = null;
  let seasonGrossPayoutKrw = 0;
  let seasonAssistantCostKrw = 0;
  let seasonNetTakeHomeKrw = 0;

  for (let ep = 0; ep < episodeCount; ep += 1) {
    const readers = Math.round(basePaidReaders * Math.pow(1 + growth, ep));
    const grossRev = readers * paidPreviewPriceKrw;
    const rsEarned = Math.round(grossRev * creatorRsShareRatio);

    // 누적 후차감(Cumulative Recoupment) 워터폴: 매 화 MG 선지급 후 누적 미상각 MG 초과분만 추가 RS 정산
    unrecoupedMg += mgPerEpisodeKrw;
    let extraRsPayout = 0;
    if (rsEarned >= unrecoupedMg) {
      extraRsPayout = rsEarned - unrecoupedMg;
      unrecoupedMg = 0;
      if (rsCrossoverEpisode === null && extraRsPayout > 0) {
        rsCrossoverEpisode = ep + 1;
      }
    } else {
      unrecoupedMg -= rsEarned;
    }

    const grossPayout = mgPerEpisodeKrw + extraRsPayout;
    const withholdingTax = Math.round(grossPayout * WITHHOLDING_TAX_RATE);
    const netTakeHome = grossPayout - withholdingTax - assistantCostPerEp;

    const base = ep * 6;
    table[base] = grossRev;
    table[base + 1] = rsEarned;
    table[base + 2] = unrecoupedMg;
    table[base + 3] = grossPayout;
    table[base + 4] = withholdingTax;
    table[base + 5] = netTakeHome;

    seasonGrossPayoutKrw += grossPayout;
    seasonAssistantCostKrw += assistantCostPerEp;
    seasonNetTakeHomeKrw += netTakeHome;
  }

  const rows: EpisodeSettlementRow[] = [];
  for (let ep = 0; ep < episodeCount; ep += 1) {
    const base = ep * 6;
    rows.push({
      episodeNumber: ep + 1,
      grossPaidRevenueKrw: table[base] ?? 0,
      creatorRsEarnedKrw: table[base + 1] ?? 0,
      mgGuaranteedKrw: mgPerEpisodeKrw,
      unrecoupedMgBalanceKrw: table[base + 2] ?? 0,
      grossPayoutBeforeCostKrw: table[base + 3] ?? 0,
      assistantOutsourcingCostKrw: assistantCostPerEp,
      withholdingTax33Krw: table[base + 4] ?? 0,
      netCreatorTakeHomeKrw: table[base + 5] ?? 0,
    });
  }

  const operatingMarginPct =
    seasonGrossPayoutKrw > 0
      ? Number(((seasonNetTakeHomeKrw / seasonGrossPayoutKrw) * 100).toFixed(1))
      : 0;

  const crossoverLabel =
    rsCrossoverEpisode !== null
      ? `RS 초과정산 ${rsCrossoverEpisode}화 전환`
      : `${episodeCount}화 내 MG 방어 구간`;
  const netManWon = Math.round(seasonNetTakeHomeKrw / 10_000).toLocaleString();
  const summaryKo = `${crossoverLabel} · 시즌 세후 실수령 ${netManWon}만 원 (이익률 ${operatingMarginPct}%)`;

  return {
    rows,
    mgPerEpisodeKrw,
    creatorRsShareRatio,
    rsCrossoverEpisode,
    seasonGrossPayoutKrw,
    seasonAssistantCostKrw,
    seasonNetTakeHomeKrw,
    operatingMarginPct,
    summaryKo,
  };
}

export function exportStudioMgRsSettlementTsv(
  report: StudioMgRsSettlementReport,
): string {
  const header = [
    "episode",
    "gross_paid_krw",
    "creator_rs_earned_krw",
    "mg_guaranteed_krw",
    "unrecouped_mg_balance_krw",
    "gross_payout_krw",
    "assistant_cost_krw",
    "withholding_tax_3_3_krw",
    "net_creator_takehome_krw",
  ].join("\t");

  const body = report.rows.map((r) =>
    [
      `${r.episodeNumber}화`,
      r.grossPaidRevenueKrw,
      r.creatorRsEarnedKrw,
      r.mgGuaranteedKrw,
      r.unrecoupedMgBalanceKrw,
      r.grossPayoutBeforeCostKrw,
      r.assistantOutsourcingCostKrw,
      r.withholdingTax33Krw,
      r.netCreatorTakeHomeKrw,
    ].join("\t"),
  );

  return [header, ...body].join("\n");
}
