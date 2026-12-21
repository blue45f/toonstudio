/**
 * 이산 푸리에 변환(DFT) 서사 텐션 주파수 스펙트럼 분석기 ·
 * 기승전결 4막 / 하먼 8비트 서클 / 주간 웹툰 3파동 아키타입 코사인 위상 정합기 ·
 * 평탄 늘어짐(Flatline) 및 과잉 널뛰기(Whiplash) 스펙트럼 엔트로피 진단 ·
 * 1클릭 위상 동기화 텐션·스크롤 여백 리밸런서 및 시간-주파수 이중 스펙트럼(`.svg`) 출고 엔진.
 */
import type { PlotrDocumentState } from "./story-beat-types";

export type NarrativeWaveArchetypeId =
  | "webtoon-3wave"
  | "kishotenketsu-4act"
  | "harmon-8beat";

export interface NarrativeWaveArchetypeSpec {
  readonly id: NarrativeWaveArchetypeId;
  readonly labelKo: string;
  readonly evalNormalized: (u01: number) => number;
}

export const NARRATIVE_WAVE_ARCHETYPES: Readonly<
  Record<NarrativeWaveArchetypeId, NarrativeWaveArchetypeSpec>
> = Object.freeze({
  "webtoon-3wave": Object.freeze({
    id: "webtoon-3wave",
    labelKo: "주간 연재 3파동 (오프닝 훅 · 중반 반전 · 엔딩 절단신공)",
    evalNormalized: (u: number): number => {
      // 초반 훅(u=0: 0.76) -> 숨고르기(u=0.22: 0.44) -> 중반 피크(u=0.52: 0.78) -> 폭풍전야(u=0.74: 0.48) -> 클리프행어(u=1.0: 0.94)
      const hook = 0.28 * Math.exp(-Math.pow(u / 0.14, 2));
      const mid = 0.34 * Math.exp(-Math.pow((u - 0.52) / 0.15, 2));
      const cliff = 0.52 * Math.exp(-Math.pow((u - 1.0) / 0.18, 2));
      return Math.max(0.25, Math.min(0.96, 0.42 + hook + mid + cliff));
    },
  }),
  "kishotenketsu-4act": Object.freeze({
    id: "kishotenketsu-4act",
    labelKo: "기승전결 4막 황금 파형 (72% 지점 전(轉) 대반전)",
    evalNormalized: (u: number): number => {
      // 기(0..0.25: 완만 상승) -> 승(0.25..0.55: 축적) -> 전(0.74: 최고조 0.93) -> 결(1.0: 여운 및 차회 견인 0.78)
      const ramp = 0.36 + 0.32 * u;
      const twistPeak = 0.34 * Math.exp(-Math.pow((u - 0.74) / 0.13, 2));
      const epilogueHook = 0.14 * Math.exp(-Math.pow((u - 1.0) / 0.11, 2));
      return Math.max(0.28, Math.min(0.96, ramp + twistPeak + epilogueHook));
    },
  }),
  "harmon-8beat": Object.freeze({
    id: "harmon-8beat",
    labelKo: "하먼 8비트 스토리 서클 (미지 진입 · 시련 · 대가 · 귀환)",
    evalNormalized: (u: number): number => {
      const descent = 0.48 + 0.24 * Math.sin(Math.PI * u);
      const ordeal = 0.24 * Math.exp(-Math.pow((u - 0.625) / 0.12, 2));
      const returnHook = 0.22 * Math.exp(-Math.pow((u - 0.96) / 0.12, 2));
      return Math.max(0.28, Math.min(0.95, descent + ordeal + returnHook - 0.08 * Math.cos(4 * Math.PI * u)));
    },
  }),
});

export interface FourierHarmonicBin {
  readonly k: number;
  readonly cyclesPerEpisode: number;
  readonly magnitude: number;
  readonly powerSharePct: number;
  readonly phaseRad: number;
}

