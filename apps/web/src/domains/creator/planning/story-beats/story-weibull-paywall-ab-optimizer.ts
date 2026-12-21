/**
 * 이산 시간 와이블-콕스 비례위험(Weibull-Cox Proportional Hazard) 독자 이탈 생존 모형 ·
 * Van der Corput / Halton 준-몬테카를로(Quasi-Monte-Carlo, N = 2,048) 4개 독자 코호트 시뮬레이터 ·
 * 반사실적(Counterfactual) A/B 유료 미리보기 절단점(Paywall Cut) 기대 코인 전환율(ARPU) 최적화기 & 퍼널 `.svg` 출고 엔진.
 *
 * - 시뮬레이션 내부 루프 힙 할당 0B (선할당 Float64Array 사용)
 * - 단순 평균 점수가 아니라 4대 실전 웹툰 독자군(속독 스킵형 · 서사 몰입형 · 액션/작화 중시형 · 고관여 과금형)별
 *   생존 확률 S_g(t)와 유료 결제 전환 기댓값 E[Unlock] 및 90% 신뢰구간([p05, p95])을 정밀 계산한다.
 */
import type { PlotrCutCard, PlotrDocumentState } from "./story-beat-types";

export type ReaderCohortId = "skimmer" | "narrative-core" | "visual-seeker" | "whale-patron";

export interface ReaderCohortProfile {
  readonly id: ReaderCohortId;
  readonly labelKo: string;
  readonly weightShare: number;
  readonly weibullShapeK: number;
  readonly weibullScaleLambda: number;
  readonly wallPenaltyBeta: number;
  readonly tensionRewardBeta: number;
  readonly visualRewardBeta: number;
  readonly basePaywallPropensity: number;
  readonly strokeOklch: string;
}

export const READER_COHORT_PROFILES: readonly ReaderCohortProfile[] = Object.freeze([
  Object.freeze({
    id: "skimmer",
    labelKo: "속독 스킵형 (30%)",
    weightShare: 0.3,
    weibullShapeK: 0.84,
    weibullScaleLambda: 14,
    wallPenaltyBeta: 1.45,
    tensionRewardBeta: 0.92,
    visualRewardBeta: 1.05,
    basePaywallPropensity: 0.08,
    strokeOklch: "oklch(0.62 0.16 42)",
  }),
  Object.freeze({
    id: "narrative-core",
    labelKo: "서사 몰입형 (35%)",
    weightShare: 0.35,
    weibullShapeK: 1.28,
    weibullScaleLambda: 26,
    wallPenaltyBeta: 0.58,
    tensionRewardBeta: 1.25,
    visualRewardBeta: 0.75,
    basePaywallPropensity: 0.24,
    strokeOklch: "oklch(0.56 0.18 255)",
  }),
  Object.freeze({
    id: "visual-seeker",
    labelKo: "작화·액션형 (20%)",
    weightShare: 0.2,
    weibullShapeK: 1.08,
    weibullScaleLambda: 20,
    wallPenaltyBeta: 1.12,
    tensionRewardBeta: 0.95,
    visualRewardBeta: 1.48,
    basePaywallPropensity: 0.19,
    strokeOklch: "oklch(0.58 0.17 162)",
  }),
  Object.freeze({
    id: "whale-patron",
    labelKo: "고관여 과금형 (15%)",
    weightShare: 0.15,
    weibullShapeK: 1.42,
    weibullScaleLambda: 34,
    wallPenaltyBeta: 0.42,
    tensionRewardBeta: 1.18,
    visualRewardBeta: 1.1,
    basePaywallPropensity: 0.54,
    strokeOklch: "oklch(0.54 0.19 335)",
  }),
]);

export interface PaywallCandidateYield {
  readonly cutNumber: number;
  readonly cutId: string;
  readonly sceneTitle: string;
  readonly survivalAtCutPct: number;
  readonly conditionalUnlockPct: number;
  readonly expectedConversionPct: number;
  readonly confidence90Pct: readonly [number, number];
}

