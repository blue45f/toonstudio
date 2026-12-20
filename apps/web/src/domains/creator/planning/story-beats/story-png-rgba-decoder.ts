/**
 * 온디바이스 동기 PNG(RFC 1951 무압축·고정/동적 허프만 Deflate + PNG 5종 행 필터) RGBA 디코더.
 *
 * - 외부 비동기 코덱 대기 없이 `data:image/png;base64,...` 원본 손그림·생성 이미지를
 *   동기 `Uint8Array` RGBA 버퍼로 즉시 복원해 실제 픽셀 위에서 채색·인페인팅·배경 분리를 수행한다.
 */

import { STORY_LOCAL_PNG_MAX_DIMENSION } from "./story-local-conti-png-limits";

export interface KernelRgbaBuffer {
  readonly width: number;
  readonly height: number;
  readonly pixels: Uint8Array;
}

const PNG_SIG = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
const CL_ORDER = new Uint8Array([16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15]);
const LEN_BASE = new Uint16Array([
  3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31,
  35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258,
]);
const LEN_EXTRA = new Uint8Array([
  0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2,
  3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0,
]);
const DIST_BASE = new Uint16Array([
  1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193,
  257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577,
]);
const DIST_EXTRA = new Uint8Array([
  0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6,
  7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13,
]);

interface HuffTable {
  readonly counts: Int32Array;
  readonly symbols: Int32Array;
}

function buildHuffman(lengths: Uint8Array, numSymbols: number): HuffTable {
  const counts = new Int32Array(16);
  for (let i = 0; i < numSymbols; i += 1) {
    const len = lengths[i] ?? 0;
    if (len > 0 && len <= 15) counts[len] = (counts[len] ?? 0) + 1;
  }
  const offsets = new Int32Array(16);
  let total = 0;
  for (let len = 1; len <= 15; len += 1) {
    offsets[len] = total;
    total += counts[len] ?? 0;
  }
  const symbols = new Int32Array(Math.max(1, total));
  for (let sym = 0; sym < numSymbols; sym += 1) {
    const len = lengths[sym] ?? 0;
    if (len > 0 && len <= 15) {
      const idx = offsets[len] ?? 0;
      symbols[idx] = sym;
      offsets[len] = idx + 1;
    }
  }
  return { counts, symbols };
}

const FIXED_LIT_TABLE: HuffTable = (() => {
  const lens = new Uint8Array(288);
  lens.fill(8, 0, 144);
  lens.fill(9, 144, 256);
  lens.fill(7, 256, 280);
  lens.fill(8, 280, 288);
  return buildHuffman(lens, 288);
})();

const FIXED_DIST_TABLE: HuffTable = (() => {
  const lens = new Uint8Array(32);
  lens.fill(5);
  return buildHuffman(lens, 32);
})();

