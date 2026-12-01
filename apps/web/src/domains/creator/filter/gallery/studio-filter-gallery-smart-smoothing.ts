/**
 * 필터 갤러리 · 스마트 스무딩(`noise.smart-smoothing`).
 *
 * CSP 사용 설명서 Smart Tools 의 Smart Smoothing(https://help.clip-studio.com/en-us/manual_en/390_filters/Smart_Tools.htm —
 * 해상도를 바꾸거나 변형해 키운 그림의 픽셀 노이즈를 줄이고 매끄럽게 한다. 세기 약·중·강은 각각 2·3·4배로 키운 그림용이고,
 * 노이즈 제거를 고를 수 있다)를 기능 설명으로 삼아 새로 구현했다. 설명서 기능은 학습 모델이지만 여기서는 결정적 근사다.
 *   1) 노이즈 제거를 켜면 3×3 중앙값으로 점 잡음을 걷는다.
 *   2) 세기 배율 k(2·3·4)로 k×k 칸을 넓이 평균해 줄인다 — 확대로 생긴 계단 칸이 픽셀 하나로 모인다.
 *   3) Catmull-Rom 큐빅으로 원래 크기로 다시 키운다 — 계단 대신 매끄러운 경사가 된다. 큐빅이 경계에서 넘치는 값(링잉)은
 *      가장 가까운 두 표본 사이로 잘라(링잉 방지) 고른 면이 그대로 남게 한다.
 *   4) 반경 ⌈k/2⌉ 상자 흐림 기준 언샤프 마스크(40%)로 선의 또렷함을 조금 되살린다.
 * 모든 단계는 알파를 곱한 값(프리멀티)으로 계산해 투명 경계에 검은 테가 생기지 않는다. 섞기로 원본과 섞는다.
 * 칸 정렬은 그림 왼쪽 위 기준이다(가장 가까운 이웃으로 키운 그림의 칸과 맞는다). 단계 수·언샤프 양은 여기서 정했다.
 */
import { blendWithOriginal } from "./studio-filter-gallery-kernel-utils";
import {
  paramChoices,
  paramSelect,
  paramSlider,
  paramToggle,
  readSelect,
  readSlider,
  readToggle,
} from "./studio-filter-gallery-param-specs";

import type { StudioFilterGalleryEffectDef } from "./studio-filter-gallery-types";

const INTENSITIES = [["weak", "약(2배 확대용)"], ["medium", "중(3배 확대용)"], ["strong", "강(4배 확대용)"]] as const;
type SmartSmoothingIntensity = (typeof INTENSITIES)[number][0];
const SCALE_BY_INTENSITY: Readonly<Record<SmartSmoothingIntensity, number>> = { weak: 2, medium: 3, strong: 4 };

const SS_INTENSITY = paramSelect<SmartSmoothingIntensity>("intensity", "세기", paramChoices(...INTENSITIES), "weak");
const SS_REMOVE_NOISE = paramToggle("removeNoise", "노이즈 제거", false);
const SS_MIX = paramSlider("mix", "섞기", 0, 100, 100, "%");

/** 언샤프 마스크 양 — 다시 키우며 무뎌진 선을 조금만 세운다. */
const UNSHARP_AMOUNT = 0.4;

function premultiply(data: Uint8ClampedArray): Float32Array {
  const out = new Float32Array(data.length);
  for (let offset = 0; offset < data.length; offset += 4) {
    const alpha = data[offset + 3]! / 255;
    out[offset] = data[offset]! * alpha;
    out[offset + 1] = data[offset + 1]! * alpha;
    out[offset + 2] = data[offset + 2]! * alpha;
    out[offset + 3] = data[offset + 3]!;
  }
  return out;
}

/** 아홉 값의 중앙값 — 19번 비교·교환하는 공개 정렬 망(Paeth·Smith 의 median-of-9)이라 배열 정렬보다 훨씬 빠르다. */
function median9(v: Float32Array): number {
  const swap = (a: number, b: number): void => {
    if (v[a]! > v[b]!) {
      const t = v[a]!;
      v[a] = v[b]!;
      v[b] = t;
    }
  };
  swap(1, 2); swap(4, 5); swap(7, 8);
  swap(0, 1); swap(3, 4); swap(6, 7);
  swap(1, 2); swap(4, 5); swap(7, 8);
  swap(0, 3); swap(5, 8); swap(4, 7);
  swap(3, 6); swap(1, 4); swap(2, 5);
  swap(4, 7); swap(4, 2); swap(6, 4);
  swap(4, 2);
  return v[4]!;
}

