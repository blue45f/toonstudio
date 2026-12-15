/**
 * `crates/studio-wasm64-fast-kernels/src/extra_kernels.rs` 3종 확장 커널과
 * 비트 단위 0-diff 동등성을 보장하는 순수 JS 레퍼런스/폴백 구현.
 */

const ATROUS_B3_F32: readonly number[] = [
  Math.fround(0.0625),
  Math.fround(0.25),
  Math.fround(0.375),
  Math.fround(0.25),
  Math.fround(0.0625),
];

const INV_LN2_F32 = Math.fround(1.44269504);
const LN2_HI_F32 = Math.fround(0.69314575);
const LN2_LO_F32 = Math.fround(1.4286068e-6);
const F32_HALF = Math.fround(0.5);
const F32_INV3 = Math.fround(1 / 3);
const F32_INV6 = Math.fround(1 / 6);
const F32_INV24 = Math.fround(1 / 24);
const F32_INV120 = Math.fround(1 / 120);
const F32_INV720 = Math.fround(1 / 720);

const PAPER_WHITE_CEILING = 232;
const RIDGE_LOCAL_MIN_TOLERANCE = 2;
const LOCAL_CONTRAST_RADIUS = 5;

const RIDGE_DIRS: readonly {
  readonly nx: number;
  readonly ny: number;
  readonly isDiag: boolean;
  readonly fwdCone: readonly (readonly [number, number, number])[];
  readonly bwdCone: readonly (readonly [number, number, number])[];
}[] = [
  {
    nx: 0,
    ny: 1,
    isDiag: false,
    fwdCone: [[1, -1, 3], [1, 0, 4], [1, 1, 3]],
    bwdCone: [[-1, -1, 3], [-1, 0, 4], [-1, 1, 3]],
  },
  {
    nx: 1,
    ny: -1,
    isDiag: true,
    fwdCone: [[1, 0, 3], [1, 1, 4], [0, 1, 3]],
    bwdCone: [[-1, 0, 3], [-1, -1, 4], [0, -1, 3]],
  },
  {
    nx: 1,
    ny: 0,
    isDiag: false,
    fwdCone: [[-1, 1, 3], [0, 1, 4], [1, 1, 3]],
    bwdCone: [[-1, -1, 3], [0, -1, 4], [1, -1, 3]],
  },
  {
    nx: 1,
    ny: 1,
    isDiag: true,
    fwdCone: [[1, 0, 3], [1, -1, 4], [0, -1, 3]],
    bwdCone: [[-1, 0, 3], [-1, 1, 4], [0, 1, 3]],
  },
];

const VALLEY_AXES: readonly (readonly [number, number])[] = [
  [0, 1],
  [1, 0],
  [1, 1],
  [1, -1],
];

function expNegF32(xInput: number): number {
  const x = Math.fround(xInput);
  if (!Number.isFinite(x) || x >= 88.0) return 0;
  if (x <= 0.0) return 1;
  const k = Math.trunc(Math.fround(Math.fround(x * INV_LN2_F32) + F32_HALF));
  if (k >= 127) return 0;
  const kf = Math.fround(k);
  const r = Math.fround(
    Math.fround(x - Math.fround(kf * LN2_HI_F32)) - Math.fround(kf * LN2_LO_F32),
  );
  const p6 = Math.fround(F32_INV120 - Math.fround(r * F32_INV720));
  const p5 = Math.fround(F32_INV24 - Math.fround(r * p6));
  const p4 = Math.fround(F32_INV6 - Math.fround(r * p5));
  const p3 = Math.fround(F32_HALF - Math.fround(r * p4));
  const p2 = Math.fround(1.0 - Math.fround(r * p3));
  const poly = Math.fround(1.0 - Math.fround(r * p2));
  const scale = Math.fround(Math.pow(2, -k));
  const out = Math.fround(poly * scale);
  return out > 0 ? out : 0;
}

function roundClampU8F32(vInput: number): number {
  const v = Math.fround(vInput);
  if (!Number.isFinite(v) || v <= 0) return 0;
  if (v >= 255) return 255;
  return Math.trunc(Math.fround(v + F32_HALF));
}

export function validateFastKernelExtDims(width: number, height: number): number {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0) {
    throw new RangeError(`유효하지 않은 해상도예요: ${String(width)}x${String(height)}`);
  }
  return width * height;
}

