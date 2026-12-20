/**
 * 대용량 무손실 PNG(최대 4096px) 동기 인코더 및
 * C1 Smooth-Boolean Union SDF(Signed Distance Field) 말풍선 + 화자 꼬리 안티앨리어싱 래스터 커널.
 */
import type { PlotrCameraSide } from "./story-beat-types";

export const MAX_LARGE_PNG_DIM = 4096;
export const MAX_LARGE_PNG_PIXELS = 6_291_456;

const CRC_TABLE: Uint32Array = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    c = (CRC_TABLE[(c ^ (bytes[i] ?? 0)) & 0xff] ?? 0) ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function adler32(bytes: Uint8Array): number {
  let a = 1;
  let b = 0;
  for (let i = 0; i < bytes.length; i += 1) {
    a = (a + (bytes[i] ?? 0)) % 65521;
    b = (b + a) % 65521;
  }
  return ((b << 16) | a) >>> 0;
}

function writeU32BE(buf: Uint8Array, offset: number, val: number): void {
  buf[offset] = (val >>> 24) & 0xff;
  buf[offset + 1] = (val >>> 16) & 0xff;
  buf[offset + 2] = (val >>> 8) & 0xff;
  buf[offset + 3] = val & 0xff;
}

function makeChunk(typeAscii: string, payload: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + payload.length);
  writeU32BE(out, 0, payload.length);
  for (let i = 0; i < 4; i += 1) out[4 + i] = typeAscii.charCodeAt(i);
  out.set(payload, 8);
  writeU32BE(out, 8 + payload.length, crc32(out.subarray(4, 8 + payload.length)));
  return out;
}

/**
 * 최대 4096px 세로 웹툰 원고 및 콘택트 시트 RGBA 버퍼를 표준 무손실 PNG DataURL로 인코딩한다.
 */
export function encodeLargeRgbaToPngDataUrl(
  width: number,
  height: number,
  rgbaPixels: Uint8Array,
): string {
  const w = Math.max(1, Math.min(MAX_LARGE_PNG_DIM, Math.round(width)));
  const h = Math.max(1, Math.min(MAX_LARGE_PNG_DIM, Math.round(height)));
  if (w * h > MAX_LARGE_PNG_PIXELS) {
    throw new RangeError("원고 합성 해상도가 안전 메모리 상한을 초과했어요.");
  }

  const stride = 1 + w * 4;
  const scanlines = new Uint8Array(h * stride);
  for (let y = 0; y < h; y += 1) {
    const rowOff = y * stride;
    scanlines[rowOff] = 0;
    const srcStart = y * w * 4;
    const srcEnd = Math.min(rgbaPixels.length, srcStart + w * 4);
    if (srcEnd > srcStart) scanlines.set(rgbaPixels.subarray(srcStart, srcEnd), rowOff + 1);
  }

  const blockCount = Math.max(1, Math.ceil(scanlines.length / 65535));
  const zlibData = new Uint8Array(2 + scanlines.length + blockCount * 5 + 4);
  zlibData[0] = 0x78;
  zlibData[1] = 0x01;
  let zPos = 2;
  let cursor = 0;
  while (cursor < scanlines.length) {
    const len = Math.min(65535, scanlines.length - cursor);
    const isLast = cursor + len >= scanlines.length ? 1 : 0;
    const nlen = (~len) & 0xffff;
    zlibData[zPos] = isLast;
    zlibData[zPos + 1] = len & 0xff;
    zlibData[zPos + 2] = (len >>> 8) & 0xff;
    zlibData[zPos + 3] = nlen & 0xff;
    zlibData[zPos + 4] = (nlen >>> 8) & 0xff;
    zPos += 5;
    zlibData.set(scanlines.subarray(cursor, cursor + len), zPos);
    zPos += len;
    cursor += len;
  }
  writeU32BE(zlibData, zPos, adler32(scanlines));
  const trimmedZlib = zlibData.subarray(0, zPos + 4);

  const ihdr = new Uint8Array(13);
  writeU32BE(ihdr, 0, w);
  writeU32BE(ihdr, 4, h);
  ihdr[8] = 8;
  ihdr[9] = 6;

  const sig = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const cIhdr = makeChunk("IHDR", ihdr);
  const cIdat = makeChunk("IDAT", trimmedZlib);
  const cIend = makeChunk("IEND", new Uint8Array(0));
  const full = new Uint8Array(sig.length + cIhdr.length + cIdat.length + cIend.length);
  full.set(sig, 0);
  full.set(cIhdr, sig.length);
  full.set(cIdat, sig.length + cIhdr.length);
  full.set(cIend, sig.length + cIhdr.length + cIdat.length);

  let binary = "";
  const step = 0x4000;
  for (let off = 0; off < full.length; off += step) {
    const slice = full.subarray(off, Math.min(full.length, off + step));
    for (let i = 0; i < slice.length; i += 1) binary += String.fromCharCode(slice[i] ?? 0);
  }
  return `data:image/png;base64,${btoa(binary)}`;
}