function inflateZlibBounded(zlibBytes: Uint8Array, expectedLen: number): Uint8Array | null {
  if (zlibBytes.length < 6) return null;
  const cmf = zlibBytes[0] ?? 0;
  const flg = zlibBytes[1] ?? 0;
  if ((cmf & 0x0f) !== 8 || ((cmf << 8) + flg) % 31 !== 0) return null;

  let pos = (flg & 0x20) !== 0 ? 6 : 2;
  const out = new Uint8Array(expectedLen);
  let outPos = 0;
  let bitBuf = 0;
  let bitCnt = 0;

  const readBits = (n: number): number => {
    while (bitCnt < n) {
      if (pos >= zlibBytes.length) throw new RangeError("Unexpected zlib EOF");
      bitBuf |= (zlibBytes[pos] ?? 0) << bitCnt;
      pos += 1;
      bitCnt += 8;
    }
    const val = bitBuf & ((1 << n) - 1);
    bitBuf >>>= n;
    bitCnt -= n;
    return val;
  };

  const decodeSym = (table: HuffTable): number => {
    let code = 0;
    let first = 0;
    let index = 0;
    for (let len = 1; len <= 15; len += 1) {
      code |= readBits(1);
      const count = table.counts[len] ?? 0;
      if (code - count < first) return table.symbols[index + (code - first)] ?? 0;
      index += count;
      first = (first + count) << 1;
      code <<= 1;
    }
    throw new RangeError("Invalid Huffman code");
  };

  try {
    let isFinal = 0;
    while (isFinal === 0) {
      isFinal = readBits(1);
      const btype = readBits(2);
      if (btype === 0) {
        bitBuf = 0;
        bitCnt = 0;
        if (pos + 4 > zlibBytes.length) return null;
        const len = (zlibBytes[pos] ?? 0) | ((zlibBytes[pos + 1] ?? 0) << 8);
        const nlen = (zlibBytes[pos + 2] ?? 0) | ((zlibBytes[pos + 3] ?? 0) << 8);
        pos += 4;
        if ((len ^ 0xffff) !== nlen || pos + len > zlibBytes.length || outPos + len > expectedLen) return null;
        out.set(zlibBytes.subarray(pos, pos + len), outPos);
        pos += len;
        outPos += len;
      } else if (btype === 1 || btype === 2) {
        let litTable = FIXED_LIT_TABLE;
        let distTable = FIXED_DIST_TABLE;
        if (btype === 2) {
          const hlit = readBits(5) + 257;
          const hdist = readBits(5) + 1;
          const hclen = readBits(4) + 4;
          const clLens = new Uint8Array(19);
          for (let i = 0; i < hclen; i += 1) clLens[CL_ORDER[i] ?? 0] = readBits(3);
          const clTable = buildHuffman(clLens, 19);
          const allLens = new Uint8Array(hlit + hdist);
          let idx = 0;
          while (idx < hlit + hdist) {
            const sym = decodeSym(clTable);
            if (sym < 16) {
              allLens[idx] = sym;
              idx += 1;
            } else {
              const prev = sym === 16 ? (idx > 0 ? (allLens[idx - 1] ?? 0) : 0) : 0;
              const rep = sym === 16 ? 3 + readBits(2) : sym === 17 ? 3 + readBits(3) : 11 + readBits(7);
              for (let r = 0; r < rep && idx < hlit + hdist; r += 1) {
                allLens[idx] = prev;
                idx += 1;
              }
            }
          }
          litTable = buildHuffman(allLens.subarray(0, hlit), hlit);
          distTable = buildHuffman(allLens.subarray(hlit), hdist);
        }
        for (;;) {
          const sym = decodeSym(litTable);
          if (sym === 256) break;
          if (sym < 256) {
            if (outPos >= expectedLen) return null;
            out[outPos] = sym;
            outPos += 1;
          } else {
            const lIdx = sym - 257;
            if (lIdx < 0 || lIdx >= LEN_BASE.length) return null;
            const length = (LEN_BASE[lIdx] ?? 3) + readBits(LEN_EXTRA[lIdx] ?? 0);
            const dSym = decodeSym(distTable);
            if (dSym < 0 || dSym >= DIST_BASE.length) return null;
            const dist = (DIST_BASE[dSym] ?? 1) + readBits(DIST_EXTRA[dSym] ?? 0);
            if (dist > outPos || outPos + length > expectedLen) return null;
            for (let k = 0; k < length; k += 1) {
              out[outPos] = out[outPos - dist] ?? 0;
              outPos += 1;
            }
          }
        }
      } else {
        return null;
      }
    }
  } catch {
    return null;
  }
  return outPos === expectedLen ? out : null;
}

function paethPredictor(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  return pb <= pc ? b : c;
}

/**
 * 표준 8비트 PNG DataURL(`data:image/png;base64,...`)을 동기 RGBA 버퍼로 디코딩한다.
 */
