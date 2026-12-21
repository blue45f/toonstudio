/**
 * 손그림 러프 콘티 연필 보조선·얼룩 적응형 정화(Integral-Image Local Background Subtraction) 및
 * Zhang-Suen 2-서브이터레이션 위상 보존 1px 중심선 골격화(Medial Axis Thinning) ·
 * Ramer-Douglas-Peucker + 구심 Catmull-Rom(alpha=0.5) 3차 베지어 클린 벡터 선화(.svg) 추출 엔진.
 */
import {
  sketchInkThreshold,
  type SketchCutCandidate,
  type SketchGrayGrid,
} from "../studio-sketch-storyboard";

export interface CleanedContiSketchResult {
  readonly grid: SketchGrayGrid;
  readonly removedSmudgePixels: number;
  readonly preservedInkPixels: number;
  readonly removedSmudgeRatio: number;
}

export interface VectorCenterlinePolyline {
  readonly panelIndex: number | null;
  readonly points: readonly (readonly [number, number])[];
  readonly svgPathD: string;
}

export interface ContiCenterlineVectorResult {
  readonly width: number;
  readonly height: number;
  readonly skeletonPixels: number;
  readonly strokeCount: number;
  readonly polylines: readonly VectorCenterlinePolyline[];
  readonly svgMarkup: string;
}

/**
 * 적분 영상(Summed-Area Table) 기반 국소 종이 배경 추정과 이중 임계 대비 게이트로
 * 옅은 연필 보조선·손자국 얼룩은 백지(255)로 날리고 의도된 먹선 윤곽은 짙게 강화한다.
 */
export function cleanContiSketchPencilSmudges(
  grid: SketchGrayGrid,
  options?: { readonly windowRadiusPx?: number; readonly smudgeContrastFloor?: number },
): CleanedContiSketchResult {
  const w = grid.width;
  const h = grid.height;
  const total = w * h;
  if (w <= 0 || h <= 0 || grid.data.length < total) {
    return { grid, removedSmudgePixels: 0, preservedInkPixels: 0, removedSmudgeRatio: 0 };
  }

  const radius = Math.max(3, Math.min(28, Math.round(options?.windowRadiusPx ?? 9)));
  const contrastFloor = Math.max(10, Math.min(75, Math.round(options?.smudgeContrastFloor ?? 26)));
  const globalInkCutoff = sketchInkThreshold(grid, 55);

  const stride = w + 1;
  const sat = new Float64Array(stride * (h + 1));
  for (let y = 0; y < h; y += 1) {
    let rowSum = 0;
    const srcRow = y * w;
    const satRow = (y + 1) * stride;
    const prevSatRow = y * stride;
    for (let x = 0; x < w; x += 1) {
      rowSum += Math.max(0, Math.min(255, grid.data[srcRow + x] ?? 255));
      sat[satRow + x + 1] = (sat[prevSatRow + x + 1] ?? 0) + rowSum;
    }
  }

  const out = new Uint8Array(total);
  let removedSmudgePixels = 0;
  let preservedInkPixels = 0;

  for (let y = 0; y < h; y += 1) {
    const y0 = Math.max(0, y - radius);
    const y1 = Math.min(h, y + radius + 1);
    const rowTop = y0 * stride;
    const rowBot = y1 * stride;
    const srcRow = y * w;
    for (let x = 0; x < w; x += 1) {
      const x0 = Math.max(0, x - radius);
      const x1 = Math.min(w, x + radius + 1);
      const area = (x1 - x0) * (y1 - y0);
      const sum =
        (sat[rowBot + x1] ?? 0) -
        (sat[rowTop + x1] ?? 0) -
        (sat[rowBot + x0] ?? 0) +
        (sat[rowTop + x0] ?? 0);
      const localBg = sum / Math.max(1, area);
      const val = Math.max(0, Math.min(255, grid.data[srcRow + x] ?? 255));
      const drop = localBg - val;

      if (drop >= contrastFloor && val <= Math.min(232, globalInkCutoff + 14)) {
        const gain = Math.min(1, (drop - contrastFloor * 0.5) / 64);
        out[srcRow + x] = Math.max(12, Math.round(val * (1 - 0.58 * gain)));
        preservedInkPixels += 1;
      } else {
        if (val < 242) removedSmudgePixels += 1;
        out[srcRow + x] = 255;
      }
    }
  }

  const candidateTotal = removedSmudgePixels + preservedInkPixels;
  return {
    grid: { width: w, height: h, data: out },
    removedSmudgePixels,
    preservedInkPixels,
    removedSmudgeRatio:
      candidateTotal > 0 ? Number((removedSmudgePixels / candidateTotal).toFixed(4)) : 0,
  };
}

