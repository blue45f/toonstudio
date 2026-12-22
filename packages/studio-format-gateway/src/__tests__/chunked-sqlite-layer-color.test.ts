import { describe, expect, it } from "vitest";

import {
  clipDrawnColorMap,
  clipStoredColorMap,
  convertClipPreviewPixels,
  mapClipColor,
  recolorClipPixels,
  type ClipColorMap,
  type ClipColorSource,
  type ClipPreviewColor,
} from "../chunked-sqlite-layer-color";

const BLACK = { r: 0, g: 0, b: 0 };
const WHITE = { r: 255, g: 255, b: 255 };
const NAVY = { r: 39, g: 41, b: 137 };
const CREAM = { r: 250, g: 240, b: 200 };

const source = (overrides: Partial<ClipColorSource> = {}): ClipColorSource => ({
  drawColorEnabled: false,
  drawColor: NAVY,
  drawSubColor: CREAM,
  expressionColor: null,
  previewColor: null,
  ...overrides,
});
const expression = (index: number, black: boolean, white: boolean): ClipColorSource["expressionColor"] => ({ index, black, white });
const preview = (overrides: Partial<ClipPreviewColor> = {}): ClipPreviewColor => ({
  mode: "monochrome",
  black: true,
  white: true,
  colorToAlpha: false,
  applyOpacity: false,
  imageThreshold: 128,
  alphaThreshold: 128,
  ...overrides,
});
const pixels = (...rgba: readonly (readonly [number, number, number, number])[]): Uint8Array => Uint8Array.from(rgba.flat());
const quads = (rgba: Uint8Array): number[][] => Array.from({ length: rgba.length / 4 }, (_, at) => [...rgba.subarray(at * 4, at * 4 + 4)]);

describe("clipStoredColorMap", () => {
  it("레이어 컬러가 꺼져 있으면 표현색이 있어도 바꾸지 않는다(저장된 그림에 이미 들어 있다)", () => {
    expect(clipStoredColorMap(source())).toBeNull();
    expect(clipStoredColorMap(source({ expressionColor: expression(2, false, true) }))).toBeNull();
  });

  it("켜져 있으면 주 색과 보조 색이고, 빠진 색은 검정과 흰색이다", () => {
    expect(clipStoredColorMap(source({ drawColorEnabled: true }))).toEqual({ main: NAVY, sub: CREAM, monochrome: false });
    expect(clipStoredColorMap(source({ drawColorEnabled: true, drawColor: null, drawSubColor: null }))).toEqual({ main: BLACK, sub: WHITE, monochrome: false });
  });

  it("덮임 정도만 저장된 그림은 검정이든 흰색이든 주 색이 된다", () => {
    for (const color of [expression(1, true, false), expression(2, false, true)]) {
      expect(clipStoredColorMap(source({ drawColorEnabled: true, expressionColor: color }))).toEqual({ main: NAVY, sub: NAVY, monochrome: false });
    }
    // 둘 다 켜졌거나 컬러면 밝기가 저장되어 있다.
    for (const color of [expression(1, true, true), expression(2, true, true), expression(0, true, false)]) {
      expect(clipStoredColorMap(source({ drawColorEnabled: true, expressionColor: color }))).toMatchObject({ sub: CREAM });
    }
  });
});

describe("clipDrawnColorMap", () => {
  it("컬러 레이어는 레이어 컬러가 켜졌을 때만 바꾼다", () => {
    expect(clipDrawnColorMap(source())).toBeNull();
    expect(clipDrawnColorMap(source({ expressionColor: expression(0, true, false) }))).toBeNull();
    expect(clipDrawnColorMap(source({ drawColorEnabled: true }))).toEqual({ main: NAVY, sub: CREAM, monochrome: false });
  });

  it("그레이와 모노크롬은 레이어 컬러가 꺼져 있어도 검정과 흰색으로 바꾼다", () => {
    expect(clipDrawnColorMap(source({ expressionColor: expression(1, true, true) }))).toEqual({ main: BLACK, sub: WHITE, monochrome: false });
    expect(clipDrawnColorMap(source({ expressionColor: expression(2, true, true) }))).toEqual({ main: BLACK, sub: WHITE, monochrome: true });
    expect(clipDrawnColorMap(source({ drawColorEnabled: true, expressionColor: expression(2, true, true) }))).toEqual({ main: NAVY, sub: CREAM, monochrome: true });
  });

  it("한 색만 켜져 있으면 모두 그 색이다. 레이어 컬러가 켜지면 흰색만 켜져 있어도 주 색이다", () => {
    const only = (black: boolean, white: boolean, drawColorEnabled: boolean) => clipDrawnColorMap(source({ drawColorEnabled, expressionColor: expression(2, black, white) }));

    expect(only(true, false, false)).toEqual({ main: BLACK, sub: BLACK, monochrome: false });
    expect(only(false, true, false)).toEqual({ main: WHITE, sub: WHITE, monochrome: false });
    expect(only(false, false, false)).toEqual({ main: BLACK, sub: BLACK, monochrome: false });
    expect(only(true, false, true)).toEqual({ main: NAVY, sub: NAVY, monochrome: false });
    expect(only(false, true, true)).toEqual({ main: NAVY, sub: NAVY, monochrome: false });
  });

  it("미리보기가 켜져 있으면 표현색 대신 미리보기를 따른다", () => {
    const shown = (previewColor: ClipPreviewColor, drawColorEnabled = false) => clipDrawnColorMap(source({ drawColorEnabled, expressionColor: expression(1, true, true), previewColor }));

    expect(shown(preview())).toEqual({ main: BLACK, sub: WHITE, monochrome: true });
    expect(shown(preview({ mode: "gray" }), true)).toEqual({ main: NAVY, sub: CREAM, monochrome: false });
    expect(shown(preview({ black: false }), true)).toEqual({ main: CREAM, sub: CREAM, monochrome: false });
    expect(shown(preview({ white: false }), true)).toEqual({ main: NAVY, sub: NAVY, monochrome: false });
  });
});

