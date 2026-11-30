/**
 * 필터 갤러리 · 절차적 노이즈(구름·뭉게·능선).
 *
 * Procreate 핸드북 "노이즈" 조정의 공개 기능 설명(양식 구름·뭉게·능선, 크기·옥타브·난류 슬라이더, 단일·다중 채널, 더하기 토글,
 * 노이즈 양)을 표준 절차적 노이즈 문헌만으로 새로 구현했다. 원작의 코드·상수·자산은 쓰지 않았다.
 *   - 기울기 노이즈: Perlin 1985 "An Image Synthesizer", 2002 "Improving Noise"(5차 페이드 6t⁵ − 15t⁴ + 10t³). 격자점 기울기는
 *     시드를 섞은 정수 해시로 16방향 단위 벡터 중 하나를 고른다(방향 표는 √ 만으로 만들어 기기마다 같은 값이다).
 *   - 구름: 기울기 노이즈의 fBm(옥타브마다 주파수 2배·진폭 ½). 옥타브 수를 바꿔도 대비가 같도록 √Σa² 로 나눈다.
 *   - 뭉게: |노이즈| 의 fBm(Perlin 1985 의 turbulence 합). 0 을 지나는 곳이 접혀 부푼 덩어리 사이에 어두운 골이 생긴다.
 *   - 능선: Musgrave 의 ridged multifractal(Ebert 외 "Texturing & Modeling: A Procedural Approach"). 옥타브마다 (1 − |n|)² 를
 *     앞 옥타브 신호 × 2 로 가중해 쌓아(오프셋 1·이득 2·H 1) 밝고 가는 능선이 갈라진다.
 *   - 난류: 영역 휨(domain warping) — 구름 fBm 두 장(가로·세로)으로 표본 좌표를 최대 몇 격자 칸까지 비틀어 무늬를 꼬고 세부를 더한다.
 * 옥타브마다 격자를 시드 해시로 소수만큼 어긋나게 둬, 모든 옥타브가 함께 0 이 되는 점(능선에서는 밝은 점)이 바탕 격자에 규칙적으로
 * 남지 않게 한다. 값은 각 그림의 왼쪽 위를 원점으로 한 좌표(픽셀 중심)·시드·매개변수만의 함수이고 그림 전체로 정규화하지 않으므로
 * 그림 크기·순회 순서와는 무관하다(큰 그림의 왼쪽 위를 잘라 적용한 결과는 큰 그림 결과의 같은 자리와 바이트까지 같다). 다만 원점이
 * 그림마다 왼쪽 위라, 다른 자리에서 자른 조각이나 이웃 레이어와는 무늬가 이어지지 않는다. 크기는 문서 px 이고 context.scale 로 이미지
 * px 로 바꾼다.
 * 섞기: 더하기를 켜면 원본에 (노이즈 − ½) × 255 × 양을 더해 양 100% 에서도 그림이 비치고, 끄면 노이즈 명도(다중은 채널마다 다른
 * 값)로 양만큼 덮어 100% 에서는 그림을 모두 가린다. 알파는 그대로 두고 알파가 0 인 픽셀은 건드리지 않는다(숨은 RGB 를 읽지 않는다).
 */
import { hash2 } from "./studio-filter-gallery-kernel-utils";
import {
  paramChoices,
  paramSelect,
  paramSlider,
  paramToggle,
  readSelect,
  readSlider,
  readToggle,
} from "./studio-filter-gallery-param-specs";

import type { StudioFilterGalleryEffectDef, StudioFilterGalleryParams } from "./studio-filter-gallery-types";

const PN_STYLE = paramSelect("style", "양식", paramChoices(["clouds", "구름"], ["billows", "뭉게"], ["ridges", "능선"]), "clouds");
const PN_SCALE = paramSlider("scale", "크기", 2, 400, 48, "px");
const PN_OCTAVES = paramSlider("octaves", "옥타브", 1, 8, 4);
const PN_TURBULENCE = paramSlider("turbulence", "난류", 0, 100, 0, "%");
const PN_CHANNELS = paramSelect("channels", "채널", paramChoices(["single", "단일(흑백)"], ["multi", "다중(색)"]), "single");
const PN_ADDITIVE = paramToggle("additive", "더하기", true);
const PN_AMOUNT = paramSlider("amount", "양", 0, 100, 50, "%");

type NoiseStyle = (typeof PN_STYLE)["default"];

