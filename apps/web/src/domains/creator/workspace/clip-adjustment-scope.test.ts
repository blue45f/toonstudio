/** 색조 보정이 CSP와 같은 레이어에 걸리는지, 변환한 요소를 Studio의 보정 실행기로 합성해 확인한다. */
import type { StudioCompositeFolder } from "@toonstudio/contracts/studio-composite-folder";
import { describe, expect, it } from "vitest";

import type { ClipLayer } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-document-types";
import { adjustmentMaskCoverageFromImageData, executeAdjustmentElComposite } from "../layer/studio-adjustment-composite-executor";
import type { AdjustmentElement } from "../layer/studio-adjustment-element-guard";
import type { El } from "../studio-element-model";

import { convertClipDocumentToStudioElements, type StudioClipConvertResult } from "./clip-convert";
import { clipBalloon, clipBox, clipBrushStyle, clipCompositePathOf, clipDocument, clipFillStyle, clipIds, clipLayer, clipStroke, clipVectorList } from "./clip-convert-test-kit";

const WIDTH = 8;
const EXTENT = { x: 0, y: 0, width: WIDTH, height: 1 };
const STYLES = { brushStyles: new Map([[1, clipBrushStyle()]]), fillStyles: new Map([[1, clipFillStyle()]]) };

/** `from`부터 `to` 앞까지 회색 `value`로 칠한 래스터. */
const bar = (index: number, from: number, to: number, value: number, partial: Partial<ClipLayer> = {}): ClipLayer => {
  const pixels = Uint8Array.from({ length: WIDTH * 4 }, (_value, at) => (at >> 2 >= from && at >> 2 < to ? (at % 4 === 3 ? 255 : value) : 0));
  return clipLayer({ index, kind: "raster", extent: EXTENT, pixels, storedBlocks: 1, ...partial });
};
const invert = (index: number, partial: Partial<ClipLayer> = {}): ClipLayer =>
  clipLayer({ index, kind: "adjustment", name: "반전", adjustment: { typeCode: 6, kind: "invert", settings: null, parameters: { kind: "invert" } }, ...partial });
const folder = (index: number, partial: Partial<ClipLayer> = {}): ClipLayer => clipLayer({ index, kind: "folder", name: "폴더", ...partial });
const passing = (index: number, partial: Partial<ClipLayer> = {}): ClipLayer => folder(index, { passThrough: true, compositeMode: "pass-through", ...partial });
const inside = (parentIndex: number, partial: Partial<ClipLayer> = {}): Partial<ClipLayer> => ({ parentIndex, ...partial });
const onto = (clipBase: number): Partial<ClipLayer> => ({ clipToBelow: true, clipBase });

interface Converted {
  readonly result: StudioClipConvertResult;
  readonly adjustment: AdjustmentElement;
  /** 보정이 든 그룹의 이름. 그룹 밖이면 undefined다. */
  readonly group: string | undefined;
  /** 보정의 그룹을 한 장으로 합쳐 얹는 합성 폴더. 바깥부터 온다. ID는 뺀다. */
  readonly folders: readonly Omit<StudioCompositeFolder, "id">[];
  /** 합성한 페이지의 화소마다 [회색 값, 알파]. */
  readonly page: readonly (readonly [number, number])[];
}

