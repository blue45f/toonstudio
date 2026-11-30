/**
 * 필터 갤러리 · 글리치(`distort.glitch`) — 아티팩트·웨이브·시그널·디버지 네 방식의 디지털·아날로그 영상 고장 흉내.
 *
 * Procreate 핸드북 "Glitch"(https://help.procreate.com/procreate/handbook/adjustments/adjustments-glitch)의 공개 기능
 * 설명만 보고 새로 구현했다. 핸드북은 방식별 모양과 슬라이더의 뜻만 밝히고 식·범위는 밝히지 않아 아래 정의는 여기서 정했다.
 *   - 아티팩트: 흩어진 가로줄과 어긋난 블록. 양·블록 크기를 0 으로 두고 글리치만 올리면 작은 가로줄만 생기고, 양·블록 크기가
 *     어긋난 블록을 더한다. 아주 세면 블록이 눈보라처럼 잡음으로 덮인다.
 *   - 웨이브: 아날로그 신호가 덜 맞춰진 듯 가로로 출렁인다. 진폭(가로 이동량)이나 주파수(세로 방향 물결 수)가 0 이면 효과가 없다.
 *     확대가 가로 띠 높이이고, 아주 세면 띠 사이가 주사선처럼 어두워진다.
 *   - 시그널: 이어진 가로줄과 흩어진 블록, 약간의 그림 밀림. 양·블록 크기가 모두 0 이면 효과가 없다. 아주 세면 줄이 흑백·원색
 *     블록과 섞인 주사선이 된다.
 *   - 디버지: 색수차와 어긋난 가로줄. 빨강 평면은 + 면 오른쪽 아래, 초록은 + 면 오른쪽 위, 파랑은 + 면 아래로 민다. 초록 이동은
 *     블록·가로줄이 어긋나는 양도 정한다. 세 이동이 모두 0 이면 효과가 없다.
 * 공통: 글리치(%)가 전체 세기, 확대가 블록·줄의 크기(문서 px × context.scale)다. 줄·블록의 자리와 어긋남은 context.seed 로 정해
 * 같은 시드는 같은 결과를 낸다.
 *
 * 슬라이더가 칸마다 이어서 바뀌도록 모든 양을 연속으로 둔다: 이동은 소수 px 이고 알파를 곱한 선형(쌍선형) 보간으로 읽는다. 줄·
 * 블록은 문턱을 넘는 순간 켜지지 않고 문턱 근처에서 이동·물듦이 0 부터 자라며, 블록 수는 소수(마지막 블록은 그 소수만큼)이고,
 * 줄·블록 크기도 소수 px 다. 투명한 그림은 옮긴 자리의 알파를 함께 옮기고, 디버지의 채널별 이동은 색수차 효과와 같은 흰 종이
 * 바탕 규칙(덮이지 않은 채널은 흰 종이)으로 덮임을 합친다.
 *
 * 작업량은 방식에 따라 갈려(2026-11-30 실측, 512² 사진형 그림, 문서 3절 방법) costFor 가 방식별로 낸다(GLITCH_COSTS). 매개변수별
 * 배율 곱(실측 모델)으로는 방식 사이의 차이를 맞출 수 없어 정의에 직접 둔다.
 */
import { clamp01, hash1, hash2, luma } from "./studio-filter-gallery-kernel-utils";
import { paramChoices, paramSelect, paramSlider, readSelect, readSlider } from "./studio-filter-gallery-param-specs";

import type { StudioFilterGalleryEffectDef, StudioFilterGalleryImage, StudioFilterGalleryParams } from "./studio-filter-gallery-types";

const GLITCH_MODES = [["artifact", "아티팩트"], ["wave", "웨이브"], ["signal", "시그널"], ["diverge", "디버지"]] as const;
type GlitchMode = (typeof GLITCH_MODES)[number][0];

const GL_MODE = paramSelect<GlitchMode>("mode", "방식", paramChoices(...GLITCH_MODES), "artifact");
const GL_GLITCH = paramSlider("glitch", "글리치", 0, 100, 60, "%");
const GL_AMOUNT = paramSlider("amount", "양", 0, 100, 50, "%");
const GL_BLOCK = paramSlider("blockSize", "블록 크기", 0, 100, 40, "%");
const GL_ZOOM = paramSlider("zoom", "확대", 0, 100, 30, "%");
const GL_AMPLITUDE = paramSlider("amplitude", "진폭", 0, 100, 50, "%");
const GL_FREQUENCY = paramSlider("frequency", "주파수", 0, 100, 40, "%");
const GL_RED = paramSlider("redShift", "빨강 이동", -100, 100, 40, "%");
const GL_GREEN = paramSlider("greenShift", "초록 이동", -100, 100, -30, "%");
const GL_BLUE = paramSlider("blueShift", "파랑 이동", -100, 100, 20, "%");

