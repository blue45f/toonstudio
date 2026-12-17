/**
 * 필터 갤러리 · 그라데이션 칠하기(render.gradient) 옛 결과 보존 시험.
 *
 * 칠 범위·중간 마디 2·3·물감처럼 섞기를 더하기 전의 계산식을 아래 legacyGradient 에 그대로 옮겨 적었다(기준 구현). 옛 매개변수만
 * 쓰는 조합의 격자(모양 × 바깥 처리 × 합성 방식 × 중간 마디에 불투명도·핀·타원 비율·색·그림 크기를 돌려 가며 600가지)에서 효과의
 * 결과가 기준 구현과 한 바이트도 다르지 않은지 본다. 저장된 스택은 전과 똑같이 그려져야 하기 때문이다.
 *
 * 격자 전체 결과의 해시(LEGACY_DIGEST)는 새 매개변수를 더하기 전 구현(2026-12-10)에서 뽑아 고정했다. 그때 이 시험은 옛 구현에서
 * 그대로 통과했으므로 기준 구현은 옛 구현을 틀림없이 옮긴 것이다.
 *
 * 격자의 그림은 작고 중간 위치·색·불투명도가 몇 가지뿐이라, 같은 값을 다른 산술 형태로 셈하게 바꾼 변경(예: 세 마디 구간
 * 나눗셈을 역수 곱으로, 마디 값의 % 를 100 으로 나누는 대신 0.01 을 곱하게)은 반올림 경계에 걸리는 칸이 없어 지나친다. 그래서
 * 픽셀 위치가 정확히 표현되는 직선 격자(반올림 경계 격자 495가지)와 순번 해시로 고른 세 마디 무작위 훑기(3000가지)를 더해 같은
 * 기준 구현과 견준다. 경계 격자의 불투명도에는 k × 0.01 이 k / 100 과 한 ulp 다른 % 를 세 마디에 모두 둔 조합도 넣어, 구간
 * 전체의 가중치가 그 값 그대로인 칸에서 % 환산의 반올림 차이가 바이트로 드러나게 했다. 그 결과 해시(SWEEP_DIGEST)는 새 매개변수를
 * 더하기 전 구현에서 뽑아 고정했고(2026-12-17), 그때 기준 구현과의 비교도 그대로 통과했다. 기준 구현의 구간 나눗셈만 역수 곱으로
 * 바꾸면 두 묶음 모두에서, 중간 위치나 시작·끝·중간 불투명도 하나의 % 환산만 0.01 곱으로 바꾸면 경계 격자에서 바이트가
 * 달라지는지도 보아, 이 격자와 훑기가 그런 변경을 실제로 잡는다는 것을 지킨다.
 *
 * 저장된 스택은 같은 크기에서 전처럼 적용되어야 한다(작업량이 한도를 넘으면 아무것도 그리지 않고, 메인 스레드와 Worker 도
 * 작업량으로 갈린다). 그래서 옛 매개변수만 쓰는 조합의 costFor 가 2026-12-10 전의 값(cost 0.8 과 2026-12-03 실측 배율)과 같은지도
 * 본다.
 */
import { describe, expect, it } from "vitest";

import { STUDIO_FILTER_GALLERY_GRADIENT_FILL_EFFECTS } from "./studio-filter-gallery-gradient-fill";
import { findStudioFilterGalleryEffect } from "./studio-filter-gallery-registry";
import { blendPixel } from "./studio-filter-gallery-render";

import type { StudioFilterGalleryImage, StudioFilterGalleryParams } from "./studio-filter-gallery-types";

const effect = STUDIO_FILTER_GALLERY_GRADIENT_FILL_EFFECTS[0]!;

type Rgb = readonly [number, number, number];
type Shape = "line" | "circle" | "ellipse";
type Edge = "none" | "repeat" | "reverse" | "skip";
type Blend = Parameters<typeof blendPixel>[2];

