/**
 * 주간 웹툰 연재 마감 리스크 정량화용 준-몬테카를로 PERT(Program Evaluation and Review Technique)
 * 3점 베타 분포(a 낙관 · m 최빈 · b 비관, E = (a+4m+b)/6) DAG 시뮬레이터 (`N = 1,024` 트라이얼, 내부 루프 힙 할당 0B) ·
 * P50 / P85 / P95 완료 소요시간 백분위수 · 정시 마감 확률(%) · 공정별 확률적 임계도(Criticality Index) 및
 * 누적 완료 확률 S-Curve 리스크 예보 차트(`.svg`) 출고 엔진.
 */
import type { PlotrDocumentState } from "./story-beat-types";
import { scheduleStudioCpmPipeline } from "./story-cpm-gantt-pipeline-scheduler";
import { haltonRadicalInverse } from "./story-weibull-paywall-ab-optimizer";

type StudioCpmScheduleReport = ReturnType<typeof scheduleStudioCpmPipeline>;

export interface PertTaskCriticalityEntry {
  readonly taskId: string;
  readonly roleLabelKo: string;
  readonly batchIndex: number;
  readonly optimisticH: number;
  readonly mostLikelyH: number;
  readonly pessimisticH: number;
  readonly expectedMeanH: number;
  /** 1,024회 시뮬레이션 중 해당 공정이 임계경로(Slack <= 1e-4)에 놓인 비율 (%) */
  readonly criticalityIndexPct: number;
}

export interface PertMonteCarloScheduleReport {
  readonly trials: number;
  readonly deadlineBudgetHours: number;
  readonly deterministicMakespanH: number;
  readonly p50MakespanH: number;
  readonly p85MakespanH: number;
  readonly p95MakespanH: number;
  /** 주간 마감 예산(기본 40시간, 병렬 스튜디오 28시간) 이내 정시 납품 확률 (%) */
  readonly onTimeProbabilityPct: number;
  readonly recommendedSafetyBufferH: number;
  readonly taskCriticalities: readonly PertTaskCriticalityEntry[];
  /** S-Curve 시각화용 등간격 시간축 [시간h, 누적완료확률%] 샘플 13점 */
  readonly sCurvePoints: readonly (readonly [number, number])[];
  readonly summaryKo: string;
}

const PRIMES_FOR_HALTON: readonly number[] = [
  2, 3, 5, 7, 11, 13, 17, 19, 23, 29, 31, 37, 41, 43, 47, 53, 59, 61, 67, 71,
  73, 79, 83, 89, 97, 101, 103, 107, 109, 113,
];

const round2 = (v: number): number => Math.round(v * 100) / 100;

/**
 * Kumaraswamy-PERT 근사 역변환으로 균등 준난수 u ∈ (0, 1)로부터 [a, b] 구간의 최빈값 m 중심 PERT 표본을 무할당 생성한다.
 */
function samplePertThreePoint(a: number, m: number, b: number, u01: number): number {
  const span = b - a;
  if (span <= 1e-6) return m;
  const u = Math.max(1e-6, Math.min(1 - 1e-6, u01));
  const modeNorm = Math.max(0.05, Math.min(0.95, (m - a) / span));
  // PERT 평균 μ_norm = (1 * 0 + 4 * modeNorm + 1) / 6 = (4 * modeNorm + 1) / 6
  // Kumaraswamy F(x) = 1 - (1 - x^alpha)^beta 역함수 x = (1 - (1 - u)^(1/beta))^(1/alpha)
  const alpha = 1 + 3 * modeNorm;
  const beta = 1 + 3 * (1 - modeNorm);
  const x = Math.pow(1 - Math.pow(1 - u, 1 / beta), 1 / alpha);
  return a + span * x;
}

/**
 * 5인 병렬 스튜디오 CPM 공정 DAG 위에 1,024회 Halton 준-몬테카를로 PERT 시뮬레이션을 수행하여
 * P50/P85/P95 납기 분포, 정시 마감 확률, 병목 공정 확률적 임계도를 계산한다.
 */
