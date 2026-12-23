import { describe, expect, it } from "vitest";
import type { ClipLayer } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-document-types";
import { createClipComposite } from "./clip-composite";
import { clipLayer } from "./clip-convert-test-kit";

const raster = (index: number, partial: Partial<ClipLayer> = {}): ClipLayer => clipLayer({ index, kind: "raster", storedBlocks: 1, ...partial });
const folder = (index: number, partial: Partial<ClipLayer> = {}): ClipLayer => clipLayer({ index, kind: "folder", ...partial });
const passing = { compositeMode: "pass-through", passThrough: true } as const;
const inside = (parentIndex: number, partial: Partial<ClipLayer> = {}): Partial<ClipLayer> => ({ parentIndex, ...partial });
const modes = (layers: readonly ClipLayer[], isRun = false): readonly (string | null)[] => {
  const { modeOf } = createClipComposite(layers);
  return layers.map((layer) => modeOf(layer, isRun));
};
const opacities = (layers: readonly ClipLayer[]): readonly number[] => {
  const { opacityOf } = createClipComposite(layers);
  return layers.map((layer) => opacityOf(layer, layer.opacity));
};
const spread = (layers: readonly ClipLayer[]): readonly number[] => layers.filter(createClipComposite(layers).isSpread).map(({ index }) => index);

describe("불투명도", () => {
  it("바깥 폴더의 불투명도를 모두 곱한다. 폴더가 불투명하면 저장된 값 그대로다", () => {
    expect(opacities([folder(0, { opacity: 0.5 }), folder(1, inside(0, { opacity: 0.4 })), raster(2, inside(1, { opacity: 0.7 })), raster(3, inside(0))])).toEqual([0.5, 0.2, 0.14, 0.5]);
    expect(opacities([folder(0, { ...passing, opacity: 0.5 }), raster(1, inside(0)), folder(2), raster(3, inside(2, { opacity: 51 / 256 }))])).toEqual([0.5, 0.5, 1, 51 / 256]);
  });
});