/** 옛 매개변수 한 벌(슬라이더는 화면 값 그대로: 핀·타원 비율·불투명도·중간 위치는 %). */
interface LegacyCase {
  readonly size: readonly [number, number];
  readonly shape: Shape;
  readonly aspect: number;
  readonly pins: readonly [number, number, number, number];
  /** 시작 색, 끝 색, 중간 색. */
  readonly colors: readonly [Rgb, Rgb, Rgb];
  /** 시작·끝·중간 불투명도. */
  readonly opacities: readonly [number, number, number];
  readonly middle: boolean;
  readonly middlePosition: number;
  readonly edge: Edge;
  readonly blend: Blend;
}

const mix = (from: number, to: number, t: number): number => from + (to - from) * t;

function legacyEdgePosition(t: number, edge: Edge): number | null {
  if (edge === "repeat") return t - Math.floor(t);
  if (edge === "reverse") {
    const cycle = t - 2 * Math.floor(t / 2);
    return cycle <= 1 ? cycle : 2 - cycle;
  }
  if (edge === "skip") return t < 0 || t > 1 ? null : t;
  return Math.min(1, Math.max(0, t));
}

type Divide = (numerator: number, denominator: number) => number;
/** 마디 값을 화면의 % 에서 0~1 로 바꾸는 자리: 중간 위치와 시작·끝·중간 불투명도. */
type FractionSite = "middlePosition" | "opacity1" | "opacity2" | "opacity3";
type Fraction = (site: FractionSite, percent: number) => number;
const FRACTION_SITES: readonly FractionSite[] = ["middlePosition", "opacity1", "opacity2", "opacity3"];

/**
 * 기준 구현에서 바꿔 끼울 수 있는 산술: 구간 안 위치의 나눗셈(quotient)과 마디 값의 % 환산(fraction). 비워 두면 옛 구현 그대로
 * (나눗셈, 100 으로 나누기)고, 격자와 훑기의 검출력을 보는 시험만 같은 값을 다른 형태로 셈하는 식(역수 곱, 0.01 곱)을 넣는다.
 */
interface LegacyArithmetic {
  readonly quotient?: Divide;
  readonly fraction?: Fraction;
}
const divide: Divide = (numerator, denominator) => numerator / denominator;
const hundredth: Fraction = (_site, percent) => percent / 100;