/** 줄·블록이 문턱을 지나 이동·물듦이 0 에서 다 자랄 때까지의 폭(문턱 확률 단위). */
const FADE = 0.06;

/** 문턱 p 와 난수 h 로 정한 켜짐 정도(0~1). p 가 h 를 FADE 만큼 넘으면 다 켜진다. */
const fadeIn = (threshold: number, random: number): number => clamp01((threshold - random) / FADE);

/** 줄·블록의 기본 단위(px, 소수). 확대 0% 면 2px, 100% 면 32px 이다. */
const unitPx = (zoom: number, scale: number): number => (2 + 0.3 * zoom) * scale;

/**
 * 원본에서 (sx, sy)(소수, 가장자리 반복)를 알파를 곱한 쌍선형으로 읽어 data 의 offset 에 쓴다. 투명 픽셀의 숨은 RGB 는 알파 0 을
 * 곱해 섞이지 않는다.
 */
function sampleInto(
  data: Uint8ClampedArray, offset: number, source: Uint8ClampedArray, width: number, height: number, sx: number, sy: number,
): void {
  const fx = sx < 0 ? 0 : sx > width - 1 ? width - 1 : sx, fy = sy < 0 ? 0 : sy > height - 1 ? height - 1 : sy;
  const x0 = Math.floor(fx), y0 = Math.floor(fy), x1 = Math.min(width - 1, x0 + 1), y1 = Math.min(height - 1, y0 + 1);
  const tx = fx - x0, ty = fy - y0;
  const o00 = (y0 * width + x0) * 4, o10 = (y0 * width + x1) * 4, o01 = (y1 * width + x0) * 4, o11 = (y1 * width + x1) * 4;
  const w00 = (1 - tx) * (1 - ty) * source[o00 + 3]!, w10 = tx * (1 - ty) * source[o10 + 3]!;
  const w01 = (1 - tx) * ty * source[o01 + 3]!, w11 = tx * ty * source[o11 + 3]!;
  const alpha = w00 + w10 + w01 + w11;
  if (alpha <= 0) {
    data[offset + 3] = 0;
    return;
  }
  for (let channel = 0; channel < 3; channel += 1) {
    data[offset + channel] =
      (source[o00 + channel]! * w00 + source[o10 + channel]! * w10 + source[o01 + channel]! * w01 + source[o11 + channel]! * w11) / alpha;
  }
  data[offset + 3] = alpha;
}

/** 사각형 [x0, x1)×[y0, y1)(소수 경계, 픽셀 중심이 안이면 포함)을 원본에서 (dx, dy) 만큼 어긋나게 다시 읽는다. */
function shiftRect(
  image: StudioFilterGalleryImage, source: Uint8ClampedArray, x0: number, y0: number, x1: number, y1: number, dx: number, dy: number,
): void {
  if (dx === 0 && dy === 0) return;
  const { width, height, data } = image;
  const left = Math.max(0, Math.ceil(x0 - 0.5)), right = Math.min(width, Math.ceil(x1 - 0.5));
  const top = Math.max(0, Math.ceil(y0 - 0.5)), bottom = Math.min(height, Math.ceil(y1 - 0.5));
  for (let y = top; y < bottom; y += 1) {
    for (let x = left; x < right; x += 1) sampleInto(data, (y * width + x) * 4, source, width, height, x - dx, y - dy);
  }
}

/**
 * 사각형 안의 색을 strength(0~1)만큼 물들인다(알파는 그대로). kind: 0 흑백, 1~3 빨강·초록·파랑만 남김, 4 잡음 회색.
 */
function tintRect(
  image: StudioFilterGalleryImage, x0: number, y0: number, x1: number, y1: number, kind: number, strength: number, seed: number,
): void {
  if (strength <= 0) return;
  const { width, height, data } = image;
  const left = Math.max(0, Math.ceil(x0 - 0.5)), right = Math.min(width, Math.ceil(x1 - 0.5));
  const top = Math.max(0, Math.ceil(y0 - 0.5)), bottom = Math.min(height, Math.ceil(y1 - 0.5));
  for (let y = top; y < bottom; y += 1) {
    for (let x = left; x < right; x += 1) {
      const offset = (y * width + x) * 4;
      if (data[offset + 3] === 0) continue;
      const red = data[offset]!, green = data[offset + 1]!, blue = data[offset + 2]!;
      let tr: number, tg: number, tb: number;
      if (kind === 0) {
        tr = tg = tb = luma(red, green, blue);
      } else if (kind === 4) {
        tr = tg = tb = 255 * hash2(x, y, seed);
      } else {
        tr = kind === 1 ? red : 0; tg = kind === 2 ? green : 0; tb = kind === 3 ? blue : 0;
      }
      data[offset] = red + (tr - red) * strength;
      data[offset + 1] = green + (tg - green) * strength;
      data[offset + 2] = blue + (tb - blue) * strength;
    }
  }
}