describe("mapClipColor", () => {
  const map: ClipColorMap = { main: NAVY, sub: CREAM, monochrome: false };

  it("검정은 주 색, 흰색은 보조 색, 사이는 밝기만큼 섞은 색이다", () => {
    expect(mapClipColor(BLACK, [map])).toEqual(NAVY);
    expect(mapClipColor(WHITE, [map])).toEqual(CREAM);
    // 밝기 128: 가중치 (128 × 257 + 1) >> 1 = 16448, 39 + (250 − 39) × 16448 ÷ 32768 = 144.9
    expect(mapClipColor({ r: 128, g: 128, b: 128 }, [map])).toEqual({ r: 145, g: 141, b: 169 });
  });

  it("밝기는 빨강 0.2989, 초록 0.5866, 파랑 0.1145의 비율로 잰다", () => {
    const gray: ClipColorMap = { main: BLACK, sub: WHITE, monochrome: false };

    expect(mapClipColor({ r: 255, g: 0, b: 0 }, [gray])).toEqual({ r: 76, g: 76, b: 76 });
    expect(mapClipColor({ r: 0, g: 255, b: 0 }, [gray])).toEqual({ r: 149, g: 149, b: 149 });
    expect(mapClipColor({ r: 0, g: 0, b: 255 }, [gray])).toEqual({ r: 29, g: 29, b: 29 });
    for (let level = 0; level < 256; level += 1) expect(mapClipColor({ r: level, g: level, b: level }, [gray]).g).toBe(level);
  });

  it("흑백으로 바꿀 때는 밝기의 절반에서 갈린다", () => {
    const binary: ClipColorMap = { main: NAVY, sub: CREAM, monochrome: true };

    expect(mapClipColor({ r: 127, g: 127, b: 127 }, [binary])).toEqual(NAVY);
    expect(mapClipColor({ r: 128, g: 128, b: 128 }, [binary])).toEqual(CREAM);
    // 밝기 127.53은 절반을 넘는다.
    expect(mapClipColor({ r: 127, g: 128, b: 127 }, [binary])).toEqual(CREAM);
  });

  it("안쪽 것부터 차례로 건다", () => {
    const outer: ClipColorMap = { main: { r: 10, g: 0, b: 0 }, sub: { r: 210, g: 0, b: 0 }, monochrome: false };

    expect(mapClipColor(BLACK, [{ main: WHITE, sub: WHITE, monochrome: false }, outer])).toEqual({ r: 210, g: 0, b: 0 });
    expect(mapClipColor(BLACK, [outer, { main: WHITE, sub: WHITE, monochrome: false }])).toEqual(WHITE);
    expect(mapClipColor(CREAM, [])).toBe(CREAM);
  });
});