/** 채널마다 3×3 중앙값(가장자리는 안쪽 이웃만, 짝수 개면 위쪽 중앙값). 안쪽 픽셀은 정렬 망, 가장자리만 배열 정렬. */
function median3x3(src: Float32Array, width: number, height: number): Float32Array {
  const out = new Float32Array(src.length);
  const nine = new Float32Array(9);
  const window: number[] = [];
  for (let y = 0; y < height; y += 1) {
    const interiorRow = y > 0 && y < height - 1;
    for (let x = 0; x < width; x += 1) {
      const interior = interiorRow && x > 0 && x < width - 1;
      for (let channel = 0; channel < 4; channel += 1) {
        const target = (y * width + x) * 4 + channel;
        if (interior) {
          let index = 0;
          for (let dy = -1; dy <= 1; dy += 1) {
            const row = (y + dy) * width;
            for (let dx = -1; dx <= 1; dx += 1) nine[index++] = src[(row + x + dx) * 4 + channel]!;
          }
          out[target] = median9(nine);
          continue;
        }
        window.length = 0;
        for (let dy = -1; dy <= 1; dy += 1) {
          const sy = y + dy;
          if (sy < 0 || sy >= height) continue;
          for (let dx = -1; dx <= 1; dx += 1) {
            const sx = x + dx;
            if (sx < 0 || sx >= width) continue;
            window.push(src[(sy * width + sx) * 4 + channel]!);
          }
        }
        window.sort((a, b) => a - b);
        out[target] = window[window.length >> 1]!;
      }
    }
  }
  return out;
}

/** k×k 칸 넓이 평균으로 줄인다(마지막 칸은 그림 안에 든 만큼만). */
function downsample(src: Float32Array, width: number, height: number, k: number): { data: Float32Array; width: number; height: number } {
  const smallWidth = Math.ceil(width / k);
  const smallHeight = Math.ceil(height / k);
  const data = new Float32Array(smallWidth * smallHeight * 4);
  for (let by = 0; by < smallHeight; by += 1) {
    for (let bx = 0; bx < smallWidth; bx += 1) {
      let count = 0;
      const sums = [0, 0, 0, 0];
      for (let y = by * k; y < Math.min(height, by * k + k); y += 1) {
        for (let x = bx * k; x < Math.min(width, bx * k + k); x += 1) {
          const offset = (y * width + x) * 4;
          for (let channel = 0; channel < 4; channel += 1) sums[channel]! += src[offset + channel]!;
          count += 1;
        }
      }
      const target = (by * smallWidth + bx) * 4;
      for (let channel = 0; channel < 4; channel += 1) data[target + channel] = sums[channel]! / count;
    }
  }
  return { data, width: smallWidth, height: smallHeight };
}

function catmullRomWeights(t: number): readonly [number, number, number, number] {
  const t2 = t * t;
  const t3 = t2 * t;
  return [
    -0.5 * t3 + t2 - 0.5 * t,
    1.5 * t3 - 2.5 * t2 + 1,
    -1.5 * t3 + 2 * t2 + 0.5 * t,
    0.5 * t3 - 0.5 * t2,
  ];
}

/** 작은 그림을 Catmull-Rom 큐빅으로 width×height 로 키운다(가로 → 세로 분리, 가장자리는 반복). */
function upsample(small: { data: Float32Array; width: number; height: number }, width: number, height: number, k: number): Float32Array {
  const rows = new Float32Array(width * small.height * 4);
  for (let x = 0; x < width; x += 1) {
    const position = (x + 0.5) / k - 0.5;
    const base = Math.floor(position);
    const weights = catmullRomWeights(position - base);
    for (let y = 0; y < small.height; y += 1) {
      for (let channel = 0; channel < 4; channel += 1) {
        let value = 0;
        const taps = [0, 0, 0, 0];
        for (let tap = 0; tap < 4; tap += 1) {
          const sx = Math.min(small.width - 1, Math.max(0, base - 1 + tap));
          taps[tap] = small.data[(y * small.width + sx) * 4 + channel]!;
          value += weights[tap]! * taps[tap]!;
        }
        rows[(y * width + x) * 4 + channel] = Math.min(Math.max(taps[1]!, taps[2]!), Math.max(Math.min(taps[1]!, taps[2]!), value));
      }
    }
  }
  const out = new Float32Array(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    const position = (y + 0.5) / k - 0.5;
    const base = Math.floor(position);
    const weights = catmullRomWeights(position - base);
    for (let x = 0; x < width; x += 1) {
      for (let channel = 0; channel < 4; channel += 1) {
        let value = 0;
        const taps = [0, 0, 0, 0];
        for (let tap = 0; tap < 4; tap += 1) {
          const sy = Math.min(small.height - 1, Math.max(0, base - 1 + tap));
          taps[tap] = rows[(sy * width + x) * 4 + channel]!;
          value += weights[tap]! * taps[tap]!;
        }
        out[(y * width + x) * 4 + channel] = Math.min(Math.max(taps[1]!, taps[2]!), Math.max(Math.min(taps[1]!, taps[2]!), value));
      }
    }
  }
  return out;
}

