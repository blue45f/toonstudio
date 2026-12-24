/** PSD에 없는 반전이 화면과 같은 색으로 옮겨지는지, 진짜 캔버스에 그린 원고를 PSD로 내보내고 다시 읽어 포토샵처럼 합쳐 본다. */
import { initializeCanvas, readPsd, type Layer } from "ag-psd";
import { Util } from "konva/lib/Util";
import { Rect } from "react-konva/lib/ReactKonvaCore";
import { describe, expect, it } from "vitest";

import { createStudioKonvaPixels } from "../__fixtures__/studio-konva-pixels.test-support";
import { renderStudioDocumentTree } from "../canvas/studio-document-tree";
import { createLayerGroup, type LayerGroup } from "../layer/layers";
import { buildStudioLiveAdjustmentRenderTree } from "../live/live-adjustment";
import { exportPagePsd, type PsdExportEl } from "./studio-psd-export";
import { groupPsdExportLayers } from "./studio-psd-folder-structure";

import type { El } from "../studio-element-model";
import type { StudioCompositeFolder } from "@toonstudio/contracts/studio-composite-folder";

const [WIDTH, HEIGHT] = [24, 6];
type Paint = CanvasRenderingContext2D;
type Color = readonly [red: number, green: number, blue: number];

// ag-psd도 Konva가 Node에서 쓰는 캔버스를 쓴다.
initializeCanvas((width, height) => Object.assign(Util.createCanvasElement(), { width, height }));
const sheet = (): Paint => Object.assign(Util.createCanvasElement(), { width: WIDTH, height: HEIGHT }).getContext("2d")!;

/** 가로로 `x`부터 `width`만큼 칠한 요소. */
interface Mark {
  readonly id: string; readonly x: number; readonly width: number; readonly color?: string; readonly alpha?: number; readonly mode?: "pen" | "eraser";
  readonly type?: string; readonly groupId?: string; readonly blendMode?: string; readonly opacity?: number; readonly [extra: string]: unknown;
}
const layer = (id: string, name: string, folders?: readonly StudioCompositeFolder[]): LayerGroup => ({ ...createLayerGroup(id, name), ...(folders ? { compositePath: folders } : {}) });

async function exported(marks: readonly Mark[], groups: readonly LayerGroup[] = []): Promise<readonly Layer[]> {
  const pixels = createStudioKonvaPixels(WIDTH, HEIGHT);
  const elements = marks.map(({ type = "image", ...mark }) =>
    ({ opacity: 1, ...mark, type, points: [mark.x, 2, mark.x + mark.width, 2], strokeWidth: 3, y: 1, height: 3 })) as unknown as El[];
  pixels.render(
    <>
      {renderStudioDocumentTree(buildStudioLiveAdjustmentRenderTree(elements, ({ type }) => type !== "adjustment", { groups }), {
        renderElement: ({ id }) => {
          const { x, width, color = "#ff0000", alpha = 1, mode, opacity = 1 } = marks.find((mark) => mark.id === id)!;
          return <Rect key={id} studioElementId={id} x={x} y={1} width={width} height={3} fill={color} opacity={alpha * opacity}
            globalCompositeOperation={mode === "eraser" ? "destination-out" : "source-over"} />;
        },
        isDrawn: () => true, underlay: null, pointsDraft: null, contextRevision: "", pixelRatio: 1,
        elementRevision: ({ id }) => id, page: { width: WIDTH, height: HEIGHT },
      })}
    </>,
  );
  const { blob } = await exportPagePsd(pixels.stage as never, elements as unknown as PsdExportEl[], WIDTH, HEIGHT, 1, { groups, includeBackground: false });
  return readPsd(await blob.arrayBuffer(), { useImageData: true, skipCompositeImageData: true }).children ?? [];
}

