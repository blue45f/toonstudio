/**
 * 결맞음 만화 펜선 밀도장 -> Zhang-Suen 중심선 세선화 -> 비재귀 Ramer-Douglas-Peucker 단순화 ->
 * 구심 Catmull-Rom(alpha = 0.5) 3차 베지어 SVG(`<path d="M.. C.." />`) 벡터 펜선 트레이서.
 *
 * - 선할당 TypedArray(Uint8Array · Int32Array · Float32Array) 기반으로 동작하며,
 *   원고 확대나 벡터 일러스트 편집기(Live Ink)에서도 깨지지 않는 순수 OKLCH 벡터 선화를 출력한다.
 */
import type { PlotrCutCard, PlotrDocumentState } from "./story-beat-types";
import {
  computeCoherentInkDensityField,
  type CoherentLineArtOptions,
} from "./story-coherent-fdog-lineart";
import {
  buildSyntheticCutRgbaBuffer,
  storyCutLocalEditSource,
} from "./story-cut-canvas-edit-engine";
import { decodePngDataUrlToRgba, type KernelRgbaBuffer } from "./story-png-rgba-decoder";

export interface VectorizedInkSvgResult {
  readonly svgMarkup: string;
  readonly width: number;
  readonly height: number;
  readonly pathCount: number;
  readonly controlPointCount: number;
  readonly inkCoverageRatio: number;
}

const NB_DX = new Int8Array([0, 1, 1, 1, 0, -1, -1, -1]);
const NB_DY = new Int8Array([-1, -1, 0, 1, 1, 1, 0, -1]);

function thinBinaryInkZhangSuen(mask: Uint8Array, w: number, h: number): Uint8Array {
  const img = new Uint8Array(mask);
  const toClear = new Int32Array(w * h);
  for (let iter = 0; iter < 6; iter += 1) {
    let changed = false;
    for (let pass = 0; pass < 2; pass += 1) {
      let clearCount = 0;
      for (let y = 1; y < h - 1; y += 1) {
        const row = y * w;
        for (let x = 1; x < w - 1; x += 1) {
          const idx = row + x;
          if (img[idx] === 0) continue;
          const p2 = img[idx - w] ?? 0;
          const p3 = img[idx - w + 1] ?? 0;
          const p4 = img[idx + 1] ?? 0;
          const p5 = img[idx + w + 1] ?? 0;
          const p6 = img[idx + w] ?? 0;
          const p7 = img[idx + w - 1] ?? 0;
          const p8 = img[idx - 1] ?? 0;
          const p9 = img[idx - w - 1] ?? 0;
          const bSum = p2 + p3 + p4 + p5 + p6 + p7 + p8 + p9;
          if (bSum < 2 || bSum > 6) continue;
          const transitions =
            (p2 === 0 && p3 === 1 ? 1 : 0) +
            (p3 === 0 && p4 === 1 ? 1 : 0) +
            (p4 === 0 && p5 === 1 ? 1 : 0) +
            (p5 === 0 && p6 === 1 ? 1 : 0) +
            (p6 === 0 && p7 === 1 ? 1 : 0) +
            (p7 === 0 && p8 === 1 ? 1 : 0) +
            (p8 === 0 && p9 === 1 ? 1 : 0) +
            (p9 === 0 && p2 === 1 ? 1 : 0);
          if (transitions !== 1) continue;
          if (pass === 0) {
            if (p2 * p4 * p6 !== 0 || p4 * p6 * p8 !== 0) continue;
          } else if (p2 * p4 * p8 !== 0 || p2 * p6 * p8 !== 0) {
            continue;
          }
          toClear[clearCount] = idx;
          clearCount += 1;
        }
      }
      if (clearCount > 0) {
        changed = true;
        for (let i = 0; i < clearCount; i += 1) img[toClear[i]!] = 0;
      }
    }
    if (!changed) break;
  }
  return img;
}

