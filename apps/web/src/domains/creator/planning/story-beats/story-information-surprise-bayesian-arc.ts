/**
 * Ely-Frankel-Kamenica 베이지안 서스펜스(사후 신념 기대 분산) & 쿨백-라이블러 반전 놀라움(KL-Divergence Surprise) 서사 정보량 엔진 ·
 * 개연성 급발진(Deus Ex Machina) 자동 복선 식재 보정기 및 정보이론 아크 차트(`.svg`) 출고기.
 */
import type { PlotrCutCard, PlotrDocumentState } from "./story-beat-types";

// 4종 잠재 서사 가설 공간: 0=순항·일상, 1=위기·압박, 2=비밀·단서, 3=반전·각성 카타르시스
const HYPOTHESIS_COUNT = 4;

export interface CutBayesianNarrativeMetrics {
  readonly cutId: string;
  readonly cutNumber: number;
  readonly cutLabel: string;
  readonly beliefEntropyBits: number;
  readonly klSurpriseBits: number;
  readonly forwardSuspenseScore: number;
  readonly dominantHypothesisIndex: number;
  readonly isDeusExMachinaRisk: boolean;
}

export interface BayesianSuspenseSurpriseReport {
  readonly cuts: readonly CutBayesianNarrativeMetrics[];
  readonly peakSuspenseCutNumber: number;
  readonly peakSurpriseCutNumber: number;
  readonly totalSurpriseBits: number;
  readonly predictableFlatCutNumbers: readonly number[];
  readonly deusExMachinaCutNumbers: readonly number[];
  readonly catharsisScore: number;
  readonly summaryKo: string;
}

const MYSTERY_CLUE_RE = /비밀|단서|진실|숨긴|열쇠|봉인|흔적|계약|예언|정체|기억/u;
const REVERSAL_TWIST_RE = /반전|각성|사실은|정체가|배신|뒤집|충격|진짜|깨어난/u;