/** Rust `atrous_denoise_step_rgba`와 0-diff 동등성을 보장하는 순수 JS 레퍼런스 구현. */
export function atrousDenoiseStepRgbaJs(
  srcRgba: Uint8Array,
  dstRgba: Uint8Array,
  width: number,
  height: number,
  stepSize: number,
  sigmaColor: number,
  sigmaSpatial: number,
): number {
  const pixelCount = validateFastKernelExtDims(width, height);
  const byteLen = pixelCount * 4;
  if (srcRgba.length !== byteLen || dstRgba.length !== byteLen) {
    throw new RangeError("À-Trous RGBA 버퍼 길이가 해상도와 일치하지 않아요.");
  }
  const sc = Math.fround(sigmaColor);
  const ss = Math.fround(sigmaSpatial);
  if (
    !Number.isInteger(stepSize) ||
    stepSize <= 0 ||
    !Number.isFinite(sc) ||
    sc <= 0 ||
    !Number.isFinite(ss) ||
    ss <= 0
  ) {
    throw new RangeError("À-Trous 파라미터(stepSize/sigmaColor/sigmaSpatial)가 유효하지 않아요.");
  }
  const twoScSq = Math.fround(Math.fround(2.0 * sc) * sc);
  const twoSsSq = Math.fround(Math.fround(2.0 * ss) * ss);
  if (!Number.isFinite(twoScSq) || twoScSq <= 0 || !Number.isFinite(twoSsSq) || twoSsSq <= 0) {
    throw new RangeError("À-Trous sigma 제곱값이 유효하지 않아요.");
  }
  const invTwoScSq = Math.fround(1.0 / twoScSq);
  const invTwoSsSq = Math.fround(1.0 / twoSsSq);

  const spatialWeights = new Float32Array(25);
  for (let ky = 0; ky < 5; ky += 1) {
    const dy = ky - 2;
    const wy = ATROUS_B3_F32[ky];
    for (let kx = 0; kx < 5; kx += 1) {
      const dx = kx - 2;
      const wx = ATROUS_B3_F32[kx];
      const tapDistSq = Math.fround(dx * dx + dy * dy);
      spatialWeights[ky * 5 + kx] = Math.fround(
        Math.fround(wx * wy) * expNegF32(Math.fround(tapDistSq * invTwoSsSq)),
      );
    }
  }

  for (let y = 0; y < height; y += 1) {
    const rowOff = y * width;
    for (let x = 0; x < width; x += 1) {
      const pOff = (rowOff + x) * 4;
      const cr = Math.fround(srcRgba[pOff]);
      const cg = Math.fround(srcRgba[pOff + 1]);
      const cb = Math.fround(srcRgba[pOff + 2]);
      const ca = Math.fround(srcRgba[pOff + 3]);

      let sumR = 0;
      let sumG = 0;
      let sumB = 0;
      let sumA = 0;
      let sumW = 0;

      for (let ky = 0; ky < 5; ky += 1) {
        const yy = y + (ky - 2) * stepSize;
        if (yy < 0 || yy >= height) continue;
        const qRow = yy * width;
        const kRow = ky * 5;
        for (let kx = 0; kx < 5; kx += 1) {
          const xx = x + (kx - 2) * stepSize;
          if (xx < 0 || xx >= width) continue;
          const qOff = (qRow + xx) * 4;
          const qr = Math.fround(srcRgba[qOff]);
          const qg = Math.fround(srcRgba[qOff + 1]);
          const qb = Math.fround(srcRgba[qOff + 2]);
          const qa = Math.fround(srcRgba[qOff + 3]);

          const dr = Math.fround(qr - cr);
          const dg = Math.fround(qg - cg);
          const db = Math.fround(qb - cb);
          const da = Math.fround(qa - ca);
          const rgbSq = Math.fround(
            Math.fround(Math.fround(dr * dr) + Math.fround(dg * dg)) + Math.fround(db * db),
          );
          const colorDistSq = Math.fround(Math.fround(rgbSq * F32_INV3) + Math.fround(da * da));
          const w = Math.fround(
            spatialWeights[kRow + kx] * expNegF32(Math.fround(colorDistSq * invTwoScSq)),
          );
          if (w <= 0) continue;

          sumR = Math.fround(sumR + Math.fround(w * qr));
          sumG = Math.fround(sumG + Math.fround(w * qg));
          sumB = Math.fround(sumB + Math.fround(w * qb));
          sumA = Math.fround(sumA + Math.fround(w * qa));
          sumW = Math.fround(sumW + w);
        }
      }

      if (sumW > 0) {
        const invW = Math.fround(1.0 / sumW);
        dstRgba[pOff] = roundClampU8F32(Math.fround(sumR * invW));
        dstRgba[pOff + 1] = roundClampU8F32(Math.fround(sumG * invW));
        dstRgba[pOff + 2] = roundClampU8F32(Math.fround(sumB * invW));
        dstRgba[pOff + 3] = roundClampU8F32(Math.fround(sumA * invW));
      } else {
        dstRgba[pOff] = srcRgba[pOff];
        dstRgba[pOff + 1] = srcRgba[pOff + 1];
        dstRgba[pOff + 2] = srcRgba[pOff + 2];
        dstRgba[pOff + 3] = srcRgba[pOff + 3];
      }
    }
  }

  return pixelCount;
}