export function simulateStudioPertDeadlineRisk(
  doc: PlotrDocumentState,
  options?: {
    readonly trials?: number;
    readonly parallelDeadlineHours?: number;
    readonly cpmReport?: StudioCpmScheduleReport;
  },
): PertMonteCarloScheduleReport {
  const cpm = options?.cpmReport ?? scheduleStudioCpmPipeline(doc);
  const trials = Math.max(128, Math.min(4096, Math.round(options?.trials ?? 1024)));
  const deadlineBudgetHours = Math.max(8, options?.parallelDeadlineHours ?? 28);
  const nTasks = cpm.tasks.length;

  if (nTasks === 0) {
    return {
      trials,
      deadlineBudgetHours,
      deterministicMakespanH: 0,
      p50MakespanH: 0,
      p85MakespanH: 0,
      p95MakespanH: 0,
      onTimeProbabilityPct: 100,
      recommendedSafetyBufferH: 0,
      taskCriticalities: [],
      sCurvePoints: [],
      summaryKo: "컷이 생성되면 1,024회 PERT 몬테카를로 마감 확률과 P95 안전 버퍼를 산출해요.",
    };
  }

  // 각 태스크의 낙관(a)·최빈(m)·비관(b) 시간 및 정수 인덱스 선행 인접 리스트 선할당
  const optA = new Float64Array(nTasks);
  const modeM = new Float64Array(nTasks);
  const pessB = new Float64Array(nTasks);

  const taskIndexById = new Map(cpm.tasks.map((t, idx) => [t.taskId, idx]));
  // 각 태스크는 최대 2개의 직전 선행(동일 배치 이전 공정 + 이전 배치 동일 공정)을 가짐
  const pred0 = new Int32Array(nTasks).fill(-1);
  const pred1 = new Int32Array(nTasks).fill(-1);

  const hasComplex3d = doc.cuts.some((c) => Boolean(c.blocking3d && c.blocking3d.roomPreset !== "none"));
  const unrenderedRatio =
    doc.cuts.filter((c) => !c.generatedImage).length / Math.max(1, doc.cuts.length);

  cpm.tasks.forEach((task, idx) => {
    const m = Math.max(0.15, task.durationHours);
    // 배경·3D와 선화 공정은 수정 리테이크 비대칭 꼬리 위험(우편향)이 더 큼
    const upsideUncertainty =
      task.roleId === "bg3d-layout"
        ? 0.48 + (hasComplex3d ? 0.16 : 0)
        : task.roleId === "main-lineart"
          ? 0.42 + unrenderedRatio * 0.14
          : 0.32;
    optA[idx] = m * 0.82;
    modeM[idx] = m;
    pessB[idx] = m * (1 + upsideUncertainty);

    if (task.predecessorIds[0]) pred0[idx] = taskIndexById.get(task.predecessorIds[0]) ?? -1;
    if (task.predecessorIds[1]) pred1[idx] = taskIndexById.get(task.predecessorIds[1]) ?? -1;
  });

  // CPM 태스크 배열은 이미 배치·공정 위상 순서(pred < idx)를 만족함
  const durScratch = new Float64Array(nTasks);
  const esScratch = new Float64Array(nTasks);
  const efScratch = new Float64Array(nTasks);
  const lsScratch = new Float64Array(nTasks);
  const lfScratch = new Float64Array(nTasks);
  const critHits = new Uint32Array(nTasks);
  const makespanSamples = new Float64Array(trials);

  let onTimeHits = 0;

  for (let tr = 0; tr < trials; tr += 1) {
    let trialMakespan = 0;

    // 1) 전진 패스 (Forward Pass)
    for (let i = 0; i < nTasks; i += 1) {
      const prime = PRIMES_FOR_HALTON[i % PRIMES_FOR_HALTON.length]!;
      const u = haltonRadicalInverse(tr + 1 + i * 17, prime);
      const d = samplePertThreePoint(optA[i]!, modeM[i]!, pessB[i]!, u);
      durScratch[i] = d;

      const p0 = pred0[i]!;
      const p1 = pred1[i]!;
      let es = 0;
      if (p0 >= 0 && efScratch[p0]! > es) es = efScratch[p0]!;
      if (p1 >= 0 && efScratch[p1]! > es) es = efScratch[p1]!;
      esScratch[i] = es;
      const ef = es + d;
      efScratch[i] = ef;
      if (ef > trialMakespan) trialMakespan = ef;
    }

    makespanSamples[tr] = trialMakespan;
    if (trialMakespan <= deadlineBudgetHours) onTimeHits += 1;

    // 2) 후진 패스 (Backward Pass) -> 임계도 카운트
    lfScratch.fill(trialMakespan);
    for (let i = nTasks - 1; i >= 0; i -= 1) {
      const ls = lfScratch[i]! - durScratch[i]!;
      lsScratch[i] = ls;
      if (ls - esScratch[i]! <= 1e-4) {
        critHits[i] = (critHits[i] ?? 0) + 1;
      }
      const p0 = pred0[i]!;
      const p1 = pred1[i]!;
      if (p0 >= 0 && ls < lfScratch[p0]!) lfScratch[p0] = ls;
      if (p1 >= 0 && ls < lfScratch[p1]!) lfScratch[p1] = ls;
    }
  }

  const sortedMakespans = Float64Array.from(makespanSamples).sort();
  const atPct = (q01: number): number =>
    round2(sortedMakespans[Math.min(trials - 1, Math.max(0, Math.floor((trials - 1) * q01)))]!);

  const p50 = atPct(0.5);
  const p85 = atPct(0.85);
  const p95 = atPct(0.95);
  const onTimeProbabilityPct = round2((onTimeHits / trials) * 100);
  const recommendedSafetyBufferH = round2(Math.max(0, p95 - cpm.makespanHours));

  const minH = sortedMakespans[0] ?? 0;
  const maxH = Math.max(minH + 0.5, sortedMakespans[trials - 1] ?? minH + 1);
  const sCurvePoints: (readonly [number, number])[] = [];
  for (let step = 0; step <= 12; step += 1) {
    const hVal = minH + ((maxH - minH) * step) / 12;
    let cnt = 0;
    for (let i = 0; i < trials; i += 1) {
      if (sortedMakespans[i]! <= hVal + 1e-6) cnt += 1;
      else break;
    }
    sCurvePoints.push([round2(hVal), round2((cnt / trials) * 100)]);
  }

  const taskCriticalities: PertTaskCriticalityEntry[] = cpm.tasks.map((task, idx) => ({
    taskId: task.taskId,
    roleLabelKo: task.roleLabelKo,
    batchIndex: task.batchIndex,
    optimisticH: round2(optA[idx]!),
    mostLikelyH: round2(modeM[idx]!),
    pessimisticH: round2(pessB[idx]!),
    expectedMeanH: round2((optA[idx]! + 4 * modeM[idx]! + pessB[idx]!) / 6),
    criticalityIndexPct: round2(((critHits[idx] ?? 0) / trials) * 100),
  }));

  return {
    trials,
    deadlineBudgetHours,
    deterministicMakespanH: cpm.makespanHours,
    p50MakespanH: p50,
    p85MakespanH: p85,
    p95MakespanH: p95,
    onTimeProbabilityPct,
    recommendedSafetyBufferH,
    taskCriticalities,
    sCurvePoints,
    summaryKo: `PERT P50 ${p50}h · P95 ${p95}h (버퍼 +${recommendedSafetyBufferH}h) · ${deadlineBudgetHours}h 내 정시 마감 ${onTimeProbabilityPct}%`,
  };
}