describe("합성 모드", () => {
  it("맨 바깥 레이어는 자신의 합성 모드를 쓴다", () => {
    expect(modes([raster(0, { compositeMode: "multiply" }), raster(1), raster(2, { compositeMode: null }), raster(3, { compositeMode: "overlay" })])).toEqual(["multiply", null, null, "overlay"]);
  });

  it("따로 합치는 폴더의 맨 아래 레이어는 일반 합성이 되고, 그 위의 레이어는 자신의 것을 쓴다", () => {
    const layers = [folder(0), raster(1, inside(0, { compositeMode: "multiply" })), raster(2, inside(0, { compositeMode: "screen" }))];
    expect(modes(layers)).toEqual([null, "multiply", null]);
    // 통과 폴더는 바탕에 바로 그린다.
    expect(modes([folder(0, passing), ...layers.slice(1)])).toEqual([null, "multiply", "screen"]);
  });

  it("일반 합성인 레이어는 자신을 담은 폴더의 합성 모드를 따른다", () => {
    expect(modes([
      folder(0, { compositeMode: "multiply" }),
      raster(1, inside(0)),
      folder(2, inside(0)),
      raster(3, inside(2, { compositeMode: "screen" })),
      raster(4, inside(2)),
      folder(5, inside(0, passing)),
      raster(6, inside(5, { compositeMode: "overlay" })),
    ])).toEqual(["multiply", "multiply", "multiply", "screen", "multiply", "multiply", "multiply"]);
  });

  it("안쪽 폴더의 합성 모드도 바깥 폴더에서 맨 아래면 일반 합성이 된다", () => {
    const layers = [folder(0), raster(1, inside(0)), folder(2, inside(0, { compositeMode: "glow-add" })), raster(3, inside(2))];
    expect(modes(layers)).toEqual([null, null, null, null]);
    expect(modes([...layers, raster(4, inside(0))])).toEqual([null, null, "glow-add", "glow-add", null]);
  });

  it("레이어 효과가 켜져 통과하지 않는 폴더는 일반 합성으로 따로 합친다", () => {
    expect(modes([folder(0, { compositeMode: "pass-through" }), raster(1, inside(0, { compositeMode: "multiply" }))])).toEqual([null, null]);
  });

  it("보이지 않거나 비어 있거나 스스로 그리지 않는 레이어는 바탕이 아니다", () => {
    const over = (below: ClipLayer): string | null => modes([folder(0), raster(1, inside(0, { compositeMode: "multiply" })), below])[1] ?? null;
    expect(over(raster(2, inside(0)))).toBe("multiply");
    expect(over(raster(2, inside(0, { visible: false })))).toBeNull();
    expect(over(raster(2, inside(0, { timelineHidden: true })))).toBeNull();
    expect(over(raster(2, inside(0, { storedBlocks: 0 })))).toBeNull();
    expect(over(raster(2, inside(0, { storedBlocks: 0, initialPixel: [1, 2, 3, 0] })))).toBeNull();
    expect(over(raster(2, inside(0, { storedBlocks: 0, initialPixel: [1, 2, 3, 255] })))).toBe("multiply");
    expect(over(raster(2, inside(0, { storedBlocks: null })))).toBe("multiply");
    expect(over(folder(2, inside(0)))).toBeNull();
    expect(over(clipLayer({ index: 2, kind: "adjustment", parentIndex: 0 }))).toBeNull();
    expect(over(clipLayer({ index: 2, kind: "fill", parentIndex: 0 }))).toBe("multiply");
    // 폴더 밖의 레이어도 바탕이 아니다.
    expect(over(raster(2))).toBeNull();
  });

  it("바탕을 고를 때 숨은 폴더 안은 세지 않지만, 레이어를 담은 폴더 자신의 숨김은 보지 않는다", () => {
    const multiplied = inside(0, { compositeMode: "multiply" });
    expect(modes([folder(0), raster(1, multiplied), folder(2, inside(0, { visible: false })), raster(3, inside(2))])[1]).toBeNull();
    expect(modes([folder(0, { visible: false }), raster(1, multiplied), raster(2, inside(0))])[1]).toBe("multiply");
  });

  it("클리핑된 레이어는 늘 기준 위에 있고, 일반 합성이면 기준의 것을 따른다", () => {
    const onto = (clipBase: number, partial: Partial<ClipLayer> = {}): Partial<ClipLayer> => inside(0, { clipToBelow: true, clipBase, ...partial });
    expect(modes([folder(0), raster(1, onto(3, { compositeMode: "screen" })), raster(2, onto(3)), raster(3, inside(0, { compositeMode: "multiply" }))])).toEqual([null, "screen", null, null]);
    expect(modes([folder(0), raster(1, onto(2)), raster(2, inside(0, { compositeMode: "multiply" })), raster(3, inside(0))])).toEqual([null, "multiply", "multiply", null]);
    // 클리핑된 폴더에 든 레이어는 폴더 안에서는 맨 아래지만, 바깥 폴더에서는 바탕이 되지 않는다.
    const clippedFolder = [folder(0), folder(1, onto(3, { compositeMode: "overlay" })), raster(2, inside(1, { compositeMode: "screen" })), folder(3, inside(0))];
    expect(modes(clippedFolder)).toEqual([null, "overlay", "overlay", null]);
  });

  it("Studio의 클리핑으로 이은 레이어는 기준의 합성 모드를 받지 않고 자기 것만 쓴다", () => {
    const run = [raster(0, { clipToBelow: true, clipBase: 2 }), raster(1, { clipToBelow: true, clipBase: 2, compositeMode: "screen" }), raster(2, { compositeMode: "multiply" })];
    expect(modes(run, true)).toEqual([null, "screen", "multiply"]);
    expect(modes(run)).toEqual(["multiply", "screen", "multiply"]);
  });
});

