/**
 * 8×8 블록 2D-DCT · QIM 픽셀 코덱, R·G 채널 강인 지각 해시(dHash), 키 기반 블록·슬롯 순열,
 * 수정 블록 Blue 채널 PSNR 계측기(희석 방지).
 */

import { serializeCanonicalFields, sha256Bytes, sha256Hex } from "./hmac-sha256-primitives";

export const STEGO_BLOCK_SIZE = 8;
const QIM_STEP = 8;

const MID_FREQ_SLOTS: readonly (readonly [number, number])[] = [
  [1, 3], [2, 2], [3, 1], [1, 4], [2, 3], [3, 2], [4, 1], [2, 4],
];

const DCT_MATRIX: readonly (readonly number[])[] = (() => {
  const rows: number[][] = [];
  for (let u = 0; u < 8; u += 1) {
    const alpha = u === 0 ? Math.SQRT1_2 / 2 : 0.5;
    const row: number[] = [];
    for (let x = 0; x < 8; x += 1) row.push(alpha * Math.cos(((2 * x + 1) * u * Math.PI) / 16));
    rows.push(row);
  }
  return rows;
})();

export function computeCrc16Ccitt(bytes: Uint8Array, length: number): number {
  let crc = 0xffff;
  for (let i = 0; i < length; i += 1) {
    crc ^= bytes[i] << 8;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc & 0x8000) !== 0 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
  }
  return crc;
}

/** Blue 채널 임베딩에 100% 불변인 R·G 채널 강인 지각 해시(수평·수직 dHash + 거친 RG 분포)를 산출한다. */
export function computeRgPerceptualHashHex(rgba: Uint8ClampedArray, width: number, height: number): string {
  const sampleGrid = (cols: number, rows: number): Float64Array => {
    const grid = new Float64Array(cols * rows);
    for (let gy = 0; gy < rows; gy += 1) {
      const y0 = Math.floor((gy * height) / rows);
      const y1 = Math.max(y0 + 1, Math.floor(((gy + 1) * height) / rows));
      for (let gx = 0; gx < cols; gx += 1) {
        const x0 = Math.floor((gx * width) / cols);
        const x1 = Math.max(x0 + 1, Math.floor(((gx + 1) * width) / cols));
        let sum = 0; let count = 0;
        for (let y = y0; y < y1; y += 1) {
          const rowBase = y * width;
          for (let x = x0; x < x1; x += 1) {
            const p = (rowBase + x) * 4;
            sum += rgba[p] * 0.35 + rgba[p + 1] * 0.65;
            count += 1;
          }
        }
        grid[gy * cols + gx] = count > 0 ? sum / count : 0;
      }
    }
    return grid;
  };

  const hGrid = sampleGrid(9, 8);
  let hBits = "";
  for (let y = 0; y < 8; y += 1) {
    for (let x = 0; x < 8; x += 1) hBits += hGrid[y * 9 + x] > hGrid[y * 9 + x + 1] ? "1" : "0";
  }
  const vGrid = sampleGrid(8, 9);
  let vBits = "";
  for (let y = 0; y < 8; y += 1) {
    for (let x = 0; x < 8; x += 1) vBits += vGrid[y * 8 + x] > vGrid[(y + 1) * 8 + x] ? "1" : "0";
  }

  const tileBuckets: number[] = [];
  for (let ty = 0; ty < 4; ty += 1) {
    const y0 = Math.floor((ty * height) / 4);
    const y1 = Math.max(y0 + 1, Math.floor(((ty + 1) * height) / 4));
    for (let tx = 0; tx < 4; tx += 1) {
      const x0 = Math.floor((tx * width) / 4);
      const x1 = Math.max(x0 + 1, Math.floor(((tx + 1) * width) / 4));
      let rSum = 0; let gSum = 0; let count = 0;
      for (let y = y0; y < y1; y += 1) {
        const rowBase = y * width;
        for (let x = x0; x < x1; x += 1) {
          const p = (rowBase + x) * 4;
          rSum += rgba[p]; gSum += rgba[p + 1]; count += 1;
        }
      }
      tileBuckets.push(Math.round(rSum / count / 4), Math.round(gSum / count / 4));
    }
  }
  return sha256Hex(serializeCanonicalFields(["rg-dhash-v1", hBits, vBits, tileBuckets]));
}

function createKeyedPrng(seedText: string): () => number {
  let counter = 0; let pool: Uint8Array = new Uint8Array(0); let offset = 0;
  const enc = new TextEncoder();
  return (): number => {
    if (offset + 4 > pool.length) {
      pool = sha256Bytes(enc.encode(`${seedText}#${counter}`));
      counter += 1; offset = 0;
    }
    const val = ((pool[offset] << 24) | (pool[offset + 1] << 16) | (pool[offset + 2] << 8) | pool[offset + 3]) >>> 0;
    offset += 4;
    return val;
  };
}

