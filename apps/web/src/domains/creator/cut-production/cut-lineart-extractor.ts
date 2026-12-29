import {
  assertCutRgbaBuffer,
  clamp01,
  createCutRgbaBuffer,
  CUT_PSD_FOLDERS,
  DEFAULT_CUT_INK_HEX,
  parseHexRgb,
  type CutLineartOptions,
  type CutProductionLayer,
  type CutRgbaBuffer,
  type CutServerAiAdapterDeps,
  type CutServerAiLineartRequest,
  type CutServerAiRasterOutput,
  type CutServerAiResult,
} from "./cut-production-types";
import { requestServerAiCutImage } from "./cut-sketch-draft-engine";

const DEFAULT_BLUE_SUPPRESS_THRESHOLD = 28;
const DEFAULT_SERVER_IMAGE_ENDPOINT = "/api/studio-ai/images";

export interface CutLineartResult {
  readonly layer: CutProductionLayer;
  readonly suppressedBluePixelCount: number;
  readonly inkPixelCount: number;
}

function isBlueSketchPixel(r: number, g: number, b: number, a: number, threshold: number): boolean {
  if (a <= 6) return false;
  const maxRg = Math.max(r, g);
  const blueDominance = b - maxRg;
  if (blueDominance > threshold) return true;
  // 반투명 안티에일리어싱 가장자리도 블루 잔상으로 남지 않도록 완화 검출한다.
  if (a < 210 && blueDominance > threshold * 0.65 && b - r > threshold) return true;
  return false;
}

function boxBlur3x3(src: Float32Array, width: number, height: number): Float32Array {
  const dst = new Float32Array(width * height);
  for (let y = 0; y < height; y += 1) {
    const y0 = Math.max(0, y - 1);
    const y1 = Math.min(height - 1, y + 1);
    for (let x = 0; x < width; x += 1) {
      const x0 = Math.max(0, x - 1);
      const x1 = Math.min(width - 1, x + 1);
      let sum = 0;
      let count = 0;
      for (let yy = y0; yy <= y1; yy += 1) {
        const row = yy * width;
        for (let xx = x0; xx <= x1; xx += 1) {
          sum += src[row + xx]!;
          count += 1;
        }
      }
      dst[y * width + x] = sum / count;
    }
  }
  return dst;
}

function dilateAlpha(src: Float32Array, width: number, height: number, radius: number): Float32Array {
  if (radius <= 0) return src;
  const dst = new Float32Array(src.length);
  for (let y = 0; y < height; y += 1) {
    const y0 = Math.max(0, y - radius);
    const y1 = Math.min(height - 1, y + radius);
    for (let x = 0; x < width; x += 1) {
      const x0 = Math.max(0, x - radius);
      const x1 = Math.min(width - 1, x + radius);
      let best = src[y * width + x]!;
      for (let yy = y0; yy <= y1; yy += 1) {
        const row = yy * width;
        for (let xx = x0; xx <= x1; xx += 1) {
          const dist = Math.hypot(xx - x, yy - y);
          if (dist > radius + 0.35) continue;
          const v = src[row + xx]! * (1 - Math.max(0, dist - radius) * 0.5);
          if (v > best) best = v;
        }
      }
      dst[y * width + x] = best;
    }
  }
  return dst;
}

function applyTaper(src: Float32Array, width: number, height: number, taper: number): Float32Array {
  if (taper <= 0) return src;
  const dst = new Float32Array(src.length);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const idx = y * width + x;
      const v = src[idx]!;
      if (v <= 0) continue;
      let neighbors = 0;
      let hasLeft = false;
      let hasRight = false;
      let hasTop = false;
      let hasBottom = false;
      for (let dy = -1; dy <= 1; dy += 1) {
        const yy = y + dy;
        if (yy < 0 || yy >= height) continue;
        for (let dx = -1; dx <= 1; dx += 1) {
          if (dx === 0 && dy === 0) continue;
          const xx = x + dx;
          if (xx < 0 || xx >= width) continue;
          if (src[yy * width + xx]! > 0.25) {
            neighbors += 1;
            if (dx < 0) hasLeft = true;
            if (dx > 0) hasRight = true;
            if (dy < 0) hasTop = true;
            if (dy > 0) hasBottom = true;
          }
        }
      }
      // 1~2px 획의 끝점(이웃 0~3개이고 한쪽 방향이 열린 픽셀)은 테이퍼 강도만큼 가늘고 옅게 줄인다.
      const isEndpoint = neighbors <= 3 && !(hasLeft && hasRight) && !(hasTop && hasBottom);
      if (isEndpoint) {
        const factor = Math.max(0.28, 1 - taper * (4 - neighbors) * 0.22);
        dst[idx] = v * factor;
      } else {
        dst[idx] = v;
      }
    }
  }
  return dst;
}

/**
 * 결정적 `$0` 로컬 블루라인 억제 + 클린 선화 추출기.
 * 투명 배경 위 `#1E1C24` 잉크 선화를 생성하며 블루 스케치는 임계치 이상에서 제거한다.
 */