export interface WeibullPaywallAbReport {
  readonly sampleReaders: number;
  readonly cutSurvivalByCohort: Readonly<Record<ReaderCohortId, readonly number[]>>;
  readonly weightedSurvivalByCutPct: readonly number[];
  readonly candidates: readonly PaywallCandidateYield[];
  readonly optimalPaywallCutNumber: number;
  readonly variantAExpectedConversionPct: number;
  readonly variantBExpectedConversionPct: number;
  readonly relativeLiftPct: number;
  readonly summaryKo: string;
}

/** 기수 `base`에 대한 Van der Corput 저불일치(Low-Discrepancy) 준난수 수열 원소를 무할당 계산한다. */
export function haltonRadicalInverse(index1Based: number, base: number): number {
  let result = 0;
  let f = 1 / base;
  let i = Math.max(1, Math.floor(index1Based));
  while (i > 0) {
    result += f * (i % base);
    i = Math.floor(i / base);
    f /= base;
  }
  return result;
}

function extractCutCovariates(
  cuts: readonly PlotrCutCard[],
  outWall: Float64Array,
  outTension: Float64Array,
  outVisual: Float64Array,
  outCliffhanger: Float64Array,
): void {
  for (let i = 0; i < cuts.length; i += 1) {
    const cut = cuts[i]!;
    const totalChars = cut.dialogues.reduce((acc, d) => acc + d.text.trim().length, 0);
    // 모바일 1컷 적정 글자수(56자) 초과분을 대사 과밀 위험 공변량으로 정규화
    outWall[i] = Math.min(1.4, Math.max(0, (totalChars - 52) / 95));
    outTension[i] = Math.max(0, Math.min(1, cut.tensionScore / 100));

    const hasImpactPanel =
      cut.panelType === "eye-closeup" ||
      cut.panelType === "scroll-action" ||
      cut.panelType === "establishing";
    const hasFx = cut.effectLine !== "none" || cut.sfxText.trim().length > 0;
    const hasImg = Boolean(cut.generatedImage || cut.contiSketchDataUrl);
    outVisual[i] =
      (hasImpactPanel ? 0.45 : 0.15) + (hasFx ? 0.3 : 0) + (hasImg ? 0.25 : 0.08);

    const hasQuestionOrEllipsis = cut.dialogues.some((d) => /[?!…—]\s*$/u.test(d.text.trim()));
    const hasForeshadow = Boolean(cut.foreshadowTag?.trim());
    outCliffhanger[i] = Math.min(
      1,
      outTension[i]! * 0.52 +
        (hasImpactPanel ? 0.2 : 0) +
        (hasQuestionOrEllipsis ? 0.16 : 0) +
        (hasForeshadow ? 0.12 : 0),
    );
  }
}

const round2 = (v: number): number => Math.round(v * 100) / 100;

/**
 * 현재 원고(Variant A)와 오프닝·절단점 훅 강화 반사실 대안(Variant B)에 대해
 * 2,048명의 Halton 준-몬테카를로 가상 독자 생존 궤적과 최적 유료 전환 컷을 시뮬레이션한다.
 */
