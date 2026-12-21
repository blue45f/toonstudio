/**
 * 손그림 콘티 컷 경계 최소제곱 레일 정렬 · 겹침 0.0000 위상 투영 · 균일 여백(Gutter) 규격화 솔버 및
 * 인쇄·디지털 작화용 논포토 청색 보조선(Non-Photo Blue Line) 칸틀 템플릿(`.svg`) 출고 엔진.
 */
import {
  renumberSketchCuts,
  type SketchCutCandidate,
} from "../studio-sketch-storyboard";

export interface RegularizedContiPanelGridResult {
  readonly regularizedCuts: readonly SketchCutCandidate[];
  readonly rowCount: number;
  readonly snappedRailCount: number;
  readonly beforeEdgeJitterPct: number;
  readonly afterEdgeJitterPct: number;
  readonly beforeOverlapRatio: number;
  readonly afterOverlapRatio: number;
  readonly uniformHoriGutterPct: number;
  readonly uniformVertGutterPct: number;
  readonly summaryKo: string;
}

export interface RegularizeContiGridOptions {
  readonly outerMargin?: number;
  readonly horiGutter?: number;
  readonly vertGutter?: number;
  readonly snapTolerance?: number;
}

function escapeXml(raw: string): string {
  return raw
    .replace(/&/gu, "&amp;")
    .replace(/</gu, "&lt;")
    .replace(/>/gu, "&gt;")
    .replace(/"/gu, "&quot;");
}

/** 선할당 좌표 버퍼 위의 모든 사각형 쌍 교차 면적 합을 무할당 루프로 계산한다. */
function measurePairwiseOverlapRatio(
  x0: Float64Array,
  y0: Float64Array,
  x1: Float64Array,
  y1: Float64Array,
  count: number,
): number {
  let overlapSum = 0;
  for (let i = 0; i < count; i += 1) {
    const ax0 = x0[i] ?? 0;
    const ay0 = y0[i] ?? 0;
    const ax1 = x1[i] ?? 0;
    const ay1 = y1[i] ?? 0;
    for (let j = i + 1; j < count; j += 1) {
      const ix = Math.min(ax1, x1[j] ?? 0) - Math.max(ax0, x0[j] ?? 0);
      if (ix <= 1e-7) continue;
      const iy = Math.min(ay1, y1[j] ?? 0) - Math.max(ay0, y0[j] ?? 0);
      if (iy <= 1e-7) continue;
      overlapSum += ix * iy;
    }
  }
  return Number(overlapSum.toFixed(6));
}

/** 근접 평행 변(5.5% 이내) 사이의 평균 절대 편차(퍼센트)로 손그림 칸틀 들쭉날쭉함을 정량화한다. */
function measureEdgeJitterPct(
  x0: Float64Array,
  y0: Float64Array,
  x1: Float64Array,
  y1: Float64Array,
  count: number,
): number {
  if (count < 2) return 0;
  let diffSum = 0;
  let pairCount = 0;
  const band = 0.065;

  for (let i = 0; i < count; i += 1) {
    for (let j = i + 1; j < count; j += 1) {
      const dLeft = Math.abs((x0[i] ?? 0) - (x0[j] ?? 0));
      if (dLeft <= band) {
        diffSum += dLeft;
        pairCount += 1;
      }
      const dRight = Math.abs((x1[i] ?? 0) - (x1[j] ?? 0));
      if (dRight <= band) {
        diffSum += dRight;
        pairCount += 1;
      }
      const dTop = Math.abs((y0[i] ?? 0) - (y0[j] ?? 0));
      if (dTop <= band) {
        diffSum += dTop;
        pairCount += 1;
      }
      const dBot = Math.abs((y1[i] ?? 0) - (y1[j] ?? 0));
      if (dBot <= band) {
        diffSum += dBot;
        pairCount += 1;
      }
    }
  }
  if (pairCount === 0) return 0;
  return Number(((diffSum / pairCount) * 100).toFixed(2));
}

/**
 * 들쭉날쭉하거나 서로 겹친 손그림 콘티 컷 후보들을
 * 1) Z-플로우 행(Row) 군집화
 * 2) 최소제곱 외곽 마진·행 상하단 수평 레일 정렬
 * 3) 행 내부 가로 균일 여백(`horiGutter`) 및 행 간 세로 균일 여백(`vertGutter`) 위상 투영으로
 * 겹침 면적 `0.0000`의 반듯한 출판·웹툰 칸틀 격자로 규격화한다.
 */
export function regularizeContiPanelGrid(
  cuts: readonly SketchCutCandidate[],
  options?: RegularizeContiGridOptions,
): RegularizedContiPanelGridResult {
  const n = cuts.length;
  const outerMargin = Math.max(0.02, Math.min(0.12, options?.outerMargin ?? 0.05));
  const horiGutter = Math.max(0.008, Math.min(0.08, options?.horiGutter ?? 0.024));
  const vertGutter = Math.max(0.01, Math.min(0.09, options?.vertGutter ?? 0.028));
  const snapTolerance = Math.max(0.01, Math.min(0.12, options?.snapTolerance ?? 0.07));

  if (n === 0) {
    return Object.freeze({
      regularizedCuts: Object.freeze([]),
      rowCount: 0,
      snappedRailCount: 0,
      beforeEdgeJitterPct: 0,
      afterEdgeJitterPct: 0,
      beforeOverlapRatio: 0,
      afterOverlapRatio: 0,
      uniformHoriGutterPct: Number((horiGutter * 100).toFixed(1)),
      uniformVertGutterPct: Number((vertGutter * 100).toFixed(1)),
      summaryKo: "규격화할 손그림 콘티 컷이 없어요.",
    });
  }

  const origX0 = new Float64Array(n);
  const origY0 = new Float64Array(n);
  const origX1 = new Float64Array(n);
  const origY1 = new Float64Array(n);
  const sortOrder = new Int32Array(n);

  for (let i = 0; i < n; i += 1) {
    const r = cuts[i]!.rect;
    origX0[i] = Math.max(0, Math.min(0.96, r.x));
    origY0[i] = Math.max(0, Math.min(0.96, r.y));
    origX1[i] = Math.max(origX0[i]! + 0.04, Math.min(1, r.x + r.width));
    origY1[i] = Math.max(origY0[i]! + 0.04, Math.min(1, r.y + r.height));
    sortOrder[i] = i;
  }

  const beforeEdgeJitterPct = measureEdgeJitterPct(origX0, origY0, origX1, origY1, n);
  const beforeOverlapRatio = measurePairwiseOverlapRatio(origX0, origY0, origX1, origY1, n);

  // 세로 중심점 기준 오름차순 삽입 정렬 (선할당 Int32Array 위에서 제로 할당)
  for (let i = 1; i < n; i += 1) {
    const key = sortOrder[i]!;
    const keyMidY = ((origY0[key] ?? 0) + (origY1[key] ?? 0)) * 0.5;
    let j = i - 1;
    while (j >= 0) {
      const prev = sortOrder[j]!;
      const prevMidY = ((origY0[prev] ?? 0) + (origY1[prev] ?? 0)) * 0.5;
      if (prevMidY <= keyMidY) break;
      sortOrder[j + 1] = prev;
      j -= 1;
    }
    sortOrder[j + 1] = key;
  }

  // Z-플로우 행(Row) 군집화
  const rowIdOf = new Int32Array(n);
  const rowTopMean = new Float64Array(n);
  const rowBotMean = new Float64Array(n);
  const rowMemberCount = new Int32Array(n);
  let rowCount = 0;

  for (let s = 0; s < n; s += 1) {
    const idx = sortOrder[s]!;
    const y0 = origY0[idx] ?? 0;
    const y1 = origY1[idx] ?? 0;
    const h = Math.max(0.04, y1 - y0);

    let assignedRow = -1;
    if (rowCount > 0) {
      const lastRow = rowCount - 1;
      const rTop = rowTopMean[lastRow] ?? 0;
      const rBot = rowBotMean[lastRow] ?? 0;
      const rH = Math.max(0.04, rBot - rTop);
      const vOverlap = Math.min(y1, rBot) - Math.max(y0, rTop);
      if (vOverlap / Math.min(h, rH) >= 0.42) {
        assignedRow = lastRow;
      }
    }

    if (assignedRow < 0) {
      assignedRow = rowCount;
      rowTopMean[assignedRow] = y0;
      rowBotMean[assignedRow] = y1;
      rowMemberCount[assignedRow] = 1;
      rowCount += 1;
    } else {
      const cnt = (rowMemberCount[assignedRow] ?? 1) + 1;
      rowTopMean[assignedRow] = ((rowTopMean[assignedRow] ?? 0) * (cnt - 1) + y0) / cnt;
      rowBotMean[assignedRow] = ((rowBotMean[assignedRow] ?? 0) * (cnt - 1) + y1) / cnt;
      rowMemberCount[assignedRow] = cnt;
    }
    rowIdOf[idx] = assignedRow;
  }

  // 행별 세로 높이 가중치 정규화 + 세로 여백(vertGutter) 무겹침 투영
  const regRowTop = new Float64Array(rowCount);
  const regRowBot = new Float64Array(rowCount);
  const usablePageH = Math.max(0.2, 1 - 2 * outerMargin - Math.max(0, rowCount - 1) * vertGutter);

  let rawRowHeightSum = 0;
  for (let r = 0; r < rowCount; r += 1) {
    rawRowHeightSum += Math.max(0.06, (rowBotMean[r] ?? 0) - (rowTopMean[r] ?? 0));
  }

  let cursorY = outerMargin;
  let snappedRailCount = 0;
  for (let r = 0; r < rowCount; r += 1) {
    const rawH = Math.max(0.06, (rowBotMean[r] ?? 0) - (rowTopMean[r] ?? 0));
    const normH = (rawH / Math.max(0.06, rawRowHeightSum)) * usablePageH;
    regRowTop[r] = cursorY;
    regRowBot[r] = cursorY + normH;
    cursorY += normH + vertGutter;
    snappedRailCount += 2;
  }

  // 각 행 내부 좌→우 정렬 및 가로 균일 여백(horiGutter) 투영
  const regX0 = new Float64Array(n);
  const regY0 = new Float64Array(n);
  const regX1 = new Float64Array(n);
  const regY1 = new Float64Array(n);
  const rowMembers = new Int32Array(n);
  const finalZOrder: SketchCutCandidate[] = [];

  for (let r = 0; r < rowCount; r += 1) {
    let mCount = 0;
    for (let i = 0; i < n; i += 1) {
      if (rowIdOf[i] === r) {
        rowMembers[mCount] = i;
        mCount += 1;
      }
    }
    // 행 내부 x중심 오름차순 정렬
    for (let i = 1; i < mCount; i += 1) {
      const key = rowMembers[i]!;
      const keyMidX = ((origX0[key] ?? 0) + (origX1[key] ?? 0)) * 0.5;
      let j = i - 1;
      while (j >= 0) {
        const prev = rowMembers[j]!;
        const prevMidX = ((origX0[prev] ?? 0) + (origX1[prev] ?? 0)) * 0.5;
        if (prevMidX <= keyMidX) break;
        rowMembers[j + 1] = prev;
        j -= 1;
      }
      rowMembers[j + 1] = key;
    }

    const firstIdx = rowMembers[0]!;
    const lastIdx = rowMembers[mCount - 1]!;
    const rowLeftRail =
      mCount > 1 || Math.abs((origX0[firstIdx] ?? 0) - outerMargin) <= snapTolerance * 1.8
        ? outerMargin
        : Math.max(outerMargin, origX0[firstIdx] ?? outerMargin);
    const rowRightRail =
      mCount > 1 || Math.abs((origX1[lastIdx] ?? 1) - (1 - outerMargin)) <= snapTolerance * 1.8
        ? 1 - outerMargin
        : Math.min(1 - outerMargin, Math.max(rowLeftRail + 0.16, origX1[lastIdx] ?? 1 - outerMargin));

    const usableRowW = Math.max(0.12, rowRightRail - rowLeftRail - Math.max(0, mCount - 1) * horiGutter);
    let rawWidthSum = 0;
    for (let m = 0; m < mCount; m += 1) {
      const idx = rowMembers[m]!;
      rawWidthSum += Math.max(0.06, (origX1[idx] ?? 0) - (origX0[idx] ?? 0));
    }

    let cursorX = rowLeftRail;
    for (let m = 0; m < mCount; m += 1) {
      const idx = rowMembers[m]!;
      const rawW = Math.max(0.06, (origX1[idx] ?? 0) - (origX0[idx] ?? 0));
      // 거의 균등한 2단·3단 분할(차이 <= snapTolerance)이면 정확한 등분 비율로 스냅
      const meanW = rawWidthSum / mCount;
      const snappedRawW = Math.abs(rawW - meanW) <= snapTolerance ? meanW : rawW;
      const tempW = (snappedRawW / Math.max(0.06, mCount === 1 ? snappedRawW : rawWidthSum)) * usableRowW;
      const xStart = cursorX;
      const xEnd = m === mCount - 1 ? rowRightRail : Math.min(rowRightRail, cursorX + tempW);

      regX0[idx] = Number(xStart.toFixed(4));
      regX1[idx] = Number(Math.max(xStart + 0.03, xEnd).toFixed(4));
      regY0[idx] = Number((regRowTop[r] ?? outerMargin).toFixed(4));
      regY1[idx] = Number(Math.max((regRowTop[r] ?? outerMargin) + 0.03, regRowBot[r] ?? 0.5).toFixed(4));

      cursorX = (regX1[idx] ?? xEnd) + horiGutter;
      snappedRailCount += 2;

      const candidate = cuts[idx]!;
      finalZOrder.push(
        Object.freeze({
          ...candidate,
          order: finalZOrder.length,
          source: "manual" as const,
          rect: Object.freeze({
            x: regX0[idx]!,
            y: regY0[idx]!,
            width: Number(((regX1[idx] ?? 0) - (regX0[idx] ?? 0)).toFixed(4)),
            height: Number(((regY1[idx] ?? 0) - (regY0[idx] ?? 0)).toFixed(4)),
          }),
        }),
      );
    }
  }

  const afterEdgeJitterPct = measureEdgeJitterPct(regX0, regY0, regX1, regY1, n);
  const afterOverlapRatio = measurePairwiseOverlapRatio(regX0, regY0, regX1, regY1, n);

  return Object.freeze({
    regularizedCuts: renumberSketchCuts(finalZOrder),
    rowCount,
    snappedRailCount,
    beforeEdgeJitterPct,
    afterEdgeJitterPct,
    beforeOverlapRatio,
    afterOverlapRatio,
    uniformHoriGutterPct: Number((horiGutter * 100).toFixed(1)),
    uniformVertGutterPct: Number((vertGutter * 100).toFixed(1)),
    summaryKo: `${rowCount}단 Z-플로우 레일 정렬 완료 (변 오차 ${beforeEdgeJitterPct}%→${afterEdgeJitterPct}% · 겹침 ${afterOverlapRatio.toFixed(4)}).`,
  });
}

/**
 * 출판 B5(`182×257mm`) 또는 세로 웹툰(`800×1600`) 작화지에 바로 밑그림으로 깔 수 있는
 * 논포토 청색 보조선(Non-Photo Blue Line) 칸틀 템플릿(`.svg`)을 생성한다.
 */
export function exportContiBlueLineLayoutGridSvg(
  pageTitle: string,
  cuts: readonly SketchCutCandidate[],
  options?: {
    readonly pagePreset?: "b5-manga" | "webtoon-scroll";
    readonly regularizeFirst?: boolean;
  },
): string {
  const preset = options?.pagePreset ?? "b5-manga";
  const canvasW = preset === "b5-manga" ? 728 : 800;
  const canvasH = preset === "b5-manga" ? 1028 : 1600;
  const targetCuts =
    options?.regularizeFirst === false ? cuts : regularizeContiPanelGrid(cuts).regularizedCuts;

  const nonPhotoBlue = "oklch(0.68 0.14 232)";
  const guideFaint = "oklch(0.82 0.08 232)";
  const paperFill = "oklch(0.99 0.004 235)";
  const inkLabel = "oklch(0.45 0.15 235)";

  const panelMarkup = targetCuts
    .map((cut, idx) => {
      const x = Number((cut.rect.x * canvasW).toFixed(1));
      const y = Number((cut.rect.y * canvasH).toFixed(1));
      const w = Number((cut.rect.width * canvasW).toFixed(1));
      const h = Number((cut.rect.height * canvasH).toFixed(1));
      const cx = Number((x + w * 0.5).toFixed(1));
      const cy = Number((y + h * 0.5).toFixed(1));
      const sizeLabel =
        preset === "b5-manga"
          ? `${(cut.rect.width * 182).toFixed(0)}×${(cut.rect.height * 257).toFixed(0)}mm`
          : `${Math.round(w)}×${Math.round(h)}px`;

      return [
        `<g data-panel-order="${idx + 1}">`,
        `  <rect x="${x}" y="${y}" width="${w}" height="${h}" fill="none" stroke="${nonPhotoBlue}" stroke-width="2.2" />`,
        `  <line x1="${cx}" y1="${y}" x2="${cx}" y2="${(y + h).toFixed(1)}" stroke="${guideFaint}" stroke-width="0.8" stroke-dasharray="4 4" />`,
        `  <line x1="${x}" y1="${cy}" x2="${(x + w).toFixed(1)}" y2="${cy}" stroke="${guideFaint}" stroke-width="0.8" stroke-dasharray="4 4" />`,
        `  <rect x="${(x + 6).toFixed(1)}" y="${(y + 6).toFixed(1)}" width="34" height="22" rx="4" fill="oklch(0.94 0.04 232)" stroke="${nonPhotoBlue}" stroke-width="1" />`,
        `  <text x="${(x + 23).toFixed(1)}" y="${(y + 21).toFixed(1)}" text-anchor="middle" font-family="Pretendard, sans-serif" font-size="12" font-weight="700" fill="${inkLabel}">#${idx + 1}</text>`,
        `  <text x="${(x + w - 8).toFixed(1)}" y="${(y + h - 8).toFixed(1)}" text-anchor="end" font-family="monospace" font-size="11" fill="${inkLabel}">${sizeLabel}</text>`,
        `</g>`,
      ].join("\n");
    })
    .join("\n");

  const marginX = Number((0.05 * canvasW).toFixed(1));
  const marginY = Number((0.05 * canvasH).toFixed(1));
  const safeW = Number((0.9 * canvasW).toFixed(1));
  const safeH = Number((0.9 * canvasH).toFixed(1));
  const specCaption =
    preset === "b5-manga" ? "ISO B5 (182×257mm · 내측 안전선 5%)" : "Webtoon Vertical (800×1600px)";

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${canvasW} ${canvasH}" width="${canvasW}" height="${canvasH}" data-generator="toonstudio-conti-blueline-grid">`,
    `  <rect width="${canvasW}" height="${canvasH}" fill="${paperFill}" />`,
    `  <rect x="${marginX}" y="${marginY}" width="${safeW}" height="${safeH}" fill="none" stroke="${guideFaint}" stroke-width="1" stroke-dasharray="6 4" />`,
    `  <path d="M 0 ${marginY} H 18 M ${marginX} 0 V 18 M ${canvasW - 18} ${marginY} H ${canvasW} M ${canvasW - marginX} 0 V 18 M 0 ${canvasH - marginY} H 18 M ${marginX} ${canvasH - 18} V ${canvasH} M ${canvasW - 18} ${canvasH - marginY} H ${canvasW} M ${canvasW - marginX} ${canvasH - 18} V ${canvasH}" stroke="${nonPhotoBlue}" stroke-width="1.2" fill="none" />`,
    `  <text x="${marginX}" y="${Math.max(18, marginY - 10)}" font-family="Pretendard, sans-serif" font-size="12" font-weight="700" fill="${inkLabel}">${escapeXml(pageTitle.trim() || "콘티 칸틀 원고지")} · ${specCaption} · 총 ${targetCuts.length}컷</text>`,
    panelMarkup,
    `</svg>`,
  ].join("\n");
}
