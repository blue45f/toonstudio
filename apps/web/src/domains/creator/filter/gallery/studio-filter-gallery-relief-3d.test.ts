/**
 * 필터 갤러리 · 입체 부조 시험.
 *
 * ibisPaint Relief HQ 의 공개 설명(모양: 평평함·높이·매끄러움, 재질: 금속성·거칠기·반사율, 빛: 하이라이트 크기·색·주변광 세기·환경
 * 색·사실적 톤, 캔버스 위 원 안을 끌어 정하는 빛 방향)을 기능으로 보고: 알파와 투명 픽셀을 건드리지 않는지, 높이가 0 이거나 투명한
 * 곳이 없으면 평평한 판인지, 빛 쪽이 밝고 정면 빛이면 좌우 대칭인지, 평평함이 윗면을 평평하게 하는지, 금속은 난반사가 없는지,
 * 거칠기·하이라이트 크기·사실적 톤·빛 색·환경 색이 제 몫을 하는지, 매끄러움이 문서 px 인지 본다.
 */
import { describe, expect, it } from "vitest";

import { studioFilterGalleryPickPairs } from "./studio-filter-gallery-center-pick";
import { STUDIO_FILTER_GALLERY_EFFECTS } from "./studio-filter-gallery-registry";
import { STUDIO_FILTER_GALLERY_RELIEF_3D_EFFECTS } from "./studio-filter-gallery-relief-3d";
import { isStudioFilterGalleryEffectId } from "./studio-filter-gallery-types";

import type { StudioFilterGalleryContext, StudioFilterGalleryImage, StudioFilterGalleryParams } from "./studio-filter-gallery-types";

const relief = STUDIO_FILTER_GALLERY_RELIEF_3D_EFFECTS[0]!;
const W = 64, H = 48;
const CX = (W - 1) / 2, CY = (H - 1) / 2;

function paint(rgba: (x: number, y: number) => readonly number[]): StudioFilterGalleryImage {
  const data = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y += 1) for (let x = 0; x < W; x += 1) data.set(rgba(x, y), (y * W + x) * 4);
  return { width: W, height: H, data };
}

const garbage = (x: number, y: number): number[] => [(x * 37) & 255, (y * 91) & 255, ((x ^ y) * 13) & 255, 0];
/** 가운데 반지름 16 원판(좌우·상하 대칭), 밖은 숨은 RGB 가 쓰레기 값인 투명. */
const disk = (rgb: readonly number[]) =>
  paint((x, y) => (Math.hypot(x - CX, y - CY) <= 16 ? [...rgb, 255] : garbage(x, y)));
const DISK = disk([180, 120, 60]);
const WHITE_DISK = disk([255, 255, 255]);
const GRAY_DISK = disk([128, 128, 128]);
const OPAQUE = paint(() => [180, 120, 60, 255]);
const inDisk = (x: number, y: number): boolean => Math.hypot(x - CX, y - CY) <= 16;

function run(
  params: StudioFilterGalleryParams,
  source = DISK,
  context: StudioFilterGalleryContext = { seed: 1, scale: 1 },
): Uint8ClampedArray {
  const defaults = Object.fromEntries(relief.params.map((spec) => [spec.key, spec.default])) as StudioFilterGalleryParams;
  const image = { ...source, data: source.data.slice() };
  relief.apply(image, { ...defaults, ...params }, context);
  return image.data;
}

const pixel = (data: Uint8ClampedArray, x: number, y: number): number[] =>
  Array.from(data.subarray((y * W + x) * 4, (y * W + x) * 4 + 4));
const luma = (data: Uint8ClampedArray, x: number, y: number): number => {
  const [r, g, b] = pixel(data, x, y);
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};

describe("필터 갤러리 · 입체 부조 계약", () => {
  it("정해진 id·분류·매개변수로 물방울(둥글게) 바로 뒤에 오고 빛 위치를 미리보기에서 옮긴다", () => {
    expect(isStudioFilterGalleryEffectId(relief.id)).toBe(true);
    expect(relief.id).toBe("stylize.relief-3d");
    expect(relief.category).toBe("stylize");
    expect(relief.params.map((spec) => spec.key)).toEqual([
      "flatness", "height", "smoothness", "metallic", "roughness", "reflectance", "highlightSize", "highlightColor", "ambient",
      "environmentColor", "realisticTone", "positionX", "positionY",
    ]);
    expect(studioFilterGalleryPickPairs(relief, {}).map((pair) => [pair.x.key, pair.y.key])).toEqual([["positionX", "positionY"]]);
    const ids = STUDIO_FILTER_GALLERY_EFFECTS.map((effect) => effect.id);
    expect(ids.indexOf("stylize.relief-3d")).toBe(ids.indexOf("stylize.waterdrop") + 1);
  });

  it("알파는 그대로이고 투명 픽셀은 숨은 RGB 까지 건드리지 않는다", () => {
    const data = run({});
    for (let y = 0; y < H; y += 1) {
      for (let x = 0; x < W; x += 1) {
        if (inDisk(x, y)) expect(pixel(data, x, y)[3]).toBe(255);
        else expect(pixel(data, x, y)).toEqual(pixel(DISK.data, x, y));
      }
    }
    const empty = paint(garbage);
    expect(Array.from(run({}, empty))).toEqual(Array.from(empty.data));
  });
});

