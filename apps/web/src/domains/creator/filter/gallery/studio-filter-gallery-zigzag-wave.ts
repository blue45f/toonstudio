/**
 * 필터 갤러리 · CSP 왜곡 두 가지 — 지그재그(`distort.zigzag`), 물결(`distort.wave`).
 *
 * CSP 사용 설명서 Filters › Distort(https://help.clip-studio.com/en-us/manual_en/390_filters/Filters.htm)의 공개 설명을 기능 설명으로
 * 삼아 새로 구현했다. 두 효과 모두 중심이 없고(설명서에 중심 표시가 없음) 그림 전체에 곧은 물결을 건다. 식과 비율은 여기서 정했다.
 *   - 지그재그: 그림을 물결치듯 흔든다(Angle 각도·Wave height 물결 높이·Number of waves 물결 수). 설명서 예시처럼 흔들리는 방향(각도 0°
 *     가로, 양수는 화면에서 시계 반대 방향으로 돎)에 수직인 방향을 따라 사인 물결이 이어지고, 그림 그 방향 폭에 물결 수만큼 든다.
 *   - 물결: 그림 좌표를 물결 모양으로 바꾼다(Shape 사인·삼각·사각, Number of waves, Wavelength·Amplitude 최소·최대, Horizontal·Vertical
 *     ratio, Undefined areas 반대쪽으로 감기·가장자리 늘이기, Regenerate 는 최소·최대 사이 값을 다시 뽑음). 물결 하나마다 최소~최대
 *     사이의 파장·진폭과 위상을 문맥 시드로 뽑아(갤러리의 "다시 무작위"가 Regenerate), 가로 이동은 세로 위치의, 세로 이동은 가로 위치의
 *     물결 합 ÷ √물결 수로 둔다. 이동이 줄·열마다 하나라 줄·열 표를 한 번 만들고 픽셀마다 표본 하나만 읽는다.
 * 길이(물결 높이·파장·진폭)는 문서 px 이라 context.scale 을 곱한다. 표본은 알파 곱 쌍선형이라 투명 픽셀의 숨은 RGB 가 섞이지 않는다.
 *
 * cost 는 2026-12-03 실측이다(문서 3절 방법, 512² 사진형 그림 × 1.15). 기본값과 무거운 값(지그재그 물결 높이 200px·물결 수 50·
 * 45°, 물결 물결 수 50·가장자리 늘이기·삼각 파형 진폭 200px) 중 가장 큰 값을 쓴다.
 */
import { createRandom, sampleBilinearPremultiplied } from "./studio-filter-gallery-kernel-utils";
import { paramChoices, paramSelect, paramSlider, readSelect, readSlider } from "./studio-filter-gallery-param-specs";

import type { StudioFilterGalleryContext, StudioFilterGalleryEffectDef } from "./studio-filter-gallery-types";

const DEGREES = Math.PI / 180;
/** 문맥 시드에 더하는 소금(같은 시드를 쓰는 다른 갤러리 효과와 물결이 겹치지 않게). */
const WAVE_SALT = 0x57a7e;

const documentScale = (context: StudioFilterGalleryContext): number =>
  (Number.isFinite(context.scale) && context.scale > 0 ? context.scale : 1);

// ── 지그재그 ───────────────────────────────────────────────────────────

const ZZ_ANGLE = paramSlider("angle", "각도", -90, 90, 0, "°");
const ZZ_HEIGHT = paramSlider("height", "물결 높이", 0, 200, 12, "px");
const ZZ_WAVES = paramSlider("waves", "물결 수", 1, 50, 8);

