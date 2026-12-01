/**
 * 필터 갤러리 · 예술 효과 · 색·선 아티스틱(`artistic.color-and-lines`).
 *
 * CLIP STUDIO PAINT 사용 설명서 [Filters](https://help.clip-studio.com/en-us/manual_en/390_filters/Filters.htm) 의 Artistic(처리: 색과 선·
 * 색만·선만, 선 굵기·선 단순함·선 밀도·선 불투명도·선 안티에일리어싱, 색 섞기·색 흐림·색 수) 설명만 보고 새로 구현했다. 범위·기본값·
 * 식은 여기서 정했다. 사진을 애니메이션 배경처럼 고른 색면과 윤곽선으로 바꾼다.
 * 계산:
 *   - 색: 알파를 곱한 RGB 를 가로·세로로 나눠 한 번씩 양방향 필터(공간 σ = 색 흐림/2, 색 차 σ = 8 + 1.2 × 색 섞기, 0~255 기준)로
 *     흐려 색 경계를 지키며 고르게 한 뒤, 색 수만큼 k-평균(최대 4096 픽셀 표본, 결정적 시작점, 8회)으로 줄여 가장 가까운 대표색으로 칠한다.
 *   - 선: 알파를 곱한 휘도를 선 단순함만큼(반지름 0.5~4px 상자 두 번, 소수 반지름은 두 정수 반지름 결과를 섞어 이어짐) 흐려 선 뽑기
 *     공통의 소벨 비최대 억제 중심선을 찾고(선 밀도 0% 문턱 240 → 100% 12), 선 단순함 × 0.3 px 보다 작은 묶음을 지운 뒤 중심선의
 *     소수 자리까지 거리로 선 굵기만큼, 안티에일리어싱(0~3px)만큼 부드럽게 칠한다.
 *   - 처리: 색만은 대표색, 선만은 흰 종이 위 선, 색과 선은 대표색 위 선(선 불투명도만큼 섞음). 알파는 그대로 두고 알파가 0 인 픽셀은
 *     건드리지 않는다.
 */
import { blurLuma, centerLines, lineCoverage, lineThreshold } from "./studio-filter-gallery-line-extract";
import { paramChoices, paramColor, paramSelect, paramSlider, readColor, readSelect, readSlider } from "./studio-filter-gallery-param-specs";

import type { StudioFilterGalleryEffectDef, StudioFilterGalleryImage, StudioFilterGalleryParams } from "./studio-filter-gallery-types";

const PROCESS = paramSelect("process", "처리", paramChoices(["both", "색과 선"], ["color", "색만"], ["lines", "선만"]), "both");
const LINE_WIDTH = paramSlider("lineWidth", "선 굵기", 1, 10, 2, "px");
const SIMPLICITY = paramSlider("simplicity", "선 단순함", 0, 100, 30, "%");
const DENSITY = paramSlider("density", "선 밀도", 0, 100, 50, "%");
const LINE_OPACITY = paramSlider("lineOpacity", "선 불투명도", 0, 100, 100, "%");
const ANTIALIAS = paramSlider("antialias", "선 안티에일리어싱", 0, 100, 35, "%");
const BLENDING = paramSlider("blending", "색 섞기", 0, 100, 50, "%");
const COLOR_BLUR = paramSlider("colorBlur", "색 흐림", 0, 20, 4, "px");
const COLORS = paramSlider("colors", "색 수", 2, 48, 12);
const LINE_COLOR = paramColor("lineColor", "선 색", "#1f1a17");

/** 색 차 무게 표: 색 차(0~√3·255)를 RANGE_PER_UNIT 칸/단위로 나눈 exp(−Δ²/2σ²). */
const RANGE_PER_UNIT = 4;
const RANGE_STEPS = Math.ceil(Math.sqrt(3) * 255 * RANGE_PER_UNIT);

/** 양방향 필터 한 방향의 표본 상한(색 흐림이 커도 작업량이 묶인다). */
const MAX_TAPS = 21;

/** k-평균 표본 상한과 반복 횟수. */
const SAMPLE_LIMIT = 4096;
const KMEANS_ROUNDS = 8;

/**
 * 한 방향(dx, dy) 양방향 필터를 planes(알파를 곱한 R·G·B·A)에 한 번 건다. 색 차는 알파로 나눈 색끼리 잰다(투명 픽셀의 숨은 RGB 는
 * 알파 0 이라 섞이지 않는다).
 */