/** 8×1 캔버스를 그대로 옮기고 Studio의 실행기로 합성한다. */
async function convert(layers: readonly ClipLayer[]): Promise<Converted> {
  const pictures = new Map<string, { readonly data: Uint8ClampedArray; readonly width: number; readonly height: number }>();
  const document = clipDocument(layers, STYLES);
  const result = await convertClipDocumentToStudioElements({ ...document, canvas: { ...document.canvas, ...{ width: WIDTH, height: 1 } } }, {
    canvasWidth: WIDTH,
    createId: clipIds(),
    mediaByLayerIndex: new Map(),
    encodeRgba: async (rgba, width, height) => {
      const src = `picture-${pictures.size}`;
      pictures.set(src, { data: new Uint8ClampedArray(rgba), width, height });
      return src;
    },
  });
  const coverageOf = (src: string | undefined) => (src === undefined ? undefined : adjustmentMaskCoverageFromImageData(pictures.get(src)!, WIDTH, 1));
  const panels = new Map(result.elements.flatMap((element) => (element.type === "frame" ? [[element.id, element] as const] : [])));
  // 실행기는 이미지의 마스크와 컷을 부르는 쪽에 맡긴다.
  const renderContent = (element: El) => {
    const data = new Uint8ClampedArray(WIDTH * 4);
    if (element.type === "image") {
      data.set(pictures.get(element.src)!.data);
      const mask = coverageOf(element.maskSrc);
      const panel = element.frameClipId === undefined ? undefined : panels.get(element.frameClipId);
      for (let x = 0; x < WIDTH; x += 1) {
        const isWithin = panel === undefined || (x + 0.5 > panel.x && x + 0.5 < panel.x + panel.width);
        data[x * 4 + 3] = isWithin ? data[x * 4 + 3]! * (element.opacity ?? 1) * ((mask?.data[x] ?? 255) / 255) : 0;
      }
    }
    return { data, width: WIDTH, height: 1 };
  };
  const hiddenGroups = new Set(result.groups.filter(({ hidden }) => hidden).map(({ id }) => id));
  const { imageData } = executeAdjustmentElComposite(result.elements, {
    width: WIDTH,
    height: 1,
    groups: result.groups,
    renderContent,
    maskCoverageFor: ({ maskSrc }) => coverageOf(maskSrc),
    visible: (element) => element.hidden !== true && !(element.groupId !== undefined && hiddenGroups.has(element.groupId)),
  });
  const adjustment = result.elements.find((element): element is AdjustmentElement => element.type === "adjustment")!;
  return {
    result,
    adjustment,
    group: result.groups.find(({ id }) => id === adjustment.groupId)?.name,
    folders: clipCompositePathOf(result, adjustment),
    page: Array.from({ length: WIDTH }, (_, x) => [imageData.data[x * 4]!, imageData.data[x * 4 + 3]!] as const),
  };
}

const values = ({ page }: Converted): readonly number[] => page.map(([value]) => value);
const NOTE = "아래에 있는 레이어에 모두 걸리도록 보정을 폴더 밖에 두었어요. 폴더를 숨기거나 옮겨도 이 보정은 따라가지 않아요.";