/** 효과 시드 상수(다른 효과와 무늬가 겹치지 않게 섞는다). */
const SEED_SALT = 0x6e6f6973;
/** 난류 100% 에서 영역 휨 폭(바탕 격자 칸). 휨 fBm 의 표준편차가 약 0.3 이라 대부분 ±1.2 칸 안에서 비틀린다. */
const WARP_CELLS = 2;
/** 영역 휨 fBm 의 옥타브 상한. 더 잘게 휘어도 눈에 띄지 않고 작업량만 는다. */
const WARP_OCTAVES = 3;
/**
 * 양식별 명도 사상: 값 = 기울기 × 원값 + 절편을 0~1 로 자른다. 2026-11-29 512² 에서 잰 원값 분포(구름 표준편차 0.30·1~99 백분위
 * ±0.69, 뭉게 옥타브 4 평균 0.25·0.06~0.53, 능선 옥타브 4 평균 0.55·0.09~0.89)의 1·99 백분위가 대략 0·1 에 오고 기본 옥타브의
 * 평균이 ½ 근처가 되게(더하기에서 그림 전체가 밝아지거나 어두워지지 않게) 맞췄다.
 */
const CLOUD_CONTRAST = 0.72;
const BILLOW_GAIN = 1.9, BILLOW_BIAS = 0.03;
const RIDGE_GAIN = 1.25, RIDGE_BIAS = -0.19;

// ── 기울기 노이즈 ───────────────────────────────────────────────

/** 22.5° 간격 16방향 단위 기울기(삼각함수 대신 √ 로 만든다). */
const C1 = Math.sqrt(2 + Math.SQRT2) / 2, S1 = Math.sqrt(2 - Math.SQRT2) / 2, D1 = Math.SQRT1_2;
const GRADIENT_X = Float64Array.of(1, C1, D1, S1, 0, -S1, -D1, -C1, -1, -C1, -D1, -S1, 0, S1, D1, C1);
const GRADIENT_Y = Float64Array.of(0, S1, D1, C1, 1, C1, D1, S1, 0, -S1, -D1, -C1, -1, -C1, -D1, -S1);

/** 격자점 (x, y) 의 기울기 번호(0~15). 32비트 정수 해시의 위 4비트를 쓴다. */
function gradientIndex(x: number, y: number, seed: number): number {
  let n = Math.imul(x, 0x27d4eb2d) ^ Math.imul(y, 0x165667b1) ^ seed;
  n = Math.imul(n ^ (n >>> 15), 0x85ebca6b);
  n = Math.imul(n ^ (n >>> 13), 0xc2b2ae35);
  return (n ^ (n >>> 16)) >>> 28;
}

/** 2차원 기울기 노이즈, 대략 [−1, 1](단위 기울기의 최댓값 √½ 을 √2 로 늘린다). 격자점에서는 0 이다. */
export function gradientNoise(x: number, y: number, seed: number): number {
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
  const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10), v = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
  const g00 = gradientIndex(ix, iy, seed), g10 = gradientIndex(ix + 1, iy, seed);
  const g01 = gradientIndex(ix, iy + 1, seed), g11 = gradientIndex(ix + 1, iy + 1, seed);
  const n00 = GRADIENT_X[g00] * fx + GRADIENT_Y[g00] * fy;
  const n10 = GRADIENT_X[g10] * (fx - 1) + GRADIENT_Y[g10] * fy;
  const n01 = GRADIENT_X[g01] * fx + GRADIENT_Y[g01] * (fy - 1);
  const n11 = GRADIENT_X[g11] * (fx - 1) + GRADIENT_Y[g11] * (fy - 1);
  const top = n00 + (n10 - n00) * u, bottom = n01 + (n11 - n01) * u;
  return (top + (bottom - top) * v) * Math.SQRT2;
}

/** 옥타브 묶음: 옥타브마다 주파수(2^i)·진폭(½^i)·격자 어긋남·해시 시드. 픽셀 루프 밖에서 한 번 만든다. */
interface OctaveSet {
  readonly count: number;
  readonly frequency: Float64Array;
  readonly amplitude: Float64Array;
  readonly offsetX: Float64Array;
  readonly offsetY: Float64Array;
  readonly seed: Int32Array;
  /** 구름 정규화용 √Σa². */
  readonly rms: number;
  /** 뭉게·능선 정규화용 Σa. */
  readonly total: number;
}