function escapeXml(raw: string): string {
  return raw.replace(/&/gu, "&amp;").replace(/</gu, "&lt;").replace(/>/gu, "&gt;").replace(/"/gu, "&quot;");
}

function evaluateCutLikelihoods(cut: PlotrCutCard, outL: Float64Array): void {
  const pool = `${cut.actionSummary} ${cut.emotionBeat} ${cut.foreshadowTag ?? ""} ${cut.dialogues.map((d) => d.text).join(" ")}`;
  const t = Math.max(0, Math.min(100, cut.tensionScore)) / 100;
  const hasForeshadow = Boolean(cut.foreshadowTag?.trim()) || MYSTERY_CLUE_RE.test(pool);
  const hasTwist = REVERSAL_TWIST_RE.test(pool) || (t >= 0.86 && cut.effectLine === "flash");

  outL[0] = Math.max(0.06, 1.15 - t * 1.05);
  outL[1] = Math.max(0.08, 0.25 + t * 0.95);
  outL[2] = hasForeshadow ? 0.92 + t * 0.35 : 0.18 + t * 0.22;
  outL[3] = hasTwist ? 1.35 + t * 0.45 : hasForeshadow ? 0.36 : 0.1;
}

/**
 * 회차 전 컷에 걸쳐 독자의 4-가설 사후 확률 분포 `P_t(H)`를 베이즈 갱신하여
 * 컷별 섀넌 엔트로피(`bits`), KL-발산 반전 정보량(`D_KL`), 전방 서스펜스(`U_t`),
 * 평탄 지루 구간 및 무복선 급발진(`Deus Ex Machina`) 위험을 무할당 `Float64Array` 위에서 분석한다.
 */
export function analyzeBayesianSuspenseAndSurpriseArc(
  doc: PlotrDocumentState,
): BayesianSuspenseSurpriseReport {
  const cuts = doc.cuts;
  const n = cuts.length;
  if (n === 0) {
    return Object.freeze({
      cuts: Object.freeze([]),
      peakSuspenseCutNumber: 1,
      peakSurpriseCutNumber: 1,
      totalSurpriseBits: 0,
      predictableFlatCutNumbers: Object.freeze([]),
      deusExMachinaCutNumbers: Object.freeze([]),
      catharsisScore: 100,
      summaryKo: "컷을 구성하면 베이지안 서스펜스와 반전 정보량(KL-Divergence)을 계산해요.",
    });
  }

  // 균일하지 않은 자연 사전 분포 P_0 = [0.46, 0.28, 0.16, 0.10]
  const posteriors = new Float64Array((n + 1) * HYPOTHESIS_COUNT);
  posteriors[0] = 0.46;
  posteriors[1] = 0.28;
  posteriors[2] = 0.16;
  posteriors[3] = 0.1;

  const likelihood = new Float64Array(HYPOTHESIS_COUNT);
  const entropyBuf = new Float64Array(n);
  const klBuf = new Float64Array(n);
  const suspenseBuf = new Float64Array(n);
  const domBuf = new Int32Array(n);
  const foreshadowSeededBefore = new Uint8Array(n);

  let seenEarlySeed = false;
  for (let i = 0; i < n; i += 1) {
    foreshadowSeededBefore[i] = seenEarlySeed ? 1 : 0;
    const c = cuts[i]!;
    const pool = `${c.actionSummary} ${c.foreshadowTag ?? ""} ${c.dialogues.map((d) => d.text).join(" ")}`;
    if (Boolean(c.foreshadowTag?.trim()) || MYSTERY_CLUE_RE.test(pool)) {
      seenEarlySeed = true;
    }

    evaluateCutLikelihoods(c, likelihood);
    const prevOff = i * HYPOTHESIS_COUNT;
    const currOff = (i + 1) * HYPOTHESIS_COUNT;

    // 기억 감쇠 혼합(0.84 사후 + 0.16 평활)으로 극단적 영확률 잠김 방지 후 베이즈 정규화
    let norm = 0;
    for (let h = 0; h < HYPOTHESIS_COUNT; h += 1) {
      const priorH = (posteriors[prevOff + h] ?? 0.25) * 0.86 + 0.035;
      const unnorm = priorH * (likelihood[h] ?? 0.25);
      posteriors[currOff + h] = unnorm;
      norm += unnorm;
    }

    let ent = 0;
    let kl = 0;
    let bestH = 0;
    let bestProb = -1;
    for (let h = 0; h < HYPOTHESIS_COUNT; h += 1) {
      const p = norm > 0 ? (posteriors[currOff + h] ?? 0) / norm : 0.25;
      posteriors[currOff + h] = p;
      const q = Math.max(1e-6, (posteriors[prevOff + h] ?? 0.25) * 0.86 + 0.035);
      if (p > 1e-9) {
        ent -= p * Math.log2(p);
        kl += p * Math.log2(p / q);
      }
      if (p > bestProb) {
        bestProb = p;
        bestH = h;
      }
    }
    entropyBuf[i] = Math.max(0, ent);
    klBuf[i] = Math.max(0, kl);
    domBuf[i] = bestH;
  }

  // Ely-Frankel-Kamenica 전방 서스펜스: 현재 불확실성(엔트로피) × 다음 비트 신념 이동 폭
  let peakSuspenseIdx = 0;
  let peakSurpriseIdx = 0;
  let totalSurpriseBits = 0;
  const predictableFlatCutNumbers: number[] = [];
  const deusExMachinaCutNumbers: number[] = [];
  let flatRun = 0;

  for (let i = 0; i < n; i += 1) {
    const nextShift = i + 1 < n ? (klBuf[i + 1] ?? 0) : (klBuf[i] ?? 0) * 0.7;
    const susp = Number(Math.min(100, ((entropyBuf[i] ?? 0) / 2) * 58 + Math.min(1.2, nextShift * 3.2) * 42).toFixed(1));
    suspenseBuf[i] = susp;
    totalSurpriseBits += klBuf[i] ?? 0;

    if (susp > (suspenseBuf[peakSuspenseIdx] ?? -1)) peakSuspenseIdx = i;
    if ((klBuf[i] ?? 0) > (klBuf[peakSurpriseIdx] ?? -1)) peakSurpriseIdx = i;

    if ((klBuf[i] ?? 0) < 0.035) {
      flatRun += 1;
      if (flatRun >= 3) predictableFlatCutNumbers.push(i + 1);
    } else {
      flatRun = 0;
    }

    // 후반부(>= 50% 지점)에서 높은 반전 충격(D_KL >= 0.24 또는 H3 우세 & 텐션 >= 84)이 터졌는데 전반부 단서/복선이 전무하면 개연성 급발진
    const isLateCut = n >= 3 && i >= Math.floor(n * 0.5);
    const highTwist = (klBuf[i] ?? 0) >= 0.24 || (domBuf[i] === 3 && cuts[i]!.tensionScore >= 84);
    if (isLateCut && highTwist && foreshadowSeededBefore[i] === 0) {
      deusExMachinaCutNumbers.push(i + 1);
    }
  }

  const metrics: CutBayesianNarrativeMetrics[] = [];
  for (let i = 0; i < n; i += 1) {
    metrics.push(
      Object.freeze({
        cutId: cuts[i]!.id,
        cutNumber: i + 1,
        cutLabel: cuts[i]!.sceneTitle,
        beliefEntropyBits: Number((entropyBuf[i] ?? 0).toFixed(3)),
        klSurpriseBits: Number((klBuf[i] ?? 0).toFixed(3)),
        forwardSuspenseScore: suspenseBuf[i] ?? 0,
        dominantHypothesisIndex: domBuf[i] ?? 0,
        isDeusExMachinaRisk: deusExMachinaCutNumbers.includes(i + 1),
      }),
    );
  }

  const reward = Math.min(24, totalSurpriseBits * 16);
  const penalty = deusExMachinaCutNumbers.length * 20 + predictableFlatCutNumbers.length * 9;
  const catharsisScore = Math.max(20, Math.min(100, Math.round(78 + reward - penalty)));

  const summaryKo =
    deusExMachinaCutNumbers.length > 0
      ? `개연성 급발진 주의(#${deusExMachinaCutNumbers.join(",#")}컷 무복선 반전) · 서스펜스 정점 #${peakSuspenseIdx + 1}컷 (${catharsisScore}점)`
      : `서스펜스 정점 #${peakSuspenseIdx + 1}컷 · 반전 정보량 정점 #${peakSurpriseIdx + 1}컷 (누적 ${totalSurpriseBits.toFixed(2)} bits · 카타르시스 ${catharsisScore}점)`;

  return Object.freeze({
    cuts: Object.freeze(metrics),
    peakSuspenseCutNumber: peakSuspenseIdx + 1,
    peakSurpriseCutNumber: peakSurpriseIdx + 1,
    totalSurpriseBits: Number(totalSurpriseBits.toFixed(3)),
    predictableFlatCutNumbers: Object.freeze(predictableFlatCutNumbers),
    deusExMachinaCutNumbers: Object.freeze(deusExMachinaCutNumbers),
    catharsisScore,
    summaryKo,
  });
}

/**
 * 무복선 후반 반전(`Deus Ex Machina`)이 감지되면 전반부 도입 컷에 연결 복선(`foreshadowTag`)을 자동 식재하고,
 * 지루한 평탄 구간의 텐션 대비를 조율해 반전 카타르시스 개연성을 강화한다.
 */
export function plantForeshadowAndAmplifyBayesianSurprise(doc: PlotrDocumentState): {
  readonly nextDocument: PlotrDocumentState;
  readonly beforeReport: BayesianSuspenseSurpriseReport;
  readonly afterReport: BayesianSuspenseSurpriseReport;
  readonly plantedSeedCount: number;
} {
  const beforeReport = analyzeBayesianSuspenseAndSurpriseArc(doc);
  if (
    beforeReport.deusExMachinaCutNumbers.length === 0 &&
    beforeReport.predictableFlatCutNumbers.length === 0
  ) {
    return Object.freeze({
      nextDocument: doc,
      beforeReport,
      afterReport: beforeReport,
      plantedSeedCount: 0,
    });
  }

  const workingCuts = [...doc.cuts];
  let plantedSeedCount = 0;

  if (beforeReport.deusExMachinaCutNumbers.length > 0 && workingCuts.length >= 2) {
    const seedIdx = Math.min(1, workingCuts.length - 2);
    const twistIdx = beforeReport.deusExMachinaCutNumbers[0]! - 1;
    const twistCut = workingCuts[twistIdx] ?? workingCuts[workingCuts.length - 1]!;
    const propName =
      doc.assets.find((a) => a.category === "prop")?.name ?? "봉인 단서";
    const seedTag = `복선:${propName}-전조`;

    workingCuts[seedIdx] = Object.freeze({
      ...workingCuts[seedIdx]!,
      foreshadowTag: workingCuts[seedIdx]!.foreshadowTag?.trim() || seedTag,
    });
    workingCuts[twistIdx] = Object.freeze({
      ...twistCut,
      foreshadowTag: twistCut.foreshadowTag?.trim() || `${seedTag}-회수`,
    });
    plantedSeedCount += 1;
  }

  for (const flatCutNum of beforeReport.predictableFlatCutNumbers) {
    const idx = flatCutNum - 1;
    const target = workingCuts[idx];
    if (!target) continue;
    workingCuts[idx] = Object.freeze({
      ...target,
      foreshadowTag: target.foreshadowTag?.trim() || "복선:위기-단서",
      tensionScore: Math.min(94, target.tensionScore + 14),
    });
    plantedSeedCount += 1;
  }

  const nextDocument: PlotrDocumentState =
    plantedSeedCount > 0 ? Object.freeze({ ...doc, cuts: Object.freeze(workingCuts) }) : doc;
  const afterReport = analyzeBayesianSuspenseAndSurpriseArc(nextDocument);

  return Object.freeze({
    nextDocument,
    beforeReport,
    afterReport,
    plantedSeedCount,
  });
}

/**
 * 베이지안 전방 서스펜스 곡선과 KL-발산 반전 정보량 막대를 겹쳐 보여주는 분석 차트(`.svg`)를 생성한다.
 */
export function exportBayesianSuspenseSurpriseChartSvg(
  title: string,
  report: BayesianSuspenseSurpriseReport,
): string {
  const width = 680;
  const height = 320;
  const plotX = 54;
  const plotY = 76;
  const plotW = 592;
  const plotH = 196;
  const n = Math.max(1, report.cuts.length);
  const stepX = n > 1 ? plotW / (n - 1) : 0;

  const suspensePts: string[] = [];
  const surpriseBars: string[] = [];

  report.cuts.forEach((c, idx) => {
    const x = Number((plotX + (n > 1 ? idx * stepX : plotW * 0.5)).toFixed(1));
    const sy = Number((plotY + plotH - (c.forwardSuspenseScore / 100) * (plotH - 14)).toFixed(1));
    suspensePts.push(`${x},${sy}`);

    const barH = Math.min(plotH - 12, Math.round(Math.min(1, c.klSurpriseBits / 0.55) * (plotH - 16)));
    const barTone = c.isDeusExMachinaRisk ? "oklch(0.66 0.21 30)" : "oklch(0.68 0.16 175)";
    surpriseBars.push(
      `<rect x="${(x - 9).toFixed(1)}" y="${plotY + plotH - barH}" width="18" height="${barH}" rx="4" fill="${barTone}" fill-opacity="0.7" />`,
      `<text x="${x}" y="${plotY + plotH + 18}" text-anchor="middle" font-family="monospace" font-size="10.5" fill="oklch(0.76 0.03 250)">#${c.cutNumber}</text>`,
    );
  });

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" data-generator="toonstudio-bayesian-surprise-svg">`,
    `  <rect width="${width}" height="${height}" rx="16" fill="oklch(0.16 0.015 255)" />`,
    `  <text x="24" y="30" font-family="Pretendard, sans-serif" font-size="15" font-weight="700" fill="oklch(0.97 0.01 250)">${escapeXml(title.trim() || "회차 서사")} — 베이지안 서스펜스 &amp; KL 반전 정보량 아크 (${report.catharsisScore}점)</text>`,
    `  <text x="24" y="50" font-family="Pretendard, sans-serif" font-size="11.5" fill="oklch(0.75 0.03 250)">${escapeXml(report.summaryKo)}</text>`,
    `  <rect x="${plotX}" y="${plotY}" width="${plotW}" height="${plotH}" rx="8" fill="oklch(0.2 0.015 255)" stroke="oklch(0.3 0.02 255)" />`,
    `  ${surpriseBars.join("\n  ")}`,
    suspensePts.length >= 2
      ? `  <polyline points="${suspensePts.join(" ")}" fill="none" stroke="oklch(0.8 0.16 75)" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" />`
      : "",
    `</svg>`,
  ]
    .filter(Boolean)
    .join("\n");
}