describe("보정이 걸리는 레이어", () => {
  it("걸릴 레이어가 모두 같은 폴더에 있으면 폴더의 그룹에 두고 마스크를 쓰지 않는다", async () => {
    const converted = await convert([folder(0), invert(1, inside(0)), bar(2, 0, 4, 200, inside(0)), bar(3, 2, 8, 100)]);
    expect(values(converted)).toEqual([55, 55, 55, 55, 100, 100, 100, 100]);
    expect(converted).toMatchObject({ group: "폴더", adjustment: { maskSrc: undefined, clipToBelow: false } });
    expect(converted.result.skipped).toEqual([]);
  });

  it("폴더 밖의 보정은 아래 폴더의 내용까지 그대로 바꾸므로 알리지 않는다", async () => {
    const converted = await convert([invert(0), folder(1), bar(2, 0, 4, 200, inside(1)), bar(3, 2, 8, 100)]);
    expect(values(converted)).toEqual([55, 55, 55, 55, 155, 155, 155, 155]);
    expect(converted).toMatchObject({ group: undefined, adjustment: { maskSrc: undefined } });
    expect(converted.result.skipped).toEqual([]);
  });

  it("통과 폴더 안의 보정은 폴더 아래에 있는 레이어까지 바꾼다", async () => {
    const converted = await convert([passing(0), invert(1, inside(0)), bar(2, 0, 4, 200, inside(0)), bar(3, 2, 8, 100)]);
    expect(values(converted)).toEqual([55, 55, 55, 55, 155, 155, 155, 155]);
    expect(converted).toMatchObject({ group: undefined, adjustment: { maskSrc: undefined, hidden: undefined, locked: undefined } });
    expect(converted.result.skipped).toEqual([{ layerName: "반전", kind: "색조 보정", reason: NOTE }]);
  });

  it("겹쳐 든 통과 폴더를 모두 지나, 따로 합치는 폴더의 내용 전부에 걸린다", async () => {
    const converted = await convert([folder(0), passing(1, inside(0)), passing(2, inside(1)), invert(3, inside(2)), bar(4, 0, 2, 200, inside(1)), bar(5, 3, 5, 100, inside(0)), bar(6, 0, 8, 30)]);
    expect(values(converted)).toEqual([55, 55, 30, 155, 155, 30, 30, 30]);
    // 걸릴 레이어가 여러 그룹에 나뉘어 있어 폴더를 한 장으로 합친다. 보정은 폴더에 남는다.
    expect(converted).toMatchObject({ group: "폴더 / 폴더 / 폴더", folders: [{}], adjustment: { maskSrc: undefined, clipToBelow: false } });
    expect(converted.result.skipped).toEqual([]);
  });

  it("따로 합치는 폴더 안에 다른 폴더가 있으면 보정보다 아래에 있는 것들만 바꾼다", async () => {
    const above = bar(1, 7, 8, 60, inside(0));
    const converted = await convert([folder(0), above, invert(2, inside(0)), folder(3, inside(0)), bar(4, 0, 2, 200, inside(3)), bar(5, 5, 7, 100, inside(0)), bar(6, 0, 8, 30)]);
    expect(values(converted)).toEqual([55, 55, 30, 30, 30, 155, 155, 60]);
    expect(converted).toMatchObject({ group: "폴더", folders: [{}], adjustment: { maskSrc: undefined } });
  });

  it("보정이 든 폴더의 다른 레이어는 보정보다 위에 있거나 숨었으면 바꾸지 않는다", async () => {
    // 위에 있는 두 막대는 반투명하다. 보정이 폴더 밖까지 걸렸다면 그 아래의 30이 반전되어 비친다.
    const converted = await convert([
      folder(0), bar(1, 0, 2, 70, inside(0, { opacity: 0.5 })), passing(2, inside(0)), bar(3, 2, 4, 90, inside(2, { opacity: 0.5 })), invert(4, inside(2)),
      bar(5, 4, 5, 90, inside(2, { visible: false, effectiveVisible: false })), bar(6, 5, 6, 200, inside(2)), bar(7, 6, 7, 100, inside(0)), bar(8, 0, 8, 30),
    ]);
    expect(values(converted)).toEqual([50, 50, 60, 60, 30, 55, 155, 30]);
  });

  it("폴더에 클리핑된 보정은 폴더의 모양만 바꾼다", async () => {
    const converted = await convert([folder(0), invert(1, inside(0, onto(2))), folder(2, inside(0)), bar(3, 2, 6, 200, inside(2)), bar(4, 0, 8, 100, inside(0))]);
    expect(values(converted)).toEqual([100, 100, 55, 55, 55, 55, 100, 100]);
    expect(converted).toMatchObject({ group: "폴더", folders: [{}], adjustment: { clipToBelow: true, maskSrc: undefined } });
    expect(converted.result.skipped).toEqual([]);
  });

  it("반투명한 것에 클리핑된 보정은 색만 바꾸고 투명도는 그대로 둔다", async () => {
    const converted = await convert([folder(0), invert(1, inside(0, onto(2))), folder(2, inside(0)), bar(3, 2, 6, 200, inside(2, { opacity: 0.5 })), bar(4, 0, 8, 100)]);
    // 200의 반전 55가 바탕 100에 절반으로 놓인다.
    expect(converted.page[3]![0]).toBeCloseTo(77.5, -0.4);
    expect(converted.page[0]![0]).toBe(100);
  });

  it("폴더를 합칠 수 없으면 다른 폴더에 클리핑된 보정을 그룹 밖에 두어 폴더에 잇는다", async () => {
    // 통과 폴더에 곱하기가 있으면 폴더 밖의 그림과도 섞여야 하므로 한 장으로 합칠 수 없다.
    const mixed = bar(1, 0, 1, 255, inside(0, { compositeMode: "multiply" }));
    const converted = await convert([passing(0, { editLocked: true }), mixed, invert(2, inside(0, onto(3))), folder(3, inside(0)), bar(4, 2, 6, 200, inside(3)), bar(5, 0, 8, 100)]);
    expect(values(converted)).toEqual([255, 100, 55, 55, 55, 55, 100, 100]);
    expect(converted).toMatchObject({ group: undefined, folders: [], adjustment: { clipToBelow: true, maskSrc: undefined, locked: true } });
    expect(converted.result.skipped).toEqual([{ layerName: "반전", kind: "색조 보정", reason: NOTE }]);
  });

  it("요소가 여럿인 기준은 한 장으로 합쳐 보정한다. 바탕에 닿지 않는 보정뿐이면 통과 폴더도 합친다", async () => {
    const strokes = clipVectorList("stroke", [clipStroke([{ x: 1, y: 0.5 }, { x: 3, y: 0.5 }], 0.5), clipStroke([{ x: 5, y: 0.5 }, { x: 7, y: 0.5 }], 0.5)]);
    const base = clipLayer({ index: 2, kind: "vector", parentIndex: 0, vector: { vectorType: 0, source: "index", lists: [strokes], listsTruncated: false } });
    const converted = await convert([passing(0), invert(1, inside(0, onto(2))), base, bar(3, 0, 8, 100)]);
    expect(converted).toMatchObject({ group: "폴더", folders: [{}], adjustment: { clipToBelow: true, maskSrc: undefined } });
    const [, first, second] = converted.result.elements;
    expect(converted.result.groups.find(({ id }) => id === first?.groupId)?.compositePath).toHaveLength(2);
    expect(second?.groupId).toBe(first?.groupId);
  });

  it("클리핑된 보정은 같은 기준에 클리핑된 레이어까지 바꾸고, 모두 같은 폴더면 폴더에 둔다", async () => {
    const converted = await convert([folder(0), invert(1, inside(0, onto(3))), bar(2, 0, 4, 200, inside(0, onto(3))), bar(3, 2, 6, 100, inside(0)), bar(4, 0, 8, 30)]);
    expect(values(converted)).toEqual([30, 30, 55, 55, 155, 155, 30, 30]);
    expect(converted.group).toBe("폴더");
    const spread = await convert([folder(0), invert(1, inside(0, onto(4))), folder(2, inside(0, onto(4))), bar(3, 0, 4, 200, inside(2)), bar(4, 2, 6, 100, inside(0)), bar(5, 0, 8, 30)]);
    expect(values(spread)).toEqual([30, 30, 55, 55, 155, 155, 30, 30]);
    expect(spread).toMatchObject({ group: "폴더", folders: [{}], adjustment: { clipToBelow: false } });
    expect(spread.adjustment.maskSrc).toBeDefined();
  });

  it("컷 틀 폴더의 보정은 틀 안만 바꾼다", async () => {
    const vector = { vectorType: 3, source: "index", lists: [clipVectorList("balloon", [clipBalloon(clipBox(2, 0, 6, 1), 0x10)])], listsTruncated: false } as const;
    const frame = clipLayer({ index: 0, kind: "frame-folder", name: "컷", vector });
    const converted = await convert([frame, invert(1, inside(0)), folder(2, inside(0)), bar(3, 0, 8, 200, inside(2)), bar(4, 0, 8, 100)]);
    expect(values(converted)).toEqual([100, 100, 55, 55, 55, 55, 100, 100]);
    expect(converted).toMatchObject({ group: "컷", folders: [{}] });
    expect(converted.adjustment.frameClipId).toBeUndefined();
    const nested = await convert([frame, passing(1, inside(0)), invert(2, inside(1)), bar(3, 0, 8, 200, inside(0)), bar(4, 0, 8, 100)]);
    expect(values(nested)).toEqual([100, 100, 55, 55, 55, 55, 100, 100]);
  });

  it("통과 폴더의 마스크는 그 안의 보정도 가린다", async () => {
    const mask = { extent: { x: 0, y: 0, width: 4, height: 1 }, defaultValue: 0, values: new Uint8Array(4).fill(255), storedBlocks: 1, enabled: true };
    const converted = await convert([passing(0, { mask }), invert(1, inside(0)), bar(2, 0, 8, 200)]);
    expect(values(converted)).toEqual([55, 55, 55, 55, 200, 200, 200, 200]);
  });
});