function octaveSet(count: number, seed: number): OctaveSet {
  const frequency = new Float64Array(count), amplitude = new Float64Array(count);
  const offsetX = new Float64Array(count), offsetY = new Float64Array(count), seeds = new Int32Array(count);
  let power = 0, total = 0;
  for (let octave = 0, f = 1, a = 1; octave < count; octave += 1, f *= 2, a *= 0.5) {
    frequency[octave] = f;
    amplitude[octave] = a;
    // 격자 칸 17~130 사이의 소수 어긋남. 옥타브마다 달라 격자점이 서로 겹치지 않는다.
    offsetX[octave] = 17 + hash2(octave, 1, seed) * 113;
    offsetY[octave] = 17 + hash2(octave, 2, seed) * 113;
    seeds[octave] = Math.imul(seed + octave * 0x632be5ab, 0x9e3779b1);
    power += a * a;
    total += a;
  }
  return { count, frequency, amplitude, offsetX, offsetY, seed: seeds, rms: Math.sqrt(power), total };
}

/** 구름 fBm 원값(평균 0, 표준편차 약 0.3, 옥타브 수와 상관없이 비슷한 폭). */
function cloudsRaw(u: number, v: number, set: OctaveSet): number {
  let sum = 0;
  for (let octave = 0; octave < set.count; octave += 1) {
    const f = set.frequency[octave];
    sum += set.amplitude[octave] * gradientNoise(u * f + set.offsetX[octave], v * f + set.offsetY[octave], set.seed[octave]);
  }
  return sum / set.rms;
}

/** 양식별 노이즈 명도(0~1). */
function styledNoise(style: NoiseStyle, u: number, v: number, set: OctaveSet): number {
  let value: number;
  if (style === "clouds") {
    value = 0.5 + CLOUD_CONTRAST * cloudsRaw(u, v, set);
  } else if (style === "billows") {
    let sum = 0;
    for (let octave = 0; octave < set.count; octave += 1) {
      const f = set.frequency[octave];
      sum += set.amplitude[octave] * Math.abs(gradientNoise(u * f + set.offsetX[octave], v * f + set.offsetY[octave], set.seed[octave]));
    }
    value = BILLOW_GAIN * (sum / set.total) + BILLOW_BIAS;
  } else {
    // Musgrave ridged multifractal: 신호 = (1 − |n|)², 다음 옥타브 가중 = 앞 신호 × 2(0~1 로 자름). 가중이 0 에 가까우면 남은
    // 옥타브는 보이지 않으므로 멈춘다(원 알고리즘과 같은 조기 종료).
    let signal = 1 - Math.abs(gradientNoise(u + set.offsetX[0], v + set.offsetY[0], set.seed[0]));
    signal *= signal;
    let result = signal;
    for (let octave = 1; octave < set.count; octave += 1) {
      const weight = signal * 2 > 1 ? 1 : signal * 2;
      if (weight <= 0.001) break;
      const f = set.frequency[octave];
      signal = 1 - Math.abs(gradientNoise(u * f + set.offsetX[octave], v * f + set.offsetY[octave], set.seed[octave]));
      signal *= signal * weight;
      result += signal * set.amplitude[octave];
    }
    value = RIDGE_GAIN * (result / set.total) + RIDGE_BIAS;
  }
  return value < 0 ? 0 : value > 1 ? 1 : value;
}

// ── 작업량 ─────────────────────────────────────────────────────

/** 기본값(구름·옥타브 4·단일·난류 0)의 작업량. costFor 는 이보다 낮게 내지 않는다(예산은 넉넉히 잡는다). */
const PROCEDURAL_NOISE_COST = 4;

/**
 * 작업량(cost 1 단위 ≈ 픽셀당 50ns). 픽셀마다 기울기 노이즈를 (채널 수 × 옥타브 + 난류가 있으면 휨 2장 × min(옥타브, 3)) 번 부른다.
 * 2026-11-30 512² 불투명 사진형 그림에서, 같은 라운드에서 번갈아 잰 보정 효과(드라이 브러시 cost 12·대칭 최근접 이웃 cost 28, 둘 다
 * 측정값 × 1.15)의 시간 비로 단위를 정했다. 두 앵커의 단위가 46~82ns 로 달라 더 짧은 쪽(드라이 브러시, cost 를 넉넉히 잡는 쪽)을
 * 기준으로, 노이즈 한 번 약 0.6 단위(능선은 가중 계산이 더해 약 0.75), 휨 한 번 약 0.55, 픽셀당 고정 약 1 단위로 맞추고 1.15 배 여유를
 * 둔다. 가장 무거운 조합(능선·다중·옥타브 8·난류)은 짧은 앵커 기준 실측 약 25 단위, 이 식은 약 25.6 단위다.
 */