/** 2026-12-10 이전 구현의 계산식 그대로(마디 둘 또는 셋, 그림이 있는 곳에만 합성, sRGB 선형 섞기). */
function legacyGradient(image: StudioFilterGalleryImage, item: LegacyCase, arithmetic: LegacyArithmetic = {}): void {
  const { quotient = divide, fraction = hundredth } = arithmetic;
  const { width, height, data } = image;
  const startX = (item.pins[0] / 100) * width, startY = (item.pins[1] / 100) * height;
  const deltaX = (item.pins[2] / 100) * width - startX;
  const deltaY = (item.pins[3] / 100) * height - startY;
  const lengthSquared = deltaX * deltaX + deltaY * deltaY;
  const length = Math.sqrt(lengthSquared);
  const degenerate = length < 1e-6;
  const [[r1, g1, b1], [r2, g2, b2], [r3, g3, b3]] = item.colors;
  const opacity1 = fraction("opacity1", item.opacities[0]), opacity2 = fraction("opacity2", item.opacities[1]);
  const opacity3 = fraction("opacity3", item.opacities[2]);
  const middleAt = fraction("middlePosition", item.middlePosition);
  const unitX = degenerate ? 1 : deltaX / length, unitY = degenerate ? 0 : deltaY / length;
  const minor = length * (item.aspect / 100);
  for (let y = 0, offset = 0; y < height; y += 1) {
    const dy = y + 0.5 - startY;
    for (let x = 0; x < width; x += 1, offset += 4) {
      if (data[offset + 3] === 0) continue;
      const dx = x + 0.5 - startX;
      let raw: number;
      if (degenerate) {
        raw = 1;
      } else if (item.shape === "circle") {
        raw = Math.sqrt(dx * dx + dy * dy) / length;
      } else if (item.shape === "ellipse") {
        const along = (dx * unitX + dy * unitY) / length, across = (dy * unitX - dx * unitY) / minor;
        raw = Math.sqrt(along * along + across * across);
      } else {
        raw = (dx * deltaX + dy * deltaY) / lengthSquared;
      }
      const t = legacyEdgePosition(raw, item.edge);
      if (t === null) continue;
      let red: number, green: number, blue: number, weight: number;
      if (item.middle && t < middleAt) {
        const local = quotient(t, middleAt);
        red = mix(r1, r3, local); green = mix(g1, g3, local); blue = mix(b1, b3, local);
        weight = mix(opacity1, opacity3, local);
      } else if (item.middle) {
        const local = quotient(t - middleAt, 1 - middleAt);
        red = mix(r3, r2, local); green = mix(g3, g2, local); blue = mix(b3, b2, local);
        weight = mix(opacity3, opacity2, local);
      } else {
        red = mix(r1, r2, t); green = mix(g1, g2, t); blue = mix(b1, b2, t);
        weight = mix(opacity1, opacity2, t);
      }
      if (weight <= 0) continue;
      const baseR = data[offset]!, baseG = data[offset + 1]!, baseB = data[offset + 2]!;
      blendPixel(data, offset, item.blend, red, green, blue);
      if (weight < 1) {
        data[offset] = mix(baseR, data[offset]!, weight);
        data[offset + 1] = mix(baseG, data[offset + 1]!, weight);
        data[offset + 2] = mix(baseB, data[offset + 2]!, weight);
      }
    }
  }
}

function hash(x: number, y: number, seed: number): number {
  let h = (x * 374761393 + y * 668265263 + seed * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** 불투명·반투명·투명(숨은 RGB 는 쓰레기 값) 픽셀이 고루 섞인 그림. */
function fixture([width, height]: readonly [number, number]): StudioFilterGalleryImage {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const kind = (x * 7 + y * 13) % 4;
      const alpha = kind === 0 ? 0 : kind === 3 ? 1 + ((x * 11 + y * 23) % 254) : 255;
      data.set([(x * 37 + y * 11) & 255, (x * 5 + y * 91) & 255, ((x ^ y) * 29) & 255, alpha], (y * width + x) * 4);
    }
  }
  return { width, height, data };
}

const SHAPES: readonly Shape[] = ["line", "circle", "ellipse"];
const EDGES: readonly Edge[] = ["none", "repeat", "reverse", "skip"];
const BLENDS: readonly Blend[] = ["replace", "multiply", "screen", "overlay", "soft-light"];
/** 중간 마디: null 은 끔, 숫자는 켜고 그 위치(%)다. */
const MIDDLES: readonly (number | null)[] = [null, 1, 37, 50, 99];
const SIZES: readonly (readonly [number, number])[] = [[24, 18], [37, 5], [9, 31]];
const ASPECTS: readonly number[] = [10, 33, 50, 100];
const PINS: readonly (readonly [number, number, number, number])[] = [
  [20, 50, 80, 50], [0, 0, 100, 100], [70, 30, 10, 90], [50, 50, 50, 50], [40, 45, 60, 55], [100, 0, 0, 0],
];
const COLORS: readonly (readonly [Rgb, Rgb, Rgb])[] = [
  [[0, 0, 0], [255, 255, 255], [128, 128, 128]],
  [[255, 0, 0], [0, 255, 0], [0, 0, 255]],
  [[18, 52, 86], [254, 220, 186], [15, 15, 15]],
  [[0, 71, 171], [255, 211, 0], [127, 127, 127]],
];
const OPACITIES: readonly (readonly [number, number, number])[] = [
  [100, 100, 100], [0, 100, 50], [37, 81, 12], [100, 0, 100], [50, 50, 0], [0, 0, 0],
];

