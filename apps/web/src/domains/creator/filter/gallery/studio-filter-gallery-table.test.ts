/**
 * 필터 갤러리 · 표 시험.
 *
 * ibisPaint Filter (Frame): Table (Count) 의 공개 설명(열 수·행 수로 똑같이 나눈 표, 선 굵기·여백·간격)을 기능으로 보고: 간격 0 이면
 * 이웃 칸이 선 하나를 함께 쓰는지, 간격을 띄우면 칸마다 따로 테두리를 두르는지, 픽셀이 덮인 넓이를 정확히(겹친 곳은 한 번만) 알파로
 * 쓰는지, 원래 그림 위에 덮어 그리는지, 여백·간격의 경계 처리와 문서 배율을 지키는지 본다.
 */
import { describe, expect, it } from "vitest";

import { studioFilterGalleryPickPairs } from "./studio-filter-gallery-center-pick";
import { STUDIO_FILTER_GALLERY_EFFECTS } from "./studio-filter-gallery-registry";
import { STUDIO_FILTER_GALLERY_TABLE_EFFECTS } from "./studio-filter-gallery-table";
import { isStudioFilterGalleryEffectId } from "./studio-filter-gallery-types";

import type { StudioFilterGalleryContext, StudioFilterGalleryImage, StudioFilterGalleryParams } from "./studio-filter-gallery-types";

const table = STUDIO_FILTER_GALLERY_TABLE_EFFECTS[0]!;
const W = 64, H = 48;

function paint(rgba: (x: number, y: number) => readonly number[]): StudioFilterGalleryImage {
  const data = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y += 1) for (let x = 0; x < W; x += 1) data.set(rgba(x, y), (y * W + x) * 4);
  return { width: W, height: H, data };
}

/** 모두 투명하고 숨은 RGB 가 쓰레기 값인 그림. */
const CLEAR = paint((x, y) => [(x * 37) & 255, (y * 91) & 255, ((x ^ y) * 13) & 255, 0]);
/** 불투명 파랑. */
const BLUE = paint(() => [0, 0, 255, 255]);

function run(
  params: StudioFilterGalleryParams,
  source = CLEAR,
  context: StudioFilterGalleryContext = { seed: 1, scale: 1 },
): Uint8ClampedArray {
  const defaults = Object.fromEntries(table.params.map((spec) => [spec.key, spec.default])) as StudioFilterGalleryParams;
  const image = { ...source, data: source.data.slice() };
  table.apply(image, { ...defaults, ...params }, context);
  return image.data;
}

const pixel = (data: Uint8ClampedArray, x: number, y: number): number[] =>
  Array.from(data.subarray((y * W + x) * 4, (y * W + x) * 4 + 4));

/** 선 자리(가로 줄 ys·세로 줄 xs, 상자 범위 안)만 color 로 칠해지고 나머지는 원본 그대로인지 본다. */
function expectLines(
  data: Uint8ClampedArray, xs: readonly number[], ys: readonly number[], boxX: (x: number) => boolean, boxY: (y: number) => boolean,
  color: readonly number[],
): void {
  for (let y = 0; y < H; y += 1) {
    for (let x = 0; x < W; x += 1) {
      const line = boxX(x) && boxY(y) && (xs.includes(x) || ys.includes(y));
      expect(pixel(data, x, y), `${x},${y}`).toEqual(line ? [...color, 255] : pixel(CLEAR.data, x, y));
    }
  }
}

describe("필터 갤러리 · 표 계약", () => {
  it("정해진 id·분류·매개변수로 QR 코드 그리기 바로 뒤에 오고 중심 끌기 쌍은 없다", () => {
    expect(isStudioFilterGalleryEffectId(table.id)).toBe(true);
    expect(table.id).toBe("render.table");
    expect(table.category).toBe("render");
    expect(table.params.map((spec) => spec.key)).toEqual(["columns", "rows", "thickness", "margin", "spacing", "color"]);
    expect(studioFilterGalleryPickPairs(table, {})).toEqual([]);
    const ids = STUDIO_FILTER_GALLERY_EFFECTS.map((effect) => effect.id);
    expect(ids.indexOf("render.table")).toBe(ids.indexOf("render.qr-code") + 1);
  });

  it("여백이 그림 절반을 넘어 남는 넓이가 없으면 그리지 않는다", () => {
    expect(Array.from(run({ margin: 400 }))).toEqual(Array.from(CLEAR.data));
    expect(Array.from(run({ margin: 24 }))).toEqual(Array.from(CLEAR.data));
  });
});

