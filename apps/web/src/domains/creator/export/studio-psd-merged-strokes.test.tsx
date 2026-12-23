/** 획이 PSD에서 레이어마다 한 장으로, 화면과 같은 모습으로 합쳐지는지 캔버스가 실제로 그린 픽셀로 본다. */
import { initializeCanvas, readPsd, type Layer } from "ag-psd";
import { Util } from "konva/lib/Util";
import { Group, Rect } from "react-konva/lib/ReactKonvaCore";
import { describe, expect, it } from "vitest";

import { createStudioKonvaPixels } from "../__fixtures__/studio-konva-pixels.test-support";
import { renderStudioDocumentTree } from "../canvas/studio-document-tree";
import { createLayerGroup, type LayerGroup } from "../layer/layers";
import { buildStudioLiveAdjustmentRenderTree } from "../live/live-adjustment";
import { BlendIsolationGroup } from "../workspace/BlendIsolationGroup";
import { exportPagePsd, type PsdExportEl } from "./studio-psd-export";
import { planStudioPsdMergedRuns } from "./studio-psd-merged-strokes";

import type { El } from "../studio-element-model";
import type { StudioCompositeFolder } from "@toonstudio/contracts/studio-composite-folder";
import type Konva from "konva";
import type { ReactNode } from "react";

// ag-psd도 Konva가 Node에서 쓰는 캔버스를 쓴다.
initializeCanvas((width, height) => Object.assign(Util.createCanvasElement(), { width, height }));

const [WIDTH, HEIGHT] = [24, 6];
/** 가로로 `x`부터 `width`만큼 칠한 획. 지우개는 그 자리를 지운다. */
interface Mark { readonly id: string; readonly groupId?: string; readonly x: number; readonly width: number; readonly color?: string; readonly mode?: "pen" | "eraser"; readonly type?: "draw" | "image" | "adjustment"; readonly brush?: string; readonly name?: string; readonly clipBelow?: boolean; readonly clipToBelow?: boolean }
const mark = (id: string, groupId: string | undefined, x: number, width: number, color = "#ff0000", extra: Partial<Mark> = {}): Mark =>
  ({ id, ...(groupId ? { groupId } : {}), x, width, color, mode: "pen", type: "draw", ...extra });
const eraser = (id: string, groupId: string | undefined, x: number, width: number): Mark => mark(id, groupId, x, width, "#000000", { mode: "eraser" });
const layer = (id: string, name: string, folder?: Omit<StudioCompositeFolder, "id">): LayerGroup =>
  ({ ...createLayerGroup(id, name), ...(folder ? { compositePath: [{ id: `erase:${id}`, ...folder }] } : {}) });

/** 원고를 화면과 같은 방식으로 그린 뒤 PSD로 내보내고, 다시 읽는다. `wrap`은 그린 것을 한 번 더 감싼다. */
async function exportMarks(marks: readonly Mark[], groups: readonly LayerGroup[], { scale = 1, wrap = (node: ReactNode) => node } = {}) {
  const pixels = createStudioKonvaPixels(WIDTH, HEIGHT);
  const elements = marks.map(({ id, groupId, x, width, mode, type, brush, name, clipBelow }) =>
    ({ id, groupId, type, mode, brush, name, clipBelow, points: [x, 2, x + width, 2], strokeWidth: 3, x, y: 1, width, height: 3, opacity: 1 })) as unknown as El[];
  const markOf = new Map(marks.map((entry) => [entry.id, entry]));
  pixels.render(wrap(
    <>
      {renderStudioDocumentTree(buildStudioLiveAdjustmentRenderTree(elements, () => true, { groups }), {
        renderElement: (element) => {
          const { x, width, color, mode, brush, type } = markOf.get(element.id)!;
          const rect = <Rect key={element.id} studioElementId={element.id} x={x} y={1} width={width} height={3} fill={color}
            globalCompositeOperation={mode === "eraser" ? "destination-out" : brush === "highlighter" ? "multiply" : "source-over"} />;
          // 합성 모드가 있는 그림은 화면에서도 화면 배율로 잘라 둔 그림을 쓴다.
          return type === "image" && brush === "cached" ? <BlendIsolationGroup key={element.id} cacheKey={element.id} composite="multiply">{rect}</BlendIsolationGroup> : rect;
        },
        isDrawn: () => true, underlay: null, pointsDraft: null, contextRevision: "", pixelRatio: 1,
        elementRevision: ({ id }) => id, page: { width: WIDTH, height: HEIGHT },
      })}
    </>,
  ));
  const result = await exportPagePsd(pixels.stage as never, elements as unknown as PsdExportEl[], WIDTH, HEIGHT, 1, { groups, scale, includeBackground: false });
  const psd = readPsd(await result.blob.arrayBuffer(), { useImageData: true, skipCompositeImageData: true });
  return { result, pixels, layers: psd.children ?? [] };
}
/** PSD 레이어가 원고의 가로 `x`에 칠한 색. 칠하지 않았으면 null이다. */
function paint({ left = 0, imageData }: Layer, x: number): number[] | null {
  const column = x - left;
  if (!imageData || column < 0 || column >= imageData.width) return null;
  const rgba = [...imageData.data.slice(column * 4, column * 4 + 4)];
  return rgba[3] === 0 ? null : rgba;
}