function sampleGrayClamped(gray: Uint8Array, w: number, h: number, x: number, y: number): number {
  const cx = x < 0 ? 0 : x >= w ? w - 1 : x;
  const cy = y < 0 ? 0 : y >= h ? h - 1 : y;
  return gray[cy * w + cx];
}

function sampleGrayOobPaper(gray: Uint8Array, w: number, h: number, x: number, y: number): number {
  if (x < 0 || y < 0 || x >= w || y >= h) return 255;
  return gray[y * w + x];
}

function sampleConeMaxDark(
  gray: Uint8Array,
  w: number,
  h: number,
  x: number,
  y: number,
  cone: readonly (readonly [number, number, number])[],
): number {
  let maxDark = 0;
  for (let i = 0; i < cone.length; i += 1) {
    const [dx, dy, w4] = cone[i];
    const weighted = ((255 - sampleGrayOobPaper(gray, w, h, x + dx, y + dy)) * w4) >> 2;
    if (weighted > maxDark) maxDark = weighted;
  }
  return maxDark;
}

/** Rust `hairline_dark_ridge_binarize_u8`와 0-diff 동등성을 보장하는 순수 JS 레퍼런스 구현. */
export function hairlineDarkRidgeBinarizeU8Js(
  gray: Uint8Array,
  outBits: Uint8Array,
  width: number,
  height: number,
  globalThreshold: number,
  ridgeThreshold: number,
): number {
  const pixelCount = validateFastKernelExtDims(width, height);
  if (gray.length !== pixelCount || outBits.length !== pixelCount) {
    throw new RangeError("펜선 이진화 버퍼 길이가 해상도와 일치하지 않아요.");
  }
  if (
    !Number.isInteger(globalThreshold) ||
    globalThreshold < 0 ||
    globalThreshold > 255 ||
    !Number.isInteger(ridgeThreshold) ||
    ridgeThreshold <= 0 ||
    ridgeThreshold > 255
  ) {
    throw new RangeError("펜선 이진화 임계값 파라미터가 유효하지 않아요.");
  }

  const stride = width + 1;
  const integralLen = stride * (height + 1);
  const sum = new Float64Array(integralLen);
  const sumSq = new Float64Array(integralLen);

  for (let y = 1; y <= height; y += 1) {
    let rowSum = 0;
    let rowSumSq = 0;
    const srcRow = (y - 1) * width;
    const dstRow = y * stride;
    const prevRow = (y - 1) * stride;
    for (let x = 1; x <= width; x += 1) {
      const v = gray[srcRow + (x - 1)];
      rowSum += v;
      rowSumSq += v * v;
      sum[dstRow + x] = sum[prevRow + x] + rowSum;
      sumSq[dstRow + x] = sumSq[prevRow + x] + rowSumSq;
    }
  }

  const minTangentSupport = Math.max(1, (ridgeThreshold * 3) >> 2);
  const sauvolaMax = Math.min(globalThreshold + 40, PAPER_WHITE_CEILING - 1);
  const neighborDropReq = Math.max(1, ridgeThreshold >> 1);
  let inkCount = 0;

  for (let y = 0; y < height; y += 1) {
    const rowOff = y * width;
    const y0 = Math.max(0, y - LOCAL_CONTRAST_RADIUS);
    const y1 = Math.min(height - 1, y + LOCAL_CONTRAST_RADIUS);

    for (let x = 0; x < width; x += 1) {
      const idx = rowOff + x;
      const center = gray[idx];

      if (center <= globalThreshold) {
        outBits[idx] = 1;
        inkCount += 1;
        continue;
      }
      if (center >= PAPER_WHITE_CEILING) {
        outBits[idx] = 0;
        continue;
      }

      let isBrightValley = false;
      for (let aIdx = 0; aIdx < VALLEY_AXES.length; aIdx += 1) {
        const [dx, dy] = VALLEY_AXES[aIdx];
        const sA = sampleGrayClamped(gray, width, height, x + dx, y + dy);
        const sB = sampleGrayClamped(gray, width, height, x - dx, y - dy);
        if (center > sA + RIDGE_LOCAL_MIN_TOLERANCE && center > sB + RIDGE_LOCAL_MIN_TOLERANCE) {
          isBrightValley = true;
          break;
        }
      }
      if (isBrightValley) {
        outBits[idx] = 0;
        continue;
      }

      let bestRidge = 0;
      for (let d = 0; d < RIDGE_DIRS.length; d += 1) {
        const dir = RIDGE_DIRS[d];
        let immPlus: number;
        let immMinus: number;
        let flankPlus: number;
        let flankMinus: number;
        if (!dir.isDiag) {
          const p1 = sampleGrayClamped(gray, width, height, x + dir.nx, y + dir.ny);
          const p2 = sampleGrayClamped(gray, width, height, x + dir.nx * 2, y + dir.ny * 2);
          const m1 = sampleGrayClamped(gray, width, height, x - dir.nx, y - dir.ny);
          const m2 = sampleGrayClamped(gray, width, height, x - dir.nx * 2, y - dir.ny * 2);
          immPlus = p1;
          immMinus = m1;
          flankPlus = Math.max(p1, p2);
          flankMinus = Math.max(m1, m2);
        } else {
          const pD = sampleGrayClamped(gray, width, height, x + dir.nx, y + dir.ny);
          const pA = sampleGrayClamped(gray, width, height, x + dir.nx, y);
          const pB = sampleGrayClamped(gray, width, height, x, y + dir.ny);
          const mD = sampleGrayClamped(gray, width, height, x - dir.nx, y - dir.ny);
          const mA = sampleGrayClamped(gray, width, height, x - dir.nx, y);
          const mB = sampleGrayClamped(gray, width, height, x, y - dir.ny);
          immPlus = Math.min(pD, pA, pB);
          immMinus = Math.min(mD, mA, mB);
          flankPlus = Math.max(pD, pA, pB);
          flankMinus = Math.max(mD, mA, mB);
        }

        if (
          center > immPlus + RIDGE_LOCAL_MIN_TOLERANCE ||
          center > immMinus + RIDGE_LOCAL_MIN_TOLERANCE
        ) {
          continue;
        }
        const normalContrast = Math.min(flankPlus - center, flankMinus - center);
        if (normalContrast <= 0) continue;

        const fwdDark = sampleConeMaxDark(gray, width, height, x, y, dir.fwdCone);
        const bwdDark = sampleConeMaxDark(gray, width, height, x, y, dir.bwdCone);
        const tangentSupport = Math.max(
          Math.min(fwdDark, bwdDark),
          (Math.max(fwdDark, bwdDark) * 3) >> 2,
        );
        if (tangentSupport < minTangentSupport) continue;

        const blended = Math.trunc((normalContrast * 65 + tangentSupport * 35) / 100);
        const score = Math.min(normalContrast, blended);
        if (score > bestRidge) bestRidge = score;
      }

      if (bestRidge >= ridgeThreshold) {
        outBits[idx] = 1;
        inkCount += 1;
        continue;
      }

      const x0 = Math.max(0, x - LOCAL_CONTRAST_RADIUS);
      const x1 = Math.min(width - 1, x + LOCAL_CONTRAST_RADIUS);
      const area = (x1 - x0 + 1) * (y1 - y0 + 1);
      const a = y0 * stride + x0;
      const b = y0 * stride + (x1 + 1);
      const c = (y1 + 1) * stride + x0;
      const d = (y1 + 1) * stride + (x1 + 1);

      const winSum = sum[d] + sum[a] - sum[b] - sum[c];
      const winSumSq = sumSq[d] + sumSq[a] - sumSq[b] - sumSq[c];
      const mean = Math.floor(winSum / area);
      const meanSq = Math.floor(winSumSq / area);
      const varVal = Math.max(0, meanSq - mean * mean);
      const stdDev = Math.floor(Math.sqrt(varVal));

      const sauvolaRaw = Math.trunc((mean * (32768 + 56 * (stdDev - 128))) / 32768);
      const sauvolaT = Math.min(sauvolaMax, Math.max(globalThreshold, sauvolaRaw));
      const localDrop = mean - center;

      if (center <= sauvolaT && localDrop >= ridgeThreshold) {
        let hasDarkNeighbor = false;
        const neighborLimit = mean - neighborDropReq;
        for (let dy = -1; dy <= 1 && !hasDarkNeighbor; dy += 1) {
          for (let dx = -1; dx <= 1; dx += 1) {
            if (dx === 0 && dy === 0) continue;
            if (sampleGrayOobPaper(gray, width, height, x + dx, y + dy) <= neighborLimit) {
              hasDarkNeighbor = true;
              break;
            }
          }
        }
        if (hasDarkNeighbor) {
          outBits[idx] = 1;
          inkCount += 1;
          continue;
        }
      }

      outBits[idx] = 0;
    }
  }

  return inkCount;
}

