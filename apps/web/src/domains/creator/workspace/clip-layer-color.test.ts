import { describe, expect, it } from "vitest";
import type { ClipLayer } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-document-types";
import type { ClipPreviewColor } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-layer-color";
import { clipLayer } from "./clip-convert-test-kit";
import { clipLayerColors, clipOwnOpacity, clipShownPixels, clipEffectSourceColors } from "./clip-layer-color";

const BLACK = { r: 0, g: 0, b: 0 };
const WHITE = { r: 255, g: 255, b: 255 };
const RED = { r: 200, g: 0, b: 0 };
const BLUE = { r: 0, g: 0, b: 200 };
const PREVIEW: ClipPreviewColor = { mode: "monochrome", black: true, white: true, colorToAlpha: false, applyOpacity: true, imageThreshold: 128, alphaThreshold: 128 };

const raster = (partial: Partial<ClipLayer> = {}): ClipLayer => clipLayer({ index: 0, kind: "raster", ...partial });
const colored = (main: typeof RED): Partial<ClipLayer> => ({ drawColorEnabled: true, drawColor: main, drawSubColor: WHITE });
/** 바깥 폴더 0, 안쪽 폴더 1, 레이어 2. */
const nested = (outer: Partial<ClipLayer>, inner: Partial<ClipLayer>, layer: Partial<ClipLayer>): readonly ClipLayer[] => [
  clipLayer({ index: 0, kind: "folder", ...outer }),
  clipLayer({ index: 1, parentIndex: 0, kind: "folder", ...inner }),
  clipLayer({ index: 2, parentIndex: 1, kind: "raster", ...layer }),
];
const colorsOf = (layers: readonly ClipLayer[], target: "stored" | "drawn", index = layers.length - 1) => clipLayerColors(layers, layers[index]!, target);

describe("clipLayerColors", () => {
  it("레이어 자신의 색 다음에 안쪽 폴더, 바깥 폴더의 색을 잇는다", () => {
    const layers = nested(colored(RED), colored(BLUE), colored(BLACK));

    expect(colorsOf(layers, "stored").map(({ main }) => main)).toEqual([BLACK, BLUE, RED]);
    expect(colorsOf(nested(colored(RED), {}, {}), "stored").map(({ main }) => main)).toEqual([RED]);
    expect(colorsOf(nested({}, {}, {}), "stored")).toEqual([]);
  });

  it("표현색은 그릴 때 정하는 색에만 걸고, 저장된 그림에는 걸지 않는다", () => {
    const layers = nested({}, {}, { expressionColor: { mode: "monochrome", index: 2, black: false, white: true } });

    expect(colorsOf(layers, "drawn")).toEqual([{ main: WHITE, sub: WHITE, monochrome: false }]);
    expect(colorsOf(layers, "stored")).toEqual([]);
  });

  it("톤을 걸기 전에는 표현색만 바꾼다. 레이어 컬러와 표현색 미리보기는 남겨 둔다", () => {
    const gray = { mode: "gray", index: 1, black: true, white: true } as const;
    expect(clipEffectSourceColors(raster({ ...colored(RED), expressionColor: gray, previewColor: PREVIEW }))).toEqual([{ main: BLACK, sub: WHITE, monochrome: false }]);
    expect(clipEffectSourceColors(raster({ expressionColor: { ...gray, white: false } }))).toEqual([{ main: BLACK, sub: BLACK, monochrome: false }]);
    expect(clipEffectSourceColors(raster({ ...colored(RED), previewColor: PREVIEW }))).toEqual([]);
  });

  it("용지의 색과 컷 틀 폴더의 색은 자신에게 걸지 않지만 안의 레이어에는 건다", () => {
    expect(clipLayerColors([clipLayer({ index: 0, kind: "paper", ...colored(RED) })], clipLayer({ index: 0, kind: "paper", ...colored(RED) }), "drawn")).toEqual([]);

    const layers = nested(colored(RED), { kind: "frame-folder", ...colored(BLUE) }, {});
    expect(colorsOf(layers, "drawn", 1).map(({ main }) => main)).toEqual([RED]);
    expect(colorsOf(layers, "drawn").map(({ main }) => main)).toEqual([BLUE, RED]);
  });
});

describe("clipShownPixels", () => {
  const rgba = Uint8Array.of(0, 0, 0, 255, 255, 255, 255, 200, 90, 90, 90, 100);

  it("바꿀 것이 없으면 받은 버퍼를 그대로 준다", () => {
    expect(clipShownPixels(raster(), rgba)).toBe(rgba);
  });

  it("색을 걸 때는 새 버퍼에 바꾸고 원본은 두 번 써도 같게 남긴다", () => {
    const before = [...rgba];
    const shown = clipShownPixels(raster(), rgba, [{ main: RED, sub: BLUE, monochrome: false }]);

    expect([...shown.subarray(0, 8)]).toEqual([200, 0, 0, 255, 0, 0, 200, 200]);
    expect([...rgba]).toEqual(before);
  });

  it("미리보기를 먼저 걸고 그 결과에 색을 건다. 기준은 불투명도를 곱한 알파다", () => {
    const layer = raster({ previewColor: PREVIEW, opacity: 0.75 });

    // 알파 200 × 0.75 = 150은 남고 100 × 0.75 = 75는 지워진다.
    expect([...clipShownPixels(layer, rgba)]).toEqual([0, 0, 0, 255, 255, 255, 255, 255, 255, 255, 255, 0]);
    expect([...clipShownPixels(layer, rgba, [{ main: RED, sub: BLUE, monochrome: false }]).subarray(0, 8)]).toEqual([200, 0, 0, 255, 0, 0, 200, 255]);
  });
});

describe("clipOwnOpacity", () => {
  it("흑백 미리보기가 불투명도를 쓰는 설정일 때만 불투명하게 얹는다", () => {
    expect(clipOwnOpacity({ previewColor: PREVIEW, opacity: 0.5 })).toBe(1);
    expect(clipOwnOpacity({ previewColor: { ...PREVIEW, applyOpacity: false }, opacity: 0.5 })).toBe(0.5);
    expect(clipOwnOpacity({ previewColor: { ...PREVIEW, mode: "gray" }, opacity: 0.5 })).toBe(0.5);
    expect(clipOwnOpacity({ previewColor: null, opacity: 0.5 })).toBe(0.5);
  });
});