function simplifyPolylineRdp(
  xs: Float32Array,
  ys: Float32Array,
  len: number,
  epsilon: number,
  keepFlags: Uint8Array,
  stack: Int32Array,
): number {
  keepFlags.fill(0, 0, len);
  keepFlags[0] = 1;
  keepFlags[len - 1] = 1;
  let sp = 0;
  stack[sp++] = 0;
  stack[sp++] = len - 1;
  const epsSq = epsilon * epsilon;

  while (sp >= 2) {
    const end = stack[--sp]!;
    const start = stack[--sp]!;
    if (end - start <= 1) continue;
    const ax = xs[start] ?? 0;
    const ay = ys[start] ?? 0;
    const dx = (xs[end] ?? 0) - ax;
    const dy = (ys[end] ?? 0) - ay;
    const denom = dx * dx + dy * dy;
    let maxDistSq = -1;
    let splitIdx = -1;
    for (let i = start + 1; i < end; i += 1) {
      const px = (xs[i] ?? 0) - ax;
      const py = (ys[i] ?? 0) - ay;
      let dSq: number;
      if (denom <= 1e-6) {
        dSq = px * px + py * py;
      } else {
        const t = Math.max(0, Math.min(1, (px * dx + py * dy) / denom));
        const rx = px - t * dx;
        const ry = py - t * dy;
        dSq = rx * rx + ry * ry;
      }
      if (dSq > maxDistSq) {
        maxDistSq = dSq;
        splitIdx = i;
      }
    }
    if (maxDistSq > epsSq && splitIdx > start) {
      keepFlags[splitIdx] = 1;
      stack[sp++] = start;
      stack[sp++] = splitIdx;
      stack[sp++] = splitIdx;
      stack[sp++] = end;
    }
  }
  let kept = 0;
  for (let i = 0; i < len; i += 1) {
    if (keepFlags[i] === 1) {
      xs[kept] = xs[i] ?? 0;
      ys[kept] = ys[i] ?? 0;
      kept += 1;
    }
  }
  return kept;
}

function buildCentripetalBezierPathD(xs: Float32Array, ys: Float32Array, n: number): string {
  if (n < 2) return "";
  if (n === 2) {
    return `M${xs[0]!.toFixed(1)} ${ys[0]!.toFixed(1)} L${xs[1]!.toFixed(1)} ${ys[1]!.toFixed(1)}`;
  }
  const parts: string[] = [`M${xs[0]!.toFixed(1)} ${ys[0]!.toFixed(1)}`];
  for (let i = 0; i < n - 1; i += 1) {
    const i0 = i > 0 ? i - 1 : 0;
    const i1 = i;
    const i2 = i + 1;
    const i3 = i + 2 < n ? i + 2 : n - 1;
    const x0 = xs[i0]!, y0 = ys[i0]!;
    const x1 = xs[i1]!, y1 = ys[i1]!;
    const x2 = xs[i2]!, y2 = ys[i2]!;
    const x3 = xs[i3]!, y3 = ys[i3]!;
    // 구심 매듭 간격 (alpha = 0.5 -> chord^0.5 = (dx^2 + dy^2)^0.25)
    const dt0 = Math.max(0.5, ((x1 - x0) ** 2 + (y1 - y0) ** 2) ** 0.25);
    const dt1 = Math.max(0.5, ((x2 - x1) ** 2 + (y2 - y1) ** 2) ** 0.25);
    const dt2 = Math.max(0.5, ((x3 - x2) ** 2 + (y3 - y2) ** 2) ** 0.25);

    const t1x = ((x1 - x0) / dt0 - (x2 - x0) / (dt0 + dt1) + (x2 - x1) / dt1) * dt1;
    const t1y = ((y1 - y0) / dt0 - (y2 - y0) / (dt0 + dt1) + (y2 - y1) / dt1) * dt1;
    const t2x = ((x2 - x1) / dt1 - (x3 - x1) / (dt1 + dt2) + (x3 - x2) / dt2) * dt1;
    const t2y = ((y2 - y1) / dt1 - (y3 - y1) / (dt1 + dt2) + (y3 - y2) / dt2) * dt1;

    const c1x = x1 + t1x / 3;
    const c1y = y1 + t1y / 3;
    const c2x = x2 - t2x / 3;
    const c2y = y2 - t2y / 3;
    parts.push(`C${c1x.toFixed(1)} ${c1y.toFixed(1)},${c2x.toFixed(1)} ${c2y.toFixed(1)},${x2.toFixed(1)} ${y2.toFixed(1)}`);
  }
  return parts.join(" ");
}