describe("레이어마다 한 장으로 합친 PSD", () => {
  it("레이어의 획을 그은 차례대로 겹쳐 한 장으로 옮기고, 레이어의 이름을 붙인다", async () => {
    const { result, layers } = await exportMarks(
      [mark("a", "color", 2, 6, "#0000ff"), mark("b", "line", 2, 10), mark("c", "line", 6, 10, "#00ff00"), mark("d", undefined, 1, 2), mark("e", undefined, 2, 2, "#0000ff")],
      [layer("color", "채색"), layer("line", "선화")],
    );
    expect(layers.map(({ name, children, blendMode }) => [name, children, blendMode])).toEqual([["채색", undefined, "normal"], ["선화", undefined, "normal"], ["그림", undefined, "normal"]]);
    expect([3, 8, 14].map((x) => paint(layers[1]!, x))).toEqual([[255, 0, 0, 255], [0, 255, 0, 255], [0, 255, 0, 255]]);
    expect(result.layerCount).toBe(3);
    expect(result.lossManifest?.decisions).toContainEqual(expect.objectContaining({ disposition: "rasterized", count: 3, message: "획을 레이어마다 한 장으로 합쳐 3장으로 기록해요." }));
  });

  it("사이에 다른 것이 있거나, 이름을 붙였거나, 형광펜이면 나누어 옮긴다", async () => {
    const { layers } = await exportMarks(
      [mark("a", "line", 2, 4), mark("b", "line", 6, 4), mark("그림", "line", 10, 2, "#00ff00", { type: "image" }), mark("c", "line", 12, 4), mark("눈", "line", 1, 1, "#0000ff", { name: "눈동자" }), mark("형광", "line", 2, 4, "#ffff00", { brush: "highlighter" })],
      [layer("line", "선화")],
    );
    expect(layers).toHaveLength(1);
    expect(layers[0]!.children?.map(({ name, blendMode }) => [name, blendMode])).toEqual([["선화", "normal"], ["이미지 3", "normal"], ["선화 2", "normal"], ["눈동자", "normal"], ["선화 3", "multiply"]]);
  });

  it("지운 모습 그대로 레이어 한 장으로 옮기고, 아래 레이어의 그림은 남긴다", async () => {
    const { result, layers } = await exportMarks(
      [mark("채색", "color", 2, 16, "#0000ff"), mark("선", "line", 2, 16), eraser("지우개", "line", 8, 4), mark("덧그은 선", "line", 9, 1)],
      [layer("color", "채색"), layer("line", "선화", {})],
    );
    expect(layers.map(({ name, children }) => [name, children])).toEqual([["채색", undefined], ["선화", undefined]]);
    const line = layers[1]!;
    expect(paint(line, 3)).toEqual([255, 0, 0, 255]);
    expect(paint(line, 10)).toBeNull();
    expect(paint(line, 9)).toEqual([255, 0, 0, 255]);
    expect(paint(layers[0]!, 10)).toEqual([0, 0, 255, 255]);
    expect(result.unappliedEraserLayerCount).toBe(0);
    expect(result.skipped).toEqual([]);
    expect(result.lossManifest?.decisions).toContainEqual(expect.objectContaining({ feature: "layers", disposition: "rasterized", count: 2, message: "획을 레이어마다 한 장으로 합쳐 2장으로 기록해요. 지우개를 쓴 1장은 지운 모습 그대로예요." }));
    expect(result.lossManifest?.decisions).not.toContainEqual(expect.objectContaining({ feature: "layers", disposition: "dropped" }));
  });

  it("지운 뒤에 얹은 그림은 따로 남기고, 레이어의 혼합 모드와 불투명도는 한 번만 건다", async () => {
    const { layers } = await exportMarks(
      [mark("선", "line", 2, 16), eraser("지우개", "line", 8, 4), mark("스티커", "line", 14, 2, "#00ff00", { type: "image" })],
      [layer("line", "선화", { blendMode: "multiply", opacity: 0.5 })],
    );
    expect(layers).toHaveLength(1);
    expect(layers[0]).toMatchObject({ name: "선화", blendMode: "multiply" });
    expect(layers[0]!.opacity).toBeCloseTo(0.5, 2);
    expect(layers[0]!.children).toHaveLength(2);
    // 합친 그림에는 레이어의 불투명도를 굽지 않는다.
    expect(paint(layers[0]!.children![0]!, 3)).toEqual([255, 0, 0, 255]);
    expect(paint(layers[0]!.children![0]!, 10)).toBeNull();
  });

  it("아래 그림에 가둔 레이어를 지워도, 지운 모습 그대로 옮기고 PSD에서 가둔다", async () => {
    const { layers, pixels } = await exportMarks(
      [mark("채색", "color", 2, 10, "#0000ff"), mark("명암", "shade", 2, 16), eraser("지우개", "shade", 6, 4)],
      [layer("color", "채색"), layer("shade", "명암", { clipBelow: true })],
    );
    expect(layers.map(({ name, clipping }) => [name, clipping])).toEqual([["채색", false], ["명암", true]]);
    expect([3, 7, 16].map((x) => paint(layers[1]!, x))).toEqual([[255, 0, 0, 255], null, [255, 0, 0, 255]]);
    // 내보낸 뒤에도 화면은 그대로다.
    expect([3, 7, 16].map((x) => pixels.pixel(x, 2))).toEqual([[255, 0, 0, 255], [0, 0, 255, 255], [0, 0, 0, 0]]);
  });

  it("기준과의 사이에 다른 것이 끼어 따로 잘라 얹는 레이어도, 자르기 전의 그림을 옮긴다", async () => {
    const { layers } = await exportMarks(
      [mark("채색", "color", 2, 10, "#0000ff"), { ...eraser("가둔 지우개", "color", 2, 2), clipBelow: true }, mark("명암", "shade", 2, 16), eraser("지우개", "shade", 6, 4)],
      [layer("color", "채색"), layer("shade", "명암", { clipBelow: true })],
    );
    expect([3, 7, 16].map((x) => paint(layers.at(-1)!, x))).toEqual([[255, 0, 0, 255], null, [255, 0, 0, 255]]);
  });

  it("보정을 거는 그룹 안의 획에는 보정을 굽지 않고, 지금처럼 하나씩 옮긴다", async () => {
    const invert = (node: ReactNode) => (
      <Group filters={[({ data }: ImageData) => { for (let i = 0; i < data.length; i += 4) [data[i], data[i + 1], data[i + 2]] = [0, 255, 255]; }]}
        ref={(group: Konva.Group | null) => { group?.cache({ x: 0, y: 0, width: WIDTH, height: HEIGHT, pixelRatio: 1 }); }}>{node}</Group>
    );
    const { layers, pixels } = await exportMarks([mark("a", "line", 2, 4), mark("b", "line", 8, 4)], [layer("line", "선화")], { wrap: invert });
    expect(pixels.pixel(3, 2)).toEqual([0, 255, 255, 255]);
    expect(layers[0]!.children?.map((child) => paint(child, child.left ?? 0))).toEqual([[255, 0, 0, 255], [255, 0, 0, 255]]);
  });

  it("잘라 둔 그림이 든 레이어도 출력 배율로 다시 그려 옮긴다", async () => {
    const { layers } = await exportMarks(
      [mark("바탕", "line", 2, 6, "#ffffff"), mark("무늬", "line", 3.5, 2, "#ff0000", { type: "image", brush: "cached" }), eraser("지우개", "line", 12, 2)],
      [layer("line", "선화", {})], { scale: 2 },
    );
    // 3.5부터 5.5까지는 두 배에서 딱 7부터 11까지다. 화면 배율로 잘라 둔 그림을 늘리면 가장자리가 번진다.
    expect([6, 7, 10, 11].map((x) => paint(layers[0]!, x))).toEqual([[255, 255, 255, 255], [255, 0, 0, 255], [255, 0, 0, 255], [255, 255, 255, 255]]);
  });

  it("모두 지운 레이어도 자리를 남긴다", async () => {
    const { layers } = await exportMarks([mark("선", "line", 4, 4), eraser("지우개", "line", 2, 10)], [layer("line", "선화", {})]);
    expect(layers.map(({ name }) => name)).toEqual(["선화"]);
  });

  it("따로 합성하지 않는 레이어의 지우개는 옮길 수 없어, 지우기 전 그림이 남는다고 센다", async () => {
    const { result, layers } = await exportMarks([mark("선", "line", 2, 16), eraser("지우개", "line", 8, 4)], [layer("line", "선화")]);
    expect(result.unappliedEraserLayerCount).toBe(1);
    expect(layers[0]!.children?.map(({ name }) => name)).toEqual(["선화", "그림 2"]);
    expect(paint(layers[0]!.children![0]!, 10)).toEqual([255, 0, 0, 255]);
  });
});

