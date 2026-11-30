/**
 * 기기 안 만화 글자 인식의 색·질감 추정(순수·결정적, 브라우저 API 없음).
 *
 * - estimateStudioComicOcrColors: 글자 덩어리 영역의 배경색·잉크색과 배경 질감(편차·잔무늬·기울기)을 추정한다.
 * - isStudioComicOcrTexturedBackground: 그 추정으로 말풍선 안 글자를 한 색으로 지워도 되는지(평평한지) 정한다.
 * - dilateStudioComicOcrMask: 0/1 마스크를 체비쇼프 반지름만큼 넓힌다(잉크 주변 빼기, 지우기 마스크 다듬기).
 *
 * 잉크 쪽 판정은 줄 나누기와 같다(studio-comic-ocr-layout.ts의 studioComicOcrInkSide). 알파는 쓰지 않는다(영역을
 * 그리는 쪽이 불투명 바탕 위에 그린다).
 *
 * 평평함 판정(2026-11-30): 배경 휘도의 중앙값 절대 편차(MAD)만 보면, 배경의 절반 넘게가 종이색인 옅은 스크린톤
 * (점 6~36%)과 부드러운 그라데이션·광택이 0~10으로 나와 단색으로 지워졌다(톤에 흰 사각형, 그라데이션에 평평한 자국).
 * 그래서 두 값을 더 본다.
 * - 잔무늬(backgroundTexture): 잉크에서 2px보다 먼 배경 픽셀의 |휘도 − 중앙값| 95번째 백분위수. 흰 말풍선은 0, 점
 *   16% 톤은 105였다. 잉크 주변 2px을 빼서 글자 가장자리의 중간색이 섞이지 않는다.
 * - 기울기(backgroundSlope): 영역 바깥 3px 띠(위·아래·왼쪽·오른쪽)의 배경 휘도 중앙값에서 max(|위 − 아래|,
 *   |왼쪽 − 오른쪽|). 흰 말풍선은 0, 흰색 → 푸른 회색 그라데이션 말풍선은 9였다.
 * 잔무늬가 8보다 크거나 기울기가 4보다 크면(또는 예전 편차가 12보다 크면) 질감 있는 바탕으로 보고 내용 인식
 * 채우기로 지운다. 평평한 바탕을 질감으로 잘못 보면 말풍선 안쪽만 보는 내용 인식 채우기가 되어 결과가 거의 같지만,
 * 질감을 평평하다고 잘못 보면 눈에 띄는 단색 자국이 남으므로 질감 쪽으로 기운다.
 */
import { studioComicOcrInkSide, toStudioComicOcrGray } from "./studio-comic-ocr-layout";
import { STUDIO_COMIC_OCR_LIMITS, type StudioComicOcrColors, type StudioComicOcrRgb } from "./studio-comic-ocr-types";

/** 평평함 판정 기준. */
const FLATNESS = {
  clearRadius: 2, // 잔무늬는 잉크에서 체비쇼프 거리로 이 값보다 먼 배경 픽셀만 본다.
  clearMinShare: 0.05, // 그런 픽셀이 영역의 이 비율보다 적으면 잉크가 영역 전체에 퍼진 톤으로 보고 잔무늬를 최대로 둔다.
  texturePercentile: 0.95, // 잔무늬 = |휘도 − 중앙값|의 이 백분위수.
  textureLimit: 8, // 잔무늬가 이 값보다 크면 질감이다.
  borderStrip: 3, // 기울기는 바깥 이 폭(px)의 띠에서 잰다.
  stripMinPixels: 8, // 띠의 배경 픽셀이 이보다 적으면 그 축의 기울기는 재지 않는다.
  slopeLimit: 4, // 기울기가 이 값보다 크면 질감이다.
} as const;

/** 히스토그램의 가운데 값(정렬했을 때 floor(count / 2)번째, 즉 짝수 개면 큰 쪽). 비었으면 0. */
function histogramMedian(histogram: Uint32Array, count: number): number {
  return histogramRank(histogram, Math.floor(count / 2));
}

/** 정렬했을 때 rank번째(0부터) 값. 범위 밖이면 마지막 값 쪽으로 자른다. 비었으면 0. */
function histogramRank(histogram: Uint32Array, rank: number): number {
  let seen = 0;
  let last = 0;
  for (let value = 0; value < histogram.length; value += 1) {
    if (histogram[value] === 0) continue;
    seen += histogram[value];
    last = value;
    if (seen > rank) return value;
  }
  return last;
}

/** |값 − 중앙값|의 히스토그램. */
function deviationHistogram(histogram: Uint32Array, count: number): Uint32Array {
  const median = histogramMedian(histogram, count);
  const deviations = new Uint32Array(256);
  for (let value = 0; value < 256; value += 1) deviations[Math.abs(value - median)] += histogram[value];
  return deviations;
}

/** 휘도 히스토그램의 중앙값 절대 편차(MAD). */
function histogramMedianDeviation(histogram: Uint32Array, count: number): number {
  return histogramMedian(deviationHistogram(histogram, count), count);
}