/**
 * 선할당 `Uint8Array` 버퍼 위에서 Zhang-Suen(1984) 2-서브이터레이션 위상 보존 세선화를 수행해
 * 굵은 러프 먹선을 끊김 없는 1px 폭 8-연결 중심선 골격(`1 = 골격, 0 = 배경`)으로 변환한다.
 */
export function thinInkMaskZhangSuen(
  binaryInkMask: Uint8Array,
  width: number,
  height: number,
  maxIterations = 48,
): Uint8Array {
  const total = width * height;
  const img = new Uint8Array(total);
  for (let y = 1; y < height - 1; y += 1) {
    const row = y * width;
    for (let x = 1; x < width - 1; x += 1) {
      img[row + x] = (binaryInkMask[row + x] ?? 0) !== 0 ? 1 : 0;
    }
  }

  const markers = new Uint8Array(total);
  const maxIter = Math.max(1, Math.min(128, maxIterations));

  for (let iter = 0; iter < maxIter; iter += 1) {
    let changed = 0;
    for (let sub = 0; sub < 2; sub += 1) {
      let markedCount = 0;
      for (let y = 1; y < height - 1; y += 1) {
        const row = y * width;
        const up = row - width;
        const dn = row + width;
        for (let x = 1; x < width - 1; x += 1) {
          const idx = row + x;
          if (img[idx] === 0) continue;

          const p2 = img[up + x] ?? 0;
          const p3 = img[up + x + 1] ?? 0;
          const p4 = img[row + x + 1] ?? 0;
          const p5 = img[dn + x + 1] ?? 0;
          const p6 = img[dn + x] ?? 0;
          const p7 = img[dn + x - 1] ?? 0;
          const p8 = img[row + x - 1] ?? 0;
          const p9 = img[up + x - 1] ?? 0;

          const bSum = p2 + p3 + p4 + p5 + p6 + p7 + p8 + p9;
          if (bSum < 2 || bSum > 6) continue;

          const aTrans =
            (p2 === 0 && p3 === 1 ? 1 : 0) +
            (p3 === 0 && p4 === 1 ? 1 : 0) +
            (p4 === 0 && p5 === 1 ? 1 : 0) +
            (p5 === 0 && p6 === 1 ? 1 : 0) +
            (p6 === 0 && p7 === 1 ? 1 : 0) +
            (p7 === 0 && p8 === 1 ? 1 : 0) +
            (p8 === 0 && p9 === 1 ? 1 : 0) +
            (p9 === 0 && p2 === 1 ? 1 : 0);
          if (aTrans !== 1) continue;

          if (sub === 0 ? p2 * p4 * p6 !== 0 || p4 * p6 * p8 !== 0 : p2 * p4 * p8 !== 0 || p2 * p6 * p8 !== 0) {
            continue;
          }
          markers[idx] = 1;
          markedCount += 1;
        }
      }

      if (markedCount > 0) {
        changed += markedCount;
        for (let i = 0; i < total; i += 1) {
          if (markers[i] !== 0) {
            img[i] = 0;
            markers[i] = 0;
          }
        }
      }
    }
    if (changed === 0) break;
  }
  return img;
}

const NDX = [0, 1, 1, 1, 0, -1, -1, -1] as const;
const NDY = [-1, -1, 0, 1, 1, 1, 0, -1] as const;

function traceSkeletonChains(
  skeleton: Uint8Array,
  width: number,
  height: number,
  minChainPixels: number,
): (readonly [number, number])[][] {
  const visited = new Uint8Array(width * height);
  const degree = new Uint8Array(width * height);

  for (let y = 1; y < height - 1; y += 1) {
    const row = y * width;
    for (let x = 1; x < width - 1; x += 1) {
      if (skeleton[row + x] === 0) continue;
      let deg = 0;
      for (let k = 0; k < 8; k += 1) {
        if (skeleton[(y + (NDY[k] ?? 0)) * width + (x + (NDX[k] ?? 0))] !== 0) deg += 1;
      }
      degree[row + x] = deg;
    }
  }

  const chains: (readonly [number, number])[][] = [];
  const walkFrom = (startX: number, startY: number) => {
    const pts: (readonly [number, number])[] = [[startX, startY]];
    visited[startY * width + startX] = 1;
    let cx = startX;
    let cy = startY;
    let prevDir = 2;
    while (true) {
      let nextX = -1;
      let nextY = -1;
      let chosenDir = prevDir;
      for (let step = 0; step < 8; step += 1) {
        const dir = (prevDir + 7 + step) & 7;
        const nx = cx + (NDX[dir] ?? 0);
        const ny = cy + (NDY[dir] ?? 0);
        if (nx <= 0 || nx >= width - 1 || ny <= 0 || ny >= height - 1) continue;
        const nIdx = ny * width + nx;
        if (skeleton[nIdx] !== 0 && visited[nIdx] === 0) {
          nextX = nx;
          nextY = ny;
          chosenDir = dir;
          break;
        }
      }
      if (nextX < 0) break;
      visited[nextY * width + nextX] = 1;
      pts.push([nextX, nextY]);
      cx = nextX;
      cy = nextY;
      prevDir = chosenDir;
    }
    if (pts.length >= minChainPixels) chains.push(pts);
  };

  for (let pass = 0; pass < 2; pass += 1) {
    for (let y = 1; y < height - 1; y += 1) {
      const row = y * width;
      for (let x = 1; x < width - 1; x += 1) {
        const idx = row + x;
        if (skeleton[idx] === 0 || visited[idx] !== 0) continue;
        if (pass === 0 && degree[idx] !== 1) continue;
        walkFrom(x, y);
      }
    }
  }
  return chains;
}