/** 포토샵처럼 아래부터 합친다. 통과 폴더가 아니면 폴더를 한 장으로 합친 뒤에 얹는다. */
function lay(onto: Paint, layers: readonly Layer[]): void {
  for (const { children, imageData, left = 0, top = 0, blendMode, opacity = 1, hidden } of layers) {
    if (hidden) continue;
    if (children && blendMode === "pass through") {
      lay(onto, children);
      continue;
    }
    const own = sheet();
    if (children) lay(own, children);
    else if (imageData) {
      const pixels = own.createImageData(imageData.width, imageData.height);
      pixels.data.set(imageData.data);
      own.putImageData(pixels, left, top);
    }
    onto.globalAlpha = opacity;
    onto.globalCompositeOperation = blendMode === "difference" ? "difference" : "source-over";
    onto.drawImage(own.canvas, 0, 0);
  }
}
/** 종이 위에 합친 색을 가로 `x`에서 읽는다. */
function seen(layers: readonly Layer[], paper: string, x: number): number[] {
  const page = sheet();
  page.fillStyle = paper;
  page.fillRect(0, 0, WIDTH, HEIGHT);
  lay(page, layers);
  return [...page.getImageData(x, 2, 1, 1).data].slice(0, 3);
}
const flipped = (color: Color, strength: number) => color.map((value) => Math.round(strength * (255 - value) + (1 - strength) * value));
const expectNear = (actual: readonly number[], wanted: readonly number[]) =>
  expect(Math.max(...wanted.map((value, index) => Math.abs(value - (actual[index] ?? -99)))), `${actual} ≠ ${wanted}`).toBeLessThanOrEqual(2);
/** 레이어의 화소를 `빨강,초록,파랑,투명도`로 적은 것. 투명한 화소의 색은 보이지 않으므로 빼놓는다. */
const colorsOf = ({ imageData }: Layer) => {
  const pixels = Array.from(imageData?.data ?? []);
  return new Set(pixels.flatMap((_, index) => (index % 4 === 0 && pixels[index + 3] !== 0 ? [pixels.slice(index, index + 4).join(",")] : [])));
};