/** 반경 r 상자 흐림(가로 → 세로, 가장자리는 안쪽만 평균). */
function boxBlur(src: Float32Array, width: number, height: number, radius: number): Float32Array {
  const horizontal = new Float32Array(src.length);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const from = Math.max(0, x - radius);
      const to = Math.min(width - 1, x + radius);
      for (let channel = 0; channel < 4; channel += 1) {
        let sum = 0;
        for (let sx = from; sx <= to; sx += 1) sum += src[(y * width + sx) * 4 + channel]!;
        horizontal[(y * width + x) * 4 + channel] = sum / (to - from + 1);
      }
    }
  }
  const out = new Float32Array(src.length);
  for (let y = 0; y < height; y += 1) {
    const from = Math.max(0, y - radius);
    const to = Math.min(height - 1, y + radius);
    for (let x = 0; x < width; x += 1) {
      for (let channel = 0; channel < 4; channel += 1) {
        let sum = 0;
        for (let sy = from; sy <= to; sy += 1) sum += horizontal[(sy * width + x) * 4 + channel]!;
        out[(y * width + x) * 4 + channel] = sum / (to - from + 1);
      }
    }
  }
  return out;
}

const smartSmoothing: StudioFilterGalleryEffectDef = {
  id: "noise.smart-smoothing",
  category: "noise",
  label: "스마트 스무딩",
  description: "키운 그림의 계단 같은 픽셀 결을 매끄럽게 펴고 선은 조금 세워요. 세기는 몇 배로 키운 그림인지에 맞춰 골라요.",
  references: ["CLIP STUDIO PAINT · 스마트 스무딩(Smart Smoothing: 세기 약·중·강, 노이즈 제거)"],
  params: [SS_INTENSITY, SS_REMOVE_NOISE, SS_MIX],
  // 2026-12-01 실측(문서 3절 방법, 512² 사진형 그림): 기본값 약 6.5단위 × 1.15 = 7.5, 노이즈 제거를 켜면 3×3 중앙값이 더해져
  // 약 15.1~17.4단위 × 1.15 라 17.4 를 낸다(세기 중·강은 기본보다 가볍다).
  cost: 7.5,
  costFor: (params) => (readToggle(params, SS_REMOVE_NOISE) ? 17.4 : 7.5),
  apply(image, params) {
    const mix = readSlider(params, SS_MIX) / 100;
    const { data, width, height } = image;
    if (mix <= 0 || width < 2 || height < 2) return;
    const k = SCALE_BY_INTENSITY[readSelect(params, SS_INTENSITY)];
    const original = data.slice();
    let working = premultiply(data);
    if (readToggle(params, SS_REMOVE_NOISE)) working = median3x3(working, width, height);
    const smooth = upsample(downsample(working, width, height, k), width, height, k);
    for (let offset = 0; offset < smooth.length; offset += 4) {
      const alpha = Math.min(255, Math.max(0, smooth[offset + 3]!));
      smooth[offset + 3] = alpha;
      for (let channel = 0; channel < 3; channel += 1) smooth[offset + channel] = Math.min(alpha, Math.max(0, smooth[offset + channel]!));
    }
    const blurred = boxBlur(smooth, width, height, Math.ceil(k / 2));
    for (let offset = 0; offset < data.length; offset += 4) {
      const alpha = Math.min(255, Math.max(0, smooth[offset + 3]! + UNSHARP_AMOUNT * (smooth[offset + 3]! - blurred[offset + 3]!)));
      data[offset + 3] = alpha;
      if (alpha <= 0) {
        data[offset] = 0; data[offset + 1] = 0; data[offset + 2] = 0;
        continue;
      }
      const scale = 255 / alpha;
      for (let channel = 0; channel < 3; channel += 1) {
        const value = smooth[offset + channel]! + UNSHARP_AMOUNT * (smooth[offset + channel]! - blurred[offset + channel]!);
        data[offset + channel] = Math.min(255, Math.max(0, value * scale));
      }
    }
    if (mix < 1) blendWithOriginal(image, original, mix);
  },
};

export const STUDIO_FILTER_GALLERY_SMART_SMOOTHING_EFFECTS: readonly StudioFilterGalleryEffectDef[] = [smartSmoothing];