export function buildKeyedBlockPermutation(stegoKey: string, blocksX: number, blocksY: number): Uint32Array {
  const total = blocksX * blocksY;
  const order = new Uint32Array(total);
  for (let i = 0; i < total; i += 1) order[i] = i;
  const nextRand = createKeyedPrng(serializeCanonicalFields(["stego-blocks-v1", stegoKey, blocksX, blocksY]));
  for (let i = total - 1; i > 0; i -= 1) {
    const j = nextRand() % (i + 1);
    const tmp = order[i]; order[i] = order[j]; order[j] = tmp;
  }
  return order;
}

export function buildKeyedSlotOrder(stegoKey: string, blockOrderIndex: number): readonly (readonly [number, number])[] {
  const slots = [...MID_FREQ_SLOTS];
  const nextRand = createKeyedPrng(serializeCanonicalFields(["stego-slots-v1", stegoKey, blockOrderIndex]));
  for (let i = slots.length - 1; i > 0; i -= 1) {
    const j = nextRand() % (i + 1);
    const tmp = slots[i]; slots[i] = slots[j]; slots[j] = tmp;
  }
  return slots;
}

function forwardDct8x8(block: Float64Array): Float64Array {
  const temp = new Float64Array(64);
  for (let y = 0; y < 8; y += 1) {
    const rowOff = y * 8;
    for (let v = 0; v < 8; v += 1) {
      const cv = DCT_MATRIX[v]; let sum = 0;
      for (let x = 0; x < 8; x += 1) sum += block[rowOff + x] * cv[x];
      temp[rowOff + v] = sum;
    }
  }
  const out = new Float64Array(64);
  for (let u = 0; u < 8; u += 1) {
    const cu = DCT_MATRIX[u]; const outRow = u * 8;
    for (let v = 0; v < 8; v += 1) {
      let sum = 0;
      for (let y = 0; y < 8; y += 1) sum += cu[y] * temp[y * 8 + v];
      out[outRow + v] = sum;
    }
  }
  return out;
}

function inverseDct8x8(coeffs: Float64Array): Float64Array {
  const temp = new Float64Array(64);
  for (let u = 0; u < 8; u += 1) {
    const rowOff = u * 8;
    for (let x = 0; x < 8; x += 1) {
      let sum = 0;
      for (let v = 0; v < 8; v += 1) sum += coeffs[rowOff + v] * DCT_MATRIX[v][x];
      temp[rowOff + x] = sum;
    }
  }
  const out = new Float64Array(64);
  for (let y = 0; y < 8; y += 1) {
    const outRow = y * 8;
    for (let x = 0; x < 8; x += 1) {
      let sum = 0;
      for (let u = 0; u < 8; u += 1) sum += DCT_MATRIX[u][y] * temp[u * 8 + x];
      out[outRow + x] = sum;
    }
  }
  return out;
}

function quantizeQim(value: number, bit: 0 | 1, preferPositiveBias: boolean): number {
  const half = QIM_STEP / 2;
  if (bit === 0) return Math.round(value / QIM_STEP) * QIM_STEP;
  if (Math.abs(value) < 1e-6) return preferPositiveBias ? half : -half;
  return Math.round((value - half) / QIM_STEP) * QIM_STEP + half;
}

function decodeQimBit(value: number): { readonly bit: 0 | 1; readonly margin: number } {
  const half = QIM_STEP / 2;
  const dist0 = Math.abs(value - Math.round(value / QIM_STEP) * QIM_STEP);
  const dist1 = Math.abs(value - (Math.round((value - half) / QIM_STEP) * QIM_STEP + half));
  return dist0 <= dist1 ? { bit: 0, margin: dist1 - dist0 } : { bit: 1, margin: dist0 - dist1 };
}

export function readBlueBlock(rgba: Uint8ClampedArray, width: number, bx: number, by: number): Float64Array {
  const block = new Float64Array(64);
  const startX = bx * STEGO_BLOCK_SIZE; const startY = by * STEGO_BLOCK_SIZE;
  for (let y = 0; y < 8; y += 1) {
    const rowBase = (startY + y) * width + startX;
    for (let x = 0; x < 8; x += 1) block[y * 8 + x] = rgba[(rowBase + x) * 4 + 2];
  }
  return block;
}

export function writeBlueBlock(rgba: Uint8ClampedArray, width: number, bx: number, by: number, block: Uint8ClampedArray): void {
  const startX = bx * STEGO_BLOCK_SIZE; const startY = by * STEGO_BLOCK_SIZE;
  for (let y = 0; y < 8; y += 1) {
    const rowBase = (startY + y) * width + startX;
    for (let x = 0; x < 8; x += 1) rgba[(rowBase + x) * 4 + 2] = block[y * 8 + x];
  }
}