/** 모양 × 바깥 처리 × 합성 방식 × 중간 마디를 두 바퀴 돌며, 나머지 값은 순번 해시로 고른다(600가지). */
function legacyCases(): LegacyCase[] {
  const out: LegacyCase[] = [];
  for (let lap = 0; lap < 2; lap += 1) {
    for (const shape of SHAPES) for (const edge of EDGES) for (const blend of BLENDS) for (const middlePosition of MIDDLES) {
      const serial = out.length;
      const pick = <T>(list: readonly T[], salt: number): T => list[Math.floor(hash(serial, salt, 29) * list.length)]!;
      out.push({
        size: pick(SIZES, 1), shape, aspect: pick(ASPECTS, 2), pins: pick(PINS, 3), colors: pick(COLORS, 4), opacities: pick(OPACITIES, 5),
        // 중간 마디를 꺼도 위치·색·불투명도는 아무 값이나 적어 둔다(쓰이지 않아야 한다).
        middle: middlePosition !== null, middlePosition: middlePosition ?? pick([1, 50, 99], 6), edge, blend,
      });
    }
  }
  return out;
}

const hex = ([red, green, blue]: Rgb): string =>
  `#${[red, green, blue].map((channel) => channel.toString(16).padStart(2, "0")).join("")}`;

function legacyParams(item: LegacyCase): StudioFilterGalleryParams {
  return {
    shape: item.shape, aspect: item.aspect, pin1X: item.pins[0], pin1Y: item.pins[1], pin2X: item.pins[2], pin2Y: item.pins[3],
    color1: hex(item.colors[0]), color2: hex(item.colors[1]), color3: hex(item.colors[2]),
    opacity1: item.opacities[0], opacity2: item.opacities[1], opacity3: item.opacities[2],
    middle: item.middle, middlePosition: item.middlePosition, edge: item.edge, blend: item.blend,
  };
}

function render(item: LegacyCase, extra: StudioFilterGalleryParams = {}): Uint8ClampedArray {
  const image = fixture(item.size);
  effect.apply(image, { ...legacyParams(item), ...extra }, { seed: 1, scale: 1 });
  return image.data;
}

function reference(item: LegacyCase, arithmetic: LegacyArithmetic = {}): Uint8ClampedArray {
  const image = fixture(item.size);
  legacyGradient(image, item, arithmetic);
  return image.data;
}

const sameBytes = (left: Uint8ClampedArray, right: Uint8ClampedArray): boolean =>
  left.length === right.length && left.every((value, index) => value === right[index]);

/** FNV-1a 32비트. */
function fnv(seed: number, bytes: Uint8ClampedArray): number {
  let value = seed;
  for (const byte of bytes) value = Math.imul(value ^ byte, 16777619) >>> 0;
  return value;
}

/** 새 매개변수를 더하기 전 구현이 격자 600가지에서 낸 결과 전체의 해시. */
const LEGACY_DIGEST = 962745689;

/** 반올림 경계 격자의 색. 둘째 묶음은 마디 사이 채널 차이가 모두 64의 배수라 섞은 값이 0.5 칸에 정확히 걸리는 픽셀이 많다. */
const BOUNDARY_COLORS: readonly (readonly [Rgb, Rgb, Rgb])[] = [
  [[0, 0, 0], [255, 255, 255], [128, 128, 128]],
  [[0, 64, 128], [64, 192, 0], [192, 0, 64]],
  [[18, 52, 86], [254, 220, 186], [15, 15, 15]],
  [[0, 71, 171], [255, 211, 0], [127, 127, 127]],
];
/**
 * 반올림 경계 격자의 불투명도(시작·끝·중간 %). 뒤 다섯은 k × 0.01 이 k / 100 과 한 ulp 다른 % 를 세 마디에 모두 둔 것이다. 이웃한
 * 마디 값이 같아 구간 전체의 가중치가 k / 100 그대로라, 그 값을 다른 형태로 셈하면(예: 0.01 곱) 원본과 섞은 값이 반올림 경계(0.5)에
 * 걸리는 픽셀에서 바이트가 달라진다.
 */