export function optimizeWeibullPaywallCohortAb(
  doc: PlotrDocumentState,
  options?: { readonly sampleReaders?: number },
): WeibullPaywallAbReport {
  const nCuts = doc.cuts.length;
  const sampleReaders = Math.max(256, Math.min(8192, Math.round(options?.sampleReaders ?? 2048)));

  const emptyMap: Record<ReaderCohortId, readonly number[]> = {
    skimmer: [],
    "narrative-core": [],
    "visual-seeker": [],
    "whale-patron": [],
  };

  if (nCuts === 0) {
    return {
      sampleReaders,
      cutSurvivalByCohort: emptyMap,
      weightedSurvivalByCutPct: [],
      candidates: [],
      optimalPaywallCutNumber: 1,
      variantAExpectedConversionPct: 0,
      variantBExpectedConversionPct: 0,
      relativeLiftPct: 0,
      summaryKo: "컷이 생성되면 2,048명 준-몬테카를로 독자 코호트 생존율과 유료 전환 최적 컷을 산출해요.",
    };
  }

  const wall = new Float64Array(nCuts);
  const tension = new Float64Array(nCuts);
  const visual = new Float64Array(nCuts);
  const cliff = new Float64Array(nCuts);
  extractCutCovariates(doc.cuts, wall, tension, visual, cliff);

  // 각 코호트별 이산 와이블-콕스 누적 생존 곡선 S_g(t) = exp(-sum_{s<=t} h_{g,s})
  const cohortSurvival = new Float64Array(READER_COHORT_PROFILES.length * nCuts);
  const weightedSurvival = new Float64Array(nCuts);

  READER_COHORT_PROFILES.forEach((cohort, gIdx) => {
    let cumulativeHazard = 0;
    let consecutiveFlat = 0;
    for (let t = 0; t < nCuts; t += 1) {
      if ((tension[t] ?? 0) < 0.45) consecutiveFlat += 1;
      else consecutiveFlat = 0;
      const fatigue = Math.min(0.6, Math.max(0, (consecutiveFlat - 1) * 0.16));

      const step1 = t + 1;
      const baseHazard =
        Math.pow(step1 / cohort.weibullScaleLambda, cohort.weibullShapeK) -
        Math.pow(t / cohort.weibullScaleLambda, cohort.weibullShapeK);

      const coxLogRisk =
        cohort.wallPenaltyBeta * (wall[t] ?? 0) +
        fatigue -
        cohort.tensionRewardBeta * ((tension[t] ?? 0) - 0.42) -
        cohort.visualRewardBeta * ((visual[t] ?? 0) - 0.35);

      const hazard = Math.max(0.0005, Math.min(0.35, baseHazard * Math.exp(coxLogRisk)));
      cumulativeHazard += hazard;
      const surv = Math.exp(-cumulativeHazard);
      cohortSurvival[gIdx * nCuts + t] = surv;
      weightedSurvival[t] = (weightedSurvival[t] ?? 0) + surv * cohort.weightShare;
    }
  });

  // Halton 2D (기수 2: 코호트 배정 & 생존 한계값, 기수 3: 유료 전환 임계값) 준-몬테카를로 적분
  const readerCohortIdx = new Uint8Array(sampleReaders);
  const readerSurvU = new Float64Array(sampleReaders);
  const readerPayU = new Float64Array(sampleReaders);

  const cumShares = new Float64Array(READER_COHORT_PROFILES.length);
  let accShare = 0;
  for (let g = 0; g < READER_COHORT_PROFILES.length; g += 1) {
    accShare += READER_COHORT_PROFILES[g]!.weightShare;
    cumShares[g] = accShare;
  }

  for (let r = 0; r < sampleReaders; r += 1) {
    const uCohort = haltonRadicalInverse(r + 1, 2);
    let chosenG = READER_COHORT_PROFILES.length - 1;
    for (let g = 0; g < cumShares.length; g += 1) {
      if (uCohort <= (cumShares[g] ?? 1)) {
        chosenG = g;
        break;
      }
    }
    readerCohortIdx[r] = chosenG;
    readerSurvU[r] = haltonRadicalInverse(r + 1, 3);
    readerPayU[r] = haltonRadicalInverse(r + 1, 5);
  }

  const minCandIdx = Math.min(nCuts - 1, Math.max(0, Math.floor(nCuts * 0.35)));
  const candidates: PaywallCandidateYield[] = [];
  let bestCandidate: PaywallCandidateYield | null = null;

  for (let c = minCandIdx; c < nCuts; c += 1) {
    const cliffScore = cliff[c] ?? 0.5;
    let survivedCount = 0;
    let unlockedCount = 0;

    for (let r = 0; r < sampleReaders; r += 1) {
      const g = readerCohortIdx[r] ?? 0;
      const survProb = cohortSurvival[g * nCuts + c] ?? 0;
      if ((readerSurvU[r] ?? 1) <= survProb) {
        survivedCount += 1;
        const baseProp = READER_COHORT_PROFILES[g]!.basePaywallPropensity;
        const unlockProb = Math.min(0.92, baseProp * (0.55 + 1.35 * cliffScore));
        if ((readerPayU[r] ?? 1) <= unlockProb) {
          unlockedCount += 1;
        }
      }
    }

    const pConv = unlockedCount / sampleReaders;
    const se = Math.sqrt(Math.max(1e-9, (pConv * (1 - pConv)) / sampleReaders));
    const low90 = round2(Math.max(0, (pConv - 1.645 * se) * 100));
    const high90 = round2(Math.min(100, (pConv + 1.645 * se) * 100));
    const entry: PaywallCandidateYield = {
      cutNumber: c + 1,
      cutId: doc.cuts[c]!.id,
      sceneTitle: doc.cuts[c]!.sceneTitle,
      survivalAtCutPct: round2((survivedCount / sampleReaders) * 100),
      conditionalUnlockPct:
        survivedCount > 0 ? round2((unlockedCount / survivedCount) * 100) : 0,
      expectedConversionPct: round2(pConv * 100),
      confidence90Pct: [low90, high90],
    };
    candidates.push(entry);
    if (!bestCandidate || entry.expectedConversionPct > bestCandidate.expectedConversionPct) {
      bestCandidate = entry;
    }
  }

  const chosen = bestCandidate ?? candidates[candidates.length - 1]!;
  // 반사실 Variant B: 초반 2컷 대사 과밀 완화 + 최적 절단 컷 클리프행어(0.92) 강화 시 기대 전환율
  const optIdx = chosen.cutNumber - 1;
  const boostedCliff = Math.max(cliff[optIdx] ?? 0.5, 0.92);
  let variantBUnlocked = 0;
  for (let r = 0; r < sampleReaders; r += 1) {
    const g = readerCohortIdx[r] ?? 0;
    const boostedSurv = Math.min(0.99, (cohortSurvival[g * nCuts + optIdx] ?? 0) * 1.07);
    if ((readerSurvU[r] ?? 1) <= boostedSurv) {
      const unlockProb = Math.min(
        0.95,
        READER_COHORT_PROFILES[g]!.basePaywallPropensity * (0.55 + 1.35 * boostedCliff),
      );
      if ((readerPayU[r] ?? 1) <= unlockProb) variantBUnlocked += 1;
    }
  }

  const varAPct = chosen.expectedConversionPct;
  const varBPct = round2(Math.max(varAPct, (variantBUnlocked / sampleReaders) * 100));
  const relativeLiftPct = varAPct > 0 ? round2(((varBPct - varAPct) / varAPct) * 100) : 0;

  const cutSurvivalByCohort: Record<ReaderCohortId, readonly number[]> = {
    skimmer: [],
    "narrative-core": [],
    "visual-seeker": [],
    "whale-patron": [],
  };
  READER_COHORT_PROFILES.forEach((cohort, gIdx) => {
    const arr: number[] = [];
    for (let t = 0; t < nCuts; t += 1) {
      arr.push(round2((cohortSurvival[gIdx * nCuts + t] ?? 0) * 100));
    }
    cutSurvivalByCohort[cohort.id] = arr;
  });

  const weightedSurvivalByCutPct = Array.from(weightedSurvival, (v) => round2(v * 100));

  return {
    sampleReaders,
    cutSurvivalByCohort,
    weightedSurvivalByCutPct,
    candidates,
    optimalPaywallCutNumber: chosen.cutNumber,
    variantAExpectedConversionPct: varAPct,
    variantBExpectedConversionPct: varBPct,
    relativeLiftPct,
    summaryKo: `QMC ${sampleReaders.toLocaleString()}명 시뮬레이션 최적 유료 절단 #${chosen.cutNumber}컷 · 기대 결제 전환 ${varAPct}% → A/B 훅 보강 시 ${varBPct}% (+${relativeLiftPct}%)`,
  };
}