describe("recolorClipPixels", () => {
  it("화소의 색을 하나씩 바꾼 결과와 같고 알파는 그대로다", () => {
    const maps: ClipColorMap[] = [{ main: NAVY, sub: CREAM, monochrome: false }, { main: { r: 0, g: 80, b: 0 }, sub: { r: 255, g: 90, b: 7 }, monochrome: false }];
    const before = Array.from({ length: 500 }, (_, at): readonly [number, number, number, number] => [(at * 37) % 256, (at * 91) % 256, (at * 13) % 256, 1 + (at % 255)]);
    const rgba = pixels(...before);
    recolorClipPixels(rgba, maps);

    expect(quads(rgba)).toEqual(before.map(([r, g, b, a]) => { const color = mapClipColor({ r, g, b }, maps); return [color.r, color.g, color.b, a]; }));
  });

  it("투명한 화소와 걸 색이 없는 그림은 건드리지 않는다", () => {
    const clear = pixels([9, 8, 7, 0]);
    recolorClipPixels(clear, [{ main: NAVY, sub: CREAM, monochrome: false }]);
    expect(quads(clear)).toEqual([[9, 8, 7, 0]]);

    const kept = pixels([9, 8, 7, 200]);
    recolorClipPixels(kept, []);
    expect(quads(kept)).toEqual([[9, 8, 7, 200]]);
  });
});

describe("convertClipPreviewPixels", () => {
  const convert = (settings: Partial<ClipPreviewColor>, rgba: Uint8Array, opacity = 256): number[][] => {
    convertClipPreviewPixels(rgba, preview(settings), opacity);
    return quads(rgba);
  };

  it("흑백: 알파 기준에 못 미치면 지우고, 나머지는 밝기 기준으로 갈라 불투명하게 칠한다", () => {
    expect(convert({}, pixels([127, 127, 127, 128], [128, 128, 128, 128], [0, 0, 0, 127], [200, 30, 30, 255], [5, 5, 5, 0]))).toEqual([
      [0, 0, 0, 255], [255, 255, 255, 255], [255, 255, 255, 0], [0, 0, 0, 255], [5, 5, 5, 0],
    ]);
    expect(convert({ imageThreshold: 50, alphaThreshold: 1 }, pixels([49, 49, 49, 1], [50, 50, 50, 1]))).toEqual([[0, 0, 0, 255], [255, 255, 255, 255]]);
  });

  it("흑백에서 한 색만 켜면 모두 그 색으로 칠한다", () => {
    const image = () => pixels([10, 10, 10, 255], [240, 240, 240, 255]);

    expect(convert({ white: false }, image())).toEqual([[0, 0, 0, 255], [0, 0, 0, 255]]);
    expect(convert({ black: false }, image())).toEqual([[255, 255, 255, 255], [255, 255, 255, 255]]);
    expect(convert({ black: false, white: false }, image())).toEqual([[0, 0, 0, 255], [0, 0, 0, 255]]);
  });

  it("흑백에서 꺼진 색을 투명하게 빼면 그쪽 화소가 사라진다", () => {
    const image = () => pixels([10, 10, 10, 255], [240, 240, 240, 255]);

    expect(convert({ white: false, colorToAlpha: true }, image())).toEqual([[0, 0, 0, 255], [255, 255, 255, 0]]);
    expect(convert({ black: false, colorToAlpha: true }, image())).toEqual([[0, 0, 0, 0], [255, 255, 255, 255]]);
    // 둘 다 켜져 있으면 뺄 색이 없다.
    expect(convert({ colorToAlpha: true }, image())).toEqual([[0, 0, 0, 255], [255, 255, 255, 255]]);
  });

  it("불투명도를 쓰는 설정이면 곱한 알파를 기준과 견준다", () => {
    expect(convert({ applyOpacity: true }, pixels([0, 0, 0, 255]), 128)).toEqual([[255, 255, 255, 0]]);
    expect(convert({ applyOpacity: true }, pixels([0, 0, 0, 255]), 129)).toEqual([[0, 0, 0, 255]]);
    expect(convert({ applyOpacity: false }, pixels([0, 0, 0, 255]), 1)).toEqual([[0, 0, 0, 255]]);
  });

  it("회색: 밝기로 바꾸고 알파는 그대로다. 한 색만 켜면 그 색이다", () => {
    const image = () => pixels([255, 0, 0, 90], [200, 200, 200, 255]);

    expect(convert({ mode: "gray" }, image())).toEqual([[76, 76, 76, 90], [200, 200, 200, 255]]);
    expect(convert({ mode: "gray", white: false }, image())).toEqual([[0, 0, 0, 90], [0, 0, 0, 255]]);
    expect(convert({ mode: "gray", black: false }, image())).toEqual([[255, 255, 255, 90], [255, 255, 255, 255]]);
  });

  it("회색에서 꺼진 색을 투명하게 빼면 밝기가 알파가 된다", () => {
    const image = () => pixels([200, 200, 200, 255], [100, 100, 100, 128]);

    expect(convert({ mode: "gray", white: false, colorToAlpha: true }, image())).toEqual([[0, 0, 0, 55], [0, 0, 0, 77]]);
    expect(convert({ mode: "gray", black: false, colorToAlpha: true }, image())).toEqual([[255, 255, 255, 200], [255, 255, 255, 50]]);
  });
});