/** 아티팩트: 흩어진 가로줄 + 어긋난 블록(+ 아주 셀 때 잡음 블록). */
function applyArtifact(image: StudioFilterGalleryImage, glitch: number, amount: number, block: number, unit: number, seed: number): void {
  const { width, height } = image;
  const source = image.data.slice();
  const band = Math.max(1, unit / 2);
  for (let index = 0; index * band < height; index += 1) {
    const on = fadeIn(0.45 * glitch, hash1(index, seed));
    if (on <= 0) continue;
    const start = hash1(index, seed + 1) * width;
    const length = (0.05 + 0.4 * hash1(index, seed + 2)) * width;
    const dx = (hash1(index, seed + 3) * 2 - 1 || 0.5) * unit * 4 * glitch * on;
    shiftRect(image, source, start, index * band, start + length, (index + 1) * band, dx, 0);
  }
  const size = unit * (1 + 5 * block);
  const count = glitch * amount * ((width * height) / (size * size)) * 0.2;
  const snow = Math.max(0, glitch * amount - 0.6) / 0.4;
  for (let index = 0; index < count; index += 1) {
    const weight = Math.min(1, count - index);
    const x = hash1(index, seed + 11) * width, y = hash1(index, seed + 12) * height;
    const w = size * (1 + 3 * hash1(index, seed + 13)), h = size;
    const dx = (hash1(index, seed + 14) * 2 - 1) * size * 2 * weight, dy = (hash1(index, seed + 15) * 2 - 1) * size * 0.5 * weight;
    shiftRect(image, source, x, y, x + w, y + h, dx, dy);
    tintRect(image, x, y, x + w, y + h, 4, fadeIn(snow, hash1(index, seed + 16)) * weight, seed + index);
  }
}

/** 웨이브: 행마다 가로로 출렁이게 옮기고, 띠(확대)마다 세기를 바꾸며 아주 셀 때 띠 사이를 어둡게 한다. */
function applyWave(image: StudioFilterGalleryImage, glitch: number, amplitude: number, frequency: number, unit: number, seed: number): void {
  if (amplitude <= 0 || frequency <= 0) return;
  const { width, height, data } = image;
  const source = data.slice();
  const peak = amplitude * glitch * 0.06 * width;
  const cycles = 0.5 + 11.5 * frequency;
  const phase = hash1(0, seed) * Math.PI * 2;
  const scan = Math.max(0, glitch - 0.5) * 2 * 0.35;
  for (let y = 0; y < height; y += 1) {
    const stripe = Math.floor((y + 0.5) / unit);
    const odd = (stripe & 1) === 1;
    const wave = Math.sin((Math.PI * 2 * cycles * y) / height + phase);
    const dx = peak * wave * (odd ? 1.6 : 1) * (0.75 + 0.5 * hash1(stripe, seed + 1));
    const dim = odd ? 1 - scan : 1;
    for (let x = 0, offset = y * width * 4; x < width; x += 1, offset += 4) {
      sampleInto(data, offset, source, width, height, x - dx, y);
      if (dim < 1) {
        data[offset] = data[offset]! * dim; data[offset + 1] = data[offset + 1]! * dim; data[offset + 2] = data[offset + 2]! * dim;
      }
    }
  }
}

/** 시그널: 약간의 그림 밀림 + 이어진 가로줄(밀리고 물든 띠) + 흩어진 흑백·원색 블록. */
function applySignal(image: StudioFilterGalleryImage, glitch: number, amount: number, block: number, unit: number, seed: number): void {
  if (amount <= 0 && block <= 0) return;
  const { width, height } = image;
  const drift = glitch * amount * unit * 0.75;
  if (drift !== 0) shiftRect(image, image.data.slice(), 0, 0, width, height, drift, 0);
  const shifted = image.data.slice();
  const band = Math.max(1, unit / 3);
  for (let index = 0; index * band < height; index += 1) {
    const on = fadeIn(0.5 * glitch * amount, hash1(index, seed + 21));
    if (on <= 0) continue;
    const dx = (hash1(index, seed + 22) * 2 - 1 || 0.5) * unit * 2 * glitch * on;
    shiftRect(image, shifted, 0, index * band, width, (index + 1) * band, dx, 0);
    tintRect(image, 0, index * band, width, (index + 1) * band, Math.floor(hash1(index, seed + 23) * 4), on, seed);
  }
  const size = unit * (1 + 4 * block);
  const count = glitch * block * ((width * height) / (size * size)) * 0.12;
  for (let index = 0; index < count; index += 1) {
    const x = hash1(index, seed + 31) * width, y = hash1(index, seed + 32) * height;
    const w = size * (1 + 2 * hash1(index, seed + 33));
    tintRect(image, x, y, x + w, y + size, Math.floor(hash1(index, seed + 34) * 4), Math.min(1, count - index), seed);
  }
}