const BOUNDARY_OPACITIES: readonly (readonly [number, number, number])[] = [
  [100, 100, 100], [100, 50, 100], [50, 100, 0], [37, 81, 12], [0, 50, 100],
  [70, 70, 70], [35, 35, 35], [95, 95, 95], [69, 69, 69], [82, 82, 82],
];

/**
 * 반올림 경계 격자: 256×2 그림을 가로지르는 직선이라 픽셀 위치 t = (x + 0.5) / 256 이 정확히 표현되고, 그 위에서 중간 위치
 * 1~99% 와 합성 방식 다섯을 모두 지난다(495가지). 구간 안 위치와 섞은 값이 반올림 경계에 정확히 걸리는 칸이 많다.
 */
function boundaryCases(): LegacyCase[] {
  const out: LegacyCase[] = [];
  for (let middlePosition = 1; middlePosition <= 99; middlePosition += 1) {
    for (const [index, blend] of BLENDS.entries()) {
      out.push({
        size: [256, 2], shape: "line", aspect: 50, pins: [0, 50, 100, 50],
        colors: BOUNDARY_COLORS[(middlePosition + index) % BOUNDARY_COLORS.length]!,
        opacities: BOUNDARY_OPACITIES[(middlePosition * 3 + index) % BOUNDARY_OPACITIES.length]!,
        middle: true, middlePosition, edge: "none", blend,
      });
    }
  }
  return out;
}

const SWEEP_SIZES: readonly (readonly [number, number])[] = [[97, 13], [256, 1], [64, 48], [33, 17], [16, 9], [5, 40]];

/** 세 마디 무작위 훑기: 모양·바깥 처리·합성 방식·핀·타원 비율·색·불투명도·중간 위치(1~99%)·그림 크기를 순번 해시로 고른다. */
function sweepCases(count: number): LegacyCase[] {
  return Array.from({ length: count }, (_unused, serial): LegacyCase => {
    const int = (salt: number, low: number, high: number): number => low + Math.floor(hash(serial, salt, 37) * (high - low + 1));
    const pick = <T>(list: readonly T[], salt: number): T => list[Math.floor(hash(serial, salt, 37) * list.length)]!;
    const rgb = (salt: number): Rgb => [int(salt, 0, 255), int(salt + 1, 0, 255), int(salt + 2, 0, 255)];
    return {
      size: pick(SWEEP_SIZES, 1), shape: pick(SHAPES, 2), aspect: int(3, 10, 100),
      pins: [int(4, 0, 100), int(5, 0, 100), int(6, 0, 100), int(7, 0, 100)],
      colors: [rgb(10), rgb(13), rgb(16)], opacities: [int(20, 0, 100), int(21, 0, 100), int(22, 0, 100)],
      middle: true, middlePosition: int(23, 1, 99), edge: pick(EDGES, 24), blend: pick(BLENDS, 25),
    };
  });
}

/** 새 매개변수를 더하기 전 구현이 반올림 경계 격자 495가지와 세 마디 훑기 3000가지에서 낸 결과 전체의 해시. */
const SWEEP_DIGEST = 3893704286;

/** 2026-12-10 전의 작업량: 효과 cost 와 실측 표(studio-filter-gallery-measured-cost)의 옛 매개변수 배율(2026-12-03 실측). */
const LEGACY_COST = 0.8;
const LEGACY_SELECT_RATIOS: Readonly<Record<"shape" | "edge" | "blend", Readonly<Record<string, number>>>> = {
  shape: { circle: 1.04, ellipse: 1.04 },
  edge: { reverse: 1.08 },
  blend: { multiply: 1.26, screen: 1.23, overlay: 1.44, "soft-light": 1.51 },
};
const LEGACY_MIDDLE_RATIO = 1.05;
/** 불투명도 슬라이더 배율(정수 값에서 0~99% 1.1, 100% 1). */
const legacyOpacityRatio = (value: number): number => (value < 100 ? 1.1 : 1);