export interface FourierDramaturgyReport {
  readonly cutCount: number;
  readonly meanTension: number;
  readonly stdTension: number;
  readonly harmonics: readonly FourierHarmonicBin[];
  readonly dominantFrequencyK: number;
  /** 정규화 스펙트럼 엔트로피 [0..1] — 0에 가까우면 단조 정체, 0.88 이상이면 무질서 널뛰기 */
  readonly spectralEntropy01: number;
  readonly highFreqWhiplashRatio: number;
  readonly diagnosis: "balanced-rhythm" | "flatline-monotony" | "chaotic-whiplash";
  readonly bestArchetypeId: NarrativeWaveArchetypeId;
  readonly bestArchetypeLabelKo: string;
  readonly archetypeSimilarityPct: Readonly<Record<NarrativeWaveArchetypeId, number>>;
  readonly targetCurveScores: readonly number[];
  readonly summaryKo: string;
}

const round2 = (v: number): number => Math.round(v * 100) / 100;

function cosineCenteredSimilarity(a: Float64Array, b: Float64Array): number {
  const n = a.length;
  if (n === 0) return 1;
  let meanA = 0;
  let meanB = 0;
  for (let i = 0; i < n; i += 1) {
    meanA += a[i] ?? 0;
    meanB += b[i] ?? 0;
  }
  meanA /= n;
  meanB /= n;

  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < n; i += 1) {
    const da = (a[i] ?? 0) - meanA;
    const db = (b[i] ?? 0) - meanB;
    dot += da * db;
    normA += da * da;
    normB += db * db;
  }
  if (normA <= 1e-9 || normB <= 1e-9) return 0.35;
  const corr = dot / Math.sqrt(normA * normB);
  return Math.max(0, Math.min(1, (corr + 1) * 0.5));
}

/**
 * 회차의 컷별 `tensionScore` 시계열을 선할당 `Float64Array` 위에서 실수·허수 이산 푸리에 변환(DFT)하여
 * 서사 호흡의 지배 주파수, 스펙트럼 엔트로피, 3대 황금 아키타입과의 위상 정합도를 분석한다.
 */