function bilateralPass(
  planes: Float32Array[], width: number, height: number, horizontal: boolean, radius: number, stride: number, spatial: Float64Array,
  range: Float64Array,
): void {
  const [red, green, blue, alpha] = planes as [Float32Array, Float32Array, Float32Array, Float32Array];
  const outRed = new Float32Array(red.length), outGreen = new Float32Array(red.length);
  const outBlue = new Float32Array(red.length), outAlpha = new Float32Array(red.length);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const index = y * width + x, a0 = alpha[index]!;
      if (a0 <= 1e-6) continue;
      const r0 = red[index]! / a0, g0 = green[index]! / a0, b0 = blue[index]! / a0;
      let sumRed = 0, sumGreen = 0, sumBlue = 0, sumAlpha = 0, total = 0;
      for (let k = -radius; k <= radius; k += stride) {
        const nx = horizontal ? x + k : x, ny = horizontal ? y : y + k;
        if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
        const neighbour = ny * width + nx, a = alpha[neighbour]!;
        if (a <= 1e-6) continue;
        const dr = red[neighbour]! / a - r0, dg = green[neighbour]! / a - g0, db = blue[neighbour]! / a - b0;
        const w = spatial[k + radius]! * range[Math.min(RANGE_STEPS, Math.round(Math.sqrt(dr * dr + dg * dg + db * db) * RANGE_PER_UNIT))]!;
        sumRed += red[neighbour]! * w; sumGreen += green[neighbour]! * w; sumBlue += blue[neighbour]! * w; sumAlpha += a * w;
        total += w;
      }
      outRed[index] = sumRed / total; outGreen[index] = sumGreen / total; outBlue[index] = sumBlue / total; outAlpha[index] = sumAlpha / total;
    }
  }
  red.set(outRed); green.set(outGreen); blue.set(outBlue); alpha.set(outAlpha);
}

/** 색을 count 개 대표색으로 줄인다(k-평균). colors 는 [r, g, b] 셋씩, 보이는 픽셀만 쓴다. 대표색 [r, g, b]×count 를 돌려준다. */
function kMeans(colors: Float32Array, visible: Uint32Array, count: number): Float64Array {
  const total = visible.length, stride = Math.max(1, Math.floor(total / SAMPLE_LIMIT));
  const samples: number[] = [];
  for (let k = 0; k < total; k += stride) samples.push(visible[k]!);
  const centers = new Float64Array(count * 3);
  // 결정적 시작점: 첫 표본, 그다음은 이미 고른 대표색에서 가장 먼 표본(가장 먼 점 우선).
  const nearest = new Float64Array(samples.length).fill(Infinity);
  let pick = samples[0]!;
  for (let c = 0; c < count; c += 1) {
    centers[c * 3] = colors[pick * 3]!; centers[c * 3 + 1] = colors[pick * 3 + 1]!; centers[c * 3 + 2] = colors[pick * 3 + 2]!;
    let farthest = -1;
    samples.forEach((sample, s) => {
      const dr = colors[sample * 3]! - centers[c * 3]!, dg = colors[sample * 3 + 1]! - centers[c * 3 + 1]!, db = colors[sample * 3 + 2]! - centers[c * 3 + 2]!;
      nearest[s] = Math.min(nearest[s]!, dr * dr + dg * dg + db * db);
      if (nearest[s]! > farthest) {
        farthest = nearest[s]!;
        pick = sample;
      }
    });
  }
  const sums = new Float64Array(count * 4);
  for (let round = 0; round < KMEANS_ROUNDS; round += 1) {
    sums.fill(0);
    for (const sample of samples) {
      const c = nearestCenter(centers, count, colors[sample * 3]!, colors[sample * 3 + 1]!, colors[sample * 3 + 2]!);
      sums[c * 4] += colors[sample * 3]!; sums[c * 4 + 1] += colors[sample * 3 + 1]!; sums[c * 4 + 2] += colors[sample * 3 + 2]!;
      sums[c * 4 + 3] += 1;
    }
    for (let c = 0; c < count; c += 1) {
      const n = sums[c * 4 + 3]!;
      if (n > 0) {
        centers[c * 3] = sums[c * 4]! / n; centers[c * 3 + 1] = sums[c * 4 + 1]! / n; centers[c * 3 + 2] = sums[c * 4 + 2]! / n;
      }
    }
  }
  return centers;
}

