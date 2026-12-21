/**
 * 웹툰 스튜디오 5개 직군(연출·콘티, 3D·배경, 선화·작화, 밑색·후보정, 식자·출고) 병렬 파이프라인을 위한
 * 주경로법(Critical Path Method, CPM — 전진/후진 패스 ES·EF·LS·LF·총여유시간 Total Slack) 스케줄러 및
 * 수영레인 간트 공정표(`.svg`) · 어시스턴트 파트 배정 콜시트(`.csv`) 출고 엔진.
 */
import type { PlotrDocumentState } from "./story-beat-types";
import { estimateEpisodeProductionWorkload } from "./story-production-workload-estimator";

export type StudioPipelineRoleId =
  | "director-conti"
  | "bg3d-layout"
  | "main-lineart"
  | "color-lighting"
  | "lettering-qc";

export const STUDIO_PIPELINE_ROLE_LABELS: Readonly<Record<StudioPipelineRoleId, string>> =
  Object.freeze({
    "director-conti": "연출 · 글/그림콘티",
    "bg3d-layout": "3D 무대 · 배경 어시",
    "main-lineart": "메인 인물 선화",
    "color-lighting": "밑색 · 조명 후보정",
    "lettering-qc": "식자 · SFX · 출고검수",
  });

export interface CpmScheduledTaskNode {
  readonly taskId: string;
  readonly batchIndex: number;
  readonly roleId: StudioPipelineRoleId;
  readonly roleLabelKo: string;
  readonly labelKo: string;
  readonly cutNumbers: readonly number[];
  readonly durationHours: number;
  readonly predecessorIds: readonly string[];
  readonly earlyStartH: number;
  readonly earlyFinishH: number;
  readonly lateStartH: number;
  readonly lateFinishH: number;
  readonly totalSlackH: number;
  readonly isCritical: boolean;
}

export interface StudioCpmPipelineReport {
  readonly tasks: readonly CpmScheduledTaskNode[];
  readonly criticalTaskIds: readonly string[];
  readonly serialTotalHours: number;
  readonly makespanHours: number;
  readonly parallelSpeedupRatio: number;
  readonly deadlineBudgetHours: number;
  readonly bufferHours: number;
  readonly summaryKo: string;
}

const ROLE_ORDER: readonly StudioPipelineRoleId[] = Object.freeze([
  "director-conti",
  "bg3d-layout",
  "main-lineart",
  "color-lighting",
  "lettering-qc",
]);

const ROLE_BAR_OKLCH: Readonly<Record<StudioPipelineRoleId, string>> = Object.freeze({
  "director-conti": "oklch(0.58 0.14 255)",
  "bg3d-layout": "oklch(0.56 0.14 195)",
  "main-lineart": "oklch(0.55 0.18 345)",
  "color-lighting": "oklch(0.62 0.16 65)",
  "lettering-qc": "oklch(0.56 0.15 148)",
});

const round2 = (v: number): number => Math.round(v * 100) / 100;

/**
 * 회차 컷들을 3컷 단위 중첩 배치(Overlapped Cut Batch)로 분할하고
 * 직군 내 연속 제약(자원 직렬화) + 직군 간 공정 선후행 제약을 동시에 만족하는
 * CPM 전진(Forward)·후진(Backward) 패스를 선할당 TypedArray 위에서 정확히 풀이한다.
 */