export function analyzeEpisodeFourierDramaturgy(
  doc: PlotrDocumentState,
  preferredArchetype: NarrativeWaveArchetypeId = "webtoon-3wave",
): FourierDramaturgyReport {
  const n = doc.cuts.length;
  if (n === 0) {
    return {
      cutCount: 0,
      meanTension: 0,
      stdTension: 0,
      harmonics: [],
      dominantFrequencyK: 1,
      spectralEntropy01: 0,
      highFreqWhiplashRatio: 0,
      diagnosis: "balanced-rhythm",
      bestArchetypeId: preferredArchetype,
      bestArchetypeLabelKo: NARRATIVE_WAVE_ARCHETYPES[preferredArchetype].labelKo,
      archetypeSimilarityPct: {
        "webtoon-3wave": 0,
        "kishotenketsu-4act": 0,
        "harmon-8beat": 0,
      },
      targetCurveScores: [],
      summaryKo: "컷이 생성되면 푸리에 텐션 주파수 스펙트럼과 서사 파형 정합도를 산출해요.",
    };
  }

  const signal = new Float64Array(n);
  let sum = 0;
  for (let i = 0; i < n; i += 1) {
    const val = Math.max(0, Math.min(100, doc.cuts[i]!.tensionScore));
    signal[i] = val;
    sum += val;
  }
  const meanTension = sum / n;

  let varSum = 0;
  const centered = new Float64Array(n);
  for (let i = 0; i < n; i += 1) {
    const d = (signal[i] ?? 0) - meanTension;
    centered[i] = d;
    varSum += d * d;
  }
  const stdTension = Math.sqrt(varSum / n);

  const maxK = Math.max(1, Math.floor(n / 2));
  const reBuf = new Float64Array(maxK);
  const imBuf = new Float64Array(maxK);
  const powerBuf = new Float64Array(maxK);
  let totalAcPower = 0;

  for (let k = 1; k <= maxK; k += 1) {
    let re = 0;
    let im = 0;
    const omega = (2 * Math.PI * k) / n;
    for (let t = 0; t < n; t += 1) {
      const x = centered[t] ?? 0;
      const angle = omega * t;
      re += x * Math.cos(angle);
      im -= x * Math.sin(angle);
    }
    const idx = k - 1;
    reBuf[idx] = re;
    imBuf[idx] = im;
    const p = (re * re + im * im) / (n * n);
    powerBuf[idx] = p;
    totalAcPower += p;
  }

  let dominantK = 1;
  let maxPower = -1;
  let entropyAcc = 0;
  let highFreqPower = 0;
  const nyquistSplit = Math.max(2, Math.ceil(maxK * 0.6));

  const harmonics: FourierHarmonicBin[] = [];
  for (let k = 1; k <= maxK; k += 1) {
    const idx = k - 1;
    const p = powerBuf[idx] ?? 0;
    const share = totalAcPower > 1e-9 ? p / totalAcPower : 1 / maxK;
    if (p > maxPower) {
      maxPower = p;
      dominantK = k;
    }
    if (share > 1e-12) {
      entropyAcc -= share * Math.log(share);
    }
    if (k >= nyquistSplit) {
      highFreqPower += p;
    }
    harmonics.push({
      k,
      cyclesPerEpisode: k,
      magnitude: round2(Math.hypot(reBuf[idx] ?? 0, imBuf[idx] ?? 0) / n),
      powerSharePct: round2(share * 100),
      phaseRad: Number(Math.atan2(imBuf[idx] ?? 0, reBuf[idx] ?? 0).toFixed(4)),
    });
  }

  const spectralEntropy01 =
    maxK <= 1 ? 0.5 : round2(Math.max(0, Math.min(1, entropyAcc / Math.log(maxK))));
  const highFreqWhiplashRatio =
    totalAcPower > 1e-9 ? round2(highFreqPower / totalAcPower) : 0;

  const diagnosis: FourierDramaturgyReport["diagnosis"] =
    stdTension < 6.5
      ? "flatline-monotony"
      : highFreqWhiplashRatio > 0.62 && stdTension > 18
        ? "chaotic-whiplash"
        : "balanced-rhythm";

  const archVec = new Float64Array(n);
  const simMap: Record<NarrativeWaveArchetypeId, number> = {
    "webtoon-3wave": 0,
    "kishotenketsu-4act": 0,
    "harmon-8beat": 0,
  };
  let bestId: NarrativeWaveArchetypeId = preferredArchetype;
  let bestSim = -1;

  (Object.keys(NARRATIVE_WAVE_ARCHETYPES) as NarrativeWaveArchetypeId[]).forEach((aid) => {
    const spec = NARRATIVE_WAVE_ARCHETYPES[aid];
    for (let i = 0; i < n; i += 1) {
      const u = n <= 1 ? 1 : i / (n - 1);
      archVec[i] = spec.evalNormalized(u) * 100;
    }
    const simPct = round2(cosineCenteredSimilarity(signal, archVec) * 100);
    simMap[aid] = simPct;
    if (simPct > bestSim) {
      bestSim = simPct;
      bestId = aid;
    }
  });

  const targetSpec = NARRATIVE_WAVE_ARCHETYPES[preferredArchetype];
  const targetCurveScores: number[] = [];
  for (let i = 0; i < n; i += 1) {
    const u = n <= 1 ? 1 : i / (n - 1);
    targetCurveScores.push(Math.round(targetSpec.evalNormalized(u) * 100));
  }

  const diagLabel =
    diagnosis === "flatline-monotony"
      ? "단조 평탄 주의"
      : diagnosis === "chaotic-whiplash"
        ? "고주파 급변 주의"
        : "황금 호흡 안정";

  return {
    cutCount: n,
    meanTension: round2(meanTension),
    stdTension: round2(stdTension),
    harmonics,
    dominantFrequencyK: dominantK,
    spectralEntropy01,
    highFreqWhiplashRatio,
    diagnosis,
    bestArchetypeId: bestId,
    bestArchetypeLabelKo: NARRATIVE_WAVE_ARCHETYPES[bestId].labelKo,
    archetypeSimilarityPct: simMap,
    targetCurveScores,
    summaryKo: `주파수 k=${dominantK}파동 우세 · 엔트로피 ${spectralEntropy01} (${diagLabel}) · 파형 정합 ${simMap[preferredArchetype]}%`,
  };
}

