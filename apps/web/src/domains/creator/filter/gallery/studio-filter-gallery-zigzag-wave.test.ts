/**
 * 필터 갤러리 · CSP 지그재그·물결 시험.
 *
 * CSP 사용 설명서 Distort 의 공개 설명을 기능으로 보고: 지그재그가 각도 방향으로만 흔들고 물결 수·물결 높이대로 움직이는지, 물결이
 * 가로·세로 비율대로 한 방향씩만 움직이는지, 파형(사인·삼각·사각)과 빈 곳(반대쪽으로 감기·가장자리 늘이기)이 뜻대로인지, 다시 무작위가
 * 새 물결을 뽑는지, 문서 배율과 투명 픽셀의 숨은 RGB 를 지키는지 본다.
 */
import { describe, expect, it } from "vitest";

import { studioFilterGalleryPickPairs } from "./studio-filter-gallery-center-pick";
import { STUDIO_FILTER_GALLERY_EFFECTS } from "./studio-filter-gallery-registry";
import { isStudioFilterGalleryEffectId } from "./studio-filter-gallery-types";
import { STUDIO_FILTER_GALLERY_ZIGZAG_WAVE_EFFECTS } from "./studio-filter-gallery-zigzag-wave";

import type {
  StudioFilterGalleryContext, StudioFilterGalleryEffectDef, StudioFilterGalleryImage, StudioFilterGalleryParams,
} from "./studio-filter-gallery-types";

const [zigzag, wave] = STUDIO_FILTER_GALLERY_ZIGZAG_WAVE_EFFECTS as [StudioFilterGalleryEffectDef, StudioFilterGalleryEffectDef];
const W = 64, H = 48;

function paint(rgba: (x: number, y: number) => readonly number[]): StudioFilterGalleryImage {
  const data = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y += 1) for (let x = 0; x < W; x += 1) data.set(rgba(x, y), (y * W + x) * 4);
  return { width: W, height: H, data };
}

/** R = 2x + 20, G = 3y + 10 인 불투명 기울기. 한 줄·한 열 안에서 선형이라 옮긴 거리를 그대로 읽을 수 있다. */
const RAMP = paint((x, y) => [2 * x + 20, 3 * y + 10, 128, 255]);
/** 줄마다 색이 다르고 줄 안에서는 같은 그림. */
const ROWS = paint((_x, y) => [(y * 53) & 255, (y * 29) & 255, 255 - y, 255]);
/** 왼쪽 끝 열 빨강, 오른쪽 끝 열 초록, 나머지 파랑. */
const EDGES = paint((x) => (x === 0 ? [255, 0, 0, 255] : x === W - 1 ? [0, 255, 0, 255] : [0, 0, 255, 255]));
/** 투명 바탕의 빨간 고리·사선 선화. 투명 픽셀의 숨은 RGB 는 쓰레기 값이다. */
const LINE_ART = paint((x, y) => {
  const ring = Math.abs(Math.hypot(x + 0.5 - W / 2, y + 0.5 - H / 2) - H * 0.3);
  const diagonal = Math.abs(x - y * 1.3 - W * 0.1) / 1.64;
  const distance = Math.min(ring, diagonal);
  const alpha = distance < 1.5 ? 255 : distance < 3 ? Math.round((255 * (3 - distance)) / 1.5) : 0;
  return alpha === 0 ? [(x * 37) & 255, (y * 91) & 255, ((x ^ y) * 13) & 255, 0] : [200, 30, 40, alpha];
});

function run(
  effect: StudioFilterGalleryEffectDef,
  params: StudioFilterGalleryParams,
  source = RAMP,
  context: StudioFilterGalleryContext = { seed: 1, scale: 1 },
): Uint8ClampedArray {
  const defaults = Object.fromEntries(effect.params.map((spec) => [spec.key, spec.default])) as StudioFilterGalleryParams;
  const image = { ...source, data: source.data.slice() };
  effect.apply(image, { ...defaults, ...params }, context);
  return image.data;
}

const at = (data: Uint8ClampedArray, x: number, y: number, channel: number): number => data[(y * W + x) * 4 + channel]!;
const channelEqual = (left: Uint8ClampedArray, right: Uint8ClampedArray, channel: number): boolean => {
  for (let offset = channel; offset < left.length; offset += 4) if (left[offset] !== right[offset]) return false;
  return true;
};
/** 한 방향 물결만 켜고 파장·진폭을 한 값으로 고정한 물결 매개변수. */
const singleWave = (shape: string, edge = "repeat"): StudioFilterGalleryParams => ({
  shape, edge, waves: 1, wavelengthMin: 20, wavelengthMax: 20, amplitudeMin: 6, amplitudeMax: 6, horizontal: 100, vertical: 0,
});

