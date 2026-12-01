/**
 * 필터 갤러리 · 레트로 필름(retro film).
 *
 * CLIP STUDIO PAINT 사용 설명서 Filters › Retro film 의 공개 설명(옛 사진처럼 색수차·노이즈·빛 효과를 더함)만으로 새로 구현했다.
 *   - 프리셋: Vintage(옛 카메라처럼 노출이 조금 과한 바랜 톤)·Modern(세피아 느낌을 줄인 필름 톤)·Warm(따뜻한 톤). CSP 가 프리셋마다
 *     정하는 값은 공개되지 않아, 여기서는 프리셋을 톤(노출·대비·검정 들뜸·흰색 눌림·채도·색 기울기)으로 해석하고 효과·세기·노이즈는
 *     따로 고른다.
 *   - 효과: 없음 · 세피아 · 빛샘(대각선: 오른쪽 아래에서 왼쪽 위로 옅어지는 주황 그라데이션) · 빛샘(전체: 오른쪽에서 왼쪽으로) ·
 *     세피아 + 빛샘 두 가지. 세피아는 널리 쓰이는 공개 세피아 행렬을 80% 섞고, 빛샘은 주황 빛을 스크린으로 얹는다.
 *   - 색수차 세기: 방사형만 있다(CSP 와 같음). 중심에서 멀수록 빨강 표본은 중심 쪽, 파랑 표본은 바깥쪽에서 읽어 빨강이 바깥, 파랑이
 *     안쪽으로 갈라진다(세기 100% 에서 중심 거리의 1.2%). 표본은 알파 가중 쌍선형이고 그림 밖은 가장자리 반복이다.
 *   - 노이즈 세기: 단색 필름 입자. 픽셀 좌표와 스택 시드의 해시라 같은 입력이면 같은 그림이다(무작위 없음).
 * 순서는 톤 → 세피아 → 빛샘 → 색수차 → 노이즈다. 알파는 바꾸지 않고, 알파가 0 인 픽셀은 건드리지 않는다.
 */
import { paramChoices, paramSelect, paramSlider, readSelect, readSlider } from "./studio-filter-gallery-param-specs";

import type { StudioFilterGalleryContext, StudioFilterGalleryEffectDef, StudioFilterGalleryImage, StudioFilterGalleryParams } from "./studio-filter-gallery-types";

type RetroPreset = "vintage" | "modern" | "warm";

const RETRO_PRESET = paramSelect<RetroPreset>("preset", "프리셋", paramChoices<RetroPreset>(
  ["vintage", "빈티지"], ["modern", "모던"], ["warm", "따뜻하게"],
), "vintage");
const RETRO_EFFECT = paramSelect("effect", "효과", paramChoices(
  ["none", "없음"], ["sepia", "세피아"], ["leak-slant", "빛샘(대각선)"], ["leak-all", "빛샘(전체)"],
  ["sepia-leak-slant", "세피아 + 빛샘(대각선)"], ["sepia-leak-all", "세피아 + 빛샘(전체)"],
), "sepia");
const RETRO_INTENSITY = paramSlider("intensity", "색수차 세기", 0, 100, 30, "%");
const RETRO_NOISE = paramSlider("noise", "노이즈 세기", 0, 100, 25, "%");
const RETRO_CENTER_X = paramSlider("centerX", "중심 X", 0, 100, 50, "%");
const RETRO_CENTER_Y = paramSlider("centerY", "중심 Y", 0, 100, 50, "%");

interface RetroTone {
  readonly exposure: number;
  readonly contrast: number;
  /** 0 이 옮겨 가는 값(검정 들뜸). */
  readonly lift: number;
  /** 255 가 옮겨 가는 값(흰색 눌림). */
  readonly white: number;
  readonly saturation: number;
  readonly tint: readonly [number, number, number];
}

/** 프리셋 톤. 공개 설명의 분위기(바랜 노출·차가운 필름·따뜻함)를 여기서 정한 값이다. */
const PRESET_TONES: Readonly<Record<RetroPreset, RetroTone>> = {
  vintage: { exposure: 1.1, contrast: 0.9, lift: 22, white: 242, saturation: 0.82, tint: [1.04, 1, 0.92] },
  modern: { exposure: 1, contrast: 1.08, lift: 8, white: 250, saturation: 0.9, tint: [0.97, 1, 1.04] },
  warm: { exposure: 1.03, contrast: 0.97, lift: 14, white: 248, saturation: 0.95, tint: [1.08, 1.02, 0.86] },
};