function proceduralNoiseCost(params: StudioFilterGalleryParams): number {
  const octaves = Math.round(readSlider(params, PN_OCTAVES));
  const fields = readSelect(params, PN_CHANNELS) === "multi" ? 3 : 1;
  const warpCalls = readSlider(params, PN_TURBULENCE) > 0 ? 2 * Math.min(octaves, WARP_OCTAVES) : 0;
  const perCall = readSelect(params, PN_STYLE) === "ridges" ? 0.75 : 0.6;
  return Math.max(PROCEDURAL_NOISE_COST, (1 + perCall * fields * octaves + 0.55 * warpCalls) * 1.15);
}

// ── 효과 ───────────────────────────────────────────────────────

const proceduralNoise: StudioFilterGalleryEffectDef = {
  id: "noise.procedural",
  category: "noise",
  label: "절차적 노이즈",
  description: "구름·뭉게·능선 양식의 프랙털 노이즈를 크기·옥타브·난류(영역 휨)로 빚어 흑백 또는 채널마다 다른 색으로 원본에 더하거나 덮습니다.",
  references: ["Procreate · 노이즈(Noise)", "https://help.procreate.com/procreate/handbook/adjustments/adjustments-noise"],
  params: [PN_STYLE, PN_SCALE, PN_OCTAVES, PN_TURBULENCE, PN_CHANNELS, PN_ADDITIVE, PN_AMOUNT],
  cost: PROCEDURAL_NOISE_COST,
  costFor: proceduralNoiseCost,
  apply(image, params, context) {
    const amount = readSlider(params, PN_AMOUNT) / 100;
    if (amount <= 0) return;
    const style = readSelect(params, PN_STYLE);
    const documentScale = Number.isFinite(context.scale) && context.scale > 0 ? context.scale : 1;
    const spacing = readSlider(params, PN_SCALE) * documentScale;
    const octaves = Math.round(readSlider(params, PN_OCTAVES));
    const turbulence = readSlider(params, PN_TURBULENCE) / 100;
    const multi = readSelect(params, PN_CHANNELS) === "multi";
    const additive = readToggle(params, PN_ADDITIVE);
    const seed = (context.seed ^ SEED_SALT) | 0;
    const channels = [octaveSet(octaves, seed), octaveSet(octaves, seed + 7919), octaveSet(octaves, seed + 15881)] as const;
    const warpX = octaveSet(Math.min(octaves, WARP_OCTAVES), seed + 31337);
    const warpY = octaveSet(Math.min(octaves, WARP_OCTAVES), seed + 47123);
    const warp = turbulence * WARP_CELLS;
    const { width, height, data } = image;
    for (let y = 0; y < height; y += 1) {
      const baseV = (y + 0.5) / spacing;
      for (let x = 0; x < width; x += 1) {
        const offset = (y * width + x) * 4;
        if (data[offset + 3] === 0) continue;
        let u = (x + 0.5) / spacing, v = baseV;
        if (warp > 0) {
          const du = cloudsRaw(u, v, warpX), dv = cloudsRaw(u, v, warpY);
          u += warp * du;
          v += warp * dv;
        }
        const red = styledNoise(style, u, v, channels[0]);
        const green = multi ? styledNoise(style, u, v, channels[1]) : red;
        const blue = multi ? styledNoise(style, u, v, channels[2]) : red;
        if (additive) {
          // 더하기: 노이즈가 투명해 양 100% 에서도 원본이 비친다(±127.5 까지 밝기를 흔든다).
          data[offset] = data[offset] + (red - 0.5) * 255 * amount;
          data[offset + 1] = data[offset + 1] + (green - 0.5) * 255 * amount;
          data[offset + 2] = data[offset + 2] + (blue - 0.5) * 255 * amount;
        } else {
          // 덮기: 노이즈가 불투명해 양 100% 에서는 원본을 모두 가린다.
          data[offset] = data[offset] + (red * 255 - data[offset]) * amount;
          data[offset + 1] = data[offset + 1] + (green * 255 - data[offset + 1]) * amount;
          data[offset + 2] = data[offset + 2] + (blue * 255 - data[offset + 2]) * amount;
        }
      }
    }
  },
};

export const STUDIO_FILTER_GALLERY_PROCEDURAL_NOISE_EFFECTS: readonly StudioFilterGalleryEffectDef[] = [proceduralNoise];
