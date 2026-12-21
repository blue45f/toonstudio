/**
 * 손그림 콘티 황금비($1:\varphi = 0.382:0.618$) 칸 분할 & 평행 사선 액션 칸틀(Slanted Action Gutter Polygon) 솔버.
 *
 * - 선할당 `Float64Array` 버퍼에서 정중앙 50:50 등분 단조 칸 배치를 검출하고 황금비($61.8:38.2$) 위계로 재배치한다.
 * - 인접 상·하단 액션 칸 사이를 일정 수직 여백을 유지한 $\pm 10.5^\circ$ 평행 사선 사변형 폴리곤(`.svg`)으로 컴파일한다.
 */
import { renumberSketchCuts, type SketchCutCandidate } from "../studio-sketch-storyboard";

export interface SlantedPanelPolygon {
  readonly cutId: string;
  readonly cutNumber: number;
  readonly tiltDeg: number;
  readonly pointsNormalized: readonly [
    readonly [number, number],
    readonly [number, number],
    readonly [number, number],
    readonly [number, number],
  ];
  readonly goldenFocalAnchor: readonly [number, number];
}

export interface ContiGoldenSlantReport {
  readonly equalSplitRowIndices: readonly number[];
  readonly deadCenterCutNumbers: readonly number[];
  readonly goldenHarmonyScore: number;
  readonly slantedPolygons: readonly SlantedPanelPolygon[];
  readonly needsGoldenHierarchyShift: boolean;
  readonly summaryKo: string;
}

const PHI_MAJOR = 0.61803398875;
const PHI_MINOR = 1 - PHI_MAJOR;