function sdfRoundedBox(px: number, py: number, cx: number, cy: number, hx: number, hy: number, r: number): number {
  const qx = Math.abs(px - cx) - (hx - r);
  const qy = Math.abs(py - cy) - (hy - r);
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}

function sdfTriangle2D(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
): number {
  const e0x = bx - ax;
  const e0y = by - ay;
  const e1x = cx - bx;
  const e1y = cy - by;
  const e2x = ax - cx;
  const e2y = ay - cy;
  const v0x = px - ax;
  const v0y = py - ay;
  const v1x = px - bx;
  const v1y = py - by;
  const v2x = px - cx;
  const v2y = py - cy;

  const t0 = Math.max(0, Math.min(1, (v0x * e0x + v0y * e0y) / Math.max(1e-6, e0x * e0x + e0y * e0y)));
  const t1 = Math.max(0, Math.min(1, (v1x * e1x + v1y * e1y) / Math.max(1e-6, e1x * e1x + e1y * e1y)));
  const t2 = Math.max(0, Math.min(1, (v2x * e2x + v2y * e2y) / Math.max(1e-6, e2x * e2x + e2y * e2y)));

  const d0 = (v0x - e0x * t0) ** 2 + (v0y - e0y * t0) ** 2;
  const d1 = (v1x - e1x * t1) ** 2 + (v1y - e1y * t1) ** 2;
  const d2 = (v2x - e2x * t2) ** 2 + (v2y - e2y * t2) ** 2;

  const s = Math.sign(e0x * e2y - e0y * e2x);
  const minSign = Math.sign(
    Math.min(s * (v0x * e0y - v0y * e0x), s * (v1x * e1y - v1y * e1x), s * (v2x * e2y - v2y * e2x)),
  );
  return -Math.sqrt(Math.min(d0, d1, d2)) * (minSign >= 0 ? 1 : -1);
}

function smoothUnionSdf(d1: number, d2: number, k: number): number {
  const h = Math.max(0, Math.min(1, 0.5 + (0.5 * (d2 - d1)) / Math.max(1e-5, k)));
  return d2 * (1 - h) + d1 * h - k * h * (1 - h);
}

export interface SpeechBalloonDrawSpec {
  readonly centerX: number;
  readonly centerY: number;
  readonly halfW: number;
  readonly halfH: number;
  readonly kind: "speech" | "narration";
  readonly tailDirection: PlotrCameraSide;
  readonly charCount: number;
  readonly lineCount?: number;
}

/**
 * 둥근 캡슐 본체 + 화자 지향 꼬리의 C1 Smooth-Union SDF 말풍선과 대사 리듬 바를 RGBA 레이어에 합성한다.
 */
