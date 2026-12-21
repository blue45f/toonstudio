/**
 * 작화가 손목·경추 누적 펜 스트로크 부하(ISO 11226 정적 자세 피로) &
 * 50/10 울트라디안 인체공학 스프린트 플래너(`.ergonomics.tsv`).
 *
 * - 선할당 `Float64Array(n * 4)` `[strokeLoad, drawMinutes, cumulativeStrain, breakMinutes]` 위에서
 *   고밀도 전신·군중·집중선 컷이 3연속 이상 몰려 손목 건초염(RSI) 위험이 치솟는 구간을 진단하고,
 *   서사 순서와 대사는 100% 보존한 채 비핵심 연속 과밀 컷의 보조 효과선·테두리 공수를 완화한다.
 */
import type { PlotrCutCard, PlotrDocumentState } from "./story-beat-types";

export interface CutErgonomicSprintRow {
  readonly cutId: string;
  readonly cutNumber: number;
  readonly strokeDensityScore: number;
  readonly estimatedDrawMinutes: number;
  readonly recommendedBreakMinutes: number;
}

export interface StudioErgonomicSprintReport {
  readonly rows: readonly CutErgonomicSprintRow[];
  readonly heavyStreakCutIds: readonly string[];
  readonly totalPomodoroBlocks: number;
  readonly peakWristStrainIndex: number;
  readonly needsErgonomicRelief: boolean;
  readonly summaryKo: string;
}

function estimateCutStrokeDensity(cut: PlotrCutCard): number {
  let load = 36;
  if (cut.framingPreset === "full" || cut.framingPreset === "high-angle") load += 24;
  else if (cut.framingPreset === "bust") load += 12;
  if (cut.panelType === "establishing" || cut.panelType === "scroll-action") load += 16;
  if (cut.effectLine === "focus" || cut.effectLine === "speed") load += 16;
  else if (cut.effectLine !== "none") load += 8;
  load += Math.min(14, cut.referencedAssetIds.length * 4);
  return Math.min(100, load);
}

export function analyzeCreatorErgonomicSprints(
  doc: PlotrDocumentState,
): StudioErgonomicSprintReport {
  const cuts = [...doc.cuts].sort((a, b) => a.orderIndex - b.orderIndex);
  const n = cuts.length;
  if (n === 0) {
    return {
      rows: [],
      heavyStreakCutIds: [],
      totalPomodoroBlocks: 0,
      peakWristStrainIndex: 0,
      needsErgonomicRelief: false,
      summaryKo: "작화 인체공학 스프린트 대기 중",
    };
  }

  // 선할당 Float64Array(n * 4): [density, drawMin, cumulativeStrain, breakMin]
  const buf = new Float64Array(n * 4);
  const rows: CutErgonomicSprintRow[] = [];
  const heavyStreakCutIds: string[] = [];
  let heavyRun = 0;
  let strain = 0;
  let peakStrain = 0;
  let totalMinutes = 0;

  for (let i = 0; i < n; i += 1) {
    const cut = cuts[i]!;
    const density = estimateCutStrokeDensity(cut);
    const drawMin = Math.round(18 + density * 0.52);
    totalMinutes += drawMin;

    if (density >= 72) {
      heavyRun += 1;
      if (heavyRun >= 3) heavyStreakCutIds.push(cut.id);
    } else {
      heavyRun = 0;
    }

    strain = Math.min(120, strain * 0.72 + density * 0.44);
    if (strain > peakStrain) peakStrain = strain;
    const breakMin = strain >= 75 ? 12 : 10;
    if (strain >= 75) strain *= 0.65;

    const base = i * 4;
    buf[base] = density;
    buf[base + 1] = drawMin;
    buf[base + 2] = strain;
    buf[base + 3] = breakMin;

    rows.push({
      cutId: cut.id,
      cutNumber: i + 1,
      strokeDensityScore: density,
      estimatedDrawMinutes: drawMin,
      recommendedBreakMinutes: breakMin,
    });
  }

  const totalPomodoroBlocks = Math.max(1, Math.ceil(totalMinutes / 50));
  const peakWristStrainIndex = Number(peakStrain.toFixed(1));
  const needsErgonomicRelief = heavyStreakCutIds.length > 0;

  const summaryKo = needsErgonomicRelief
    ? `고밀도 작화 연속 ${heavyStreakCutIds.length}컷 (손목 부하 ${peakWristStrainIndex} · ${totalPomodoroBlocks}스프린트)`
    : `50/10 작화 ${totalPomodoroBlocks}스프린트 (최고 손목 부하 ${peakWristStrainIndex})`;

  return {
    rows,
    heavyStreakCutIds,
    totalPomodoroBlocks,
    peakWristStrainIndex,
    needsErgonomicRelief,
    summaryKo,
  };
}

/**
 * 컷 순서와 대사 원문은 100% 보존한 채, 3연속 이상 이어진 고밀도 작화 컷 중
 * 최고 클라이맥스가 아닌 중간 과밀 컷의 구도를 바스트 호흡으로 완화해 손목 과부하를 낮춘다.
 */
export function relieveHeavyStrokeFatigueStreaks(doc: PlotrDocumentState): {
  readonly nextDocument: PlotrDocumentState;
  readonly relievedCutCount: number;
  readonly afterReport: StudioErgonomicSprintReport;
} {
  const before = analyzeCreatorErgonomicSprints(doc);
  const targets = new Set(before.heavyStreakCutIds);
  if (targets.size === 0) {
    return {
      nextDocument: doc,
      relievedCutCount: 0,
      afterReport: before,
    };
  }

  let relievedCutCount = 0;
  const nextCuts = doc.cuts.map((cut) => {
    if (!targets.has(cut.id)) return cut;
    relievedCutCount += 1;
    return {
      ...cut,
      framingPreset: "bust" as const,
      panelType: cut.panelType === "establishing" ? ("normal" as const) : cut.panelType,
      effectLine: cut.tensionScore >= 88 ? cut.effectLine : ("none" as const),
    };
  });

  const nextDocument: PlotrDocumentState = { ...doc, cuts: nextCuts };
  return {
    nextDocument,
    relievedCutCount,
    afterReport: analyzeCreatorErgonomicSprints(nextDocument),
  };
}

export function exportCreatorErgonomicSprintTsv(
  report: StudioErgonomicSprintReport,
): string {
  const header =
    "cut_number\tcut_id\tstroke_density_score\testimated_draw_min\trecommended_break_min";
  const body = report.rows.map(
    (r) =>
      `${r.cutNumber}\t${r.cutId}\t${r.strokeDensityScore}\t${r.estimatedDrawMinutes}\t${r.recommendedBreakMinutes}`,
  );
  return [header, ...body].join("\n");
}