const zigzag: StudioFilterGalleryEffectDef = {
  id: "distort.zigzag",
  category: "distort",
  label: "지그재그",
  description: "그림을 물결치듯 이리저리 흔들어요. 각도로 흔들리는 방향을, 물결 높이와 물결 수로 흔들림의 크기와 촘촘함을 정해요.",
  references: ["CLIP STUDIO PAINT · 지그재그(ZigZag: 각도·물결 높이·물결 수)"],
  params: [ZZ_ANGLE, ZZ_HEIGHT, ZZ_WAVES],
  cost: 2.2,
  apply(image, params, context) {
    const { width, height, data } = image;
    const amplitude = readSlider(params, ZZ_HEIGHT) * documentScale(context);
    if (amplitude <= 0 || width < 2 || height < 2) return;
    const radians = readSlider(params, ZZ_ANGLE) * DEGREES;
    // 흔들리는 방향 (dirX, dirY) 와 물결이 이어지는 방향 (alongX, alongY) = 그 수직. 각도 0° 면 가로로 흔들고 세로로 이어진다.
    const dirX = Math.cos(radians), dirY = -Math.sin(radians);
    const alongX = -dirY, alongY = dirX;
    const extent = Math.abs(alongX) * width + Math.abs(alongY) * height;
    const frequency = (2 * Math.PI * readSlider(params, ZZ_WAVES)) / extent;
    const source = data.slice();
    const sample = new Float32Array(4);
    for (let y = 0; y < height; y += 1) {
      const py = y + 0.5 - height / 2;
      for (let x = 0; x < width; x += 1) {
        const px = x + 0.5 - width / 2;
        const shift = amplitude * Math.sin(frequency * (px * alongX + py * alongY));
        sampleBilinearPremultiplied(source, width, height, x - shift * dirX, y - shift * dirY, sample);
        const offset = (y * width + x) * 4;
        data[offset] = sample[0]!; data[offset + 1] = sample[1]!; data[offset + 2] = sample[2]!; data[offset + 3] = sample[3]!;
      }
    }
  },
};

// ── 물결 ──────────────────────────────────────────────────────────────

const WAVE_SHAPES = [["sine", "사인"], ["triangle", "삼각"], ["rectangle", "사각"]] as const;
type WaveShape = (typeof WAVE_SHAPES)[number][0];
const WAVE_EDGES = [["wrap", "반대쪽으로 감기"], ["repeat", "가장자리 늘이기"]] as const;
type WaveEdge = (typeof WAVE_EDGES)[number][0];

const WV_SHAPE = paramSelect<WaveShape>("shape", "파형", paramChoices(...WAVE_SHAPES), "sine");
const WV_COUNT = paramSlider("waves", "물결 수", 1, 50, 4);
const WV_WAVELENGTH_MIN = paramSlider("wavelengthMin", "파장 최소", 2, 500, 24, "px");
const WV_WAVELENGTH_MAX = paramSlider("wavelengthMax", "파장 최대", 2, 500, 96, "px");
const WV_AMPLITUDE_MIN = paramSlider("amplitudeMin", "진폭 최소", 0, 200, 4, "px");
const WV_AMPLITUDE_MAX = paramSlider("amplitudeMax", "진폭 최대", 0, 200, 20, "px");
const WV_HORIZONTAL = paramSlider("horizontal", "가로 비율", 0, 100, 100, "%");
const WV_VERTICAL = paramSlider("vertical", "세로 비율", 0, 100, 100, "%");
const WV_EDGE = paramSelect<WaveEdge>("edge", "빈 곳", paramChoices(...WAVE_EDGES), "wrap");

/** 한 주기를 1 로 둔 위상 t 의 파형 값(−1..1). 사인과 같은 위상에서 0 으로 시작해 1/4 주기에 1 이다. */
function waveValue(shape: WaveShape, t: number): number {
  if (shape === "sine") return Math.sin(2 * Math.PI * t);
  const phase = t - Math.floor(t);
  if (shape === "rectangle") return phase < 0.5 ? 1 : -1;
  const shifted = phase + 0.25 - Math.floor(phase + 0.25);
  return 1 - 4 * Math.abs(shifted - 0.5);
}

/** 반대쪽으로 감는 알파 곱 쌍선형 표본. out 에 직선 알파 [r, g, b, a] 를 쓴다. */
function sampleWrapped(source: Uint8ClampedArray, width: number, height: number, x: number, y: number, out: Float32Array): void {
  const fx = x - Math.floor(x / width) * width, fy = y - Math.floor(y / height) * height;
  const x0 = Math.min(width - 1, Math.floor(fx)), y0 = Math.min(height - 1, Math.floor(fy));
  const x1 = x0 + 1 < width ? x0 + 1 : 0, y1 = y0 + 1 < height ? y0 + 1 : 0;
  const tx = fx - x0, ty = fy - y0;
  const o00 = (y0 * width + x0) * 4, o10 = (y0 * width + x1) * 4, o01 = (y1 * width + x0) * 4, o11 = (y1 * width + x1) * 4;
  const w00 = source[o00 + 3]! * (1 - tx) * (1 - ty), w10 = source[o10 + 3]! * tx * (1 - ty);
  const w01 = source[o01 + 3]! * (1 - tx) * ty, w11 = source[o11 + 3]! * tx * ty;
  const alpha = w00 + w10 + w01 + w11;
  if (alpha <= 0) {
    out[0] = 0; out[1] = 0; out[2] = 0; out[3] = 0;
    return;
  }
  for (let channel = 0; channel < 3; channel += 1) {
    const sum = source[o00 + channel]! * w00 + source[o10 + channel]! * w10 + source[o01 + channel]! * w01 + source[o11 + channel]! * w11;
    out[channel] = sum / alpha;
  }
  out[3] = alpha;
}