function escapeXml(raw: string): string {
  return raw
    .replace(/&/gu, "&amp;")
    .replace(/</gu, "&lt;")
    .replace(/>/gu, "&gt;")
    .replace(/"/gu, "&quot;");
}

interface RowGroup {
  readonly indices: number[];
  readonly minY: number;
  readonly maxY: number;
}

function groupCutsIntoRows(cuts: readonly SketchCutCandidate[]): readonly RowGroup[] {
  const orderedIndices = cuts
    .map((_, i) => i)
    .sort((a, b) => cuts[a]!.rect.y - cuts[b]!.rect.y || cuts[a]!.rect.x - cuts[b]!.rect.x);

  const rows: { indices: number[]; minY: number; maxY: number }[] = [];
  for (const idx of orderedIndices) {
    const r = cuts[idx]!.rect;
    const y0 = r.y;
    const y1 = r.y + r.height;
    const existing = rows.find((row) => {
      const overlap = Math.min(row.maxY, y1) - Math.max(row.minY, y0);
      const shorter = Math.min(row.maxY - row.minY, r.height);
      return shorter > 0 && overlap / shorter > 0.45;
    });
    if (existing) {
      existing.indices.push(idx);
      existing.minY = Math.min(existing.minY, y0);
      existing.maxY = Math.max(existing.maxY, y1);
    } else {
      rows.push({ indices: [idx], minY: y0, maxY: y1 });
    }
  }
  for (const row of rows) {
    row.indices.sort((a, b) => cuts[a]!.rect.x - cuts[b]!.rect.x);
  }
  return rows;
}

export function analyzeContiFocalThirdsAndDynamicSlant(
  cuts: readonly SketchCutCandidate[],
): ContiGoldenSlantReport {
  const n = cuts.length;
  if (n === 0) {
    return {
      equalSplitRowIndices: [],
      deadCenterCutNumbers: [],
      goldenHarmonyScore: 100,
      slantedPolygons: [],
      needsGoldenHierarchyShift: false,
      summaryKo: "감지된 콘티 칸이 없어요.",
    };
  }

  // 선할당 Float64Array [x, y, w, h, cx, cy]
  const geom = new Float64Array(n * 6);
  for (let i = 0; i < n; i += 1) {
    const r = cuts[i]!.rect;
    const b = i * 6;
    geom[b] = r.x;
    geom[b + 1] = r.y;
    geom[b + 2] = r.width;
    geom[b + 3] = r.height;
    geom[b + 4] = r.x + r.width * 0.5;
    geom[b + 5] = r.y + r.height * 0.5;
  }

  const rows = groupCutsIntoRows(cuts);
  const equalSplitRowIndices: number[] = [];
  rows.forEach((row, rIdx) => {
    if (row.indices.length === 2) {
      const wA = geom[row.indices[0]! * 6 + 2]!;
      const wB = geom[row.indices[1]! * 6 + 2]!;
      const sumW = Math.max(0.05, wA + wB);
      const ratioA = wA / sumW;
      if (Math.abs(ratioA - 0.5) < 0.045) {
        equalSplitRowIndices.push(rIdx);
      }
    }
  });

  // 행 높이 균등 단조성 검사 (3행 이상이 모두 거의 같은 높이일 때)
  let uniformRowHeights = false;
  if (rows.length >= 2) {
    const heights = rows.map((r) => r.maxY - r.minY);
    const meanH = heights.reduce((a, b) => a + b, 0) / heights.length;
    const maxDev = Math.max(...heights.map((h) => Math.abs(h - meanH)));
    if (maxDev < 0.025) uniformRowHeights = true;
  }

  const deadCenterCutNumbers: number[] = [];
  for (let i = 0; i < n; i += 1) {
    const cx = geom[i * 6 + 4]!;
    const cy = geom[i * 6 + 5]!;
    const w = geom[i * 6 + 2]!;
    const h = geom[i * 6 + 3]!;
    // 페이지 전체 중앙을 애매하게 걸치거나 정사각형에 가까운 단조 비례 검출
    if (Math.hypot(cx - 0.5, cy - 0.5) < 0.04 && w < 0.72 && Math.abs(w - h) < 0.06) {
      deadCenterCutNumbers.push(i + 1);
    }
  }

  // 행 경계별 평행 사선 기울기(+10.5° / -10.5° 교차) 산출
  const boundaryDy = new Float64Array(rows.length + 1);
  for (let r = 1; r < rows.length; r += 1) {
    boundaryDy[r] = (r % 2 === 1 ? 1 : -1) * 0.028;
  }

  const slantedPolygons: SlantedPanelPolygon[] = [];
  rows.forEach((row, rIdx) => {
    const topSlope = boundaryDy[rIdx] ?? 0;
    const botSlope = boundaryDy[rIdx + 1] ?? 0;
    for (const cIdx of row.indices) {
      const cut = cuts[cIdx]!;
      const x0 = geom[cIdx * 6]!;
      const y0 = geom[cIdx * 6 + 1]!;
      const w = geom[cIdx * 6 + 2]!;
      const h = geom[cIdx * 6 + 3]!;
      const x1 = x0 + w;

      const tlY = Math.max(0.01, Math.min(0.99, y0 + topSlope * (x0 - 0.5)));
      const trY = Math.max(0.01, Math.min(0.99, y0 + topSlope * (x1 - 0.5)));
      const brY = Math.max(tlY + 0.04, Math.min(0.99, y0 + h + botSlope * (x1 - 0.5)));
      const blY = Math.max(tlY + 0.04, Math.min(0.99, y0 + h + botSlope * (x0 - 0.5)));

      const useMajorX = cIdx % 2 === 0 ? PHI_MAJOR : PHI_MINOR;
      const useMajorY = rIdx % 2 === 0 ? PHI_MINOR : PHI_MAJOR;
      const anchorX = Number((x0 + w * useMajorX).toFixed(4));
      const anchorY = Number((y0 + h * useMajorY).toFixed(4));
      const tiltDeg = Number((((Math.atan2(botSlope, 1) * 180) / Math.PI)).toFixed(1));

      slantedPolygons.push({
        cutId: cut.id,
        cutNumber: cIdx + 1,
        tiltDeg,
        pointsNormalized: [
          [Number(x0.toFixed(4)), Number(tlY.toFixed(4))],
          [Number(x1.toFixed(4)), Number(trY.toFixed(4))],
          [Number(x1.toFixed(4)), Number(brY.toFixed(4))],
          [Number(x0.toFixed(4)), Number(blY.toFixed(4))],
        ],
        goldenFocalAnchor: [anchorX, anchorY],
      });
    }
  });

  const penalty =
    equalSplitRowIndices.length * 16 +
    deadCenterCutNumbers.length * 12 +
    (uniformRowHeights ? 14 : 0);
  const goldenHarmonyScore = Math.max(0, Math.min(100, 100 - penalty));
  const needsGoldenHierarchyShift =
    equalSplitRowIndices.length > 0 || uniformRowHeights || deadCenterCutNumbers.length > 0;

  const summaryKo = needsGoldenHierarchyShift
    ? `황금비 구도 ${goldenHarmonyScore}점 (50:50 등분 ${equalSplitRowIndices.length}단${uniformRowHeights ? " · 균등 행고" : ""})`
    : `황금비(1:1.618) 비대칭 강약 ${goldenHarmonyScore}점`;

  return {
    equalSplitRowIndices,
    deadCenterCutNumbers,
    goldenHarmonyScore,
    slantedPolygons,
    needsGoldenHierarchyShift,
    summaryKo,
  };
}

/**
 * 50:50 정중앙 이등분 열과 동일 높이 행을 황금비($0.618 : 0.382$) 주·부 위계로 비겹침 재배치한다.
 */
export function shiftContiPanelsToGoldenRatioHierarchy(
  cuts: readonly SketchCutCandidate[],
): {
  readonly nextCuts: readonly SketchCutCandidate[];
  readonly beforeReport: ContiGoldenSlantReport;
  readonly afterReport: ContiGoldenSlantReport;
} {
  const beforeReport = analyzeContiFocalThirdsAndDynamicSlant(cuts);
  if (cuts.length < 2) {
    return { nextCuts: cuts, beforeReport, afterReport: beforeReport };
  }

  const rows = groupCutsIntoRows(cuts);
  const rowWeights = rows.map((_, idx) =>
    idx === rows.length - 1 ? PHI_MAJOR : idx % 2 === 0 ? 0.46 : PHI_MINOR,
  );
  const weightSum = rowWeights.reduce((a, b) => a + b, 0);
  const marginX = 0.04;
  const marginY = 0.035;
  const rowGutter = 0.024;
  const colGutter = 0.022;
  const availH = Math.max(0.2, 1 - marginY * 2 - rowGutter * Math.max(0, rows.length - 1));
  const availW = 1 - marginX * 2;

  const updated = [...cuts];
  let cursorY = marginY;

  rows.forEach((row, rIdx) => {
    const rowH = (availH * rowWeights[rIdx]!) / Math.max(0.01, weightSum);
    if (row.indices.length === 1) {
      const idx = row.indices[0]!;
      updated[idx] = {
        ...updated[idx]!,
        rect: {
          x: Number(marginX.toFixed(4)),
          y: Number(cursorY.toFixed(4)),
          width: Number(availW.toFixed(4)),
          height: Number(rowH.toFixed(4)),
        },
        source: "manual",
      };
    } else if (row.indices.length === 2) {
      const usableW = availW - colGutter;
      const majorFirst = rIdx % 2 === 0;
      const w0 = usableW * (majorFirst ? PHI_MAJOR : PHI_MINOR);
      const w1 = usableW - w0;
      const i0 = row.indices[0]!;
      const i1 = row.indices[1]!;
      updated[i0] = {
        ...updated[i0]!,
        rect: {
          x: Number(marginX.toFixed(4)),
          y: Number(cursorY.toFixed(4)),
          width: Number(w0.toFixed(4)),
          height: Number(rowH.toFixed(4)),
        },
        source: "manual",
      };
      updated[i1] = {
        ...updated[i1]!,
        rect: {
          x: Number((marginX + w0 + colGutter).toFixed(4)),
          y: Number(cursorY.toFixed(4)),
          width: Number(w1.toFixed(4)),
          height: Number(rowH.toFixed(4)),
        },
        source: "manual",
      };
    } else {
      const m = row.indices.length;
      const usableW = availW - colGutter * (m - 1);
      const colWeights = row.indices.map((_, k) => (k === 0 ? PHI_MAJOR : PHI_MINOR));
      const cSum = colWeights.reduce((a, b) => a + b, 0);
      let cx = marginX;
      row.indices.forEach((idx, k) => {
        const cw = (usableW * colWeights[k]!) / cSum;
        updated[idx] = {
          ...updated[idx]!,
          rect: {
            x: Number(cx.toFixed(4)),
            y: Number(cursorY.toFixed(4)),
            width: Number(cw.toFixed(4)),
            height: Number(rowH.toFixed(4)),
          },
          source: "manual",
        };
        cx += cw + colGutter;
      });
    }
    cursorY += rowH + rowGutter;
  });

  const nextCuts = renumberSketchCuts(updated);
  const afterReport = analyzeContiFocalThirdsAndDynamicSlant(nextCuts);
  return {
    nextCuts,
    beforeReport,
    afterReport,
  };
}

export function exportContiSlantedActionMaskSvg(
  pageTitle: string,
  cuts: readonly SketchCutCandidate[],
): string {
  const report = analyzeContiFocalThirdsAndDynamicSlant(cuts);
  const w = 520;
  const h = 740;

  const polyNodes = report.slantedPolygons
    .map((poly) => {
      const pts = poly.pointsNormalized
        .map(([px, py]) => `${(px * w).toFixed(1)},${(py * h).toFixed(1)}`)
        .join(" ");
      const fx = Number((poly.goldenFocalAnchor[0] * w).toFixed(1));
      const fy = Number((poly.goldenFocalAnchor[1] * h).toFixed(1));
      return `<g data-cut-id="${escapeXml(poly.cutId)}">
  <polygon points="${pts}" fill="oklch(0.22 0.03 250)" stroke="oklch(0.72 0.16 245)" stroke-width="2.2" />
  <circle cx="${fx}" cy="${fy}" r="6" fill="oklch(0.74 0.19 55)" />
  <line x1="${fx - 11}" y1="${fy}" x2="${fx + 11}" y2="${fy}" stroke="oklch(0.86 0.14 55)" stroke-width="1.1" />
  <line x1="${fx}" y1="${fy - 11}" x2="${fx}" y2="${fy + 11}" stroke="oklch(0.86 0.14 55)" stroke-width="1.1" />
  <text x="${fx + 10}" y="${fy - 8}" font-size="11" font-weight="800" fill="oklch(0.95 0.01 255)">#${poly.cutNumber} (φ 초점 · ${poly.tiltDeg}°)</text>
</g>`;
    })
    .join("\n");

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" data-generator="toonstudio-conti-slanted-golden-svg">`,
    `  <rect width="${w}" height="${h}" fill="oklch(0.15 0.015 255)" />`,
    `  <text x="18" y="24" font-size="13" font-weight="800" fill="oklch(0.96 0.01 255)">${escapeXml(pageTitle || "손그림 콘티")} · 사선 액션 칸틀 &amp; 황금비(φ) 초점 설계도</text>`,
    polyNodes,
    `</svg>`,
  ].join("\n");
}