function nearestCenter(centers: Float64Array, count: number, red: number, green: number, blue: number): number {
  let best = 0, bestDistance = Infinity;
  for (let c = 0; c < count; c += 1) {
    const dr = red - centers[c * 3]!, dg = green - centers[c * 3 + 1]!, db = blue - centers[c * 3 + 2]!;
    const distance = dr * dr + dg * dg + db * db;
    if (distance < bestDistance) {
      bestDistance = distance;
      best = c;
    }
  }
  return best;
}

/** 색 처리: 양방향 필터로 고른 뒤 대표색으로 줄인 색 [r, g, b]×픽셀(보이는 픽셀만 채운다). */
function flattenColors(image: StudioFilterGalleryImage, params: StudioFilterGalleryParams, scale: number): Float32Array {
  const { width, height, data } = image, count = width * height;
  const planes = [new Float32Array(count), new Float32Array(count), new Float32Array(count), new Float32Array(count)];
  const visible: number[] = [];
  for (let index = 0, offset = 0; index < count; index += 1, offset += 4) {
    const a = data[offset + 3]! / 255;
    planes[0]![index] = data[offset]! * a; planes[1]![index] = data[offset + 1]! * a; planes[2]![index] = data[offset + 2]! * a;
    planes[3]![index] = a;
    if (a > 0) visible.push(index);
  }
  const sigma = (readSlider(params, COLOR_BLUR) * scale) / 2;
  if (sigma > 0) {
    // 넓은 공간 무게는 매끄러워 표본을 성기게 둬도 된다: 한 방향 표본을 MAX_TAPS 개 안으로(가운데 0 을 지나는 고른 간격).
    const radius = Math.min(40, Math.ceil(2 * sigma)), stride = Math.max(1, Math.ceil((2 * radius + 1) / MAX_TAPS));
    const spatial = new Float64Array(2 * radius + 1);
    for (let k = -radius; k <= radius; k += 1) spatial[k + radius] = Math.exp(-(k * k) / (2 * sigma * sigma));
    const sigmaRange = 8 + 1.2 * readSlider(params, BLENDING), range = new Float64Array(RANGE_STEPS + 1);
    for (let step = 0; step <= RANGE_STEPS; step += 1) range[step] = Math.exp(-((step / RANGE_PER_UNIT) ** 2) / (2 * sigmaRange * sigmaRange));
    const start = radius - (radius % stride);
    bilateralPass(planes, width, height, true, start, stride, spatial.subarray(radius - start), range);
    bilateralPass(planes, width, height, false, start, stride, spatial.subarray(radius - start), range);
  }
  const colors = new Float32Array(count * 3);
  for (const index of visible) {
    const a = Math.max(1e-6, planes[3]![index]!);
    colors[index * 3] = planes[0]![index]! / a; colors[index * 3 + 1] = planes[1]![index]! / a; colors[index * 3 + 2] = planes[2]![index]! / a;
  }
  if (visible.length === 0) return colors;
  const centersCount = Math.min(Math.round(readSlider(params, COLORS)), visible.length);
  const centers = kMeans(colors, Uint32Array.from(visible), centersCount);
  for (const index of visible) {
    const c = nearestCenter(centers, centersCount, colors[index * 3]!, colors[index * 3 + 1]!, colors[index * 3 + 2]!);
    colors[index * 3] = centers[c * 3]!; colors[index * 3 + 1] = centers[c * 3 + 1]!; colors[index * 3 + 2] = centers[c * 3 + 2]!;
  }
  return colors;
}

/** 선 처리: 선 덮임(0~1). */
function extractLines(image: StudioFilterGalleryImage, params: StudioFilterGalleryParams, scale: number): Float32Array {
  const { width, height } = image, simplicity = readSlider(params, SIMPLICITY);
  // 선 단순함만큼 더 흐린 휘도(반지름 0.5~4px 상자 두 번, 소수 반지름은 두 정수 반지름 결과를 섞음)에서 경계를 찾는다.
  const luma = blurLuma(image, (0.5 + (simplicity / 100) * 3.5) * scale, 2);
  const lines = centerLines(luma, width, height, lineThreshold(readSlider(params, DENSITY)), Math.round(simplicity * 0.3 * scale));
  return lineCoverage(lines, width, height, readSlider(params, LINE_WIDTH) * scale, (readSlider(params, ANTIALIAS) / 100) * 3);
}