export function extractLocalCutLineart(
  source: CutRgbaBuffer,
  options?: CutLineartOptions,
): CutLineartResult {
  assertCutRgbaBuffer(source);
  const { width, height, data } = source;
  const threshold = Number.isFinite(options?.blueSuppressThreshold)
    ? Math.max(4, Math.min(200, options!.blueSuppressThreshold!))
    : DEFAULT_BLUE_SUPPRESS_THRESHOLD;
  const lineWidth = Number.isFinite(options?.lineWidth)
    ? Math.max(0.5, Math.min(4, options!.lineWidth!))
    : 1.4;
  const taper = clamp01(options?.taper ?? 0.45);
  const detail = clamp01(options?.detail ?? 0.6);
  const inkRgb = parseHexRgb(options?.inkColor ?? DEFAULT_CUT_INK_HEX, { r: 30, g: 28, b: 36 });

  const lum = new Float32Array(width * height);
  let suppressedBluePixelCount = 0;

  for (let i = 0, p = 0; i < data.length; i += 4, p += 1) {
    const r = data[i]!;
    const g = data[i + 1]!;
    const b = data[i + 2]!;
    const a = data[i + 3]!;
    if (isBlueSketchPixel(r, g, b, a, threshold)) {
      suppressedBluePixelCount += 1;
      lum[p] = 255;
      continue;
    }
    const alpha = a / 255;
    const compR = r * alpha + 255 * (1 - alpha);
    const compG = g * alpha + 255 * (1 - alpha);
    const compB = b * alpha + 255 * (1 - alpha);
    lum[p] = 0.299 * compR + 0.587 * compG + 0.114 * compB;
  }

  const blurred = boxBlur3x3(boxBlur3x3(lum, width, height), width, height);
  const rawInk = new Float32Array(width * height);
  const baseCutoff = 54 - detail * 32; // detail 높을수록 미세한 릿지·약한 선도 보존

  for (let y = 0; y < height; y += 1) {
    const ym = Math.max(0, y - 1);
    const yp = Math.min(height - 1, y + 1);
    for (let x = 0; x < width; x += 1) {
      const xm = Math.max(0, x - 1);
      const xp = Math.min(width - 1, x + 1);
      const p = y * width + x;
      const gx =
        -lum[ym * width + xm]! + lum[ym * width + xp]!
        - 2 * lum[y * width + xm]! + 2 * lum[y * width + xp]!
        - lum[yp * width + xm]! + lum[yp * width + xp]!;
      const gy =
        -lum[ym * width + xm]! - 2 * lum[ym * width + x]! - lum[ym * width + xp]!
        + lum[yp * width + xm]! + 2 * lum[yp * width + x]! + lum[yp * width + xp]!;
      const sobel = Math.hypot(gx, gy) * 0.25;
      const dogRidge = Math.max(0, blurred[p]! - lum[p]!);
      const darkness = 255 - lum[p]!;
      // 순백 배경 쪽에 Sobel 할로가 번지지 않도록 어두운 쪽 픽셀에서만 에지 강도를 반영한다.
      const edgeWeight = clamp01(darkness / 64);
      const response = Math.max(
        darkness * 0.92,
        dogRidge * (1.6 + detail * 1.4),
        sobel * edgeWeight * (0.45 + detail * 0.55),
      );
      if (response <= baseCutoff) continue;
      // 얇은 선 설정(< 1.0)이면 더 엄격한 임계치로 중심선만 남긴다.
      const widthBoost = lineWidth < 1 ? 0.72 + lineWidth * 0.28 : 1;
      const normalized = clamp01(((response - baseCutoff) / Math.max(24, 175 - baseCutoff)) * widthBoost);
      if (lineWidth < 1 && normalized < (1 - lineWidth) * 0.75) continue;
      rawInk[p] = normalized;
    }
  }

  const dilatedRadius = lineWidth > 1.55 ? Math.min(3, Math.round((lineWidth - 1.1) * 0.9)) : 0;
  const shaped = applyTaper(dilateAlpha(rawInk, width, height, dilatedRadius), width, height, taper);

  const out = createCutRgbaBuffer(width, height);
  let inkPixelCount = 0;
  for (let p = 0, i = 0; p < shaped.length; p += 1, i += 4) {
    const a = shaped[p]!;
    if (a <= 0.03) continue;
    out.data[i] = inkRgb.r;
    out.data[i + 1] = inkRgb.g;
    out.data[i + 2] = inkRgb.b;
    out.data[i + 3] = Math.round(clamp01(a) * 255);
    inkPixelCount += 1;
  }

  return {
    layer: {
      id: "cut-lineart-clean",
      name: "선화",
      role: "lineart",
      folder: CUT_PSD_FOLDERS.characterColor,
      rgba: out,
      blendMode: "normal",
      opacity: 1,
      clipBelow: false,
      visible: true,
      source: { isServerAi: false },
    },
    suppressedBluePixelCount,
    inkPixelCount,
  };
}

/** 사용자가 명시적으로 서버 AI를 선택했을 때만 호출되는 클린 선화 어댑터(숨은 로컬 폴백 금지). */
export function generateServerAiCleanLineart(
  request: CutServerAiLineartRequest,
  deps?: CutServerAiAdapterDeps,
): Promise<CutServerAiResult<CutServerAiRasterOutput>> {
  try {
    assertCutRgbaBuffer(request.sketchRgba);
  } catch (error) {
    return Promise.resolve({
      ok: false,
      code: "invalid_input",
      message: error instanceof Error ? error.message : String(error),
    });
  }
  const prompt = [
    "Clean Korean webtoon ink lineart on pure transparent or white background, remove all blue rough sketch lines",
    "crisp #1E1C24 tapered G-pen contours, preserve exact pose and proportions",
    request.prompt?.trim() ?? "",
  ].filter(Boolean).join(", ");

  return requestServerAiCutImage({
    prompt,
    width: request.sketchRgba.width,
    height: request.sketchRgba.height,
    role: "lineart",
    layerId: "cut-lineart-ai",
    layerName: "AI 클린 선화",
    folder: CUT_PSD_FOLDERS.characterColor,
    endpoint: request.endpoint ?? DEFAULT_SERVER_IMAGE_ENDPOINT,
    operationId: request.operationId ?? "cut-lineart-ai",
    referenceRgba: request.sketchRgba,
    deps,
  });
}