describe("필터 갤러리 · 입체 부조 모양", () => {
  it("높이가 0 이거나 투명한 곳이 없으면 평평한 판이라 같은 색은 모두 같은 결과다", () => {
    const flat = run({ height: 0 });
    const center = pixel(flat, Math.round(CX), Math.round(CY));
    for (let y = 0; y < H; y += 1) for (let x = 0; x < W; x += 1) if (inDisk(x, y)) expect(pixel(flat, x, y)).toEqual(center);
    const board = run({}, OPAQUE);
    for (let y = 0; y < H; y += 1) for (let x = 0; x < W; x += 1) expect(pixel(board, x, y)).toEqual(center);
  });

  it("빛 쪽 테두리가 반대쪽보다 밝고, 정면 빛이면 좌우 대칭이다", () => {
    const fromLeft = run({ positionX: 0, positionY: 50 });
    expect(luma(fromLeft, Math.round(CX) - 13, Math.round(CY))).toBeGreaterThan(luma(fromLeft, Math.round(CX) + 13, Math.round(CY)) + 30);
    const front = run({ positionX: 50, positionY: 50 });
    for (let y = 0; y < H; y += 1) {
      for (let x = 0; x < W; x += 1) {
        if (!inDisk(x, y)) continue;
        const mirrored = pixel(front, W - 1 - x, y);
        pixel(front, x, y).forEach((value, channel) => expect(Math.abs(value - mirrored[channel]!)).toBeLessThanOrEqual(1));
      }
    }
  });

  it("평평함이 크면 윗면이 평평해 가운데 둘레가 같은 색이고, 0 이면 돔이라 달라진다", () => {
    const board = run({ flatness: 100, positionX: 0, positionY: 50 });
    const middle = pixel(board, Math.round(CX), Math.round(CY));
    for (let y = 0; y < H; y += 1) {
      for (let x = 0; x < W; x += 1) if (Math.hypot(x - CX, y - CY) <= 6) expect(pixel(board, x, y)).toEqual(middle);
    }
    const dome = run({ flatness: 0, positionX: 0, positionY: 50 });
    expect(luma(dome, Math.round(CX) - 6, Math.round(CY))).toBeGreaterThan(luma(dome, Math.round(CX) + 6, Math.round(CY)) + 5);
  });

  it("매끄러움은 문서 px 라 문서 배율 2 에서 반값이 배율 1 과 같다", () => {
    expect(Array.from(run({ smoothness: 3 }, DISK, { seed: 1, scale: 2 }))).toEqual(Array.from(run({ smoothness: 6 })));
    expect(Array.from(run({ smoothness: 0 }))).not.toEqual(Array.from(run({ smoothness: 12 })));
  });
});

describe("필터 갤러리 · 입체 부조 재질·빛", () => {
  it("금속은 난반사가 없어 반사 꼭대기에서 먼 윗면이 플라스틱보다 어둡다", () => {
    // 수직에서 약 60° 기운 빛: 평평한 윗면은 n·l ≈ 0.5 지만 반사 꼭대기에서 30° 떨어져 있다.
    const light = { flatness: 100, ambient: 0, positionX: 7, positionY: 50 };
    const plastic = run({ ...light, metallic: 0 });
    const metal = run({ ...light, metallic: 100 });
    expect(luma(metal, Math.round(CX), Math.round(CY))).toBeLessThan(luma(plastic, Math.round(CX), Math.round(CY)) * 0.6);
  });

  it("거칠기가 낮으면 빛 원판의 반사가 하얗게 맺히고 높으면 퍼져 맺히지 않는다", () => {
    const count255 = (data: Uint8ClampedArray): number => {
      let total = 0;
      for (let y = 0; y < H; y += 1) for (let x = 0; x < W; x += 1) if (inDisk(x, y) && pixel(data, x, y)[0] === 255) total += 1;
      return total;
    };
    const shared = { flatness: 0, highlightSize: 50, realisticTone: false };
    expect(count255(run({ ...shared, roughness: 10 }, GRAY_DISK))).toBeGreaterThan(0);
    expect(count255(run({ ...shared, roughness: 90 }, GRAY_DISK))).toBe(0);
    expect(count255(run({ ...shared, roughness: 10, highlightSize: 100 }, GRAY_DISK)))
      .toBeGreaterThan(count255(run({ ...shared, roughness: 10 }, GRAY_DISK)));
  });

  it("사실적 톤을 켜면 센 빛이 흰색으로 날아가지 않는다", () => {
    const bright = { height: 0, roughness: 100, ambient: 100, positionX: 50, positionY: 50 };
    const clipped = run({ ...bright, realisticTone: false }, WHITE_DISK);
    const toned = run({ ...bright, realisticTone: true }, WHITE_DISK);
    expect(pixel(clipped, Math.round(CX), Math.round(CY))).toEqual([255, 255, 255, 255]);
    const [red] = pixel(toned, Math.round(CX), Math.round(CY));
    expect(red).toBeLessThan(255);
    expect(red).toBeGreaterThan(200);
  });

  it("하이라이트 색은 빛의 색이고 환경 색은 주변광·반사의 색이다", () => {
    const redLight = run({ highlightColor: "#ff0000", ambient: 0 }, WHITE_DISK);
    let lit = 0;
    for (let y = 0; y < H; y += 1) {
      for (let x = 0; x < W; x += 1) {
        if (!inDisk(x, y)) continue;
        const [r, g, b] = pixel(redLight, x, y);
        expect([g, b]).toEqual([0, 0]);
        if (r! > 0) lit += 1;
      }
    }
    expect(lit).toBeGreaterThan(0);
    const blueSky = run({ highlightColor: "#000000", environmentColor: "#0000ff", metallic: 100, reflectance: 100, ambient: 100 }, WHITE_DISK);
    const [r, g, b] = pixel(blueSky, Math.round(CX), Math.round(CY));
    expect([r, g]).toEqual([0, 0]);
    expect(b).toBeGreaterThan(100);
  });
});