/** 알파를 곱한 값(rgb × a)과 알파를 쌍선형으로 읽는다(가장자리 반복). out[0] = 값 × 덮임, out[1] = 덮임(0~255). */
function samplePremultiplied(
  source: Uint8ClampedArray, width: number, height: number, sx: number, sy: number, channel: number, out: Float64Array,
): void {
  const fx = sx < 0 ? 0 : sx > width - 1 ? width - 1 : sx, fy = sy < 0 ? 0 : sy > height - 1 ? height - 1 : sy;
  const x0 = Math.floor(fx), y0 = Math.floor(fy), x1 = Math.min(width - 1, x0 + 1), y1 = Math.min(height - 1, y0 + 1);
  const tx = fx - x0, ty = fy - y0;
  const o00 = (y0 * width + x0) * 4, o10 = (y0 * width + x1) * 4, o01 = (y1 * width + x0) * 4, o11 = (y1 * width + x1) * 4;
  const w00 = (1 - tx) * (1 - ty), w10 = tx * (1 - ty), w01 = (1 - tx) * ty, w11 = tx * ty;
  const a00 = source[o00 + 3]!, a10 = source[o10 + 3]!, a01 = source[o01 + 3]!, a11 = source[o11 + 3]!;
  out[1] = a00 * w00 + a10 * w10 + a01 * w01 + a11 * w11;
  out[0] = source[o00 + channel]! * a00 * w00 + source[o10 + channel]! * a10 * w10
    + source[o01 + channel]! * a01 * w01 + source[o11 + channel]! * a11 * w11;
}

/**
 * 디버지: 빨강·초록·파랑 평면을 저마다 소수 px 만큼 밀고(쌍선형), 초록 이동만큼 띠를 가로로 어긋나게 한다. 덮임은 흰 종이 바탕
 * 규칙으로 합쳐 투명 바탕 선화에도 색 테두리가 생긴다(덮이지 않은 채널은 흰 종이). 이동 한도는 짧은 변의 10%(적어도 8px)다.
 */
function applyDiverge(
  image: StudioFilterGalleryImage, glitch: number, red: number, green: number, blue: number, unit: number, seed: number,
): void {
  if (red === 0 && green === 0 && blue === 0) return;
  const { width, height, data } = image;
  const reach = Math.max(8, 0.1 * Math.min(width, height)) * glitch;
  const rs = red * reach, gs = green * reach, bs = blue * reach;
  const bandShift = new Float64Array(height);
  const band = Math.max(1, unit);
  for (let index = 0; index * band < height; index += 1) {
    const on = fadeIn(0.35 * glitch, hash1(index, seed + 41));
    if (on <= 0) continue;
    const dx = (hash1(index, seed + 42) * 2 - 1) * green * unit * 4 * glitch * on;
    for (let y = Math.ceil(index * band - 0.5); y < Math.min(height, Math.ceil((index + 1) * band - 0.5)); y += 1) bandShift[y] = dx;
  }
  const source = data.slice();
  const redSample = new Float64Array(2), greenSample = new Float64Array(2), blueSample = new Float64Array(2);
  for (let y = 0; y < height; y += 1) {
    // 띠 어긋남은 출력 행 기준으로 세 채널에 함께 준다(띠 전체가 옆으로 밀린 뒤 채널이 갈라진다).
    const shiftX = bandShift[y]!;
    for (let x = 0, offset = y * width * 4; x < width; x += 1, offset += 4) {
      samplePremultiplied(source, width, height, x - shiftX - rs, y - rs, 0, redSample);
      samplePremultiplied(source, width, height, x - shiftX - gs, y + gs, 1, greenSample);
      samplePremultiplied(source, width, height, x - shiftX, y - bs, 2, blueSample);
      const alpha = Math.max(redSample[1]!, greenSample[1]!, blueSample[1]!);
      if (alpha <= 0) {
        data[offset + 3] = 0;
        continue;
      }
      // 흰 종이 바탕: 채널 c 가 빼는 빛 = 덮임_c × 255 − 값_c × 덮임_c. 결과 색 = 255 − 뺀 빛 ÷ 결과 알파.
      data[offset] = 255 - (redSample[1]! * 255 - redSample[0]!) / alpha;
      data[offset + 1] = 255 - (greenSample[1]! * 255 - greenSample[0]!) / alpha;
      data[offset + 2] = 255 - (blueSample[1]! * 255 - blueSample[0]!) / alpha;
      data[offset + 3] = alpha;
    }
  }
}