/**
 * 대사·인물 에셋은 100% 보존한 채, 각 컷의 `tensionScore`, 세로 스크롤 여백(`panelHeightWeight`),
 * 애니매틱 클립 체류 시간(`durationSec`)을 목표 서사 파형 아키타입에 위상 동기화한다.
 */
export function rebalanceEpisodeFourierPacing(
  doc: PlotrDocumentState,
  archetypeId: NarrativeWaveArchetypeId = "webtoon-3wave",
): {
  readonly nextDocument: PlotrDocumentState;
  readonly beforeReport: FourierDramaturgyReport;
  readonly afterReport: FourierDramaturgyReport;
} {
  const beforeReport = analyzeEpisodeFourierDramaturgy(doc, archetypeId);
  const n = doc.cuts.length;
  if (n === 0) {
    return { nextDocument: doc, beforeReport, afterReport: beforeReport };
  }

  const spec = NARRATIVE_WAVE_ARCHETYPES[archetypeId];
  const nextCuts = doc.cuts.map((cut, idx) => {
    const u = n <= 1 ? 1 : idx / (n - 1);
    const idealScore = spec.evalNormalized(u) * 100;
    // 원작 의도를 28% 보존하고 황금 아키타입 위상을 72% 주입하여 위상 상관도를 최대로 높임
    const blendedTension = Math.max(
      22,
      Math.min(98, Math.round(cut.tensionScore * 0.28 + idealScore * 0.72)),
    );

    // 클라이맥스 직전 숨고르기 여백 또는 하이라이트 대형 컷의 스크롤 호흡 비중 조절
    const isPeak = blendedTension >= 82;
    const isBreatherBeforePeak =
      idx + 1 < n && spec.evalNormalized((idx + 1) / Math.max(1, n - 1)) * 100 >= 84 && blendedTension < 65;
    const nextHeightWeight = isPeak ? 1.28 : isBreatherBeforePeak ? 1.14 : cut.panelHeightWeight ?? 1.0;
    const baseDur = cut.durationSec ?? 3.2;
    const nextDurationSec = Number(
      Math.max(1.8, Math.min(6.5, isPeak ? Math.max(baseDur, 3.8) : baseDur)).toFixed(2),
    );

    return {
      ...cut,
      tensionScore: blendedTension,
      panelHeightWeight: Number(nextHeightWeight.toFixed(2)),
      durationSec: nextDurationSec,
    };
  });

  const nextDocument: PlotrDocumentState = { ...doc, cuts: nextCuts };
  return {
    nextDocument,
    beforeReport,
    afterReport: analyzeEpisodeFourierDramaturgy(nextDocument, archetypeId),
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
 * 상단 시간 영역(컷별 실제 텐션 vs 황금 서사 파형) + 하단 주파수 영역(DFT 고조파 파워 스펙트럼)
 * 이중 분석 차트를 출판용 `.svg`로 직렬화한다.
 */
export function exportFourierDramaturgySpectrumSvg(
  projectTitle: string,
  doc: PlotrDocumentState,
  archetypeId: NarrativeWaveArchetypeId = "webtoon-3wave",
): string {
  const report = analyzeEpisodeFourierDramaturgy(doc, archetypeId);
  const width = 760;
  const height = 390;
  const padL = 54;
  const padR = 28;
  const plotW = width - padL - padR;

  const topY = 64;
  const topH = 132;
  const botY = 238;
  const botH = 114;
  const n = Math.max(1, doc.cuts.length);

  const xCut = (i: number): number =>
    Number((padL + (n <= 1 ? 0.5 : i / (n - 1)) * plotW).toFixed(2));
  const yScore = (s: number): number =>
    Number((topY + (1 - Math.max(0, Math.min(100, s)) / 100) * topH).toFixed(2));

  const actualPath = doc.cuts
    .map((c, i) => `${i === 0 ? "M" : "L"} ${xCut(i)} ${yScore(c.tensionScore)}`)
    .join(" ");
  const targetPath = report.targetCurveScores
    .map((s, i) => `${i === 0 ? "M" : "L"} ${xCut(i)} ${yScore(s)}`)
    .join(" ");

  const bins = report.harmonics;
  const barStep = plotW / Math.max(1, bins.length);
  const barW = Math.max(10, Math.min(44, barStep * 0.58));
  const spectrumBars = bins
    .map((b, idx) => {
      const bx = Number((padL + idx * barStep + (barStep - barW) * 0.5).toFixed(2));
      const bh = Number((Math.max(3, (b.powerSharePct / 100) * botH)).toFixed(2));
      const by = Number((botY + botH - bh).toFixed(2));
      const isDom = b.k === report.dominantFrequencyK;
      const fill = isDom ? "oklch(0.55 0.2 255)" : "oklch(0.72 0.11 250)";
      return [
        `  <rect x="${bx}" y="${by}" width="${barW}" height="${bh}" rx="4" fill="${fill}" data-harmonic-k="${b.k}" />`,
        `  <text x="${Number((bx + barW * 0.5).toFixed(2))}" y="${botY + botH + 15}" text-anchor="middle" font-family="Pretendard, sans-serif" font-size="10" fill="oklch(0.36 0.02 255)">k=${b.k} (${b.powerSharePct}%)</text>`,
      ].join("\n");
    })
    .join("\n");

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" data-generator="toonstudio-fourier-dramaturgy">`,
    `  <rect width="${width}" height="${height}" fill="oklch(0.99 0.002 255)" />`,
    `  <text x="20" y="26" font-family="Pretendard, sans-serif" font-size="14.5" font-weight="700" fill="oklch(0.18 0.02 255)">${escapeXml(projectTitle.trim() || "스토리 아틀리에")} — 푸리에(DFT) 서사 텐션 스펙트럼 &amp; 아키타입 위상 진단</text>`,
    `  <text x="20" y="44" font-family="Pretendard, sans-serif" font-size="11" fill="oklch(0.42 0.02 255)">${escapeXml(report.summaryKo)} · 기준: ${escapeXml(NARRATIVE_WAVE_ARCHETYPES[archetypeId].labelKo)}</text>`,
    `  <rect x="${padL}" y="${topY}" width="${plotW}" height="${topH}" rx="6" fill="oklch(0.965 0.005 255)" stroke="oklch(0.88 0.01 255)" />`,
    targetPath
      ? `  <path id="archetype-target-wave" d="${targetPath}" fill="none" stroke="oklch(0.64 0.16 42)" stroke-width="2" stroke-dasharray="5 3" />`
      : "",
    actualPath
      ? `  <path id="actual-tension-wave" d="${actualPath}" fill="none" stroke="oklch(0.52 0.19 255)" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" />`
      : "",
    `  <text x="${padL}" y="${botY - 10}" font-family="Pretendard, sans-serif" font-size="11.5" font-weight="700" fill="oklch(0.24 0.02 255)">DFT 고조파 파워 스펙트럼 P(k) — 회차당 서사 파동 주기 분포</text>`,
    `  <line x1="${padL}" y1="${botY + botH}" x2="${padL + plotW}" y2="${botY + botH}" stroke="oklch(0.82 0.01 255)" stroke-width="1.2" />`,
    spectrumBars,
    `</svg>\n`,
  ]
    .filter(Boolean)
    .join("\n");
}