/** 비재귀 명시적 스택 Ramer-Douglas-Peucker 폴리라인 계단 노이즈 단순화. */
function simplifyPolylineRdp(
  pts: readonly (readonly [number, number])[],
  epsilonPx: number,
): readonly (readonly [number, number])[] {
  const n = pts.length;
  if (n <= 2) return pts;
  const keep = new Uint8Array(n);
  keep[0] = 1;
  keep[n - 1] = 1;
  const stack = new Int32Array(n * 2);
  let sp = 0;
  stack[sp++] = 0;
  stack[sp++] = n - 1;
  const epsSq = epsilonPx * epsilonPx;

  while (sp >= 2) {
    const end = stack[--sp]!;
    const start = stack[--sp]!;
    if (end <= start + 1) continue;
    const [ax, ay] = pts[start]!;
    const [bx, by] = pts[end]!;
    const dx = bx - ax;
    const dy = by - ay;
    const lenSq = dx * dx + dy * dy;

    let maxDistSq = -1;
    let splitIdx = -1;
    for (let i = start + 1; i < end; i += 1) {
      const [px, py] = pts[i]!;
      const t = lenSq <= 1e-9 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
      const projX = ax + t * dx;
      const projY = ay + t * dy;
      const dSq = (px - projX) * (px - projX) + (py - projY) * (py - projY);
      if (dSq > maxDistSq) {
        maxDistSq = dSq;
        splitIdx = i;
      }
    }
    if (maxDistSq > epsSq && splitIdx > start) {
      keep[splitIdx] = 1;
      stack[sp++] = start;
      stack[sp++] = splitIdx;
      stack[sp++] = splitIdx;
      stack[sp++] = end;
    }
  }

  const out: (readonly [number, number])[] = [];
  for (let i = 0; i < n; i += 1) {
    if (keep[i] !== 0) out.push(pts[i]!);
  }
  return out;
}

const fmtCoord = (v: number): string => (Math.round(v * 100) / 100).toString();

function buildCentripetalCubicBezierSvgPath(pts: readonly (readonly [number, number])[]): string {
  if (pts.length === 0) return "";
  const first = pts[0]!;
  if (pts.length === 1) return `M ${fmtCoord(first[0])} ${fmtCoord(first[1])}`;
  if (pts.length === 2) {
    return `M ${fmtCoord(first[0])} ${fmtCoord(first[1])} L ${fmtCoord(pts[1]![0])} ${fmtCoord(pts[1]![1])}`;
  }

  const parts: string[] = [`M ${fmtCoord(first[0])} ${fmtCoord(first[1])}`];
  const n = pts.length;
  for (let i = 0; i < n - 1; i += 1) {
    const p0 = pts[Math.max(0, i - 1)]!;
    const p1 = pts[i]!;
    const p2 = pts[i + 1]!;
    const p3 = pts[Math.min(n - 1, i + 2)]!;
    const dt0 = Math.max(0.25, Math.sqrt(Math.hypot(p1[0] - p0[0], p1[1] - p0[1])));
    const dt1 = Math.max(0.25, Math.sqrt(Math.hypot(p2[0] - p1[0], p2[1] - p1[1])));
    const dt2 = Math.max(0.25, Math.sqrt(Math.hypot(p3[0] - p2[0], p3[1] - p2[1])));

    const t1x = ((p1[0] - p0[0]) / dt0 - (p2[0] - p0[0]) / (dt0 + dt1) + (p2[0] - p1[0]) / dt1) * dt1;
    const t1y = ((p1[1] - p0[1]) / dt0 - (p2[1] - p0[1]) / (dt0 + dt1) + (p2[1] - p1[1]) / dt1) * dt1;
    const t2x = ((p2[0] - p1[0]) / dt1 - (p3[0] - p1[0]) / (dt1 + dt2) + (p3[0] - p2[0]) / dt2) * dt1;
    const t2y = ((p2[1] - p1[1]) / dt1 - (p3[1] - p1[1]) / (dt1 + dt2) + (p3[1] - p2[1]) / dt2) * dt1;

    parts.push(
      `C ${fmtCoord(p1[0] + t1x / 3)} ${fmtCoord(p1[1] + t1y / 3)}, ${fmtCoord(p2[0] - t2x / 3)} ${fmtCoord(p2[1] - t2y / 3)}, ${fmtCoord(p2[0])} ${fmtCoord(p2[1])}`,
    );
  }
  return parts.join(" ");
}