export function embedByteInBlock(
  sourceBlock: Float64Array, byteValue: number, slotOrder: readonly (readonly [number, number])[],
): { readonly block: Uint8ClampedArray; readonly ok: boolean } {
  const working = new Float64Array(sourceBlock);
  let meanB = 0;
  for (let i = 0; i < 64; i += 1) meanB += working[i];
  const preferPositive = meanB / 64 < 128;

  const candidate = new Uint8ClampedArray(64);
  for (let pass = 0; pass < 4; pass += 1) {
    const coeffs = forwardDct8x8(working);
    for (let bitIndex = 0; bitIndex < 8; bitIndex += 1) {
      const bit = ((byteValue >>> (7 - bitIndex)) & 1) as 0 | 1;
      const [u, v] = slotOrder[bitIndex];
      coeffs[u * 8 + v] = quantizeQim(coeffs[u * 8 + v], bit, preferPositive);
    }
    const spatial = inverseDct8x8(coeffs);
    for (let i = 0; i < 64; i += 1) {
      const rounded = Math.round(spatial[i]);
      candidate[i] = rounded < 0 ? 0 : rounded > 255 ? 255 : rounded;
    }

    const checkBlock = new Float64Array(64);
    for (let i = 0; i < 64; i += 1) checkBlock[i] = candidate[i];
    const verifyCoeffs = forwardDct8x8(checkBlock);
    let allMatched = true;
    for (let bitIndex = 0; bitIndex < 8; bitIndex += 1) {
      const expectedBit = ((byteValue >>> (7 - bitIndex)) & 1) as 0 | 1;
      const [u, v] = slotOrder[bitIndex];
      const decoded = decodeQimBit(verifyCoeffs[u * 8 + v]);
      if (decoded.bit !== expectedBit || decoded.margin < 0.7) { allMatched = false; break; }
    }
    if (allMatched) return { block: candidate, ok: true };

    for (let i = 0; i < 64; i += 1) {
      if (working[i] < 12) working[i] = Math.min(12, working[i] + 4);
      else if (working[i] > 243) working[i] = Math.max(243, working[i] - 4);
      else working[i] = candidate[i];
    }
  }
  return { block: candidate, ok: false };
}

export function extractByteFromBlock(
  rgba: Uint8ClampedArray, width: number, bx: number, by: number, slotOrder: readonly (readonly [number, number])[],
): number {
  const coeffs = forwardDct8x8(readBlueBlock(rgba, width, bx, by));
  let byteValue = 0;
  for (let bitIndex = 0; bitIndex < 8; bitIndex += 1) {
    const [u, v] = slotOrder[bitIndex];
    byteValue = (byteValue << 1) | decodeQimBit(coeffs[u * 8 + v]).bit;
  }
  return byteValue;
}

/** 수정된 블록들의 Blue 채널 평균 PSNR 및 최악 블록 Blue 채널 PSNR(dB)을 희석 없이 측정한다. */
export function computeModifiedBlocksBluePsnrDb(params: {
  readonly original: Uint8ClampedArray; readonly modified: Uint8ClampedArray;
  readonly width: number; readonly blocksX: number; readonly modifiedBlockIndices: readonly number[];
}): { readonly modifiedBlocksPsnrDb: number; readonly worstBlockPsnrDb: number } {
  const { original, modified, width, blocksX, modifiedBlockIndices } = params;
  if (modifiedBlockIndices.length === 0) return { modifiedBlocksPsnrDb: 99.99, worstBlockPsnrDb: 99.99 };
  let totalSqErr = 0; let worstPsnr = 99.99;

  for (const blockIdx of modifiedBlockIndices) {
    const bx = blockIdx % blocksX; const by = Math.floor(blockIdx / blocksX);
    const startX = bx * STEGO_BLOCK_SIZE; const startY = by * STEGO_BLOCK_SIZE;
    let blockSqErr = 0;
    for (let y = 0; y < 8; y += 1) {
      const rowBase = (startY + y) * width + startX;
      for (let x = 0; x < 8; x += 1) {
        const idx = (rowBase + x) * 4 + 2;
        const db = original[idx] - modified[idx];
        blockSqErr += db * db;
      }
    }
    totalSqErr += blockSqErr;
    const blockPsnr = blockSqErr === 0 ? 99.99 : Math.round(10 * Math.log10((255 * 255) / (blockSqErr / 64)) * 100) / 100;
    if (blockPsnr < worstPsnr) worstPsnr = blockPsnr;
  }
  const totalMse = totalSqErr / (modifiedBlockIndices.length * 64);
  const modifiedBlocksPsnrDb = totalMse === 0 ? 99.99 : Math.round(10 * Math.log10((255 * 255) / totalMse) * 100) / 100;
  return { modifiedBlocksPsnrDb, worstBlockPsnrDb: worstPsnr };
}

/** 두 전체 RGBA 버퍼 간의 RGB PSNR(dB) 보조 계측 함수. */
export function computeRgbPsnrDb(original: Uint8ClampedArray, modified: Uint8ClampedArray): number {
  if (original.length !== modified.length || original.length === 0) return 0;
  const pixelCount = original.length / 4;
  let squaredErrorSum = 0;
  for (let p = 0; p < pixelCount; p += 1) {
    const base = p * 4;
    const dr = original[base] - modified[base];
    const dg = original[base + 1] - modified[base + 1];
    const db = original[base + 2] - modified[base + 2];
    squaredErrorSum += dr * dr + dg * dg + db * db;
  }
  if (squaredErrorSum === 0) return 99.99;
  return Math.round(10 * Math.log10((255 * 255) / (squaredErrorSum / (pixelCount * 3))) * 100) / 100;
}
