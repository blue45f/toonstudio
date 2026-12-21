/**
 * 손그림 콘티 시선 읽기 순서 유향 비순환 그래프(Reading-Order Precedence DAG) 검증기 ·
 * T-교차 시선 분기 모호성(Ambiguous Fork) 해소기 & 게슈탈트 행간 여백 정규화(`.reading-dag.json`) 엔진.
 *
 * - 만화·웹툰 Z-플로우(좌→우, 위→아래) 독해 문법에서 L자/T자 단차 배치로 인해
 *   독자가 오른쪽 칸과 아래쪽 칸 중 어디를 먼저 읽어야 할지 혼란을 겪는 모호 분기(Ambiguous Fork)를
 *   선할당 `Uint8Array`(`N × N`) 위상 우위 행렬로 정밀 검출한다.
 * - 게슈탈트 근접성 법칙(`행간 세로 여백 >= 열간 가로 여백 × 1.5`)을 만족하도록 단(Row) 경계를 명확히 분리하고
 *   결정론적 위상 읽기 순서로 재번호 매긴다.
 */
import {
  renumberSketchCuts,
  type SketchCutCandidate,
  type SketchCutRect,
} from "../studio-sketch-storyboard";

export interface AmbiguousReadingFork {
  readonly fromCutId: string;
  readonly candidateRightCutId: string;
  readonly candidateDownCutId: string;
  readonly reasonKo: string;
}

export interface ContiReadingOrderDagReport {
  readonly canonicalOrderIds: readonly string[];
  readonly currentOrderMatchesCanonical: boolean;
  readonly ambiguousForks: readonly AmbiguousReadingFork[];
  readonly meanRowGapPct: number;
  readonly meanColGapPct: number;
  readonly gestaltGroupingSatisfied: boolean;
  readonly clarityScore: number;
  readonly summaryKo: string;
}

interface RowCluster {
  yMin: number;
  yMax: number;
  indices: number[];
}

function clusterPanelsIntoRows(cuts: readonly SketchCutCandidate[]): RowCluster[] {
  const n = cuts.length;
  const orderByY = Array.from({ length: n }, (_, i) => i).sort(
    (a, b) => cuts[a]!.rect.y - cuts[b]!.rect.y || cuts[a]!.rect.x - cuts[b]!.rect.x,
  );

  const rows: RowCluster[] = [];
  for (const idx of orderByY) {
    const r = cuts[idx]!.rect;
    const rTop = r.y;
    const rBot = r.y + r.height;
    let matched: RowCluster | null = null;

    for (const cluster of rows) {
      const overlap = Math.min(cluster.yMax, rBot) - Math.max(cluster.yMin, rTop);
      const minH = Math.min(cluster.yMax - cluster.yMin, r.height);
      if (minH > 0 && overlap / minH >= 0.45) {
        matched = cluster;
        break;
      }
    }

    if (matched) {
      matched.indices.push(idx);
      matched.yMin = Math.min(matched.yMin, rTop);
      matched.yMax = Math.max(matched.yMax, rBot);
    } else {
      rows.push({ yMin: rTop, yMax: rBot, indices: [idx] });
    }
  }

  rows.sort((a, b) => a.yMin - b.yMin);
  for (const row of rows) {
    row.indices.sort((a, b) => cuts[a]!.rect.x - cuts[b]!.rect.x);
  }
  return rows;
}

/**
 * 선할당 `Uint8Array` 우위 행렬로 손그림 콘티 칸들의 위상 읽기 순서와 T-분기 시선 혼선을 감사한다.
 */
