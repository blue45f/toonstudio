/**
 * 필터 갤러리 매개변수 생존 시험. 등록부의 모든 효과에서 슬라이더·선택지·토글·색이 어떤 맥락에서든 결과를 바꾸는지 본다.
 * 매개변수 키를 잘못 읽거나 연결이 끊겨 사용자가 움직여도 아무 일도 하지 않는 컨트롤을 잡는다.
 *
 * - 맥락: 기본값, 그리고 선택지 하나·토글 하나를 바꾼 값(어떤 매개변수는 특정 모드에서만 쓰인다. 예: 오차 확산 디더의 채널 단계 수는
 *   팔레트가 "채널 단계"일 때, 프랙털의 julia 상수는 종류가 julia 일 때), 슬라이더 하나를 최소·최대로 둔 값(작은 시험 그림에서는
 *   기본 칸 크기의 미로가 방 2×1개뿐이라 생성 방식이 달라도 같은 미로가 나온다).
 * - 슬라이더는 최소·기본·가운데·최대 중 두 값을, 선택지는 기본값과 다른 선택지를, 토글은 반대 값을, 색은 기본색과 먼 색을 비교한다.
 * - 그림 세 장(불투명 사진형, 숨은 RGB 가 쓰레기 값인 투명 바탕 선화, 명암 대비가 큰 색 조각) 중 하나라도 바이트가 바뀌면 산다.
 *
 * 이웃한 슬라이더 칸이 같은 결과를 내는 무효 칸은 묶음별 *-sliders.test.ts 가 다룬다. 2026-11-29 전체 훑기(효과 101개·슬라이더
 * 252개, 192×144·512×384, 맥락별)에서 남은 무효 칸은 그림 크기를 넘는 값, 다른 모드에서만 쓰이는 값, 범위 맨 아래 한 칸이었다.
 */
import { describe, expect, it } from "vitest";

import { STUDIO_FILTER_GALLERY_EFFECTS } from "./studio-filter-gallery-registry";

import type {
  StudioFilterGalleryEffectDef, StudioFilterGalleryImage, StudioFilterGalleryParamSpec, StudioFilterGalleryParams,
} from "./studio-filter-gallery-types";

const WIDTH = 64, HEIGHT = 48;