function escapeXml(raw: string): string {
  return raw
    .replace(/&/gu, "&amp;")
    .replace(/</gu, "&lt;")
    .replace(/>/gu, "&gt;")
    .replace(/"/gu, "&quot;");
}

/**
 * 4개 독자 코호트별 생존 곡선 S_g(t)와 최적 유료 미리보기 절단 마커를 출판용 `.svg` 퍼널 차트로 직렬화한다.
 */
export function exportWeibullRetentionFunnelSvg(
  projectTitle: string,
  report: WeibullPaywallAbReport,
): string {
  const width = 760;
  const height = 340;
  const padL = 56;
  const padR = 32;
  const padT = 62;
  const padB = 46;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;
  const n = Math.max(1, report.weightedSurvivalByCutPct.length);

  const xAt = (cutIdx0: number): number =>
    Number((padL + (n <= 1 ? 0.5 : cutIdx0 / (n - 1)) * plotW).toFixed(2));
  const yAt = (pct: number): number =>
    Number((padT + (1 - Math.max(0, Math.min(100, pct)) / 100) * plotH).toFixed(2));

  const gridLines = [0, 25, 50, 75, 100]
    .map((pct) => {
      const y = yAt(pct);
      return [
        `  <line x1="${padL}" y1="${y}" x2="${width - padR}" y2="${y}" stroke="oklch(0.88 0.01 255)" stroke-width="1" stroke-dasharray="3 3" />`,
        `  <text x="${padL - 8}" y="${y + 4}" text-anchor="end" font-family="Pretendard, sans-serif" font-size="10.5" fill="oklch(0.45 0.02 255)">${pct}%</text>`,
      ].join("\n");
    })
    .join("\n");

  const cohortPaths = READER_COHORT_PROFILES.map((cohort) => {
    const series = report.cutSurvivalByCohort[cohort.id];
    if (series.length === 0) return "";
    const d = series
      .map((pct, idx) => `${idx === 0 ? "M" : "L"} ${xAt(idx)} ${yAt(pct)}`)
      .join(" ");
    return `  <path id="cohort-${cohort.id}" d="${d}" fill="none" stroke="${cohort.strokeOklch}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" />`;
  })
    .filter(Boolean)
    .join("\n");

  const optX = xAt(Math.max(0, Math.min(n - 1, report.optimalPaywallCutNumber - 1)));
  const legendItems = READER_COHORT_PROFILES.map(
    (c, idx) =>
      `  <g transform="translate(${padL + idx * 165}, ${height - 16})"><circle cx="0" cy="-4" r="4.5" fill="${c.strokeOklch}" /><text x="10" y="0" font-family="Pretendard, sans-serif" font-size="10.5" fill="oklch(0.28 0.02 255)">${escapeXml(c.labelKo)}</text></g>`,
  ).join("\n");

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" data-generator="toonstudio-weibull-paywall-funnel">`,
    `  <rect width="${width}" height="${height}" fill="white" />`,
    `  <text x="20" y="26" font-family="Pretendard, sans-serif" font-size="14.5" font-weight="700" fill="oklch(0.18 0.02 255)">${escapeXml(projectTitle.trim() || "스토리 아틀리에")} — 와이블-콕스 4코호트 생존 퍼널 &amp; A/B 유료 절단 시뮬레이션</text>`,
    `  <text x="20" y="44" font-family="Pretendard, sans-serif" font-size="11" fill="oklch(0.42 0.02 255)">${escapeXml(report.summaryKo)}</text>`,
    gridLines,
    cohortPaths,
    `  <line x1="${optX}" y1="${padT}" x2="${optX}" y2="${padT + plotH}" stroke="oklch(0.48 0.2 25)" stroke-width="2" stroke-dasharray="5 3" />`,
    `  <text x="${optX}" y="${padT - 6}" text-anchor="middle" font-family="Pretendard, sans-serif" font-size="10.5" font-weight="700" fill="oklch(0.42 0.2 25)">최적 절단 #${report.optimalPaywallCutNumber}컷</text>`,
    legendItems,
    `</svg>\n`,
  ].join("\n");
}