const wave: StudioFilterGalleryEffectDef = {
  id: "distort.wave",
  category: "distort",
  label: "물결",
  description:
    "여러 물결을 겹쳐 그림을 출렁이게 해요. 물결마다 파장·진폭을 최소~최대 사이에서 무작위로 고르고, 다시 무작위를 누르면 새 물결이 나와요.",
  references: ["CLIP STUDIO PAINT · 물결(Wave: 파형·물결 수·파장·진폭·가로/세로 비율·빈 곳·다시 만들기)"],
  params: [WV_SHAPE, WV_COUNT, WV_WAVELENGTH_MIN, WV_WAVELENGTH_MAX, WV_AMPLITUDE_MIN, WV_AMPLITUDE_MAX, WV_HORIZONTAL, WV_VERTICAL, WV_EDGE],
  cost: 1.6,
  apply(image, params, context) {
    const { width, height, data } = image;
    const horizontal = readSlider(params, WV_HORIZONTAL) / 100, vertical = readSlider(params, WV_VERTICAL) / 100;
    const amplitudeA = readSlider(params, WV_AMPLITUDE_MIN), amplitudeB = readSlider(params, WV_AMPLITUDE_MAX);
    if ((horizontal === 0 && vertical === 0) || (amplitudeA === 0 && amplitudeB === 0) || width < 2 || height < 2) return;
    const scale = documentScale(context);
    const shape = readSelect(params, WV_SHAPE);
    const count = Math.max(1, Math.round(readSlider(params, WV_COUNT)));
    const wavelengthA = readSlider(params, WV_WAVELENGTH_MIN), wavelengthB = readSlider(params, WV_WAVELENGTH_MAX);
    const wavelengthLow = Math.min(wavelengthA, wavelengthB), wavelengthSpan = Math.abs(wavelengthB - wavelengthA);
    const amplitudeLow = Math.min(amplitudeA, amplitudeB), amplitudeSpan = Math.abs(amplitudeB - amplitudeA);
    // 줄마다 가로 이동, 열마다 세로 이동. 물결 하나는 무작위 네 개(파장·진폭·가로 위상·세로 위상)를 늘 같은 순서로 뽑아, 물결 수를
    // 바꿔도 앞 물결은 그대로다.
    const rowShift = new Float64Array(height), columnShift = new Float64Array(width);
    const random = createRandom(context.seed + WAVE_SALT);
    const norm = 1 / Math.sqrt(count);
    for (let index = 0; index < count; index += 1) {
      const wavelength = (wavelengthLow + random() * wavelengthSpan) * scale;
      const amplitude = (amplitudeLow + random() * amplitudeSpan) * scale * norm;
      const rowPhase = random(), columnPhase = random();
      if (horizontal > 0) for (let y = 0; y < height; y += 1) rowShift[y] += amplitude * horizontal * waveValue(shape, (y + 0.5) / wavelength + rowPhase);
      if (vertical > 0) for (let x = 0; x < width; x += 1) columnShift[x] += amplitude * vertical * waveValue(shape, (x + 0.5) / wavelength + columnPhase);
    }
    const wrap = readSelect(params, WV_EDGE) === "wrap";
    const source = data.slice();
    const sample = new Float32Array(4);
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const sx = x - rowShift[y]!, sy = y - columnShift[x]!;
        if (wrap) sampleWrapped(source, width, height, sx, sy, sample);
        else sampleBilinearPremultiplied(source, width, height, sx, sy, sample);
        const offset = (y * width + x) * 4;
        data[offset] = sample[0]!; data[offset + 1] = sample[1]!; data[offset + 2] = sample[2]!; data[offset + 3] = sample[3]!;
      }
    }
  },
};

/** CSP 왜곡 두 가지(분류 distort). 등록부가 핀치·소용돌이·파문·어안 렌즈 뒤에 둔다. */
export const STUDIO_FILTER_GALLERY_ZIGZAG_WAVE_EFFECTS: readonly StudioFilterGalleryEffectDef[] = [zigzag, wave];