export function rasterizeSdfSpeechBalloonOnRgba(
  targetRgba: Uint8Array | Uint8ClampedArray,
  canvasWidth: number,
  canvasHeight: number,
  spec: SpeechBalloonDrawSpec,
): void {
  const { centerX, centerY, halfW, halfH, kind, tailDirection, charCount } = spec;
  const cornerR = kind === "narration" ? Math.min(6, halfH * 0.35) : Math.min(halfW, halfH) * 0.88;
  const tailLen = kind === "narration" ? 0 : Math.max(8, Math.round(halfH * 0.58));
  const tailBaseX =
    tailDirection === "left" ? centerX - halfW * 0.28 : tailDirection === "right" ? centerX + halfW * 0.28 : centerX;
  const tailTipX =
    tailDirection === "left" ? tailBaseX - halfW * 0.24 : tailDirection === "right" ? tailBaseX + halfW * 0.24 : tailBaseX;
  const tailBaseY = centerY + halfH - 2;
  const tailTipY = centerY + halfH + tailLen;
  const tailHalfBase = Math.max(5, halfW * 0.14);

  const minX = Math.max(0, Math.floor(centerX - halfW - 6));
  const maxX = Math.min(canvasWidth - 1, Math.ceil(centerX + halfW + 6));
  const minY = Math.max(0, Math.floor(centerY - halfH - 6));
  const maxY = Math.min(canvasHeight - 1, Math.ceil(tailTipY + 6));

  const borderPx = 1.65;
  for (let y = minY; y <= maxY; y += 1) {
    for (let x = minX; x <= maxX; x += 1) {
      const dBody = sdfRoundedBox(x, y, centerX, centerY, halfW, halfH, cornerR);
      const d =
        kind === "speech"
          ? smoothUnionSdf(
              dBody,
              sdfTriangle2D(
                x,
                y,
                tailBaseX - tailHalfBase,
                tailBaseY,
                tailBaseX + tailHalfBase,
                tailBaseY,
                tailTipX,
                tailTipY,
              ),
              3.2,
            )
          : dBody;
      if (d > borderPx + 0.8) continue;

      const cov = Math.max(0, Math.min(1, borderPx + 0.5 - d));
      const isStroke = d >= -borderPx;
      const srcR = isStroke ? 20 : kind === "narration" ? 244 : 252;
      const srcG = isStroke ? 24 : kind === "narration" ? 245 : 252;
      const srcB = isStroke ? 34 : kind === "narration" ? 250 : 254;

      const p = (y * canvasWidth + x) * 4;
      const dstA = (targetRgba[p + 3] ?? 0) / 255;
      const outA = cov + dstA * (1 - cov);
      if (outA <= 1e-4) continue;
      targetRgba[p] = Math.round((srcR * cov + (targetRgba[p] ?? 0) * dstA * (1 - cov)) / outA);
      targetRgba[p + 1] = Math.round((srcG * cov + (targetRgba[p + 1] ?? 0) * dstA * (1 - cov)) / outA);
      targetRgba[p + 2] = Math.round((srcB * cov + (targetRgba[p + 2] ?? 0) * dstA * (1 - cov)) / outA);
      targetRgba[p + 3] = Math.round(outA * 255);
    }
  }

  const lineCount = Math.max(1, Math.min(4, spec.lineCount ?? (charCount > 22 ? 2 : 1)));
  const barHalfW = Math.max(8, Math.round(halfW * Math.min(0.68, 0.24 + charCount * 0.014)));
  const lineStep = Math.max(5, Math.min(8, Math.floor((halfH * 1.25) / Math.max(1, lineCount))));
  for (let ln = 0; ln < lineCount; ln += 1) {
    const offsetIdx = ln - (lineCount - 1) * 0.5;
    const ly = Math.round(centerY + offsetIdx * lineStep);
    const diamondFactor =
      lineCount >= 3 && (ln === 0 || ln === lineCount - 1)
        ? 0.78
        : ln === lineCount - 1 && lineCount === 2
          ? 0.76
          : 1;
    const lw = Math.max(6, Math.round(barHalfW * diamondFactor));
    const x0 = Math.max(0, Math.round(centerX - lw));
    const x1 = Math.min(canvasWidth - 1, Math.round(centerX + lw));
    for (let y = Math.max(0, ly - 1); y <= Math.min(canvasHeight - 1, ly + 1); y += 1) {
      for (let x = x0; x <= x1; x += 1) {
        if ((x - x0) % 7 === 6) continue;
        const p = (y * canvasWidth + x) * 4;
        targetRgba[p] = 24;
        targetRgba[p + 1] = 28;
        targetRgba[p + 2] = 40;
        targetRgba[p + 3] = 235;
      }
    }
  }
}