/**
 * 결맞음 펜선 밀도장을 세선화(Zhang-Suen) 및 구심 Catmull-Rom 3차 베지어 경로로 벡터화해 표준 SVG 문서를 생성한다.
 */
export function vectorizeCoherentInkToSvg(
  source: KernelRgbaBuffer,
  options?: CoherentLineArtOptions & { readonly simplifyEpsilonPx?: number },
): VectorizedInkSvgResult {
  const { width: w, height: h } = source;
  const ink = computeCoherentInkDensityField(source, options);
  const count = w * h;
  const binary = new Uint8Array(count);
  let inkPixels = 0;
  for (let i = 0; i < count; i += 1) {
    if ((ink[i] ?? 0) >= 0.34) {
      binary[i] = 1;
      inkPixels += 1;
    }
  }
  const skeleton = thinBinaryInkZhangSuen(binary, w, h);
  const visited = new Uint8Array(count);
  const chainX = new Float32Array(Math.min(count, 4096));
  const chainY = new Float32Array(Math.min(count, 4096));
  const keepFlags = new Uint8Array(chainX.length);
  const rdpStack = new Int32Array(chainX.length * 2);
  const epsilon = Math.max(0.6, options?.simplifyEpsilonPx ?? 1.15);

  const pathElements: string[] = [];
  let totalControlPoints = 0;

  for (let sy = 1; sy < h - 1; sy += 1) {
    for (let sx = 1; sx < w - 1; sx += 1) {
      const startIdx = sy * w + sx;
      if (skeleton[startIdx] === 0 || visited[startIdx] !== 0) continue;
      let cx = sx;
      let cy = sy;
      let len = 0;
      while (len < chainX.length) {
        const cIdx = cy * w + cx;
        visited[cIdx] = 1;
        chainX[len] = cx + 0.5;
        chainY[len] = cy + 0.5;
        len += 1;
        let foundNext = false;
        for (let dir = 0; dir < 8; dir += 1) {
          const nx = cx + (NB_DX[dir] ?? 0);
          const ny = cy + (NB_DY[dir] ?? 0);
          if (nx <= 0 || nx >= w - 1 || ny <= 0 || ny >= h - 1) continue;
          const nIdx = ny * w + nx;
          if (skeleton[nIdx] === 1 && visited[nIdx] === 0) {
            cx = nx;
            cy = ny;
            foundNext = true;
            break;
          }
        }
        if (!foundNext) break;
      }
      if (len < 3) continue;
      const kept = simplifyPolylineRdp(chainX, chainY, len, epsilon, keepFlags, rdpStack);
      if (kept < 2) continue;
      const d = buildCentripetalBezierPathD(chainX, chainY, kept);
      if (!d) continue;
      totalControlPoints += kept;
      pathElements.push(`<path d="${d}" />`);
      if (pathElements.length >= 640) break;
    }
    if (pathElements.length >= 640) break;
  }

  const paperFill = "oklch(0.985 0.004 90)";
  const inkStroke = "oklch(0.21 0.02 260)";
  const svgMarkup = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">`,
    `  <rect width="${w}" height="${h}" fill="${paperFill}" />`,
    `  <g id="LiveInk_CoherentLineArt" fill="none" stroke="${inkStroke}" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round">`,
    ...pathElements.map((el) => `    ${el}`),
    `  </g>`,
    `</svg>`,
  ].join("\n");

  return {
    svgMarkup,
    width: w,
    height: h,
    pathCount: pathElements.length,
    controlPointCount: totalControlPoints,
    inkCoverageRatio: Number((inkPixels / Math.max(1, count)).toFixed(4)),
  };
}

/** 선택 컷의 현재 이미지를 구심 베지어 SVG 벡터 펜선 문서로 추출한다. */
export function vectorizeCutCoherentInkToSvg(
  doc: PlotrDocumentState,
  cut: PlotrCutCard,
): VectorizedInkSvgResult {
  const existing = storyCutLocalEditSource(cut, false);
  const decoded = existing ? decodePngDataUrlToRgba(existing) : null;
  const source = decoded ?? buildSyntheticCutRgbaBuffer(doc, cut, { lineartOnly: false });
  return vectorizeCoherentInkToSvg(source);
}