describe("필터 갤러리 · CSP 지그재그·물결 계약", () => {
  it("정해진 id·분류·매개변수로 어안 렌즈 바로 뒤에 오고, 중심 끌기 쌍은 없다", () => {
    expect(STUDIO_FILTER_GALLERY_ZIGZAG_WAVE_EFFECTS.map((effect) => effect.id)).toEqual(["distort.zigzag", "distort.wave"]);
    expect(zigzag.params.map((spec) => spec.key)).toEqual(["angle", "height", "waves"]);
    expect(wave.params.map((spec) => spec.key)).toEqual([
      "shape", "waves", "wavelengthMin", "wavelengthMax", "amplitudeMin", "amplitudeMax", "horizontal", "vertical", "edge",
    ]);
    for (const effect of STUDIO_FILTER_GALLERY_ZIGZAG_WAVE_EFFECTS) {
      expect(isStudioFilterGalleryEffectId(effect.id)).toBe(true);
      expect(effect.category).toBe("distort");
      expect(studioFilterGalleryPickPairs(effect, {})).toEqual([]);
    }
    const ids = STUDIO_FILTER_GALLERY_EFFECTS.map((effect) => effect.id);
    expect(ids.indexOf("distort.zigzag")).toBe(ids.indexOf("distort.fisheye") + 1);
    expect(ids.indexOf("distort.wave")).toBe(ids.indexOf("distort.fisheye") + 2);
  });

  it("물결 높이·진폭·가로/세로 비율이 0 이면 그대로다", () => {
    const source = Array.from(RAMP.data);
    expect(Array.from(run(zigzag, { height: 0 }))).toEqual(source);
    expect(Array.from(run(wave, { amplitudeMin: 0, amplitudeMax: 0 }))).toEqual(source);
    expect(Array.from(run(wave, { horizontal: 0, vertical: 0 }))).toEqual(source);
  });

  it("투명 픽셀의 숨은 RGB 는 결과 색에 섞이지 않는다", () => {
    const cases: [StudioFilterGalleryEffectDef, StudioFilterGalleryParams][] = [
      [zigzag, {}], [zigzag, { angle: 30, height: 7 }], [wave, {}], [wave, { edge: "repeat" }], [wave, { shape: "triangle" }],
    ];
    for (const [effect, params] of cases) {
      const data = run(effect, params, LINE_ART);
      let partial = 0;
      for (let offset = 0; offset < data.length; offset += 4) {
        if (data[offset + 3]! === 0) continue;
        expect([data[offset], data[offset + 1], data[offset + 2]]).toEqual([200, 30, 40]);
        if (data[offset + 3]! < 255) partial += 1;
      }
      expect(partial).toBeGreaterThan(0);
    }
  });
});

describe("필터 갤러리 · CSP 지그재그", () => {
  it("각도 0° 는 가로로만 흔들고, 물결 수만큼 세로로 이어진 사인 물결의 마루에서 물결 높이만큼 옮긴다", () => {
    // 세로 48 px 에 물결 8개: 한 물결 6 px, 가운데에서 1.5 px(¼ 물결) 아래 줄(y = 25)은 오른쪽으로 5 px, 위 줄(y = 22)은 왼쪽으로 5 px.
    const data = run(zigzag, { angle: 0, height: 5, waves: 8 });
    expect(channelEqual(data, RAMP.data, 1)).toBe(true);
    expect(channelEqual(data, RAMP.data, 0)).toBe(false);
    expect(at(data, 30, 25, 0)).toBe(2 * (30 - 5) + 20);
    expect(at(data, 30, 22, 0)).toBe(2 * (30 + 5) + 20);
  });

  it("각도 90° 는 세로로만 흔들고, 양수 물결에서 위로(화면에서 시계 반대 방향으로 돈 방향) 옮긴다", () => {
    const data = run(zigzag, { angle: 90, height: 5, waves: 8 });
    expect(channelEqual(data, RAMP.data, 0)).toBe(true);
    // 가로 64 px 에 물결 8개: 가운데 바로 오른쪽 열(x = 33)은 위쪽 내용이 내려오지 않고 아래쪽 내용이 올라온다(G 가 커짐).
    expect(at(data, 33, 20, 1)).toBeGreaterThan(at(RAMP.data, 33, 20, 1) + 10);
    expect(at(data, 30, 20, 1)).toBeLessThan(at(RAMP.data, 30, 20, 1) - 10);
  });

  it("물결 높이는 문서 px 이라 문서 배율을 곱한다", () => {
    expect(Array.from(run(zigzag, { angle: 25, height: 5 }, RAMP, { seed: 1, scale: 2 }))).toEqual(
      Array.from(run(zigzag, { angle: 25, height: 10 })),
    );
  });
});