export function decodePngDataUrlToRgba(
  dataUrl: string | undefined | null,
  maxDimension = STORY_LOCAL_PNG_MAX_DIMENSION,
): KernelRgbaBuffer | null {
  if (!dataUrl || !dataUrl.startsWith("data:image/png;base64,")) return null;
  let bytes: Uint8Array;
  try {
    const bin = atob(dataUrl.slice("data:image/png;base64,".length).trim());
    bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
  } catch {
    return null;
  }
  if (bytes.length < 33) return null;
  for (let i = 0; i < 8; i += 1) {
    if (bytes[i] !== PNG_SIG[i]) return null;
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  let interlace = 0;
  const idatParts: Uint8Array[] = [];
  let idatTotal = 0;
  let offset = 8;

  while (offset + 12 <= bytes.length) {
    const len = view.getUint32(offset);
    const chunkEnd = offset + 12 + len;
    if (chunkEnd > bytes.length) return null;
    const type = String.fromCharCode(
      bytes[offset + 4] ?? 0,
      bytes[offset + 5] ?? 0,
      bytes[offset + 6] ?? 0,
      bytes[offset + 7] ?? 0,
    );
    if (type === "IHDR" && len === 13) {
      width = view.getUint32(offset + 8);
      height = view.getUint32(offset + 12);
      bitDepth = bytes[offset + 16] ?? 0;
      colorType = bytes[offset + 17] ?? 0;
      interlace = bytes[offset + 20] ?? 0;
    } else if (type === "tRNS") {
      // This decoder does not implement keyed transparency. Do not flatten it to opaque.
      return null;
    } else if (type === "IDAT") {
      idatParts.push(bytes.subarray(offset + 8, offset + 8 + len));
      idatTotal += len;
    } else if (type === "IEND") {
      break;
    }
    offset = chunkEnd;
  }

  if (
    width < 1 ||
    height < 1 ||
    width > maxDimension ||
    height > maxDimension ||
    width * height > maxDimension * maxDimension ||
    bitDepth !== 8 ||
    interlace !== 0 ||
    idatTotal === 0
  ) {
    return null;
  }

  const channels = colorType === 6 ? 4 : colorType === 2 ? 3 : colorType === 4 ? 2 : colorType === 0 ? 1 : 0;
  if (channels === 0) return null;

  const zlibStream = new Uint8Array(idatTotal);
  let zCursor = 0;
  for (const part of idatParts) {
    zlibStream.set(part, zCursor);
    zCursor += part.length;
  }

  const rowBytes = width * channels;
  const raw = inflateZlibBounded(zlibStream, height * (1 + rowBytes));
  if (!raw) return null;

  const prevRow = new Uint8Array(rowBytes);
  const currRow = new Uint8Array(rowBytes);
  const rgba = new Uint8Array(width * height * 4);

  for (let y = 0; y < height; y += 1) {
    const rowStart = y * (1 + rowBytes);
    const filter = raw[rowStart] ?? 0;
    for (let i = 0; i < rowBytes; i += 1) {
      const xb = raw[rowStart + 1 + i] ?? 0;
      const left = i >= channels ? (currRow[i - channels] ?? 0) : 0;
      const up = prevRow[i] ?? 0;
      const upLeft = i >= channels ? (prevRow[i - channels] ?? 0) : 0;
      if (filter === 0) currRow[i] = xb;
      else if (filter === 1) currRow[i] = (xb + left) & 0xff;
      else if (filter === 2) currRow[i] = (xb + up) & 0xff;
      else if (filter === 3) currRow[i] = (xb + ((left + up) >>> 1)) & 0xff;
      else if (filter === 4) currRow[i] = (xb + paethPredictor(left, up, upLeft)) & 0xff;
      else return null;
    }
    for (let x = 0; x < width; x += 1) {
      const dst = (y * width + x) * 4;
      const src = x * channels;
      if (channels === 4) {
        rgba[dst] = currRow[src] ?? 0;
        rgba[dst + 1] = currRow[src + 1] ?? 0;
        rgba[dst + 2] = currRow[src + 2] ?? 0;
        rgba[dst + 3] = currRow[src + 3] ?? 255;
      } else if (channels === 3) {
        rgba[dst] = currRow[src] ?? 0;
        rgba[dst + 1] = currRow[src + 1] ?? 0;
        rgba[dst + 2] = currRow[src + 2] ?? 0;
        rgba[dst + 3] = 255;
      } else {
        const g = currRow[src] ?? 0;
        rgba[dst] = g;
        rgba[dst + 1] = g;
        rgba[dst + 2] = g;
        rgba[dst + 3] = channels === 2 ? (currRow[src + 1] ?? 255) : 255;
      }
    }
    prevRow.set(currRow);
  }
  return { width, height, pixels: rgba };
}