describe("원본과 겹친 색이 다를 수 있는 폴더와 기준", () => {
  it("불투명도나 합성 모드가 있고 보이는 레이어가 둘 이상인 폴더만 고른다", () => {
    const two = (partial: Partial<ClipLayer>, second: Partial<ClipLayer> = {}): readonly number[] =>
      spread([folder(0, partial), raster(1, inside(0)), folder(2, inside(0)), raster(3, inside(2, second))]);
    expect(two({ opacity: 0.5 })).toEqual([0]);
    expect(two({ compositeMode: "multiply" })).toEqual([0]);
    expect(two({})).toEqual([]);
    expect(two(passing)).toEqual([]);
    expect(two({ opacity: 0.5 }, { visible: false })).toEqual([]);
    expect(two({ opacity: 0.5 }, { storedBlocks: 0 })).toEqual([]);
  });

  it("레이어와 바깥 폴더가 클리핑된 기준 가운데 불투명도나 합성 모드가 있는 것을 고른다", () => {
    const bases = (first: Partial<ClipLayer>, second: Partial<ClipLayer>, clipBase: number | null = 2): readonly number[] => {
      const layers = [folder(0, { clipToBelow: true, clipBase: 3 }), raster(1, inside(0, { clipToBelow: true, clipBase })), raster(2, inside(0, first)), raster(3, second)];
      return createClipComposite(layers).spreadBases(layers[1]!, () => false).map(({ index }) => index);
    };
    expect(bases({ opacity: 0.5 }, {})).toEqual([2]);
    expect(bases({}, { compositeMode: "multiply" })).toEqual([3]);
    expect(bases({ compositeMode: "screen" }, { opacity: 0.5 })).toEqual([2, 3]);
    expect(bases({ opacity: 0.5 }, {}, null)).toEqual([]);
    expect(bases({}, {})).toEqual([]);
  });

  it("레이어나 바깥 폴더를 기준에 이었으면 그 기준은 빼놓는다", () => {
    const layers = [folder(0, { clipToBelow: true, clipBase: 3 }), raster(1, inside(0, { clipToBelow: true, clipBase: 2 })), raster(2, inside(0, { opacity: 0.5 })), raster(3, { opacity: 0.5 })];
    const without = (joined: number): readonly number[] => createClipComposite(layers).spreadBases(layers[1]!, ({ index }) => index === joined).map(({ index }) => index);
    expect([without(9), without(1), without(0)]).toEqual([[2, 3], [3], [2]]);
  });
});

describe("한 장으로 합쳐 얹는 폴더", () => {
  const FAINT = { opacity: 0.5 };

  it("폴더가 자기 값과 바깥에서 받은 값을 지니고, 안의 레이어는 그 안에서만 나눠 받는다", () => {
    const layers = [folder(0, FAINT), folder(1, inside(0, { opacity: 0.4 })), folder(2, inside(1, FAINT)), raster(3, inside(2, { opacity: 0.8 })), raster(4, inside(1))];
    const { opacityOf } = createClipComposite(layers, new Set([1]));
    expect(layers.map((layer) => opacityOf(layer, layer.opacity))).toEqual([0.5, 0.2, 0.5, 0.4, 1]);
  });

  it("안의 레이어는 폴더의 합성 모드를 받지 않는다. 합치지 않은 폴더의 것은 받는다", () => {
    const layers = [folder(0, { compositeMode: "multiply" }), raster(1, inside(0)), folder(2, inside(0, { compositeMode: "screen" })), raster(3, inside(2)), raster(4, inside(0))];
    const modesWith = (composed: readonly number[]) => layers.map((layer) => createClipComposite(layers, new Set(composed)).modeOf(layer));
    expect(modesWith([])).toEqual(["multiply", "multiply", "screen", "screen", "multiply"]);
    expect(modesWith([0])).toEqual(["multiply", null, "screen", "screen", null]);
    expect(modesWith([0, 2])).toEqual(["multiply", null, "screen", null, null]);
  });

  it("한 장으로 합치는 통과 폴더에서도 맨 아래 레이어에는 섞일 바탕이 없다", () => {
    const layers = [folder(0, { ...passing, ...FAINT }), raster(1, inside(0, { compositeMode: "multiply" })), raster(2)];
    expect(createClipComposite(layers).modeOf(layers[1]!)).toBe("multiply");
    expect(createClipComposite(layers, new Set([0])).modeOf(layers[1]!)).toBeNull();
  });

  it("합친 폴더의 색은 원본과 같으므로 알리지 않는다", () => {
    const layers = [folder(0, FAINT), raster(1, inside(0)), raster(2, inside(0))];
    expect(createClipComposite(layers).isSpread(layers[0]!)).toBe(true);
    expect(createClipComposite(layers, new Set([0])).isSpread(layers[0]!)).toBe(false);
  });
});