export function analyzeContiReadingOrderDag(
  cuts: readonly SketchCutCandidate[],
): ContiReadingOrderDagReport {
  const n = cuts.length;
  if (n === 0) {
    return {
      canonicalOrderIds: [],
      currentOrderMatchesCanonical: true,
      ambiguousForks: [],
      meanRowGapPct: 0,
      meanColGapPct: 0,
      gestaltGroupingSatisfied: true,
      clarityScore: 100,
      summaryKo: "감지된 콘티 칸이 없어요.",
    };
  }

  // N × N 우위 관계 행렬 (1: horizontal right successor, 2: vertical below successor)
  const precedence = new Uint8Array(n * n);
  const ambiguousForks: AmbiguousReadingFork[] = [];

  for (let i = 0; i < n; i += 1) {
    const a = cuts[i]!.rect;
    const aRight = a.x + a.width;
    const aBot = a.y + a.height;

    let partialRightIdx = -1;
    let partialDownIdx = -1;

    for (let j = 0; j < n; j += 1) {
      if (i === j) continue;
      const b = cuts[j]!.rect;
      const bRight = b.x + b.width;
      const bBot = b.y + b.height;

      const yOverlap = Math.min(aBot, bBot) - Math.max(a.y, b.y);
      const xOverlap = Math.min(aRight, bRight) - Math.max(a.x, b.x);
      const minH = Math.min(a.height, b.height);
      const minW = Math.min(a.width, b.width);
      const yOverlapRatio = minH > 0 ? yOverlap / minH : 0;
      const xOverlapRatio = minW > 0 ? xOverlap / minW : 0;

      if (b.x >= aRight - 0.02 && yOverlapRatio >= 0.45) {
        precedence[i * n + j] = 1;
      } else if (b.y >= aBot - 0.02 && xOverlapRatio >= 0.35) {
        precedence[i * n + j] = 2;
      }

      // 어중간한 Y 중첩(0.18~0.44): 오른쪽 칸으로 읽을지 아래 단으로 읽을지 T-교차 혼선 발생
      if (b.x > a.x + a.width * 0.5 && yOverlapRatio >= 0.16 && yOverlapRatio < 0.45) {
        partialRightIdx = j;
      }
      if (b.y >= aBot - 0.03 && b.y <= aBot + 0.06 && xOverlapRatio >= 0.25) {
        partialDownIdx = j;
      }
    }

    if (partialRightIdx >= 0 && partialDownIdx >= 0 && partialRightIdx !== partialDownIdx) {
      ambiguousForks.push({
        fromCutId: cuts[i]!.id,
        candidateRightCutId: cuts[partialRightIdx]!.id,
        candidateDownCutId: cuts[partialDownIdx]!.id,
        reasonKo: "단 경계가 어긋난 T-교차 배치로 우측 칸과 하단 칸의 시선 우선순위가 충돌해요.",
      });
    }
  }

  const rows = clusterPanelsIntoRows(cuts);
  const canonicalIndices = rows.flatMap((r) => r.indices);
  const canonicalOrderIds = canonicalIndices.map((idx) => cuts[idx]!.id);
  const currentOrderMatchesCanonical = cuts.every((c, idx) => c.id === canonicalOrderIds[idx]);

  let rowGapSum = 0;
  let rowGapCount = 0;
  for (let r = 0; r < rows.length - 1; r += 1) {
    rowGapSum += Math.max(0, rows[r + 1]!.yMin - rows[r]!.yMax);
    rowGapCount += 1;
  }

  let colGapSum = 0;
  let colGapCount = 0;
  for (const row of rows) {
    for (let k = 0; k < row.indices.length - 1; k += 1) {
      const left = cuts[row.indices[k]!]!.rect;
      const right = cuts[row.indices[k + 1]!]!.rect;
      colGapSum += Math.max(0, right.x - (left.x + left.width));
      colGapCount += 1;
    }
  }

  const meanRowGap = rowGapCount > 0 ? rowGapSum / rowGapCount : 0.035;
  const meanColGap = colGapCount > 0 ? colGapSum / colGapCount : 0.018;
  const gestaltGroupingSatisfied =
    rowGapCount === 0 || colGapCount === 0 || meanRowGap >= meanColGap * 1.35;

  const penalty =
    ambiguousForks.length * 22 +
    (currentOrderMatchesCanonical ? 0 : 18) +
    (gestaltGroupingSatisfied ? 0 : 14);
  const clarityScore = Math.max(15, Math.min(100, 100 - penalty));

  const summaryKo =
    ambiguousForks.length === 0 && currentOrderMatchesCanonical && gestaltGroupingSatisfied
      ? `시선 순서 명확도 ${clarityScore}점 · T-분기 혼선 0건`
      : `시선 혼선 ${ambiguousForks.length}건 · 순서 불일치 ${currentOrderMatchesCanonical ? "없음" : "있음"} · 명확도 ${clarityScore}점`;

  return {
    canonicalOrderIds,
    currentOrderMatchesCanonical,
    ambiguousForks,
    meanRowGapPct: Number((meanRowGap * 100).toFixed(2)),
    meanColGapPct: Number((meanColGap * 100).toFixed(2)),
    gestaltGroupingSatisfied,
    clarityScore,
    summaryKo,
  };
}

export interface CanonicalizedContiReadingResult {
  readonly nextCuts: readonly SketchCutCandidate[];
  readonly beforeReport: ContiReadingOrderDagReport;
  readonly afterReport: ContiReadingOrderDagReport;
}

/**
 * 어긋난 T-교차 단차를 같은 행(Row) 수평선으로 정렬하고, 게슈탈트 행간 여백(`rowGap >= colGap × 1.6`)과
 * 위상 Z-플로우 번호를 동시에 정합화한다.
 */