describe("필터 갤러리 · 표 배치", () => {
  it("간격 0 이면 이웃 칸이 선 하나를 함께 써서 바깥 테두리와 안쪽 선 굵기가 같다", () => {
    const data = run({ columns: 3, rows: 2, thickness: 2, margin: 4, spacing: 0, color: "#ff0000" });
    // 가로 56px 을 세 칸으로: 상자 [4,24]·[22,42]·[40,60], 세로 40px 을 두 칸으로: 상자 [4,25]·[23,44].
    expectLines(
      data, [4, 5, 22, 23, 40, 41, 58, 59], [4, 5, 23, 24, 42, 43], (x) => x >= 4 && x < 60, (y) => y >= 4 && y < 44, [255, 0, 0],
    );
  });

  it("간격을 띄우면 칸마다 따로 테두리를 두르고 그 사이는 그리지 않는다", () => {
    const data = run({ columns: 2, rows: 1, thickness: 2, margin: 4, spacing: 6, color: "#00ff00" });
    // 가로 상자 [4,29]·[35,60] 사이 x 29~34 는 가로 줄 자리(y 4·5·42·43)에서도 비어 있다.
    expectLines(
      data, [4, 5, 27, 28, 35, 36, 58, 59], [4, 5, 42, 43], (x) => (x >= 4 && x < 29) || (x >= 35 && x < 60), (y) => y >= 4 && y < 44,
      [0, 255, 0],
    );
  });

  it("칸 간격은 칸 너비가 1px 아래로 줄지 않게 줄인다", () => {
    // 간격 200 은 (64 − 3) ÷ 2 = 30.5 로 줄어 칸이 [0,1]·[31.5,32.5]·[63,64] 가 된다.
    const data = run({ columns: 3, rows: 1, thickness: 6, margin: 0, spacing: 200 });
    expect(pixel(data, 0, 20)[3]).toBe(255);
    expect(pixel(data, 31, 20)[3]).toBe(128);
    expect(pixel(data, 32, 20)[3]).toBe(128);
    expect(pixel(data, 63, 20)[3]).toBe(255);
    expect(pixel(data, 10, 20)).toEqual(pixel(CLEAR.data, 10, 20));
    expect(pixel(data, 10, 2)).toEqual(pixel(CLEAR.data, 10, 2));
  });
});

describe("필터 갤러리 · 표 덮임·합성", () => {
  it("픽셀이 선에 덮인 넓이를 알파로 쓰고, 겹친 모서리는 한 번만 센다", () => {
    // 문서 배율 0.5: 여백 1.5px·선 굵기 0.5px. 테두리 띠는 x 1.5~2 와 62~62.5, y 1.5~2 와 46~46.5 다.
    const data = run({ columns: 1, rows: 1, thickness: 1, margin: 3, spacing: 0, color: "#000000" }, CLEAR, { seed: 1, scale: 0.5 });
    expect(pixel(data, 1, 20)).toEqual([0, 0, 0, 128]);
    expect(pixel(data, 20, 1)).toEqual([0, 0, 0, 128]);
    expect(pixel(data, 1, 1)).toEqual([0, 0, 0, 64]);
    expect(pixel(data, 62, 46)).toEqual([0, 0, 0, 64]);
    expect(pixel(data, 2, 20)).toEqual(pixel(CLEAR.data, 2, 20));
    expect(pixel(data, 0, 20)).toEqual(pixel(CLEAR.data, 0, 20));
  });

  it("원래 그림 위에 덮어 그린다(source-over)", () => {
    const data = run({ columns: 1, rows: 1, thickness: 1, margin: 3, spacing: 0, color: "#ff0000" }, BLUE, { seed: 1, scale: 0.5 });
    expect(pixel(data, 1, 20)).toEqual([128, 0, 128, 255]);
    expect(pixel(data, 20, 20)).toEqual([0, 0, 255, 255]);
    const solid = run({ columns: 2, rows: 2, thickness: 4, margin: 0, spacing: 0, color: "#ff0000" }, BLUE);
    expect(pixel(solid, 1, 20)).toEqual([255, 0, 0, 255]);
    expect(pixel(solid, 31, 20)).toEqual([255, 0, 0, 255]);
    expect(pixel(solid, 20, 20)).toEqual([0, 0, 255, 255]);
  });

  it("여백·선 굵기·간격은 문서 px 이라 문서 배율 2 에서 반값이 배율 1 과 같다", () => {
    expect(Array.from(run({ thickness: 3, margin: 8, spacing: 2 }, BLUE, { seed: 1, scale: 2 })))
      .toEqual(Array.from(run({ thickness: 6, margin: 16, spacing: 4 }, BLUE, { seed: 1, scale: 1 })));
  });
});
