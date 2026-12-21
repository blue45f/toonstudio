/**
 * 연재 독자 답답함 누적 피로도(Leaky-Integrator Sympathetic Stress) & 카타르시스 숨통 밸브 시뮬레이터(`.catharsis.svg`).
 *
 * - 선할당 `Float64Array(n * 3)` 위에서 누수 적분 미분식 $S_t = 0.78 S_{t-1} + \alpha T_t - \beta R_t$로
 *   고압박(`tension >= 76`) 컷이 반격·해소·유머 숨통 없이 4컷 이상 이어지는 답답함 과부하 구간을 검출하고,
 *   대사 원문은 100% 보존한 채 클라이맥스 직전 주인공 주도권 반격(카타르시스 밸브) 연출을 직조한다.
 */
import type { PlotrCutCard, PlotrDocumentState } from "./story-beat-types";

export interface CatharsisFatigueReport {
  readonly peakSympatheticStress: number;
  readonly overloadCutIds: readonly string[];
  readonly reliefValveCount: number;
  readonly catharsisBalanceScore: number;
  readonly needsCatharsisValve: boolean;
  readonly summaryKo: string;
}

const RELIEF_CUE_RE =
  /역전|반격|미소|단서\s*포착|주도권|숨을\s*고르|여유|카타르시스\s*밸브|개그|유머/u;

function escapeXml(raw: string): string {
  return raw
    .replace(/&/gu, "&amp;")
    .replace(/</gu, "&lt;")
    .replace(/>/gu, "&gt;")
    .replace(/"/gu, "&quot;");
}

function hasReliefSignal(cut: PlotrCutCard): boolean {
  if (cut.panelType === "sd" || cut.panelType === "gag-face") return true;
  return RELIEF_CUE_RE.test(`${cut.emotionBeat} ${cut.actionSummary} ${cut.compositionBrief}`);
}

export function simulateReaderCatharsisAndFatigue(
  doc: PlotrDocumentState,
): CatharsisFatigueReport {
  const cuts = [...doc.cuts].sort((a, b) => a.orderIndex - b.orderIndex);
  const n = cuts.length;
  if (n === 0) {
    return {
      peakSympatheticStress: 0,
      overloadCutIds: [],
      reliefValveCount: 0,
      catharsisBalanceScore: 100,
      needsCatharsisValve: false,
      summaryKo: "카타르시스·압박 호흡 대기 중",
    };
  }

  // 선할당 Float64Array(n * 3): [tension, reliefSignal, accumulatedStress]
  const state = new Float64Array(n * 3);
  const overloadCutIds: string[] = [];
  let stress = 0;
  let peakStress = 0;
  let reliefValveCount = 0;

  for (let i = 0; i < n; i += 1) {
    const cut = cuts[i]!;
    const relief = hasReliefSignal(cut) ? 1 : 0;
    if (relief === 1) reliefValveCount += 1;

    const tensionLoad = Math.max(0, (cut.tensionScore - 52) * 0.92);
    stress = Math.max(0, Math.min(140, stress * 0.78 + tensionLoad - relief * 34));
    if (stress > peakStress) peakStress = stress;
    if (stress >= 86) {
      overloadCutIds.push(cut.id);
    }

    const base = i * 3;
    state[base] = cut.tensionScore;
    state[base + 1] = relief;
    state[base + 2] = stress;
  }

  const peakSympatheticStress = Number(peakStress.toFixed(1));
  const needsCatharsisValve = overloadCutIds.length > 0;
  const catharsisBalanceScore = Math.max(
    25,
    Math.min(100, Math.round(100 - overloadCutIds.length * 18 - Math.max(0, peakStress - 80) * 0.4)),
  );

  const summaryKo = needsCatharsisValve
    ? `압박 과부하 ${overloadCutIds.length}컷 (최고 피로 ${peakSympatheticStress} · 카타르시스 밸브 권장)`
    : `압박·해소 카타르시스 ${catharsisBalanceScore}점 (밸브 ${reliefValveCount}곳 · 피로 ${peakSympatheticStress})`;

  return {
    peakSympatheticStress,
    overloadCutIds,
    reliefValveCount,
    catharsisBalanceScore,
    needsCatharsisValve,
    summaryKo,
  };
}

/**
 * 대사 텍스트는 100% 보존한 채, 압박 과부하 구간에 주인공의 능동적 단서 포착·반격 시선(카타르시스 밸브)을 부여한다.
 */
export function injectMicroCatharsisBreathingValve(doc: PlotrDocumentState): {
  readonly nextDocument: PlotrDocumentState;
  readonly injectedCount: number;
  readonly afterReport: CatharsisFatigueReport;
} {
  const before = simulateReaderCatharsisAndFatigue(doc);
  const targets = new Set(before.overloadCutIds);
  if (targets.size === 0) {
    return {
      nextDocument: doc,
      injectedCount: 0,
      afterReport: before,
    };
  }

  let injectedCount = 0;
  const nextCuts = doc.cuts.map((cut) => {
    if (!targets.has(cut.id)) return cut;
    injectedCount += 1;
    return {
      ...cut,
      emotionBeat: `${cut.emotionBeat.trim() || "결의"} · 주도권 반격 미소(카타르시스 밸브)`,
      compositionBrief: `${cut.compositionBrief.trim()} · [숨을 고르며 역전 단서를 포착하는 반격 클로즈업]`.trim(),
    };
  });

  const nextDocument: PlotrDocumentState = { ...doc, cuts: nextCuts };
  return {
    nextDocument,
    injectedCount,
    afterReport: simulateReaderCatharsisAndFatigue(nextDocument),
  };
}

export function exportCatharsisStressValveSvg(
  title: string,
  doc: PlotrDocumentState,
): string {
  const report = simulateReaderCatharsisAndFatigue(doc);
  const cuts = [...doc.cuts].sort((a, b) => a.orderIndex - b.orderIndex);
  const width = 540;
  const height = 204;
  const n = Math.max(1, cuts.length);
  const stepX = n > 1 ? 450 / (n - 1) : 0;

  let stress = 0;
  const pts: string[] = [];
  for (let i = 0; i < cuts.length; i += 1) {
    const c = cuts[i]!;
    const relief = hasReliefSignal(c) ? 1 : 0;
    stress = Math.max(0, Math.min(120, stress * 0.78 + Math.max(0, (c.tensionScore - 52) * 0.92) - relief * 34));
    const x = (44 + i * stepX).toFixed(1);
    const y = (168 - (stress / 120) * 102).toFixed(1);
    pts.push(`${x},${y}`);
  }

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" data-generator="toonstudio-catharsis-valve-svg">`,
    `  <rect width="${width}" height="${height}" rx="12" fill="oklch(0.16 0.015 255)" />`,
    `  <text x="18" y="25" font-size="13" font-weight="800" fill="oklch(0.96 0.01 255)">${escapeXml(title || "에피소드")} · 독자 압박 누적 피로 &amp; 카타르시스 해소 곡선</text>`,
    `  <text x="18" y="42" font-size="10.5" fill="oklch(0.76 0.03 255)">${escapeXml(report.summaryKo)}</text>`,
    `  <line x1="36" y1="95" x2="504" y2="95" stroke="oklch(0.64 0.19 28)" stroke-dasharray="4 4" />`,
    pts.length >= 2
      ? `  <polyline points="${pts.join(" ")}" fill="none" stroke="oklch(0.72 0.17 165)" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" />`
      : "",
    `</svg>`,
  ].join("\n");
}