describe("한 장으로 합칠 자리", () => {
  const runs = (marks: readonly Mark[], groups: readonly LayerGroup[]) =>
    planStudioPsdMergedRuns(marks as unknown as PsdExportEl[], groups).map(({ first, last, erased }) => (erased ? [first, last, "지움"] : [first, last]));
  const line = layer("line", "선화", {});

  it("지우개를 쓴 폴더는 맨 아래부터 마지막 지우개까지, 바로 이어 그은 획도 함께 센다", () => {
    expect(runs([mark("a", undefined, 0, 1), mark("b", "line", 0, 1), eraser("c", "line", 0, 1), mark("d", "line", 0, 1)], [line])).toEqual([[1, 3, "지움"]]);
    expect(runs([mark("b", "line", 0, 1, "", { type: "image" }), eraser("c", "line", 0, 1), mark("d", "line", 0, 1, "", { type: "image" }), mark("e", "line", 0, 1)], [line])).toEqual([[0, 1, "지움"], [3, 3]]);
    expect(runs([mark("b", "line", 0, 1), eraser("c", "line", 0, 1), mark("d", "line", 0, 1, "", { type: "image" }), eraser("e", "line", 0, 1)], [line])).toEqual([[0, 3, "지움"]]);
  });

  it("레이어 밖의 지우개와, 레이어 밖에 혼자 있는 획은 세지 않는다", () => {
    expect(runs([mark("a", undefined, 0, 1), eraser("b", undefined, 0, 1), mark("c", undefined, 0, 1), mark("d", undefined, 0, 1)], [line])).toEqual([[2, 3]]);
  });

  it("다른 것을 자르는 기준이 되는 획은 합치지 않는다. 합치면 자르는 모양이 넓어진다", () => {
    const strokes = [mark("a", "line", 0, 1), mark("b", "line", 0, 1), mark("c", "line", 0, 1)];
    const groups = [layer("line", "선화"), layer("shade", "명암", { clipBelow: true })];
    expect(runs([...strokes, mark("그림", "line", 0, 1, "", { type: "image", clipBelow: true })], groups)).toEqual([[0, 1], [2, 2]]);
    expect(runs([...strokes, mark("보정", "line", 0, 1, "", { type: "adjustment", clipToBelow: true })], groups)).toEqual([[0, 1], [2, 2]]);
    expect(runs([...strokes, mark("명암", "shade", 0, 1)], groups)).toEqual([[0, 1], [2, 2], [3, 3]]);
  });

  it("불러온 폴더에 든 획은 가장 안쪽 폴더의 이름을 쓴다", () => {
    const imported = { ...mark("a", "ink", 0, 1), psdGroupId: "ink", psdFolderPath: [{ id: "people", name: "인물" }, { id: "ink", name: "선화" }] };
    expect(planStudioPsdMergedRuns([imported] as unknown as PsdExportEl[], [createLayerGroup("ink", "인물 / 선화")]).map(({ name }) => name)).toEqual(["선화"]);
  });

  it("겹친 폴더는 지우개를 쓴 폴더만 합친다", () => {
    const outer = { id: "outer" };
    const groups: LayerGroup[] = [
      { ...createLayerGroup("one", "하나"), compositePath: [outer] },
      { ...createLayerGroup("two", "둘"), compositePath: [outer, { id: "inner" }] },
    ];
    expect(runs([mark("a", "one", 0, 1), mark("b", "two", 0, 1), eraser("c", "two", 0, 1)], groups)).toEqual([[0, 0], [1, 2, "지움"]]);
    expect(runs([mark("b", "two", 0, 1), eraser("c", "one", 0, 1), mark("d", "two", 0, 1), eraser("e", "two", 0, 1)], groups)).toEqual([[0, 1, "지움"], [2, 3, "지움"]]);
  });
});