function escapeXml(raw: string): string {
  return raw
    .replace(/&/gu, "&amp;")
    .replace(/</gu, "&lt;")
    .replace(/>/gu, "&gt;")
    .replace(/"/gu, "&quot;");
}

/** PERT 누적 납기 완료 확률 S-Curve와 P50 / P85 / P95 마커를 `.svg` 리스크 차트로 직렬화한다. */
export function exportPertRiskSCurveSvg(
  projectTitle: string,
  report: PertMonteCarloScheduleReport,
): string {
  const width = 740;
  const height = 320;
  const padL = 56;
  const padR = 32;
  const padT = 64;
  const padB = 46;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const pts = report.sCurvePoints;
  const minX = pts[0]?.[0] ?? 0;
  const maxX = Math.max(minX + 1, pts[pts.length - 1]?.[0] ?? 10, report.p95MakespanH * 1.04);

  const xOf = (h: number): number =>
    Number((padL + Math.max(0, Math.min(1, (h - minX) / (maxX - minX))) * plotW).toFixed(2));
  const yOf = (pct: number): number =>
    Number((padT + (1 - Math.max(0, Math.min(100, pct)) / 100) * plotH).toFixed(2));

  const curveD = pts
    .map(([h, pct], i) => `${i === 0 ? "M" : "L"} ${xOf(h)} ${yOf(pct)}`)
    .join(" ");

  const p50X = xOf(report.p50MakespanH);
  const p95X = xOf(report.p95MakespanH);

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" data-generator="toonstudio-pert-risk-scurve">`,
    `  <rect width="${width}" height="${height}" fill="oklch(0.99 0.002 255)" />`,
    `  <text x="20" y="26" font-family="Pretendard, sans-serif" font-size="14.5" font-weight="700" fill="oklch(0.18 0.02 255)">${escapeXml(projectTitle.trim() || "스튜디오 공정")} — PERT 몬테카를로(${report.trials.toLocaleString()}회) 주간 마감 확률 S-Curve</text>`,
    `  <text x="20" y="44" font-family="Pretendard, sans-serif" font-size="11" fill="oklch(0.42 0.02 255)">${escapeXml(report.summaryKo)}</text>`,
    `  <rect x="${padL}" y="${padT}" width="${plotW}" height="${plotH}" rx="6" fill="oklch(0.965 0.005 255)" stroke="oklch(0.86 0.01 255)" />`,
    `  <line x1="${p50X}" y1="${padT}" x2="${p50X}" y2="${padT + plotH}" stroke="oklch(0.56 0.16 250)" stroke-width="1.5" stroke-dasharray="4 3" />`,
    `  <text x="${p50X}" y="${padT - 6}" text-anchor="middle" font-family="Pretendard, sans-serif" font-size="10" font-weight="700" fill="oklch(0.46 0.16 250)">P50 ${report.p50MakespanH}h</text>`,
    `  <line x1="${p95X}" y1="${padT}" x2="${p95X}" y2="${padT + plotH}" stroke="oklch(0.54 0.2 28)" stroke-width="1.8" stroke-dasharray="4 3" />`,
    `  <text x="${p95X}" y="${padT - 6}" text-anchor="middle" font-family="Pretendard, sans-serif" font-size="10" font-weight="700" fill="oklch(0.48 0.2 28)">P95 ${report.p95MakespanH}h</text>`,
    curveD
      ? `  <path id="pert-scurve-path" d="${curveD}" fill="none" stroke="oklch(0.52 0.19 162)" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" />`
      : "",
    `</svg>\n`,
  ]
    .filter(Boolean)
    .join("\n");
}