/** 세피아를 원래 색에 섞는 몫. */
const SEPIA_MIX = 0.8;
/** 빛샘 색(주황)과 가장 센 곳의 섞는 몫. */
const LEAK_COLOR: readonly [number, number, number] = [255, 138, 46];
const LEAK_SLANT_MAX = 0.62;
const LEAK_ALL_MAX = 0.5;
/** 색수차 세기 100% 에서 중심 거리 대비 표본을 옮기는 비율. */
const MAX_ABERRATION = 0.012;
/** 노이즈 세기 100% 의 입자 진폭(0~255 값 단위, ±). */
const MAX_GRAIN = 36;

const clamp255 = (value: number): number => (value < 0 ? 0 : value > 255 ? 255 : value);

function hashUnit(x: number, y: number, seed: number): number {
  let h = Math.imul(x | 0, 0x27d4_eb2d) ^ Math.imul(y | 0, 0x1656_67b1) ^ Math.imul(seed | 0, 0x9e37_79b9);
  h = Math.imul(h ^ (h >>> 15), 0x85eb_ca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2_ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 0x1_0000_0000;
}

/** 프리셋 톤·세피아·빛샘을 픽셀마다 적용해 base 에 쓴다(알파 그대로). */
function writeToneLayer(
  source: Uint8ClampedArray, base: Uint8ClampedArray, width: number, height: number,
  tone: RetroTone, sepia: boolean, leak: "none" | "slant" | "all",
): void {
  const span = tone.white - tone.lift;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const offset = (y * width + x) * 4;
      if (source[offset + 3] === 0) continue;
      let r = 0, g = 0, b = 0;
      for (let channel = 0; channel < 3; channel += 1) {
        const exposed = clamp255(source[offset + channel] * tone.exposure);
        const contrasted = clamp255((exposed - 128) * tone.contrast + 128);
        const value = tone.lift + (contrasted / 255) * span;
        if (channel === 0) r = value; else if (channel === 1) g = value; else b = value;
      }
      const luma = 0.299 * r + 0.587 * g + 0.114 * b;
      r = clamp255((luma + (r - luma) * tone.saturation) * tone.tint[0]);
      g = clamp255((luma + (g - luma) * tone.saturation) * tone.tint[1]);
      b = clamp255((luma + (b - luma) * tone.saturation) * tone.tint[2]);
      if (sepia) {
        const sr = clamp255(0.393 * r + 0.769 * g + 0.189 * b);
        const sg = clamp255(0.349 * r + 0.686 * g + 0.168 * b);
        const sb = clamp255(0.272 * r + 0.534 * g + 0.131 * b);
        r += (sr - r) * SEPIA_MIX;
        g += (sg - g) * SEPIA_MIX;
        b += (sb - b) * SEPIA_MIX;
      }
      if (leak !== "none") {
        const u = width > 1 ? x / (width - 1) : 1;
        const v = height > 1 ? y / (height - 1) : 1;
        const weight = leak === "slant" ? LEAK_SLANT_MAX * ((u + v) / 2) ** 2 : LEAK_ALL_MAX * u ** 1.5;
        r += (255 - ((255 - r) * (255 - LEAK_COLOR[0])) / 255 - r) * weight;
        g += (255 - ((255 - g) * (255 - LEAK_COLOR[1])) / 255 - g) * weight;
        b += (255 - ((255 - b) * (255 - LEAK_COLOR[2])) / 255 - b) * weight;
      }
      base[offset] = r;
      base[offset + 1] = g;
      base[offset + 2] = b;
    }
  }
}