/**
 * 방식별 작업량(2026-11-30 실측 × 1.15, 512² 사진형 그림 · 1 단위 ≈ 50ns/px). 아티팩트는 블록 수(양 × 글리치 ÷ 블록 넓이)에
 * 따라 기본값 약 0.26 에서 블록 크기 0·확대 0 의 약 1.19 까지 오르므로 양 × 글리치에 비례해 넉넉히 잡는다. 웨이브 약 1.0, 시그널
 * 약 1.27~1.56(양·블록 크기), 디버지 약 2.4(채널마다 쌍선형)다.
 */
const GLITCH_COSTS = { artifactFloor: 0.26, artifactPerAmount: 1.2, wave: 1, signalBase: 1.3, signalMax: 1.6, diverge: 2.45 } as const;

/** 방식별 작업량(기본값에서 cost 와 같다). */
function glitchCost(params: StudioFilterGalleryParams): number {
  const glitch = readSlider(params, GL_GLITCH) / 100, amount = readSlider(params, GL_AMOUNT) / 100;
  switch (readSelect(params, GL_MODE)) {
    case "artifact":
      return Math.max(GLITCH_COSTS.artifactFloor, GLITCH_COSTS.artifactPerAmount * amount * glitch);
    case "wave":
      return GLITCH_COSTS.wave;
    case "signal":
      return GLITCH_COSTS.signalBase
        + (GLITCH_COSTS.signalMax - GLITCH_COSTS.signalBase) * glitch * Math.max(amount, readSlider(params, GL_BLOCK) / 100);
    case "diverge":
      return GLITCH_COSTS.diverge;
  }
}

const glitchEffect: StudioFilterGalleryEffectDef = {
  id: "distort.glitch",
  category: "distort",
  label: "글리치",
  description:
    "아티팩트(흩어진 줄·어긋난 블록)·웨이브(출렁이는 주사선)·시그널(이어진 줄·흑백/원색 블록)·디버지(색수차·어긋난 줄) 네 방식으로 영상이 고장 난 듯 망가뜨립니다.",
  references: ["Procreate · 글리치(Glitch: Artifact·Wave·Signal·Diverge)"],
  params: [GL_MODE, GL_GLITCH, GL_AMOUNT, GL_BLOCK, GL_ZOOM, GL_AMPLITUDE, GL_FREQUENCY, GL_RED, GL_GREEN, GL_BLUE],
  // 기본값 작업량(빠진 매개변수는 기본값으로 읽는다).
  cost: glitchCost({}),
  costFor: glitchCost,
  apply(image, params, context) {
    const glitch = readSlider(params, GL_GLITCH) / 100;
    if (glitch <= 0) return;
    const scale = Number.isFinite(context.scale) && context.scale > 0 ? context.scale : 1;
    const unit = unitPx(readSlider(params, GL_ZOOM), scale);
    const seed = context.seed | 0;
    switch (readSelect(params, GL_MODE)) {
      case "artifact":
        applyArtifact(image, glitch, readSlider(params, GL_AMOUNT) / 100, readSlider(params, GL_BLOCK) / 100, unit, seed);
        return;
      case "wave":
        applyWave(image, glitch, readSlider(params, GL_AMPLITUDE) / 100, readSlider(params, GL_FREQUENCY) / 100, unit, seed);
        return;
      case "signal":
        applySignal(image, glitch, readSlider(params, GL_AMOUNT) / 100, readSlider(params, GL_BLOCK) / 100, unit, seed);
        return;
      case "diverge":
        applyDiverge(
          image, glitch, readSlider(params, GL_RED) / 100, readSlider(params, GL_GREEN) / 100, readSlider(params, GL_BLUE) / 100, unit, seed,
        );
        return;
    }
  },
};

/** 글리치 효과(분류 distort). 등록부가 왜곡 분류 맨 뒤에 둔다. */
export const STUDIO_FILTER_GALLERY_GLITCH_EFFECTS: readonly StudioFilterGalleryEffectDef[] = [glitchEffect];
