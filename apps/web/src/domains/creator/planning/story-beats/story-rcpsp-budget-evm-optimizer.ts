/**
 * 유한 인력 제약 프로젝트 스케줄링(RCPSP — LFT 우선순위 직렬 스케줄 생성 SSGS) 솔버 및
 * 웹툰 회차 제작 원가·획득가치(EVM: BAC/PV/EV/SPI · 유료 미리보기 손익분기 독자 수) 분석 & 대시보드(`.svg`) 엔진.
 */
import type { PlotrDocumentState } from "./story-beat-types";
import {
  STUDIO_PIPELINE_ROLE_LABELS,
  scheduleStudioCpmPipeline,
  type StudioCpmPipelineReport,
  type StudioPipelineRoleId,
} from "./story-cpm-gantt-pipeline-scheduler";

export interface RcpspLeveledTaskSlot {
  readonly taskId: string;
  readonly roleId: StudioPipelineRoleId;
  readonly labelKo: string;
  readonly startHour: number;
  readonly finishHour: number;
  readonly durationHours: number;
  readonly levelingDelayHours: number;
  readonly taskCostKrw: number;
}

export interface StudioEarnedValueMetrics {
  readonly budgetAtCompletionKrw: number;
  readonly plannedValueKrw: number;
  readonly earnedValueKrw: number;
  readonly costPerCutKrw: number;
  readonly completionPct: number;
  readonly schedulePerformanceIndex: number;
  readonly netRevenuePerPaidReaderKrw: number;
  readonly breakEvenPaidReaders: number;
}

export interface StudioRcpspAndEvmReport {
  readonly studioConcurrencyCap: number;
  readonly unconstrainedCpmHours: number;
  readonly leveledMakespanHours: number;
  readonly unconstrainedPeakWorkers: number;
  readonly leveledPeakWorkers: number;
  readonly averageUtilizationPct: number;
  readonly leveledTasks: readonly RcpspLeveledTaskSlot[];
  readonly hourlyWorkerHistogram: readonly number[];
  readonly evm: StudioEarnedValueMetrics;
  readonly summaryKo: string;
}

export interface SolveStudioRcpspOptions {
  /** 동시 투입 가능한 스튜디오 최대 작업 인원 상한 (기본 2명: 메인 작가 1 + 어시스턴트 1) */
  readonly studioConcurrencyCap?: number;
  /** 현재 시점 경과 기준 진척율 측정 시각 비율 (기본 0.5 = 주간 마감 반환점) */
  readonly checkPointProgressRatio?: number;
  readonly cpmReport?: StudioCpmPipelineReport;
}

// 한국 웹툰 제작 스튜디오 파트별 표준 시급 단가(원/시간)
const DEFAULT_ROLE_HOURLY_RATE_KRW: Readonly<Record<StudioPipelineRoleId, number>> =
  Object.freeze({
    "director-conti": 42_000,
    "bg3d-layout": 30_000,
    "main-lineart": 38_000,
    "color-lighting": 28_000,
    "lettering-qc": 24_000,
  });

const BUCKET_HOURS = 0.25; // 15분 해상도 이산 시간 버킷