/** base 의 channel 을 (x, y)(픽셀 중심 = i + 0.5)에서 알파 가중 쌍선형으로 읽는다. 덮임이 없으면 fallback. */
function sampleChannel(
  base: Uint8ClampedArray, width: number, height: number, x: number, y: number, channel: number, fallback: number,
): number {
  const fx = x - 0.5 < 0 ? 0 : x - 0.5 > width - 1 ? width - 1 : x - 0.5;
  const fy = y - 0.5 < 0 ? 0 : y - 0.5 > height - 1 ? height - 1 : y - 0.5;
  const x0 = Math.floor(fx), y0 = Math.floor(fy);
  const x1 = x0 + 1 < width ? x0 + 1 : x0, y1 = y0 + 1 < height ? y0 + 1 : y0;
  const tx = fx - x0, ty = fy - y0;
  const o00 = (y0 * width + x0) * 4, o10 = (y0 * width + x1) * 4, o01 = (y1 * width + x0) * 4, o11 = (y1 * width + x1) * 4;
  const a00 = base[o00 + 3] * (1 - tx) * (1 - ty), a10 = base[o10 + 3] * tx * (1 - ty);
  const a01 = base[o01 + 3] * (1 - tx) * ty, a11 = base[o11 + 3] * tx * ty;
  const coverage = a00 + a10 + a01 + a11;
  if (coverage <= 0) return fallback;
  return (base[o00 + channel] * a00 + base[o10 + channel] * a10 + base[o01 + channel] * a01 + base[o11 + channel] * a11) / coverage;
}

function applyRetroFilm(image: StudioFilterGalleryImage, params: StudioFilterGalleryParams, context: StudioFilterGalleryContext): void {
  const { width, height, data } = image;
  const preset = readSelect(params, RETRO_PRESET);
  const effect = readSelect(params, RETRO_EFFECT);
  const sepia = effect === "sepia" || effect === "sepia-leak-slant" || effect === "sepia-leak-all";
  const leak = effect === "leak-slant" || effect === "sepia-leak-slant" ? "slant"
    : effect === "leak-all" || effect === "sepia-leak-all" ? "all" : "none";
  const base = data.slice();
  writeToneLayer(data, base, width, height, PRESET_TONES[preset], sepia, leak);

  const aberration = (readSlider(params, RETRO_INTENSITY) / 100) * MAX_ABERRATION;
  const grain = (readSlider(params, RETRO_NOISE) / 100) * MAX_GRAIN;
  const centerX = (readSlider(params, RETRO_CENTER_X) / 100) * width;
  const centerY = (readSlider(params, RETRO_CENTER_Y) / 100) * height;
  const seed = Number.isFinite(context.seed) ? Math.trunc(context.seed) : 0;
  for (let y = 0; y < height; y += 1) {
    const py = y + 0.5;
    for (let x = 0; x < width; x += 1) {
      const offset = (y * width + x) * 4;
      if (data[offset + 3] === 0) continue;
      let r = base[offset], g = base[offset + 1], b = base[offset + 2];
      if (aberration > 0) {
        const px = x + 0.5;
        const shiftX = aberration * (px - centerX), shiftY = aberration * (py - centerY);
        r = sampleChannel(base, width, height, px - shiftX, py - shiftY, 0, r);
        b = sampleChannel(base, width, height, px + shiftX, py + shiftY, 2, b);
      }
      if (grain > 0) {
        const delta = (hashUnit(x, y, seed) * 2 - 1) * grain;
        r += delta;
        g += delta;
        b += delta;
      }
      data[offset] = r;
      data[offset + 1] = g;
      data[offset + 2] = b;
    }
  }
}

/**
 * 작업량(cost 1 단위 ≈ 픽셀당 50ns). 픽셀마다 톤·세피아·빛샘 한 번과 쌍선형 표본 둘, 해시 하나라 색수차(2.2)와 비슷하고 톤 단계가
 * 더 붙어 조금 크게 잡는다.
 */
const RETRO_FILM_COST = 2.6;

const retroFilm: StudioFilterGalleryEffectDef = {
  id: "color.retro-film",
  category: "color",
  label: "레트로 필름",
  description: "옛 사진처럼 프리셋 톤(빈티지·모던·따뜻하게)에 세피아·주황 빛샘(대각선·전체)을 얹고, 중심에서 퍼지는 색수차와 필름 입자를 더해요. 알파는 그대로예요.",
  references: [
    "CLIP STUDIO PAINT · 레트로 필름(Retro film)",
    "https://help.clip-studio.com/en-us/manual_en/390_filters/Filters.htm",
  ],
  params: [RETRO_PRESET, RETRO_EFFECT, RETRO_INTENSITY, RETRO_NOISE, RETRO_CENTER_X, RETRO_CENTER_Y],
  cost: RETRO_FILM_COST,
  apply: applyRetroFilm,
};

export const STUDIO_FILTER_GALLERY_RETRO_FILM_EFFECTS: readonly StudioFilterGalleryEffectDef[] = [retroFilm];