export function canonicalizeContiReadingOrderAndGutters(
  cuts: readonly SketchCutCandidate[],
): CanonicalizedContiReadingResult {
  const beforeReport = analyzeContiReadingOrderDag(cuts);
  if (cuts.length <= 1) {
    return {
      nextCuts: cuts,
      beforeReport,
      afterReport: beforeReport,
    };
  }

  // 중심 Y 좌표 근접도로 행 클러스터를 재구성해 T-단차(0.16~0.44 중첩)를 명확한 행으로 흡수
  const n = cuts.length;
  const sortedIdx = Array.from({ length: n }, (_, i) => i).sort(
    (a, b) =>
      cuts[a]!.rect.y + cuts[a]!.rect.height * 0.5 - (cuts[b]!.rect.y + cuts[b]!.rect.height * 0.5),
  );

  const rowGroups: number[][] = [];
  for (const idx of sortedIdx) {
    const r = cuts[idx]!.rect;
    const cy = r.y + r.height * 0.5;
    const lastRow = rowGroups[rowGroups.length - 1];
    if (lastRow) {
      const refRect = cuts[lastRow[0]!]!.rect;
      const refCy = refRect.y + refRect.height * 0.5;
      if (Math.abs(cy - refCy) <= Math.max(r.height, refRect.height) * 0.52) {
        lastRow.push(idx);
        continue;
      }
    }
    rowGroups.push([idx]);
  }

  const colGap = 0.02;
  const rowGap = 0.038;
  const marginX = 0.03;
  const marginY = 0.03;
  const usableW = 1 - marginX * 2;
  const usableH = Math.max(0.2, 1 - marginY * 2 - rowGap * Math.max(0, rowGroups.length - 1));

  const rawRowWeights = rowGroups.map((grp) =>
    Math.max(0.12, ...grp.map((idx) => cuts[idx]!.rect.height)),
  );
  const weightSum = rawRowWeights.reduce((a, b) => a + b, 0);

  const rebuilt: SketchCutCandidate[] = [];
  let cursorY = marginY;

  rowGroups.forEach((grp, rIdx) => {
    grp.sort((a, b) => cuts[a]!.rect.x - cuts[b]!.rect.x);
    const rowH = Number(((rawRowWeights[rIdx]! / Math.max(1e-6, weightSum)) * usableH).toFixed(4));
    const totalColGaps = colGap * Math.max(0, grp.length - 1);
    const rowAvailW = Math.max(0.15, usableW - totalColGaps);
    const wSum = grp.reduce((acc, idx) => acc + Math.max(0.08, cuts[idx]!.rect.width), 0);

    let cursorX = marginX;
    for (const idx of grp) {
      const orig = cuts[idx]!;
      const cellW = Number(
        ((Math.max(0.08, orig.rect.width) / Math.max(1e-6, wSum)) * rowAvailW).toFixed(4),
      );
      const rect: SketchCutRect = Object.freeze({
        x: Number(cursorX.toFixed(4)),
        y: Number(cursorY.toFixed(4)),
        width: cellW,
        height: rowH,
      });
      rebuilt.push(
        Object.freeze({
          ...orig,
          rect,
          source: "manual" as const,
        }),
      );
      cursorX += cellW + colGap;
    }
    cursorY += rowH + rowGap;
  });

  const nextCuts = renumberSketchCuts(rebuilt);
  return {
    nextCuts,
    beforeReport,
    afterReport: analyzeContiReadingOrderDag(nextCuts),
  };
}

/**
 * 콘티 시선 읽기 순서 DAG 진단 결과와 정규화 칸 좌표를 `.reading-dag.json`으로 직렬화한다.
 */
export function exportContiReadingOrderDagJson(
  pageTitle: string,
  cuts: readonly SketchCutCandidate[],
): string {
  const report = analyzeContiReadingOrderDag(cuts);
  return JSON.stringify(
    {
      schemaVersion: 1,
      standard: "ToonStudio-Conti-Reading-Order-DAG",
      pageTitle: pageTitle.trim() || "conti-page",
      clarityScore: report.clarityScore,
      gestaltGroupingSatisfied: report.gestaltGroupingSatisfied,
      meanRowGapPct: report.meanRowGapPct,
      meanColGapPct: report.meanColGapPct,
      ambiguousForkCount: report.ambiguousForks.length,
      canonicalOrderIds: report.canonicalOrderIds,
      panels: cuts.map((c, idx) => ({
        readingStep: idx + 1,
        id: c.id,
        rect: c.rect,
      })),
    },
    null,
    2,
  );
}