/**
 * 옛 costFor 를 그 계산 순서 그대로 옮겼다: 매개변수 순서(모양, 불투명도 1·2, 중간 마디, 불투명도 3, 바깥 처리, 합성 방식)로 배율을
 * 곱한 P 로 cost × (1 + (max(1, P) − 1)) 이다(이 효과에는 interaction 보정이 없다).
 */
function legacyCostFor(item: LegacyCase): number {
  let product = 1;
  product *= LEGACY_SELECT_RATIOS.shape[item.shape] ?? 1;
  product *= legacyOpacityRatio(item.opacities[0]);
  product *= legacyOpacityRatio(item.opacities[1]);
  if (item.middle) product *= LEGACY_MIDDLE_RATIO;
  product *= legacyOpacityRatio(item.opacities[2]);
  product *= LEGACY_SELECT_RATIOS.edge[item.edge] ?? 1;
  product *= LEGACY_SELECT_RATIOS.blend[item.blend] ?? 1;
  return LEGACY_COST * (1 + (Math.max(1, product) - 1));
}

/** 작업량 배율이 걸리는 옛 매개변수 값을 모두 엇갈려 고른 조합(모양 3 × 바깥 처리 4 × 합성 방식 5 × 중간 마디 2 × 불투명도 4³). */
function legacyCostCases(): LegacyCase[] {
  const out: LegacyCase[] = [];
  const levels = [0, 50, 99, 100];
  for (const shape of SHAPES) for (const edge of EDGES) for (const blend of BLENDS) for (const middle of [false, true]) {
    for (const opacity1 of levels) for (const opacity2 of levels) for (const opacity3 of levels) {
      out.push({
        size: [1, 1], shape, aspect: 50, pins: [20, 50, 80, 50], colors: COLORS[0]!, opacities: [opacity1, opacity2, opacity3],
        middle, middlePosition: 50, edge, blend,
      });
    }
  }
  return out;
}