/** Rust `subink_antibleed_dilate_u8`와 0-diff 동등성을 보장하는 순수 JS 레퍼런스 구현. */
export function subinkAntibleedDilateU8Js(
  inkAlpha: Uint8Array,
  labelsIn: Uint8Array,
  labelsOut: Uint8Array,
  width: number,
  height: number,
  inkFloor: number,
  maxRadius: number,
): number {
  const pixelCount = validateFastKernelExtDims(width, height);
  if (
    inkAlpha.length !== pixelCount ||
    labelsIn.length !== pixelCount ||
    labelsOut.length !== pixelCount
  ) {
    throw new RangeError("서브-잉크 안티-블리드 버퍼 길이가 해상도와 일치하지 않아요.");
  }
  if (!Number.isInteger(inkFloor) || inkFloor <= 0 || inkFloor > 255) {
    throw new RangeError("서브-잉크 inkFloor는 1..255 정수여야 해요.");
  }
  if (!Number.isInteger(maxRadius) || maxRadius < 0) {
    throw new RangeError("서브-잉크 maxRadius는 0 이상 정수여야 해요.");
  }

  labelsOut.set(labelsIn);
  if (maxRadius === 0) return 0;

  const prev = new Uint8Array(pixelCount);
  let totalFilled = 0;

  for (let step = 0; step < maxRadius; step += 1) {
    prev.set(labelsOut);
    let filledThisStep = 0;

    for (let y = 0; y < height; y += 1) {
      const row = y * width;
      for (let x = 0; x < width; x += 1) {
        const idx = row + x;
        if (prev[idx] !== 0 || inkAlpha[idx] < inkFloor) continue;

        let best = 0;
        if (y > 0 && prev[idx - width] > best) best = prev[idx - width];
        if (x + 1 < width && prev[idx + 1] > best) best = prev[idx + 1];
        if (y + 1 < height && prev[idx + width] > best) best = prev[idx + width];
        if (x > 0 && prev[idx - 1] > best) best = prev[idx - 1];

        if (best === 0) {
          if (y > 0 && x > 0 && prev[idx - width - 1] > best) best = prev[idx - width - 1];
          if (y > 0 && x + 1 < width && prev[idx - width + 1] > best) best = prev[idx - width + 1];
          if (y + 1 < height && x + 1 < width && prev[idx + width + 1] > best) {
            best = prev[idx + width + 1];
          }
          if (y + 1 < height && x > 0 && prev[idx + width - 1] > best) {
            best = prev[idx + width - 1];
          }
        }

        if (best > 0) {
          labelsOut[idx] = best;
          filledThisStep += 1;
        }
      }
    }

    if (filledThisStep === 0) break;
    totalFilled += filledThisStep;
  }

  return totalFilled;
}
