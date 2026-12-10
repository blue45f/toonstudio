/**
 * 필터 갤러리 · 그라데이션 칠하기(render.gradient) 옛 결과 보존 시험.
 *
 * 칠 범위·중간 마디 2·3·물감처럼 섞기를 더하기 전의 계산식을 아래 legacyGradient 에 그대로 옮겨 적었다(기준 구현). 옛 매개변수만
 * 쓰는 조합의 격자(모양 × 바깥 처리 × 합성 방식 × 중간 마디에 불투명도·핀·타원 비율·색·그림 크기를 돌려 가며 600가지)에서 효과의
 * 결과가 기준 구현과 한 바이트도 다르지 않은지 본다. 저장된 스택은 전과 똑같이 그려져야 하기 때문이다.
 *
 * 격자 전체 결과의 해시(LEGACY_DIGEST)는 새 매개변수를 더하기 전 구현(2026-12-10)에서 뽑아 고정했다. 그때 이 시험은 옛 구현에서
 * 그대로 통과했으므로 기준 구현은 옛 구현을 틀림없이 옮긴 것이다.
 */
import { describe, expect, it } from "vitest";

import { STUDIO_FILTER_GALLERY_GRADIENT_FILL_EFFECTS } from "./studio-filter-gallery-gradient-fill";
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

/** 2026-12-10 이전 구현의 계산식 그대로(마디 둘 또는 셋, 그림이 있는 곳에만 합성, sRGB 선형 섞기). */
function legacyGradient(image: StudioFilterGalleryImage, item: LegacyCase): void {
  const { width, height, data } = image;
  const startX = (item.pins[0] / 100) * width, startY = (item.pins[1] / 100) * height;
  const deltaX = (item.pins[2] / 100) * width - startX;
  const deltaY = (item.pins[3] / 100) * height - startY;
  const lengthSquared = deltaX * deltaX + deltaY * deltaY;
  const length = Math.sqrt(lengthSquared);
  const degenerate = length < 1e-6;
  const [[r1, g1, b1], [r2, g2, b2], [r3, g3, b3]] = item.colors;
  const opacity1 = item.opacities[0] / 100, opacity2 = item.opacities[1] / 100, opacity3 = item.opacities[2] / 100;
  const middleAt = item.middlePosition / 100;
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
        const local = t / middleAt;
        red = mix(r1, r3, local); green = mix(g1, g3, local); blue = mix(b1, b3, local);
        weight = mix(opacity1, opacity3, local);
      } else if (item.middle) {
        const local = (t - middleAt) / (1 - middleAt);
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

function reference(item: LegacyCase): Uint8ClampedArray {
  const image = fixture(item.size);
  legacyGradient(image, item);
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
});