describe("render.gradient 옛 결과 보존", () => {
  const cases = legacyCases();

  it("격자가 모양·바깥 처리·합성 방식·중간 마디와 반투명·투명 픽셀을 모두 지난다", () => {
    expect(cases).toHaveLength(600);
    for (const shape of SHAPES) for (const edge of EDGES) for (const blend of BLENDS) for (const middle of [false, true]) {
      expect(cases.some((item) => item.shape === shape && item.edge === edge && item.blend === blend && item.middle === middle)).toBe(true);
    }
    for (const size of SIZES) {
      const alphas = new Set(fixture(size).data.filter((_value, index) => index % 4 === 3));
      expect(alphas.has(0) && alphas.has(255) && alphas.size > 10).toBe(true);
    }
    // 기준 구현이 그림을 실제로 바꾸는 조합이 대부분이어야 비교가 뜻이 있다.
    const changed = cases.filter((item) => !sameBytes(reference(item), fixture(item.size).data));
    expect(changed.length).toBeGreaterThan(450);
  });

  it("옛 매개변수만 쓰는 조합은 전과 한 바이트도 다르지 않다", () => {
    const different: string[] = [];
    let digest = 2166136261;
    for (const [index, item] of cases.entries()) {
      const actual = render(item);
      if (!sameBytes(actual, reference(item))) different.push(`${index}: ${JSON.stringify(item)}`);
      digest = fnv(digest, actual);
    }
    expect(different).toEqual([]);
    expect(digest).toBe(LEGACY_DIGEST);
  });

  it("새 매개변수를 기본값으로 적어 두거나 꺼 둔 중간 마디 2·3 의 값을 바꿔도 결과가 같다", () => {
    const extra: StudioFilterGalleryParams = {
      coverage: "opaque", pigment: false,
      middle2: false, middle2Position: 3, color4: "#ff00ff", opacity4: 0,
      middle3: false, middle3Position: 97, color5: "#00ff00", opacity5: 7,
    };
    const different: string[] = [];
    for (const [index, item] of cases.entries()) {
      if (!sameBytes(render(item, extra), reference(item))) different.push(`${index}: ${JSON.stringify(item)}`);
    }
    expect(different).toEqual([]);
  });

  const boundary = boundaryCases();
  const sweep = sweepCases(3000);

  it("세 마디 구간 나눗셈과 마디 값 % 환산의 반올림까지 전과 같다(반올림 경계 격자와 세 마디 무작위 훑기)", () => {
    const different: string[] = [];
    let digest = 2166136261;
    for (const [index, item] of [...boundary, ...sweep].entries()) {
      const actual = render(item);
      if (!sameBytes(actual, reference(item))) different.push(`${index}: ${JSON.stringify(item)}`);
      digest = fnv(digest, actual);
    }
    expect({ count: different.length, first: different.slice(0, 5) }).toEqual({ count: 0, first: [] });
    expect(digest).toBe(SWEEP_DIGEST);
  });

  it("반올림 경계 격자와 훑기는 구간 나눗셈을 역수 곱으로 바꾼 정도의 반올림 차이도 잡는다", () => {
    const reciprocal: Divide = (numerator, denominator) => numerator * (1 / denominator);
    const caught = (list: readonly LegacyCase[]): number =>
      list.filter((item) => !sameBytes(reference(item, { quotient: reciprocal }), reference(item))).length;
    expect(caught(boundary)).toBeGreaterThan(0);
    expect(caught(sweep)).toBeGreaterThan(0);
  });

  it("반올림 경계 격자는 중간 위치·시작·끝·중간 불투명도 하나의 % 환산을 0.01 곱으로 바꾼 정도의 반올림 차이도 자리마다 잡는다", () => {
    const plain = boundary.map((item) => reference(item));
    for (const site of FRACTION_SITES) {
      const timesHundredth: Fraction = (at, percent) => (at === site ? percent * 0.01 : hundredth(at, percent));
      const caught = boundary.filter((item, index) => !sameBytes(reference(item, { fraction: timesHundredth }), plain[index]!)).length;
      expect(caught, site).toBeGreaterThan(0);
    }
  });

  it("옛 매개변수만 쓰는 조합의 작업량(costFor)은 전과 같아 작업량 한도·Worker 판정이 그대로다", () => {
    const registered = findStudioFilterGalleryEffect("render.gradient")!;
    const legacyKeys = new Set(Object.keys(legacyParams(cases[0]!)));
    // 정규화가 새 매개변수를 기본값으로 채워 넣어도 같아야 한다.
    const newDefaults: StudioFilterGalleryParams = Object.fromEntries(
      effect.params.filter((spec) => !legacyKeys.has(spec.key)).map((spec) => [spec.key, spec.default]),
    );
    expect(Object.keys(newDefaults).sort()).toEqual(
      ["color4", "color5", "coverage", "middle2", "middle2Position", "middle3", "middle3Position", "opacity4", "opacity5", "pigment"],
    );
    const different: string[] = [];
    for (const item of [...legacyCostCases(), ...cases]) {
      const expected = legacyCostFor(item);
      for (const params of [legacyParams(item), { ...legacyParams(item), ...newDefaults }]) {
        const actual = registered.costFor?.(params) ?? registered.cost;
        if (actual !== expected) different.push(`${JSON.stringify(params)}: ${actual} ≠ ${expected}`);
      }
    }
    expect({ count: different.length, first: different.slice(0, 5) }).toEqual({ count: 0, first: [] });
  });
});