describe("PSD에 옮기는 반전", () => {
  it("모양만 남기고 흰색으로 칠해 Difference로 얹는다. 종이와 그림이 모두 화면처럼 뒤집힌다", async () => {
    const layers = await exported([
      { id: "paint", x: 0, width: 12, color: "#5a8cc8" },
      { id: "flip", x: 4, width: 16, color: "#c81e3c", alpha: 0.5, opacity: 0.8, blendMode: "invert" },
      { id: "over", x: 18, width: 4, color: "#00ff00" },
    ]);
    expect(layers.map(({ name, blendMode }) => [name, blendMode])).toEqual([["이미지 1", "normal"], ["이미지 2", "difference"], ["이미지 3", "normal"]]);
    for (const [paper, color] of [["#ffffff", [255, 255, 255]], ["#f2e6c8", [242, 230, 200]], ["#000000", [0, 0, 0]]] satisfies [string, Color][]) {
      expect(seen(layers, paper, 2)).toEqual([90, 140, 200]);
      const [strength] = [...colorsOf(layers[1]!)].map((pixel) => Number(pixel.split(",")[3]) / 255 * (layers[1]!.opacity ?? 1));
      expectNear(seen(layers, paper, 8), flipped([90, 140, 200], strength!));
      expectNear(seen(layers, paper, 15), flipped(color, strength!));
      expect(seen(layers, paper, 20)).toEqual([0, 255, 0]);
    }
  });

  it("투명도는 그대로 두고, 반전이 아닌 레이어의 색은 건드리지 않는다", async () => {
    const alphas = (drawn: readonly Layer[]) => drawn.map((entry) => [...colorsOf(entry)].map((pixel) => pixel.split(",")[3]));
    const marks = (blendMode?: string): Mark[] => [{ id: "a", x: 2, width: 6 }, { id: "b", x: 4, width: 9, color: "#123456", alpha: 0.3, blendMode }];
    const [plain, inverted] = [await exported(marks()), await exported(marks("invert"))];
    expect(alphas(inverted)).toEqual(alphas(plain));
    expect([...colorsOf(inverted[0]!)]).toEqual(["255,0,0,255"]);
    expect([...colorsOf(inverted[1]!)][0]).toMatch(/^255,255,255,/u);
    // 차이로 얹은 그림은 자기 색을 지킨다.
    expect([...colorsOf((await exported(marks("difference")))[1]!)]).toEqual([...colorsOf(plain[1]!)]);
  });

  it("반전을 건 폴더에 든 것은 모두 흰색 보통 레이어로 옮긴다. 폴더의 모양이 한 번만 뒤집는다", async () => {
    const outer = { id: "outer", blendMode: "invert", opacity: 0.5 };
    const groups = [layer("a", "섬광", [outer]), layer("b", "섬광 / 속", [outer, { id: "inner", blendMode: "exclusion", opacity: 0.5 }])];
    const layers = await exported([
      { id: "paint", x: 0, width: 12, color: "#5a8cc8" },
      { id: "one", x: 2, width: 6, groupId: "a", blendMode: "screen" }, { id: "two", x: 4, width: 14, color: "#0000ff", groupId: "a", blendMode: "invert" },
      { id: "three", x: 16, width: 6, color: "#00ff00", groupId: "b", blendMode: "multiply" },
    ], groups);
    const [, folder] = layers;
    expect([folder?.name, folder?.blendMode]).toEqual(["섬광", "difference"]);
    expect(folder?.opacity).toBeCloseTo(0.5, 2);
    const [one, two, inner] = folder?.children ?? [];
    expect([one, two, inner, inner?.children?.[0]].map((entry) => entry?.blendMode)).toEqual(["normal", "normal", "normal", "normal"]);
    // 안쪽 폴더의 불투명도는 모양에 들어가므로 남긴다.
    expect(inner?.opacity).toBeCloseTo(0.5, 2);
    for (const entry of [one, two, inner?.children?.[0]]) expect([...colorsOf(entry!)]).toEqual(["255,255,255,255"]);
    expectNear(seen(layers, "#f2e6c8", 6), flipped([90, 140, 200], 0.5));
    expectNear(seen(layers, "#f2e6c8", 14), flipped([242, 230, 200], 0.5));
    expectNear(seen(layers, "#f2e6c8", 20), flipped([242, 230, 200], 0.25));
  });

  it("반전에 클리핑한 것도 흰색으로 칠한다. 화면에서 반전은 기준의 모양만 쓰므로, 제 색이 남으면 그 자리가 다르게 뒤집힌다", async () => {
    const written = (entry: Layer | undefined) => [entry?.blendMode, entry?.clipping, ...(entry?.children ? entry.children.map((child) => [...colorsOf(child)]) : colorsOf(entry!))];
    const blue = { color: "#0000ff", clipBelow: true };
    const layers = await exported([
      { id: "flip", x: 0, width: 12, blendMode: "invert" }, { ...blue, id: "one", x: 2, width: 6 }, { ...blue, id: "two", x: 4, width: 4, blendMode: "screen" }, { id: "over", x: 0, width: 24, color: "#00ff00" }, { ...blue, id: "three", x: 2, width: 6 },
    ]);
    expect(layers.map(written)).toEqual([["difference", false, "255,255,255,255"], ["normal", true, "255,255,255,255"], ["normal", true, "255,255,255,255"], ["normal", false, "0,255,0,255"], ["normal", true, "0,0,255,255"]]);
    // 기준이나 클리핑한 것이 폴더여도 같다.
    const folders = [layer("a", "섬광", [{ id: "f", blendMode: "invert" }]), layer("b", "그림자", [{ id: "g", clipBelow: true, blendMode: "multiply" }])];
    const inFolders = await exported([
      { id: "flip", x: 0, width: 12, groupId: "a" }, { id: "one", x: 2, width: 6, color: "#0000ff", groupId: "b" }, { id: "two", x: 4, width: 6, color: "#123456", groupId: "b" }, { ...blue, id: "three", x: 1, width: 4 },
    ], folders);
    expect(inFolders.map(written)).toEqual([["difference", false, ["255,255,255,255"]], ["normal", true, ["255,255,255,255"], ["255,255,255,255"]], ["normal", true, "255,255,255,255"]]);
  });

  it("지우개를 쓴 반전 레이어도 합친 그림을 흰색으로 칠하고, 레이어 한 장으로 적는다", async () => {
    const layers = await exported([
      { id: "a", type: "draw", mode: "pen", x: 2, width: 12, groupId: "line", blendMode: "invert" }, { id: "e", type: "draw", mode: "eraser", x: 6, width: 4, groupId: "line" },
    ], [layer("line", "효과선", [{ id: "erase:line", blendMode: "invert" }])]);
    expect(layers.map(({ name, blendMode, children }) => [name, blendMode, children])).toEqual([["효과선", "difference", undefined]]);
    expect([...colorsOf(layers[0]!)]).toEqual(["255,255,255,255"]);
    expect([3, 8, 12].map((x) => seen(layers, "#f2e6c8", x))).toEqual([[13, 25, 55], [242, 230, 200], [13, 25, 55]]);
  });

  it("반전 획으로 시작해도 다른 폴더에서 합친 그림의 색은 지킨다. 그 그림에는 섞인 결과가 담겨 있다", async () => {
    const layers = await exported([
      { id: "a", type: "draw", mode: "pen", x: 2, width: 12, color: "#123456", groupId: "line", blendMode: "invert" }, { id: "e", type: "draw", mode: "eraser", x: 6, width: 4, groupId: "line" },
    ], [layer("line", "선화", [{ id: "f" }])]);
    expect(layers.map(({ blendMode }) => blendMode)).toEqual(["normal"]);
    expect([...colorsOf(layers[0]!)]).toEqual(["18,52,86,255"]);
  });

  it("편집할 수 있는 글자도 흰색으로 적는다", async () => {
    const text = { type: "text", text: "쾅", x: 2, width: 12, fontSize: 4, fill: "#ff8800", rotation: 0, font: "Pretendard" };
    const layers = await exported([{ ...text, id: "plain" }, { ...text, id: "flip", blendMode: "invert" }, { ...text, id: "inside", groupId: "g" }], [layer("g", "폴더", [{ id: "f", blendMode: "invert" }])]);
    const colors = [layers[0], layers[1], layers[2]?.children?.[0]].map((entry) => [entry?.text?.text, ...Object.values(entry?.text?.style?.fillColor ?? {}).map(Math.round)]);
    expect(colors).toEqual([["쾅", 255, 136, 0], ["쾅", 255, 255, 255], ["쾅", 255, 255, 255]]);
  });

  it("반전을 건 보정 레이어는 PSD의 반전 보정으로 적고, 반전 폴더 안의 보정은 꺼 둔다", async () => {
    const adjustment = { type: "adjustment", adjustment: "brightness-contrast", parameters: { brightness: -40, contrast: 0 }, x: 0, width: WIDTH, opacity: 0.6 };
    const layers = await exported([
      { ...adjustment, id: "plain" }, { ...adjustment, id: "flip", blendMode: "invert" },
      { id: "ink", x: 2, width: 6, groupId: "g" }, { ...adjustment, id: "inside", groupId: "g" },
    ], [layer("g", "폴더", [{ id: "f", blendMode: "invert" }])]);
    expect(layers.slice(0, 2).map(({ adjustment: kept, blendMode, hidden }) => [kept?.type, blendMode, hidden])).toEqual([["brightness/contrast", "normal", false], ["invert", "normal", false]]);
    expect(layers[1]?.opacity).toBeCloseTo(0.6, 2);
    // 폴더의 색은 쓰이지 않는데, 켜 두면 흰색이 어두워져 덜 뒤집힌다.
    expect(layers[2]?.children?.map(({ blendMode, hidden }) => [blendMode, hidden])).toEqual([["normal", false], ["normal", true]]);
  });

  it("캔버스로 뜬 레이어는 배율이 걸려 있어도 끝까지 칠한다", () => {
    const canvas = Object.assign(Util.createCanvasElement(), { width: 8, height: 2 });
    const paint = canvas.getContext("2d")!;
    paint.fillRect(0, 0, 8, 2);
    paint.scale(0.5, 0.5);
    paint.globalAlpha = 0.25;
    groupPsdExportLayers([{ name: "반전", canvas, blendMode: "difference" }], [{ blendMode: "invert" }]);
    expect([...paint.getImageData(7, 1, 1, 1).data]).toEqual([255, 255, 255, 255]);
  });
});