describe("필터 갤러리 · CSP 물결", () => {
  it("가로 비율만 켜면 줄 안에서만, 세로 비율만 켜면 열 안에서만 옮긴다", () => {
    for (const edge of ["wrap", "repeat"]) {
      const horizontal = run(wave, { edge, vertical: 0 });
      expect(channelEqual(horizontal, RAMP.data, 1)).toBe(true);
      expect(channelEqual(horizontal, RAMP.data, 0)).toBe(false);
      expect(Array.from(run(wave, { edge, vertical: 0 }, ROWS))).toEqual(Array.from(ROWS.data));
      const vertical = run(wave, { edge, horizontal: 0 });
      expect(channelEqual(vertical, RAMP.data, 0)).toBe(true);
      expect(channelEqual(vertical, RAMP.data, 1)).toBe(false);
    }
  });

  it("사각 파형은 줄마다 진폭만큼 왼쪽이나 오른쪽으로만 옮기고, 사인·삼각은 그 사이 값으로 이어진다", () => {
    const shifts = (shape: string): Set<number> => {
      const data = run(wave, singleWave(shape));
      return new Set(Array.from({ length: H }, (_, y) => at(data, 32, y, 0)));
    };
    expect([...shifts("rectangle")].sort((a, b) => a - b)).toEqual([2 * (32 - 6) + 20, 2 * (32 + 6) + 20]);
    expect(shifts("sine").size).toBeGreaterThan(5);
    expect(shifts("triangle").size).toBeGreaterThan(5);
    expect(Array.from(run(wave, singleWave("triangle")))).not.toEqual(Array.from(run(wave, singleWave("sine"))));
  });

  it("빈 곳은 반대쪽으로 감거나 가장자리 픽셀을 늘인다", () => {
    const count = (data: Uint8ClampedArray, y: number, rgb: readonly number[]): number =>
      Array.from({ length: W }, (_, x) => x).filter((x) => [0, 1, 2].every((channel) => at(data, x, y, channel) === rgb[channel])).length;
    const wrapped = run(wave, singleWave("rectangle", "wrap"), EDGES);
    for (let y = 0; y < H; y += 1) {
      expect(count(wrapped, y, [255, 0, 0])).toBe(1);
      expect(count(wrapped, y, [0, 255, 0])).toBe(1);
    }
    const stretched = run(wave, singleWave("rectangle", "repeat"), EDGES);
    const reds = Array.from({ length: H }, (_, y) => count(stretched, y, [255, 0, 0]));
    const greens = Array.from({ length: H }, (_, y) => count(stretched, y, [0, 255, 0]));
    expect(reds).toContain(7);
    expect(greens).toContain(7);
  });

  it("같은 시드는 같은 물결이고, 다시 무작위(다른 시드)는 새 물결을 뽑으며, 최소·최대가 뒤바뀌어도 같은 범위다", () => {
    const first = Array.from(run(wave, {}));
    expect(Array.from(run(wave, {}))).toEqual(first);
    expect(Array.from(run(wave, {}, RAMP, { seed: 2, scale: 1 }))).not.toEqual(first);
    expect(Array.from(run(wave, { wavelengthMin: 96, wavelengthMax: 24, amplitudeMin: 20, amplitudeMax: 4 }))).toEqual(first);
  });

  it("파장·진폭은 문서 px 이라 문서 배율을 곱한다", () => {
    const small = { wavelengthMin: 10, wavelengthMax: 30, amplitudeMin: 2, amplitudeMax: 6 };
    const large = { wavelengthMin: 20, wavelengthMax: 60, amplitudeMin: 4, amplitudeMax: 12 };
    expect(Array.from(run(wave, small, RAMP, { seed: 1, scale: 2 }))).toEqual(Array.from(run(wave, large)));
  });
});
