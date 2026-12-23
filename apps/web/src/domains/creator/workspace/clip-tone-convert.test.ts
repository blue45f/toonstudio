/** `.clip` 레이어 효과 '톤'을 걸 레이어를 고르는 규칙. */
import { describe, expect, it } from "vitest";
import type { ClipLayer } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-document-types";
import { clipLayer, clipToneEffects } from "./clip-convert-test-kit";
import { clipToneNotes, createClipTones } from "./clip-tone-convert";

const CANVAS = { width: 40, height: 20 };
const STILL = { center: { x: 0, y: 0 }, position: { x: 0, y: 0 }, scaleX: 1, scaleY: 1, rotationDegrees: 0 };

describe("createClipTones", () => {
  const isToned = (layers: readonly ClipLayer[], canvas = CANVAS): readonly boolean[] => {
    const { toneOf } = createClipTones(layers, canvas);
    return layers.map((layer) => toneOf(layer) !== null);
  };

  it("그림으로 옮기는 레이어와 채움과 벡터에 걸고, 글자와 폴더에는 걸지 않는다", () => {
    const kinds = ["raster", "keyframe", "model3d", "image-material", "other", "fill", "vector", "text", "folder", "frame-folder", "paper", "adjustment"] as const;
    expect(isToned(kinds.map((kind, index) => clipLayer({ index, kind, ...clipToneEffects() })))).toEqual([true, true, true, true, true, true, true, false, false, false, false, false]);
    expect(isToned([clipLayer({ index: 0, kind: "raster" }), clipLayer({ index: 1, kind: "raster", ...clipToneEffects({ enabled: false }) })])).toEqual([false, false]);
  });

  it("새로 칠하는 레이어는 키프레임으로 옮긴 것이거나 캔버스가 너무 크면 걸지 않는다", () => {
    const moved = { transform: STILL };
    expect(isToned([
      clipLayer({ index: 0, kind: "folder", ...moved }),
      clipLayer({ index: 1, kind: "fill", parentIndex: 0, ...clipToneEffects() }),
      clipLayer({ index: 2, kind: "vector", ...clipToneEffects(), ...moved }),
      clipLayer({ index: 3, kind: "raster", parentIndex: 0, ...clipToneEffects(), ...moved }),
    ])).toEqual([false, false, false, true]);
    const layers = [clipLayer({ index: 0, kind: "fill", ...clipToneEffects() }), clipLayer({ index: 1, kind: "raster", ...clipToneEffects() })];
    expect(isToned(layers, { width: 8192, height: 8192 })).toEqual([true, true]);
    expect(isToned(layers, { width: 8192, height: 8193 })).toEqual([false, true]);
  });

  it("불투명도를 톤에 넣는 레이어는 불투명하게 바꾸고, 나머지는 그대로 둔다", () => {
    const faded = clipLayer({ index: 0, kind: "raster", opacity: 0.4, ...clipToneEffects({ reflectLayerOpacity: true }) });
    const plain = clipLayer({ index: 1, kind: "raster", opacity: 0.4, ...clipToneEffects({ reflectLayerOpacity: false }) });
    const text = clipLayer({ index: 2, kind: "text", opacity: 0.4, ...clipToneEffects({ reflectLayerOpacity: true }) });
    const { layers, toneOf } = createClipTones([faded, plain, text], CANVAS);
    expect(layers.map(({ opacity }) => opacity)).toEqual([1, 0.4, 0.4]);
    expect([layers[1], layers[2]]).toEqual([plain, text]);
    expect([toneOf(layers[0]!)?.opacity, toneOf(layers[1]!)?.opacity]).toEqual([0.4, 1]);
  });
});

describe("clipToneNotes", () => {
  it("망점을 이미지로 찍었다고 알리고, 모양을 바꿨으면 그것도 알린다", () => {
    const notesOf = (dotShape: number) => {
      const layer = clipLayer({ index: 0, kind: "raster", ...clipToneEffects({ dotShape }) });
      return clipToneNotes(createClipTones([layer], CANVAS).toneOf(layer)!);
    };
    const painted = "톤 효과는 망점을 찍은 이미지로 가져왔어요. Studio에서는 농도나 선 수, 각도를 바꿀 수 없어요.";
    expect(notesOf(2)).toEqual([painted]);
    expect(notesOf(22)).toEqual([painted, "꽃이나 하트처럼 그림으로 된 망점은 옮기지 못해 둥근 점으로 찍었어요."]);
  });
});