export function scheduleStudioCpmPipeline(
  doc: PlotrDocumentState,
  options?: { readonly batchSize?: number; readonly deadlineBudgetHours?: number },
): StudioCpmPipelineReport {
  const workload = estimateEpisodeProductionWorkload(doc);
  const deadlineBudgetHours = options?.deadlineBudgetHours ?? workload.weeklyDeadlineBudgetHours;

  if (workload.cuts.length === 0) {
    return {
      tasks: [],
      criticalTaskIds: [],
      serialTotalHours: 0,
      makespanHours: 0,
      parallelSpeedupRatio: 1,
      deadlineBudgetHours,
      bufferHours: deadlineBudgetHours,
      summaryKo: "컷을 구성하면 5개 직군 병렬 CPM 임계경로와 간트 일정표가 계산돼요.",
    };
  }

  const batchSize = Math.max(1, Math.min(8, Math.round(options?.batchSize ?? 3)));
  const rawTasks: {
    readonly taskId: string;
    readonly batchIndex: number;
    readonly roleId: StudioPipelineRoleId;
    readonly labelKo: string;
    readonly cutNumbers: readonly number[];
    readonly durationHours: number;
    readonly preds: number[];
  }[] = [];

  const prevRoleTaskIdx = new Int32Array(ROLE_ORDER.length).fill(-1);
  const totalCuts = workload.cuts.length;
  let batchCount = 0;

  for (let start = 0; start < totalCuts; start += batchSize) {
    const slice = workload.cuts.slice(start, start + batchSize);
    const bIdx = batchCount++;
    const cutNums = slice.map((c) => c.cutNumber);
    const rangeTag =
      cutNums.length === 1 ? `#${cutNums[0]}` : `#${cutNums[0]}–${cutNums[cutNums.length - 1]}`;

    const deptDenom = Math.max(
      0.01,
      workload.departments.contiHours +
        workload.departments.background3dHours +
        workload.departments.lineArtHours +
        workload.departments.colorVfxHours +
        workload.departments.letteringHours,
    );
    const batchHours = slice.reduce((acc, c) => acc + c.totalHours, 0);
    const contiDur = batchHours * (workload.departments.contiHours / deptDenom);
    const bgDur = batchHours * (workload.departments.background3dHours / deptDenom);
    const lineDur = batchHours * (workload.departments.lineArtHours / deptDenom);
    const colorDur = batchHours * (workload.departments.colorVfxHours / deptDenom);
    const letterDur = batchHours * (workload.departments.letteringHours / deptDenom);

    const addNode = (
      rolePos: number,
      roleId: StudioPipelineRoleId,
      dur: number,
      stagePredecessors: readonly number[],
    ): number => {
      const idx = rawTasks.length;
      const preds: number[] = [];
      const sameSeatPrev = prevRoleTaskIdx[rolePos] ?? -1;
      if (sameSeatPrev >= 0) preds.push(sameSeatPrev);
      for (const sp of stagePredecessors) {
        if (sp >= 0 && !preds.includes(sp)) preds.push(sp);
      }
      rawTasks.push({
        taskId: `B${bIdx + 1}-${roleId}`,
        batchIndex: bIdx + 1,
        roleId,
        labelKo: `${rangeTag} ${STUDIO_PIPELINE_ROLE_LABELS[roleId]}`,
        cutNumbers: cutNums,
        durationHours: Math.max(0.15, round2(dur)),
        preds,
      });
      prevRoleTaskIdx[rolePos] = idx;
      return idx;
    };

    // DAG 구조: 콘티 -> (3D배경 || 인물선화) 병렬 -> 밑색·조명 -> 식자·검수
    const contiIdx = addNode(0, "director-conti", contiDur, []);
    const bgIdx = addNode(1, "bg3d-layout", bgDur, [contiIdx]);
    const lineIdx = addNode(2, "main-lineart", lineDur, [contiIdx]);
    const colorIdx = addNode(3, "color-lighting", colorDur, [bgIdx, lineIdx]);
    addNode(4, "lettering-qc", letterDur, [colorIdx]);
  }

  const n = rawTasks.length;
  // rawTasks는 이미 생성 순서 자체가 엄밀한 위상 정렬 순서(preds < idx)를 만족한다!
  const es = new Float64Array(n);
  const ef = new Float64Array(n);
  let serialTotalHours = 0;
  let makespanHours = 0;

  for (let i = 0; i < n; i += 1) {
    const t = rawTasks[i]!;
    let maxPredEf = 0;
    for (const p of t.preds) {
      if ((ef[p] ?? 0) > maxPredEf) maxPredEf = ef[p] ?? 0;
    }
    es[i] = maxPredEf;
    ef[i] = maxPredEf + t.durationHours;
    serialTotalHours += t.durationHours;
    if ((ef[i] ?? 0) > makespanHours) makespanHours = ef[i] ?? 0;
  }

  const lf = new Float64Array(n).fill(makespanHours);
  const ls = new Float64Array(n);

  for (let i = n - 1; i >= 0; i -= 1) {
    const t = rawTasks[i]!;
    ls[i] = (lf[i] ?? makespanHours) - t.durationHours;
    for (const p of t.preds) {
      if ((ls[i] ?? 0) < (lf[p] ?? makespanHours)) {
        lf[p] = ls[i] ?? 0;
      }
    }
  }

  const criticalTaskIds: string[] = [];
  const tasks: CpmScheduledTaskNode[] = rawTasks.map((t, i) => {
    const slack = Math.max(0, round2((ls[i] ?? 0) - (es[i] ?? 0)));
    const isCritical = slack <= 0.02;
    if (isCritical) criticalTaskIds.push(t.taskId);
    return Object.freeze({
      taskId: t.taskId,
      batchIndex: t.batchIndex,
      roleId: t.roleId,
      roleLabelKo: STUDIO_PIPELINE_ROLE_LABELS[t.roleId],
      labelKo: t.labelKo,
      cutNumbers: t.cutNumbers,
      durationHours: t.durationHours,
      predecessorIds: Object.freeze(t.preds.map((p) => rawTasks[p]!.taskId)),
      earlyStartH: round2(es[i] ?? 0),
      earlyFinishH: round2(ef[i] ?? 0),
      lateStartH: round2(ls[i] ?? 0),
      lateFinishH: round2(lf[i] ?? 0),
      totalSlackH: slack,
      isCritical,
    });
  });

  const cleanSerial = round2(serialTotalHours);
  const cleanMakespan = round2(makespanHours);
  const parallelSpeedupRatio =
    cleanMakespan > 0 ? round2(cleanSerial / cleanMakespan) : 1;
  const bufferHours = round2(deadlineBudgetHours - cleanMakespan);

  return {
    tasks,
    criticalTaskIds,
    serialTotalHours: cleanSerial,
    makespanHours: cleanMakespan,
    parallelSpeedupRatio,
    deadlineBudgetHours,
    bufferHours,
    summaryKo: `5인 분업 병렬 마감 ${cleanMakespan}h (단독 ${cleanSerial}h 대비 ${parallelSpeedupRatio}배 가속) · 임계경로 ${criticalTaskIds.length}공정`,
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
 * CPM 스케줄 리포트를 직군별 수영레인(Swimlane) + 임계경로 강조 + 여유시간(Total Float) 수염이 표시된
 * 출판용 간트 공정표 `.svg`로 직렬화한다.
 */
export function exportStudioCpmGanttSvg(
  projectTitle: string,
  report: StudioCpmPipelineReport,
): string {
  const width = 880;
  const leftMargin = 168;
  const rightPad = 36;
  const topPad = 64;
  const laneH = 44;
  const height = topPad + ROLE_ORDER.length * laneH + 42;
  const plotW = width - leftMargin - rightPad;
  const spanH = Math.max(4, report.makespanHours, report.deadlineBudgetHours * 0.5);
  const xAt = (hr: number): number =>
    Number((leftMargin + (Math.max(0, hr) / spanH) * plotW).toFixed(2));

  const gridTicks: string[] = [];
  const tickCount = 6;
  for (let i = 0; i <= tickCount; i += 1) {
    const hr = round2((spanH * i) / tickCount);
    const gx = xAt(hr);
    gridTicks.push(
      `  <line x1="${gx}" y1="${topPad - 8}" x2="${gx}" y2="${height - 28}" stroke="oklch(0.86 0.01 255)" stroke-width="1" stroke-dasharray="3 3" />`,
      `  <text x="${gx}" y="${height - 10}" text-anchor="middle" font-family="Pretendard, sans-serif" font-size="11" fill="oklch(0.45 0.02 255)">${hr}h</text>`,
    );
  }

  const laneRows = ROLE_ORDER.map((roleId, idx) => {
    const cy = topPad + idx * laneH;
    return [
      `  <rect x="16" y="${cy}" width="${width - 32}" height="${laneH - 6}" rx="6" fill="oklch(0.97 0.005 255)" />`,
      `  <text x="26" y="${cy + 23}" font-family="Pretendard, sans-serif" font-size="12" font-weight="700" fill="oklch(0.24 0.02 255)">${escapeXml(STUDIO_PIPELINE_ROLE_LABELS[roleId])}</text>`,
    ].join("\n");
  }).join("\n");

  const taskBars = report.tasks
    .map((task) => {
      const laneIdx = ROLE_ORDER.indexOf(task.roleId);
      const y = topPad + laneIdx * laneH + 7;
      const x0 = xAt(task.earlyStartH);
      const barW = Math.max(8, Number((xAt(task.earlyFinishH) - x0).toFixed(2)));
      const slackEndX = xAt(task.lateFinishH);
      const fill = ROLE_BAR_OKLCH[task.roleId];
      const stroke = task.isCritical ? "oklch(0.22 0.04 25)" : "none";
      const strokeW = task.isCritical ? 2 : 0;

      const slackWhisker =
        task.totalSlackH > 0.05
          ? `    <line x1="${(x0 + barW).toFixed(2)}" y1="${y + 12}" x2="${slackEndX}" y2="${y + 12}" stroke="oklch(0.55 0.03 255)" stroke-width="1.5" stroke-dasharray="2 2" />`
          : "";

      return [
        `  <g id="task-${escapeXml(task.taskId)}" data-critical="${task.isCritical}">`,
        slackWhisker,
        `    <rect x="${x0}" y="${y}" width="${barW}" height="24" rx="5" fill="${fill}" stroke="${stroke}" stroke-width="${strokeW}" />`,
        `    <text x="${(x0 + 5).toFixed(2)}" y="${y + 16}" font-family="Pretendard, sans-serif" font-size="10" font-weight="700" fill="white">B${task.batchIndex} (${task.durationHours}h)</text>`,
        `  </g>`,
      ]
        .filter(Boolean)
        .join("\n");
    })
    .join("\n");

  const title = escapeXml(projectTitle.trim() || "스토리 아틀리에");
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" data-generator="toonstudio-cpm-gantt">`,
    `  <rect width="${width}" height="${height}" fill="white" />`,
    `  <text x="20" y="28" font-family="Pretendard, sans-serif" font-size="15" font-weight="700" fill="oklch(0.18 0.02 255)">${title} — 5인 스튜디오 병렬 CPM 간트 공정표</text>`,
    `  <text x="20" y="46" font-family="Pretendard, sans-serif" font-size="11.5" fill="oklch(0.42 0.02 255)">${escapeXml(report.summaryKo)} (굵은 테두리 = 여유 0h 임계경로)</text>`,
    ...gridTicks,
    laneRows,
    taskBars,
    `</svg>\n`,
  ].join("\n");
}

function escapeCsvCell(val: string | number | boolean): string {
  const s = String(val);
  return /[",\r\n]/u.test(s) ? `"${s.replace(/"/gu, '""')}"` : s;
}

/** 스튜디오 PD·어시스턴트 공유용 표준 CPM 파트 배정 콜시트 `.csv`를 생성한다. */
export function exportStudioCallSheetCsv(report: StudioCpmPipelineReport): string {
  const header = [
    "TaskID",
    "Batch",
    "Role",
    "Cuts",
    "DurationHours",
    "EarlyStartH",
    "EarlyFinishH",
    "LateStartH",
    "LateFinishH",
    "TotalSlackH",
    "CriticalPath",
    "Predecessors",
  ].join(",");

  const rows = report.tasks.map((t) =>
    [
      t.taskId,
      t.batchIndex,
      t.roleLabelKo,
      t.cutNumbers.map((n) => `#${n}`).join(" "),
      t.durationHours,
      t.earlyStartH,
      t.earlyFinishH,
      t.lateStartH,
      t.lateFinishH,
      t.totalSlackH,
      t.isCritical ? "CRITICAL" : "FLOAT",
      t.predecessorIds.join(";"),
    ]
      .map(escapeCsvCell)
      .join(","),
  );

  return [header, ...rows].join("\n") + "\n";
}
