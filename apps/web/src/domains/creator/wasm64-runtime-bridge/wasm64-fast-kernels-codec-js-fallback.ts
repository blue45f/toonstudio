/** 비가속 환경의 코덱·화질·패치 탐색 순수 함수. 런타임 수명과 로딩은 로더가 소유한다. */
import { validateFastKernelExtDims } from "./wasm64-fast-kernels-ext-js-fallback";

import type { TileSsdPatchMatchResult, YcbcrSsimFastResult } from "./wasm64-fast-kernels-ext-loader";

const CRC32_JS_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let b = 0; b < 8; b += 1) c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[i] = c >>> 0;
  }
  return t;
})();

export function crc32IeeeJs(data: Uint8Array, seedCrc = 0): number {
  let crc = (~seedCrc) >>> 0;
  for (let i = 0; i < data.length; i += 1) crc = ((crc >>> 8) ^ (CRC32_JS_TABLE[(crc ^ data[i]!) & 0xff] ?? 0)) >>> 0;
  return (~crc) >>> 0;
}

export function unfilterPngScanlinesJs(scanlines: Uint8Array, out: Uint8Array, w: number, h: number, bpp: number): number {
  const rowBytes = w * bpp, inStride = rowBytes + 1;
  if (w <= 0 || h <= 0 || bpp <= 0 || scanlines.length < inStride * h || out.length < rowBytes * h) {
    throw new RangeError("PNG 스캔라인 디코딩 입력 길이가 올바르지 않아요.");
  }
  for (let y = 0; y < h; y += 1) {
    const f = scanlines[y * inStride]!;
    const srcOff = y * inStride + 1, dstOff = y * rowBytes, prevOff = (y - 1) * rowBytes;
    if (f > 4) throw new RangeError(`지원하지 않는 PNG 필터 유형: ${String(f)}`);
    for (let x = 0; x < rowBytes; x += 1) {
      const a = x >= bpp ? out[dstOff + x - bpp]! : 0;
      const b = y > 0 ? out[prevOff + x]! : 0;
      const c = y > 0 && x >= bpp ? out[prevOff + x - bpp]! : 0;
      let pred = f === 1 ? a : f === 2 ? b : f === 3 ? (a + b) >> 1 : 0;
      if (f === 4) {
        const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
        pred = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      out[dstOff + x] = (scanlines[srcOff + x]! + pred) & 0xff;
    }
  }
  return rowBytes * h;
}

function channelSsimJs(pA: Float64Array, pB: Float64Array, w: number, h: number, mask: Uint8Array, active: number): { mean: number; wins: number } {
  const ww = Math.min(8, w), wh = Math.min(8, h), sx = Math.max(1, ww >> 1), sy = Math.max(1, wh >> 1);
  const area = ww * wh, denom = Math.max(1, area - 1), c1 = 6.5025, c2 = 58.5225, c3 = 29.26125;
  let sum = 0, wins = 0;
  for (let y0 = 0; y0 <= h - wh; y0 += sy) {
    for (let x0 = 0; x0 <= w - ww; x0 += sx) {
      if (active > 0) {
        let hit = false;
        for (let dy = 0; dy < wh && !hit; dy += 1) for (let dx = 0; dx < ww; dx += 1) if (mask[(y0 + dy) * w + x0 + dx] === 1) { hit = true; break; }
        if (!hit) continue;
      }
      let sa = 0, sb = 0, va = 0, vb = 0, cov = 0;
      for (let dy = 0; dy < wh; dy += 1) for (let dx = 0; dx < ww; dx += 1) { const k = (y0 + dy) * w + x0 + dx; sa += pA[k]!; sb += pB[k]!; }
      const ma = sa / area, mb = sb / area;
      for (let dy = 0; dy < wh; dy += 1) for (let dx = 0; dx < ww; dx += 1) { const k = (y0 + dy) * w + x0 + dx; const da = pA[k]! - ma, db = pB[k]! - mb; va += da * da; vb += db * db; cov += da * db; }
      const siga = Math.sqrt(Math.max(0, va / denom)), sigb = Math.sqrt(Math.max(0, vb / denom));
      const loc = ((2 * ma * mb + c1) / (ma * ma + mb * mb + c1)) * ((2 * siga * sigb + c2) / (va / denom + vb / denom + c2)) * ((cov / denom + c3) / (siga * sigb + c3));
      sum += Math.max(0, Math.min(1, loc));
      wins += 1;
    }
  }
  return { mean: wins === 0 ? 1 : sum / wins, wins };
}

export function ycbcrSsimWindowedJs(rgbaA: Uint8Array | Uint8ClampedArray, rgbaB: Uint8Array | Uint8ClampedArray, w: number, h: number): YcbcrSsimFastResult {
  const n = validateFastKernelExtDims(w, h);
  if (rgbaA.length < n * 4 || rgbaB.length < n * 4) throw new RangeError("SSIM RGBA 버퍼 길이 오류");
  const yA = new Float64Array(n), yB = new Float64Array(n), cbA = new Float64Array(n), cbB = new Float64Array(n), crA = new Float64Array(n), crB = new Float64Array(n), mask = new Uint8Array(n);
  let active = 0, lumaDeltaSum = 0, maxDiff = 0;
  for (let i = 0; i < n; i += 1) {
    const o = i * 4, aa = rgbaA[o + 3]! / 255, ab = rgbaB[o + 3]! / 255;
    if (rgbaA[o + 3]! >= 16 || rgbaB[o + 3]! >= 16) { mask[i] = 1; active += 1; }
    for (let c = 0; c < 4; c += 1) maxDiff = Math.max(maxDiff, Math.abs(rgbaA[o + c]! - rgbaB[o + c]!));
    const ra = rgbaA[o]! * aa + 128 * (1 - aa), ga = rgbaA[o + 1]! * aa + 128 * (1 - aa), ba = rgbaA[o + 2]! * aa + 128 * (1 - aa);
    const rb = rgbaB[o]! * ab + 128 * (1 - ab), gb = rgbaB[o + 1]! * ab + 128 * (1 - ab), bb = rgbaB[o + 2]! * ab + 128 * (1 - ab);
    yA[i] = 0.2126 * ra + 0.7152 * ga + 0.0722 * ba; yB[i] = 0.2126 * rb + 0.7152 * gb + 0.0722 * bb;
    cbA[i] = Math.max(0, Math.min(255, 128 - 0.1146 * ra - 0.3854 * ga + 0.5 * ba));
    cbB[i] = Math.max(0, Math.min(255, 128 - 0.1146 * rb - 0.3854 * gb + 0.5 * bb));
    crA[i] = Math.max(0, Math.min(255, 128 + 0.5 * ra - 0.4542 * ga - 0.0458 * ba));
    crB[i] = Math.max(0, Math.min(255, 128 + 0.5 * rb - 0.4542 * gb - 0.0458 * bb));
    lumaDeltaSum += Math.abs(yA[i]! - yB[i]!);
  }
  const yR = channelSsimJs(yA, yB, w, h, mask, active);
  const cbR = channelSsimJs(cbA, cbB, w, h, mask, active);
  const crR = channelSsimJs(crA, crB, w, h, mask, active);
  return { ssim: Math.max(0, Math.min(1, 0.8 * yR.mean + 0.1 * (cbR.mean + crR.mean))), meanLumaDelta: lumaDeltaSum / n, maxChannelDiff: maxDiff, windowCount: yR.wins, backend: "js" };
}

export function tileSsdInpaintMatchJs(rgba: Uint8Array | Uint8ClampedArray, mask: Uint8Array, w: number, h: number, tx: number, ty: number, pr: number, sr: number): TileSsdPatchMatchResult {
  const n = validateFastKernelExtDims(w, h);
  if (rgba.length < n * 4 || mask.length < n) throw new RangeError("패치 탐색 버퍼 길이 오류");
  const offs: Array<[number, number]> = [];
  for (let dy = -pr; dy <= pr; dy += 1) for (let dx = -pr; dx <= pr; dx += 1) {
    const px = tx + dx, py = ty + dy;
    if (px >= 0 && px < w && py >= 0 && py < h && mask[py * w + px] === 0) offs.push([dx, dy]);
  }
  let bestSsd = Infinity, bestDist = Infinity, bx = -1, by = -1;
  for (let cy = Math.max(pr, ty - sr); cy <= Math.min(h - 1 - pr, ty + sr); cy += 1) {
    for (let cx = Math.max(pr, tx - sr); cx <= Math.min(w - 1 - pr, tx + sr); cx += 1) {
      if (cx === tx && cy === ty) continue;
      let hole = false;
      for (let py = cy - pr; py <= cy + pr && !hole; py += 1) for (let px = cx - pr; px <= cx + pr; px += 1) if (mask[py * w + px]! > 0) { hole = true; break; }
      if (hole) continue;
      let ssd = 0;
      for (const [dx, dy] of offs) {
        const ti = ((ty + dy) * w + tx + dx) * 4, ci = ((cy + dy) * w + cx + dx) * 4;
        const dr = rgba[ti]! - rgba[ci]!, dg = rgba[ti + 1]! - rgba[ci + 1]!, db = rgba[ti + 2]! - rgba[ci + 2]!;
        ssd += dr * dr + dg * dg + db * db;
        if (ssd > bestSsd) break;
      }
      const d2 = (cx - tx) ** 2 + (cy - ty) ** 2;
      if (ssd < bestSsd || (ssd === bestSsd && d2 < bestDist)) { bestSsd = ssd; bestDist = d2; bx = cx; by = cy; }
    }
  }
  return { found: bx >= 0 && by >= 0, bestX: bx, bestY: by, backend: "js" };
}