interface ChannelHistograms { readonly r: Uint32Array; readonly g: Uint32Array; readonly b: Uint32Array; count: number }

function emptyChannels(): ChannelHistograms {
  return { r: new Uint32Array(256), g: new Uint32Array(256), b: new Uint32Array(256), count: 0 };
}

function channelMedian({ r, g, b, count }: ChannelHistograms): StudioComicOcrRgb {
  return { r: histogramMedian(r, count), g: histogramMedian(g, count), b: histogramMedian(b, count) };
}

/**
 * 0/1 마스크(width × height, 행 우선)를 체비쇼프 반지름 radius만큼 넓힌 새 0/1 마스크. 가로로 한 번, 세로로 한 번
 * 이어 세기로 넓힌다(반지름에 상관없이 픽셀마다 상수 시간). radius가 0 이하이면 0이 아닌 픽셀을 1로 옮긴 사본이다.
 * 크기가 1 이상의 정수가 아니거나 길이가 맞지 않거나 radius가 유한하지 않으면 RangeError.
 */
export function dilateStudioComicOcrMask(mask: Uint8Array, width: number, height: number, radius: number): Uint8Array {
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1 || mask.length !== width * height) {
    throw new RangeError("넓힐 마스크의 크기가 올바르지 않습니다.");
  }
  if (!Number.isFinite(radius)) throw new RangeError("마스크를 넓힐 반지름이 올바르지 않습니다.");
  const reach = Math.max(0, Math.floor(radius));
  const rows = new Uint8Array(mask.length);
  for (let y = 0; y < height; y += 1) {
    const base = y * width;
    let run = 0;
    for (let x = -reach; x < width; x += 1) {
      const enter = x + reach;
      if (enter < width && mask[base + enter] !== 0) run += 1;
      const leave = x - reach - 1;
      if (leave >= 0 && mask[base + leave] !== 0) run -= 1;
      if (x >= 0 && run > 0) rows[base + x] = 1;
    }
  }
  const out = new Uint8Array(mask.length);
  for (let x = 0; x < width; x += 1) {
    let run = 0;
    for (let y = -reach; y < height; y += 1) {
      const enter = y + reach;
      if (enter < height && rows[enter * width + x] === 1) run += 1;
      const leave = y - reach - 1;
      if (leave >= 0 && rows[leave * width + x] === 1) run -= 1;
      if (y >= 0 && run > 0) out[y * width + x] = 1;
    }
  }
  return out;
}

/**
 * 잉크에서 clearRadius보다 먼 배경 픽셀의 |휘도 − 중앙값| 백분위수. 그런 픽셀이 영역의 clearMinShare보다 적으면
 * 255다: Otsu가 어두운 톤 점·빗금을 글자와 같은 쪽으로 묶으면 잉크 주변이 영역 전체를 덮는다(실제 말풍선 글자
 * 영역은 61% 이상이 남았고, 어두운 점·빗금 톤은 0~1.3%만 남았다).
 */
function backgroundTextureOf(gray: Uint8ClampedArray, background: Uint8Array, width: number, height: number): number {
  const ink = new Uint8Array(gray.length);
  for (let pixel = 0; pixel < gray.length; pixel += 1) ink[pixel] = background[pixel] === 1 ? 0 : 1;
  const near = dilateStudioComicOcrMask(ink, width, height, FLATNESS.clearRadius);
  const histogram = new Uint32Array(256);
  let count = 0;
  for (let pixel = 0; pixel < gray.length; pixel += 1) {
    if (near[pixel] === 1) continue;
    histogram[gray[pixel]] += 1;
    count += 1;
  }
  if (count < FLATNESS.clearMinShare * gray.length) return 255;
  const rank = Math.min(count - 1, Math.floor(FLATNESS.texturePercentile * (count - 1)));
  return histogramRank(deviationHistogram(histogram, count), rank);
}

/** 사각형 [x1, x2) × [y1, y2) 안 배경 픽셀의 휘도 중앙값. 배경 픽셀이 stripMinPixels보다 적으면 null. */
function stripMedian(
  gray: Uint8ClampedArray,
  background: Uint8Array,
  width: number,
  rect: { readonly x1: number; readonly y1: number; readonly x2: number; readonly y2: number },
): number | null {
  const histogram = new Uint32Array(256);
  let count = 0;
  for (let y = rect.y1; y < rect.y2; y += 1) {
    for (let x = rect.x1; x < rect.x2; x += 1) {
      const pixel = y * width + x;
      if (background[pixel] !== 1) continue;
      histogram[gray[pixel]] += 1;
      count += 1;
    }
  }
  return count < FLATNESS.stripMinPixels ? null : histogramMedian(histogram, count);
}

function medianGap(first: number | null, second: number | null): number {
  return first === null || second === null ? 0 : Math.abs(first - second);
}