function hash(x: number, y: number, seed: number): number {
  let h = (x * 374761393 + y * 668265263 + seed * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function image(paint: (x: number, y: number) => readonly [number, number, number, number]): StudioFilterGalleryImage {
  const data = new Uint8ClampedArray(WIDTH * HEIGHT * 4);
  for (let y = 0; y < HEIGHT; y += 1) for (let x = 0; x < WIDTH; x += 1) data.set(paint(x, y), (y * WIDTH + x) * 4);
  return { width: WIDTH, height: HEIGHT, data };
}

/** 불투명 사진형: 기울기·잡음·어두운 원판·밝은 면·대각선 경계. */
const PHOTO = image((x, y) => {
  const u = x / (WIDTH - 1), v = y / (HEIGHT - 1), noise = (hash(x, y, 3) - 0.5) * 60, shade = u + v > 1.1 ? -60 : 0;
  if ((u - 0.3) ** 2 + (v - 0.6) ** 2 < 0.03) return [10, 8, 16, 255];
  if (u >= 0.68 && u < 0.9 && v >= 0.12 && v < 0.42) return [250, 246, 240, 255];
  return [30 + 190 * u + shade + noise, 50 + 160 * v + shade + noise, 200 - 160 * u + shade - noise, 255];
});

/** 투명 바탕 선화: 고리·사선·물결 획(반투명 가장자리). 투명 픽셀의 숨은 RGB 는 쓰레기 값이다. */
const LINE_ART = image((x, y) => {
  const ring = Math.abs(Math.hypot(x - WIDTH / 2, y - HEIGHT / 2) - HEIGHT * 0.3);
  const diagonal = Math.abs(x - y * 1.3 - WIDTH * 0.1) / 1.64;
  const wave = Math.abs(y - (HEIGHT * 0.8 + Math.sin(x / 4) * HEIGHT * 0.08));
  const distance = Math.min(ring, diagonal, wave);
  const alpha = distance < 1.5 ? 255 : distance < 3 ? Math.round((255 * (3 - distance)) / 1.5) : 0;
  return alpha === 0 ? [(x * 37) & 255, (y * 91) & 255, ((x ^ y) * 13) & 255, 0] : [20 + (x & 31), 24, 40 + (y & 63), alpha];
});

/** 명암 대비가 큰 색 조각: 원색 칸, 깊은 그림자 칸, 흰 반짝임 점. */
const CONTRAST = image((x, y) => {
  const u = x / (WIDTH - 1), v = y / (HEIGHT - 1);
  const base = [[250, 30, 40], [20, 220, 60], [30, 60, 250], [245, 240, 30]][(Math.floor(u * 6) + Math.floor(v * 4)) % 4]!;
  if (hash(x, y, 17) > 0.985) return [255, 255, 255, 255];
  const dark = hash(Math.floor(x / 4), Math.floor(y / 4), 11) < 0.25 ? 0.08 : 1;
  return [base[0]! * dark * (0.6 + 0.4 * u), base[1]! * dark * (0.6 + 0.4 * u), base[2]! * dark * (0.6 + 0.4 * u), 255];
});

const FIXTURES = [PHOTO, LINE_ART, CONTRAST];

function defaults(effect: StudioFilterGalleryEffectDef): StudioFilterGalleryParams {
  return Object.fromEntries(effect.params.map((spec) => [spec.key, spec.default]));
}

/** 기본값과, 선택지 하나·토글 하나를 바꾸거나 슬라이더 하나를 최소·최대로 둔 맥락들. */
function contexts(effect: StudioFilterGalleryEffectDef): StudioFilterGalleryParams[] {
  const base = defaults(effect);
  const out: StudioFilterGalleryParams[] = [base];
  for (const spec of effect.params) {
    if (spec.control === "select") {
      for (const option of spec.options) if (option.value !== spec.default) out.push({ ...base, [spec.key]: option.value });
    } else if (spec.control === "toggle") {
      out.push({ ...base, [spec.key]: !spec.default });
    } else if (spec.control === "slider") {
      for (const value of [spec.min, spec.max]) if (value !== spec.default) out.push({ ...base, [spec.key]: value });
    }
  }
  return out;
}

/** 세 그림에 적용한 결과(복사본). */
function outputs(effect: StudioFilterGalleryEffectDef, params: StudioFilterGalleryParams): Uint8ClampedArray[] {
  return FIXTURES.map((fixture) => {
    const copy = { ...fixture, data: new Uint8ClampedArray(fixture.data) };
    effect.apply(copy, params, { seed: 7, scale: 1 });
    return copy.data;
  });
}

function same(left: readonly Uint8ClampedArray[], right: readonly Uint8ClampedArray[]): boolean {
  return left.every((data, index) => {
    const other = right[index]!;
    for (let offset = 0; offset < data.length; offset += 1) if (data[offset] !== other[offset]) return false;
    return true;
  });
}

/** 기본색과 먼 색(각 채널을 반대쪽 끝으로). */
function farColor(hex: string): string {
  const value = Number.parseInt(hex.slice(1), 16);
  const channel = (shift: number) => (((value >> shift) & 255) < 128 ? "ff" : "00");
  return `#${channel(16)}${channel(8)}${channel(0)}`;
}

/** 이 컨트롤을 바꿨을 때 비교할 두 값. */
function alternatives(spec: StudioFilterGalleryParamSpec): readonly (readonly [StudioFilterGalleryParams[string], StudioFilterGalleryParams[string]])[] {
  // 각도처럼 양 끝이 같은 뜻인 범위(0°·360°)가 있어 최소·최대만이 아니라 기본값·가운데 값과도 비교한다.
  if (spec.control === "slider") {
    const middle = spec.min + Math.round((spec.max - spec.min) / 2 / spec.step) * spec.step;
    return [[spec.min, spec.max], [spec.default, spec.min], [spec.default, spec.max], [spec.min, middle]];
  }
  if (spec.control === "toggle") return [[spec.default, !spec.default]];
  if (spec.control === "color") return [[spec.default, farColor(spec.default)]];
  if (spec.control === "text") return [[spec.default, `${spec.default}/2`]];
  return spec.options.filter((option) => option.value !== spec.default).map((option) => [spec.default, option.value] as const);
}

describe("필터 갤러리 매개변수 생존", () => {
  it("등록부에 시험할 효과와 컨트롤이 있다", () => {
    expect(STUDIO_FILTER_GALLERY_EFFECTS.length).toBeGreaterThan(100);
  });

  for (const effect of STUDIO_FILTER_GALLERY_EFFECTS) {
    if (effect.params.length === 0) continue;
    it(`${effect.id}: 모든 컨트롤이 어떤 맥락에서든 결과를 바꾼다`, () => {
      const ctxs = contexts(effect);
      const dead: string[] = [];
      for (const spec of effect.params) {
        const pairs = alternatives(spec).filter(([from, to]) => from !== to);
        const changes = (from: unknown, to: unknown) =>
          ctxs.some((ctx) => !same(outputs(effect, { ...ctx, [spec.key]: from as never }), outputs(effect, { ...ctx, [spec.key]: to as never })));
        if (spec.control === "slider") {
          // 슬라이더는 네 값(최소·기본·가운데·최대) 중 어느 둘이라도 결과가 다르면 산다.
          if (!pairs.some(([from, to]) => changes(from, to))) dead.push(`${spec.key}: ${spec.min}·${spec.default}·${spec.max}`);
          continue;
        }
        for (const [from, to] of pairs) if (!changes(from, to)) dead.push(`${spec.key}: ${String(from)} → ${String(to)}`);
      }
      expect(dead).toEqual([]);
    });
  }
});