function applyColorAndLines(
  image: StudioFilterGalleryImage, params: StudioFilterGalleryParams, context: { readonly seed: number; readonly scale: number },
): void {
  const { width, height, data } = image;
  if (width <= 0 || height <= 0) return;
  const scale = Number.isFinite(context.scale) && context.scale > 0 ? context.scale : 1;
  const process = readSelect(params, PROCESS);
  const colors = process === "lines" ? null : flattenColors(image, params, scale);
  const lines = process === "color" ? null : extractLines(image, params, scale);
  const lineColor = readColor(params, LINE_COLOR), opacity = readSlider(params, LINE_OPACITY) / 100;
  for (let index = 0, offset = 0; index < width * height; index += 1, offset += 4) {
    if (data[offset + 3] === 0) continue;
    let red = colors ? colors[index * 3]! : 255, green = colors ? colors[index * 3 + 1]! : 255, blue = colors ? colors[index * 3 + 2]! : 255;
    if (lines) {
      const cover = lines[index]! * opacity;
      red += (lineColor[0] - red) * cover; green += (lineColor[1] - green) * cover; blue += (lineColor[2] - blue) * cover;
    }
    data[offset] = red; data[offset + 1] = green; data[offset + 2] = blue;
  }
}

/** 양방향 필터 한 방향 표본 수(색 흐림 px 기준, 문서 배율 1). */
function bilateralTaps(colorBlur: number): number {
  const sigma = colorBlur / 2;
  if (sigma <= 0) return 0;
  const radius = Math.min(40, Math.ceil(2 * sigma)), stride = Math.max(1, Math.ceil((2 * radius + 1) / MAX_TAPS));
  return 2 * Math.floor(radius / stride) + 1;
}

/**
 * 작업량: 2026-11-30 실측(512² 사진형 그림, 보정 효과 14종과 번갈아 잼) — 선은 밀도·굵기에 따라 약 4.1~5.5 단위라 5.5, 색은 고정
 * 약 1.25 + 색 하나마다 약 0.075(가장 가까운 대표색 찾기) + 양방향 필터 표본 하나마다 약 0.42(두 방향; 표본이 성긴 큰 색 흐림이
 * 9표본의 약 0.38 보다 무거워 큰 쪽에 맞춤), × 1.15.
 */
const colorAndLinesCost = (params: StudioFilterGalleryParams): number => {
  const process = readSelect(params, PROCESS);
  const lines = process === "color" ? 0 : 5.5;
  const color = process === "lines"
    ? 0
    : 1.25 + 0.075 * Math.round(readSlider(params, COLORS)) + 0.42 * 2 * bilateralTaps(readSlider(params, COLOR_BLUR));
  return Math.ceil((lines + color) * 1.15 * 10 - 1e-9) / 10;
};

const colorAndLines: StudioFilterGalleryEffectDef = {
  id: "artistic.color-and-lines",
  category: "artistic",
  label: "색·선 아티스틱",
  description: "사진을 애니메이션 배경처럼 바꿉니다. 색 경계를 지키며 고르게 흐린 뒤 몇 가지 대표색으로 줄인 색면에, 윤곽선을 뽑아 굵기·불투명도·부드러움을 맞춰 얹습니다(색만·선만도 고를 수 있습니다).",
  references: [
    "CLIP STUDIO PAINT · 아티스틱(Artistic: 색과 선·색만·선만, 선 굵기·단순함·밀도·불투명도·안티에일리어싱, 색 섞기·색 흐림·색 수)",
    "https://help.clip-studio.com/en-us/manual_en/390_filters/Filters.htm",
  ],
  params: [PROCESS, LINE_WIDTH, SIMPLICITY, DENSITY, LINE_OPACITY, ANTIALIAS, BLENDING, COLOR_BLUR, COLORS, LINE_COLOR],
  cost: colorAndLinesCost({}),
  costFor: colorAndLinesCost,
  apply: applyColorAndLines,
};

/** 색·선 아티스틱 효과(분류 artistic). 등록부가 예술 효과 분류 끝에 둔다. */
export const STUDIO_FILTER_GALLERY_COLOR_AND_LINES_EFFECTS: readonly StudioFilterGalleryEffectDef[] = [colorAndLines];