/** 바깥 띠(위·아래, 왼쪽·오른쪽) 배경 휘도 중앙값의 차이 가운데 큰 값. */
function backgroundSlopeOf(gray: Uint8ClampedArray, background: Uint8Array, width: number, height: number): number {
  const rows = Math.min(FLATNESS.borderStrip, Math.floor(height / 2));
  const columns = Math.min(FLATNESS.borderStrip, Math.floor(width / 2));
  const vertical = rows < 1 ? 0 : medianGap(
    stripMedian(gray, background, width, { x1: 0, y1: 0, x2: width, y2: rows }),
    stripMedian(gray, background, width, { x1: 0, y1: height - rows, x2: width, y2: height }),
  );
  const horizontal = columns < 1 ? 0 : medianGap(
    stripMedian(gray, background, width, { x1: 0, y1: 0, x2: columns, y2: height }),
    stripMedian(gray, background, width, { x1: width - columns, y1: 0, x2: width, y2: height }),
  );
  return Math.max(vertical, horizontal);
}

/**
 * 영역 RGBA(행 우선)의 배경색·잉크색과 배경 질감을 추정한다. 휘도에 Otsu를 써서 나눈 두 쪽 가운데 다수 쪽(같으면
 * 밝은 쪽)이 배경, 소수 쪽이 잉크다. 소수 쪽이 30% 이상이라 애매하면 바깥 테두리의 60% 이상을 차지하는 쪽을
 * 배경으로 본다(splitStudioComicOcrLines의 잉크 판정과 같다).
 * - background·ink: 각 쪽 픽셀의 채널별 중앙값.
 * - backgroundSpread: 배경 픽셀 휘도의 MAD와 영역 전체 휘도의 MAD 가운데 큰 값(두 단계 스크린톤에서 Otsu가 글자
 *   대신 바탕 무늬를 가르면 배경 쪽만 보면 평평해 보이므로 전체 MAD도 본다).
 * - backgroundTexture: 잉크에서 2px보다 먼 배경 픽셀의 |휘도 − 중앙값| 95번째 백분위수(옅은 스크린톤·광택).
 * - backgroundSlope: 바깥 3px 띠의 배경 휘도 중앙값 차이 max(|위 − 아래|, |왼쪽 − 오른쪽|)(그라데이션).
 * 질감 판정은 isStudioComicOcrTexturedBackground가 한다. 잉크 쪽 픽셀이 없으면(한 가지 색) 잉크색은 배경 휘도가
 * 128 이상이면 검정, 아니면 흰색이다. 길이가 width × height × 4가 아니거나 크기가 1 이상의 정수가 아니면 RangeError.
 */
export function estimateStudioComicOcrColors(
  rgba: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
): StudioComicOcrColors {
  const gray = toStudioComicOcrGray(rgba, width, height);
  const { threshold, inkIsDark } = studioComicOcrInkSide(gray, width, height);
  const background = emptyChannels();
  const ink = emptyChannels();
  const backgroundLuma = new Uint32Array(256);
  const allLuma = new Uint32Array(256);
  const backgroundMask = new Uint8Array(gray.length);
  for (let pixel = 0; pixel < gray.length; pixel += 1) {
    const isBackground = (gray[pixel] <= threshold) !== inkIsDark;
    const target = isBackground ? background : ink;
    const source = pixel * 4;
    target.r[rgba[source]] += 1;
    target.g[rgba[source + 1]] += 1;
    target.b[rgba[source + 2]] += 1;
    target.count += 1;
    if (isBackground) {
      backgroundLuma[gray[pixel]] += 1;
      backgroundMask[pixel] = 1;
    }
    allLuma[gray[pixel]] += 1;
  }
  const backgroundSpread = Math.max(
    histogramMedianDeviation(backgroundLuma, background.count),
    histogramMedianDeviation(allLuma, gray.length),
  );
  const level = histogramMedian(backgroundLuma, background.count) >= 128 ? 0 : 255;
  const inkColor = ink.count > 0 ? channelMedian(ink) : { r: level, g: level, b: level };
  return {
    background: channelMedian(background),
    ink: inkColor,
    backgroundSpread,
    backgroundTexture: backgroundTextureOf(gray, backgroundMask, width, height),
    backgroundSlope: backgroundSlopeOf(gray, backgroundMask, width, height),
  };
}

/**
 * 배경이 질감 있는(한 색으로 지우면 자국이 남는) 바탕인지: backgroundSpread가 texturedSpread(12)보다 크거나,
 * backgroundTexture가 8보다 크거나, backgroundSlope가 4보다 크면 그렇다. 잔무늬·기울기가 없는 예전 추정값은
 * backgroundSpread만 본다.
 */
export function isStudioComicOcrTexturedBackground(colors: StudioComicOcrColors): boolean {
  return colors.backgroundSpread > STUDIO_COMIC_OCR_LIMITS.texturedSpread
    || (colors.backgroundTexture ?? 0) > FLATNESS.textureLimit
    || (colors.backgroundSlope ?? 0) > FLATNESS.slopeLimit;
}