function escapeXml(raw: string): string {
  return raw.replace(/&/gu, "&amp;").replace(/</gu, "&lt;").replace(/>/gu, "&gt;").replace(/"/gu, "&quot;");
}

function measureCutEarnedCompletionWeight(doc: PlotrDocumentState): number {
  if (doc.cuts.length === 0) return 0;
  let sum = 0;
  for (const cut of doc.cuts) {
    let w = 0.22; // 글/컷 분해 기본 공정 완료
    if ((cut.scenePrompt ?? "").trim().length > 0 || cut.blocking3d) w += 0.18;
    if (cut.generatedImage || cut.contiSketchDataUrl) w += 0.42;
    if (cut.renderReady) w += 0.1;
    if (cut.bubblesApplied || cut.dialogues.length === 0) w += 0.08;
    sum += Math.min(1, w);
  }
  return sum / doc.cuts.length;
}

/**
 * 무제한 병렬 CPM 일정을 실제 스튜디오 가용 인원 상한(`studioConcurrencyCap`, 기본 2인 팀)에 맞춰
 * 최소 최늦완료시각(Minimum LFT) 우선순위 기반 SSGS(Serial Schedule Generation Scheme)로 평준화하고,
 * 회차 제작 원가(BAC)·획득가치(EV)·일정성과지수(SPI)·유료 미리보기 손익분기(BEP) 독자 수를 산출한다.
 */
export function solveStudioRcpspAndEarnedValue(
  doc: PlotrDocumentState,
  options?: SolveStudioRcpspOptions,
): StudioRcpspAndEvmReport {
  const cap = Math.max(1, Math.min(5, Math.round(options?.studioConcurrencyCap ?? 2)));
  const cpm = options?.cpmReport ?? scheduleStudioCpmPipeline(doc);
  const tasks = cpm.tasks;
  const n = tasks.length;

  if (n === 0) {
    return Object.freeze({
      studioConcurrencyCap: cap,
      unconstrainedCpmHours: 0,
      leveledMakespanHours: 0,
      unconstrainedPeakWorkers: 0,
      leveledPeakWorkers: 0,
      averageUtilizationPct: 0,
      leveledTasks: Object.freeze([]),
      hourlyWorkerHistogram: Object.freeze([]),
      evm: Object.freeze({
        budgetAtCompletionKrw: 0,
        plannedValueKrw: 0,
        earnedValueKrw: 0,
        costPerCutKrw: 0,
        completionPct: 0,
        schedulePerformanceIndex: 1,
        netRevenuePerPaidReaderKrw: 140,
        breakEvenPaidReaders: 0,
      }),
      summaryKo: "컷이 구성되면 유한 인력 평준화 마감과 손익분기 독자 수를 계산해요.",
    });
  }

  const maxHorizonBuckets = Math.max(64, Math.ceil((cpm.serialTotalHours + 16) / BUCKET_HOURS));
  const cpmUsage = new Int32Array(maxHorizonBuckets);
  const leveledUsage = new Int32Array(maxHorizonBuckets);
  const durBuckets = new Int32Array(n);

  const idToIndex = new Map<string, number>();
  for (let i = 0; i < n; i += 1) {
    const t = tasks[i]!;
    idToIndex.set(t.taskId, i);
    const bDur = Math.max(1, Math.round(t.durationHours / BUCKET_HOURS));
    durBuckets[i] = bDur;
    const esB = Math.max(0, Math.round(t.earlyStartH / BUCKET_HOURS));
    const efB = Math.min(maxHorizonBuckets, esB + bDur);
    for (let b = esB; b < efB; b += 1) {
      cpmUsage[b] = (cpmUsage[b] ?? 0) + 1;
    }
  }

  let unconstrainedPeakWorkers = 0;
  for (let b = 0; b < maxHorizonBuckets; b += 1) {
    if ((cpmUsage[b] ?? 0) > unconstrainedPeakWorkers) {
      unconstrainedPeakWorkers = cpmUsage[b] ?? 0;
    }
  }

  // SSGS 위상 적합 선택 루프 (선할당 Int32Array 상태 배열 위에서 힙 할당 제로)
  const scheduledFlag = new Uint8Array(n);
  const startBucketOf = new Int32Array(n);
  const finishBucketOf = new Int32Array(n);
  let maxFinishBucket = 0;

  for (let step = 0; step < n; step += 1) {
    let chosen = -1;
    let bestLft = Infinity;
    let bestEs = Infinity;

    for (let i = 0; i < n; i += 1) {
      if (scheduledFlag[i] === 1) continue;
      const t = tasks[i]!;
      let predsDone = true;
      for (const pid of t.predecessorIds) {
        const pIdx = idToIndex.get(pid);
        if (pIdx !== undefined && scheduledFlag[pIdx] === 0) {
          predsDone = false;
          break;
        }
      }
      if (!predsDone) continue;
      if (
        t.lateFinishH < bestLft - 1e-6 ||
        (Math.abs(t.lateFinishH - bestLft) <= 1e-6 && t.earlyStartH < bestEs)
      ) {
        bestLft = t.lateFinishH;
        bestEs = t.earlyStartH;
        chosen = i;
      }
    }

    if (chosen < 0) break;
    const task = tasks[chosen]!;
    let earliestBucket = 0;
    for (const pid of task.predecessorIds) {
      const pIdx = idToIndex.get(pid);
      if (pIdx !== undefined && (finishBucketOf[pIdx] ?? 0) > earliestBucket) {
        earliestBucket = finishBucketOf[pIdx] ?? 0;
      }
    }

    const span = durBuckets[chosen] ?? 1;
    let candidateStart = earliestBucket;
    while (candidateStart + span < maxHorizonBuckets) {
      let capacityOk = true;
      for (let b = candidateStart; b < candidateStart + span; b += 1) {
        if ((leveledUsage[b] ?? 0) + 1 > cap) {
          capacityOk = false;
          candidateStart = b + 1;
          break;
        }
      }
      if (capacityOk) break;
    }

    const endBucket = Math.min(maxHorizonBuckets, candidateStart + span);
    for (let b = candidateStart; b < endBucket; b += 1) {
      leveledUsage[b] = (leveledUsage[b] ?? 0) + 1;
    }
    scheduledFlag[chosen] = 1;
    startBucketOf[chosen] = candidateStart;
    finishBucketOf[chosen] = endBucket;
    if (endBucket > maxFinishBucket) maxFinishBucket = endBucket;
  }

  let leveledPeakWorkers = 0;
  let activeWorkerBucketSum = 0;
  for (let b = 0; b < maxFinishBucket; b += 1) {
    const u = leveledUsage[b] ?? 0;
    if (u > leveledPeakWorkers) leveledPeakWorkers = u;
    activeWorkerBucketSum += u;
  }

  const leveledMakespanHours = Number((maxFinishBucket * BUCKET_HOURS).toFixed(2));
  const averageUtilizationPct =
    maxFinishBucket > 0
      ? Number(((activeWorkerBucketSum / (maxFinishBucket * cap)) * 100).toFixed(1))
      : 0;

  let budgetAtCompletionKrw = 0;
  const leveledTasks: RcpspLeveledTaskSlot[] = tasks.map((t, i) => {
    const sH = Number(((startBucketOf[i] ?? 0) * BUCKET_HOURS).toFixed(2));
    const fH = Number(((finishBucketOf[i] ?? 0) * BUCKET_HOURS).toFixed(2));
    const durH = Number((fH - sH).toFixed(2));
    const rate = DEFAULT_ROLE_HOURLY_RATE_KRW[t.roleId] ?? 30_000;
    const cost = Math.round(durH * rate);
    budgetAtCompletionKrw += cost;
    return Object.freeze({
      taskId: t.taskId,
      roleId: t.roleId,
      labelKo: t.labelKo,
      startHour: sH,
      finishHour: fH,
      durationHours: durH,
      levelingDelayHours: Number(Math.max(0, sH - t.earlyStartH).toFixed(2)),
      taskCostKrw: cost,
    });
  });

  const totalHoursCeil = Math.max(1, Math.ceil(leveledMakespanHours));
  const hourlyWorkerHistogram: number[] = [];
  for (let hr = 0; hr < totalHoursCeil; hr += 1) {
    const b0 = Math.floor(hr / BUCKET_HOURS);
    const b1 = Math.min(maxFinishBucket, Math.floor((hr + 1) / BUCKET_HOURS));
    let peakInHour = 0;
    for (let b = b0; b < b1; b += 1) {
      if ((leveledUsage[b] ?? 0) > peakInHour) peakInHour = leveledUsage[b] ?? 0;
    }
    hourlyWorkerHistogram.push(peakInHour);
  }

  const completionWeight = measureCutEarnedCompletionWeight(doc);
  const checkRatio = Math.max(0.1, Math.min(1, options?.checkPointProgressRatio ?? 0.45));
  const plannedValueKrw = Math.max(1, Math.round(budgetAtCompletionKrw * checkRatio));
  const earnedValueKrw = Math.round(budgetAtCompletionKrw * completionWeight);
  const spi = Number((earnedValueKrw / plannedValueKrw).toFixed(2));
  const costPerCutKrw = Math.round(budgetAtCompletionKrw / Math.max(1, doc.cuts.length));
  // 미리보기 2코인(200원) × 플랫폼 정산 후 작가 순수익 70%(140원) 기준 손익분기 유료 독자 수
  const netRevenuePerPaidReaderKrw = 140;
  const breakEvenPaidReaders = Math.ceil(budgetAtCompletionKrw / netRevenuePerPaidReaderKrw);

  const costManWon = (budgetAtCompletionKrw / 10_000).toFixed(1);
  const summaryKo = `${cap}인 팀 평준화 마감 ${leveledMakespanHours}h (피크 ${unconstrainedPeakWorkers}명→${leveledPeakWorkers}명) · 회차 원가 ${costManWon}만원 · 손익분기 유료독자 ${breakEvenPaidReaders.toLocaleString()}명`;

  return Object.freeze({
    studioConcurrencyCap: cap,
    unconstrainedCpmHours: cpm.makespanHours,
    leveledMakespanHours,
    unconstrainedPeakWorkers,
    leveledPeakWorkers,
    averageUtilizationPct,
    leveledTasks: Object.freeze(leveledTasks),
    hourlyWorkerHistogram: Object.freeze(hourlyWorkerHistogram),
    evm: Object.freeze({
      budgetAtCompletionKrw,
      plannedValueKrw,
      earnedValueKrw,
      costPerCutKrw,
      completionPct: Number((completionWeight * 100).toFixed(1)),
      schedulePerformanceIndex: spi,
      netRevenuePerPaidReaderKrw,
      breakEvenPaidReaders,
    }),
    summaryKo,
  });
}

/**
 * 스튜디오 PD·제작사용 RCPSP 시간대별 투입 인력 히스토그램 & EVM 예산·손익분기 리포트(`.svg`)를 생성한다.
 */
export function exportStudioRcpspAndEvmDashboardSvg(
  title: string,
  report: StudioRcpspAndEvmReport,
): string {
  const width = 760;
  const height = 340;
  const chartX = 56;
  const chartY = 88;
  const chartW = 430;
  const chartH = 196;
  const maxY = Math.max(report.studioConcurrencyCap + 1, report.unconstrainedPeakWorkers, 3);
  const bars = report.hourlyWorkerHistogram;
  const barCount = Math.max(1, bars.length);
  const barW = Number((chartW / barCount).toFixed(2));

  const capLineY = Number((chartY + chartH - (report.studioConcurrencyCap / maxY) * chartH).toFixed(1));

  const histSvg = bars
    .map((workers, idx) => {
      const h = Number(((workers / maxY) * chartH).toFixed(1));
      const x = Number((chartX + idx * barW).toFixed(2));
      const y = Number((chartY + chartH - h).toFixed(1));
      return `<rect x="${x}" y="${y}" width="${Math.max(2, Number((barW - 1.5).toFixed(2)))}" height="${h}" rx="2" fill="oklch(0.66 0.15 235)" />`;
    })
    .join("");

  const roleSummary = (Object.keys(STUDIO_PIPELINE_ROLE_LABELS) as StudioPipelineRoleId[])
    .map((roleId, idx) => {
      const roleCost = report.leveledTasks
        .filter((t) => t.roleId === roleId)
        .reduce((acc, t) => acc + t.taskCostKrw, 0);
      const y = 132 + idx * 32;
      return `<text x="514" y="${y}" font-family="Pretendard, sans-serif" font-size="11.5" fill="oklch(0.86 0.02 250)">· ${escapeXml(STUDIO_PIPELINE_ROLE_LABELS[roleId])}: ${(roleCost / 10_000).toFixed(1)}만원</text>`;
    })
    .join("\n  ");

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" data-generator="toonstudio-rcpsp-evm-svg">`,
    `  <rect width="${width}" height="${height}" rx="16" fill="oklch(0.16 0.015 255)" />`,
    `  <text x="24" y="32" font-family="Pretendard, sans-serif" font-size="15" font-weight="700" fill="oklch(0.97 0.01 250)">${escapeXml(title.trim() || "스튜디오 회차")} — RCPSP 인력 평준화 &amp; EVM 제작 손익 대시보드</text>`,
    `  <text x="24" y="52" font-family="Pretendard, sans-serif" font-size="11.5" fill="oklch(0.75 0.03 250)">${escapeXml(report.summaryKo)}</text>`,
    `  <rect x="${chartX}" y="${chartY}" width="${chartW}" height="${chartH}" rx="8" fill="oklch(0.2 0.015 255)" stroke="oklch(0.3 0.02 255)" />`,
    `  ${histSvg}`,
    `  <line x1="${chartX}" y1="${capLineY}" x2="${chartX + chartW}" y2="${capLineY}" stroke="oklch(0.74 0.17 55)" stroke-width="2" stroke-dasharray="6 4" />`,
    `  <text x="${chartX + chartW - 8}" y="${capLineY - 6}" text-anchor="end" font-family="Pretendard, sans-serif" font-size="11" font-weight="700" fill="oklch(0.8 0.15 60)">가용 인력 상한 (${report.studioConcurrencyCap}인 · 가동률 ${report.averageUtilizationPct}%)</text>`,
    `  <rect x="500" y="88" width="236" height="216" rx="10" fill="oklch(0.21 0.02 255)" stroke="oklch(0.32 0.02 255)" />`,
    `  <text x="514" y="110" font-family="Pretendard, sans-serif" font-size="12.5" font-weight="700" fill="oklch(0.95 0.01 250)">EVM 원가 &amp; 손익분기 (컷당 ${(report.evm.costPerCutKrw / 10_000).toFixed(1)}만원)</text>`,
    `  ${roleSummary}`,
    `  <text x="514" y="290" font-family="monospace" font-size="11.5" font-weight="700" fill="oklch(0.78 0.15 155)">SPI ${report.evm.schedulePerformanceIndex} · 진척 ${report.evm.completionPct}% · BEP ${report.evm.breakEvenPaidReaders.toLocaleString()}명</text>`,
    `</svg>`,
  ].join("\n");
}