describe("폴더의 불투명도와 상태", () => {
  it("폴더에 둔 보정은 폴더의 불투명도를 다시 곱하지 않는다", async () => {
    const converted = await convert([folder(0, { opacity: 0.5 }), invert(1, inside(0, { opacity: 0.8 })), bar(2, 0, 8, 200, inside(0))]);
    expect(converted.adjustment).toMatchObject({ opacity: 0.8 });
    // 200과 55를 8:2로 섞은 색이 폴더의 불투명도로 놓인다.
    expect(converted.page[0]![0]).toBeCloseTo(84, 0);
    expect(converted.page[0]![1]).toBeCloseTo(128, -0.4);
  });

  it("폴더 밖에 둔 보정은 폴더의 불투명도만큼만 바꾼다", async () => {
    const converted = await convert([passing(0, { opacity: 0.5 }), invert(1, inside(0)), bar(2, 0, 8, 200)]);
    expect(converted.adjustment).toMatchObject({ opacity: 0.5 });
    expect(converted.page[0]![0]).toBeCloseTo(127.5, -0.4);
  });

  it("폴더 밖에 둔 보정은 폴더의 숨김과 잠금을 스스로 지닌다", async () => {
    const hidden = await convert([passing(0, { visible: false, effectiveVisible: false }), invert(1, inside(0, { effectiveVisible: false })), bar(2, 0, 8, 200)]);
    expect(hidden.adjustment).toMatchObject({ hidden: true, groupId: undefined });
    expect(values(hidden)).toEqual(new Array(8).fill(200));
    const locked = await convert([passing(0, { editLocked: true }), passing(1, inside(0)), invert(2, inside(1)), bar(3, 0, 8, 200)]);
    expect(locked.adjustment).toMatchObject({ locked: true, hidden: undefined });
  });

  it("숨은 레이어만 폴더 밖에 있으면 폴더에 둔다", async () => {
    const below = { visible: false, effectiveVisible: false };
    expect((await convert([passing(0), invert(1, inside(0)), bar(2, 0, 4, 200, inside(0)), bar(3, 0, 8, 100, below)])).group).toBe("폴더");
    expect((await convert([passing(0), invert(1, inside(0)), bar(2, 0, 4, 200, inside(0)), folder(3, below), bar(4, 0, 8, 100, inside(3, { effectiveVisible: false }))])).group).toBe("폴더");
    expect((await convert([passing(0), invert(1, inside(0))])).group).toBe("폴더");
    // 기준이 숨은 레이어는 켜져 있어도 보이지 않는다.
    expect((await convert([passing(0), invert(1, inside(0)), bar(2, 0, 4, 200, inside(0)), bar(3, 0, 8, 100, onto(4)), bar(4, 0, 8, 100, below)])).group).toBe("폴더");
  });

  it("폴더의 합성 모드는 보정까지 마친 한 장에 건다", async () => {
    const converted = await convert([folder(0, { compositeMode: "multiply" }), invert(1, inside(0)), bar(2, 0, 4, 200, inside(0)), bar(3, 0, 8, 100)]);
    expect(converted).toMatchObject({ group: "폴더", folders: [{ blendMode: "multiply" }], adjustment: { blendMode: undefined, maskSrc: undefined } });
    expect(converted.result.elements.map(({ blendMode }) => blendMode)).toEqual([undefined, undefined, undefined]);
    const own = await convert([folder(0), invert(1, inside(0, { compositeMode: "screen" })), bar(2, 0, 4, 200, inside(0))]);
    expect(own.adjustment).toMatchObject({ blendMode: "screen" });
  });

  it("보정 때문에 끊긴 폴더는 같은 이름의 그룹 둘이 된다", async () => {
    const { result } = await convert([passing(0), bar(1, 0, 2, 60, inside(0)), invert(2, inside(0)), bar(3, 0, 4, 200, inside(0)), bar(4, 0, 8, 100)]);
    expect(result.groups.map(({ name }) => name)).toEqual(["폴더", "폴더"]);
    expect(result.elements.map(({ groupId }) => result.groups.findIndex(({ id }) => id === groupId))).toEqual([-1, 0, -1, 1]);
  });
});