function findContainingPanelIndex(
  pt: readonly [number, number],
  width: number,
  height: number,
  cuts: readonly SketchCutCandidate[],
): number | null {
  const nx = pt[0] / Math.max(1, width);
  const ny = pt[1] / Math.max(1, height);
  for (let i = 0; i < cuts.length; i += 1) {
    const r = cuts[i]!.rect;
    if (nx >= r.x && nx <= r.x + r.width && ny >= r.y && ny <= r.y + r.height) return i + 1;
  }
  return null;
}

/**
 * 손그림 콘티 격자로부터 연필 보조선을 정화한 뒤 Zhang-Suen 1px 중심선 골격 + 구심 Catmull-Rom 3차 베지어 `.svg`를 추출한다.
 */
export function exportContiCenterlineInkSvg(
  grid: SketchGrayGrid,
  cuts: readonly SketchCutCandidate[] = [],
  options?: { readonly cleanSmudgesFirst?: boolean; readonly rdpEpsilonPx?: number; readonly minChainPixels?: number },
): ContiCenterlineVectorResult {
  const baseGrid = options?.cleanSmudgesFirst === false ? grid : cleanContiSketchPencilSmudges(grid).grid;
  const w = Math.max(1, baseGrid.width);
  const h = Math.max(1, baseGrid.height);
  const cutoff = sketchInkThreshold(baseGrid, 52);

  const mask = new Uint8Array(w * h);
  for (let i = 0; i < mask.length; i += 1) {
    mask[i] = (baseGrid.data[i] ?? 255) <= cutoff ? 1 : 0;
  }

  const skeleton = thinInkMaskZhangSuen(mask, w, h);
  let skeletonPixels = 0;
  for (let i = 0; i < skeleton.length; i += 1) skeletonPixels += skeleton[i] ?? 0;

  const rawChains = traceSkeletonChains(skeleton, w, h, Math.max(2, options?.minChainPixels ?? 3));
  const epsilon = Math.max(0.6, options?.rdpEpsilonPx ?? 1.35);

  const polylines: VectorCenterlinePolyline[] = rawChains.map((chain) => {
    const simplified = simplifyPolylineRdp(chain, epsilon);
    const midPt = simplified[Math.floor(simplified.length / 2)] ?? simplified[0]!;
    return {
      panelIndex: findContainingPanelIndex(midPt, w, h, cuts),
      points: simplified,
      svgPathD: buildCentripetalCubicBezierSvgPath(simplified),
    };
  });

  const panelGroups = new Map<string, string[]>();
  for (const line of polylines) {
    if (!line.svgPathD) continue;
    const gid = line.panelIndex !== null ? `panel-${String(line.panelIndex).padStart(2, "0")}` : "panel-unassigned";
    const bucket = panelGroups.get(gid) ?? [];
    bucket.push(`<path d="${line.svgPathD}" />`);
    panelGroups.set(gid, bucket);
  }

  const groupMarkup = Array.from(panelGroups.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(
      ([gid, paths]) =>
        `  <g id="${gid}" fill="none" stroke="oklch(0.18 0.02 260)" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round">\n    ${paths.join("\n    ")}\n  </g>`,
    )
    .join("\n");

  const panelRectOverlay = cuts
    .map(
      (c, idx) =>
        `    <rect id="cut-frame-${idx + 1}" x="${fmtCoord(c.rect.x * w)}" y="${fmtCoord(c.rect.y * h)}" width="${fmtCoord(c.rect.width * w)}" height="${fmtCoord(c.rect.height * h)}" fill="none" stroke="oklch(0.58 0.16 250)" stroke-width="0.9" stroke-dasharray="4 3" />`,
    )
    .join("\n");

  const svgMarkup = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" data-generator="toonstudio-zhang-suen-centerline">`,
    `  <rect width="${w}" height="${h}" fill="white" />`,
    panelRectOverlay ? `  <g id="detected-cut-frames" opacity="0.55">\n${panelRectOverlay}\n  </g>` : "",
    groupMarkup,
    `</svg>\n`,
  ]
    .filter(Boolean)
    .join("\n");

  return { width: w, height: h, skeletonPixels, strokeCount: polylines.length, polylines, svgMarkup };
}
