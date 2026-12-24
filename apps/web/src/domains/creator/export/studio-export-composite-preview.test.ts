import "konva/napi-backend";
import { STUDIO_BLEND_MODE_IDS } from "@toonstudio/contracts/studio-blend-mode";
import { Util } from "konva/lib/Util";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  drawStudioTestPage, readStudioTestCanvas, studioPixelDifferences, studioRandomBytes, studioTestImage, studioTestPicture, type StudioTestPictures,
} from "../__fixtures__/studio-page-pixels.test-support";
import { DEFAULT_WATERMARK } from "../publishing/watermark";
import { blendExtended, isStudioExtendedBlendModeId } from "../studio-extended-blend";
import { renderStudioExportCompositePreviewToCanvas } from "./studio-export-composite-preview";

import type { StudioPixel } from "../__fixtures__/studio-konva-pixels.test-support";
import type { LayerGroup } from "../layer/layers";
import type { El, ImageEl } from "../studio-element-model";
import type { ThumbElement } from "../studio-page-thumbs";
import type { StudioCompositeFolder } from "@toonstudio/contracts/studio-composite-folder";

// jsdom의 캔버스는 그림을 그리지 못하므로, Konva가 Node에서 쓰는 캔버스를 깐다. Chromium과 같은 엔진으로 그린다.
beforeEach(() => {
  const canvas = Util.createCanvasElement.bind(Util);
  vi.stubGlobal("document", { createElement: () => canvas() });
});
afterEach(() => vi.unstubAllGlobals());

const SIZE = 100;
const stroke = (id: string, groupId: string, color: string, points: number[], mode: "pen" | "eraser" = "pen"): ThumbElement =>
  ({ id, type: "draw", kind: "freehand", mode, groupId, points, stroke: color, strokeWidth: 20, x: 0, y: 0, opacity: 1 }) as ThumbElement;
const color = stroke("채색", "color", "#0000ff", [10, 50, 90, 50]);
const line = stroke("선화", "line", "#ff0000", [10, 50, 90, 50]);
const eraser = stroke("지우개", "line", "#000000", [50, 40, 50, 60], "eraser");

/** 미리보기를 그리고, 자리마다 색을 읽는다. */
function preview(folder: Omit<StudioCompositeFolder, "id"> | null, elements: ThumbElement[]) {
  const groups: LayerGroup[] = [{ id: "color", name: "채색" }, { id: "line", name: "선화", ...(folder ? { compositePath: [{ id: "folder", ...folder }] } : {}) }];
  const canvas = document.createElement("canvas");
  renderStudioExportCompositePreviewToCanvas(canvas, {
    page: { id: "page", bg: "#ffffff", canvasH: SIZE, elements, groups }, canvasWidth: SIZE, canvasHeight: SIZE,
    exportFormat: "png", exportTransparent: false, watermark: DEFAULT_WATERMARK, maxPreviewEdge: SIZE,
  });
  return (x: number) => [...canvas.getContext("2d")!.getImageData(x, 50, 1, 1).data].slice(0, 3);
}

describe("내보내기 창의 미리보기", () => {
  it("지우개를 쓴 레이어는 실제 결과처럼 그 레이어만 지워 보인다", () => {
    const at = preview({}, [color, line, eraser]);
    expect(at(50)).toEqual([0, 0, 255]);
    expect(at(25)).toEqual([255, 0, 0]);
  });

  it("폴더로 합치지 않은 레이어의 지우개는 아래까지 지운다", () => {
    expect(preview(null, [color, line, eraser])(50)).toEqual([255, 255, 255]);
  });

  it("폴더의 혼합 모드와 불투명도를 완성한 한 장에 건다", () => {
    expect(preview({ blendMode: "multiply" }, [color, line])(25)).toEqual([0, 0, 0]);
    const [red = 0, , blue = 0] = preview({ opacity: 0.5 }, [color, line])(25);
    expect(Math.abs(red - 128)).toBeLessThanOrEqual(2);
    expect(Math.abs(blue - 128)).toBeLessThanOrEqual(2);
  });
});

describe("내보내기 창의 미리보기에 보이는 혼합 모드", () => {
  /** 반전은 캔버스가 아직 그리지 못해, 화면 대신 식과 견준다. */
  const CANVAS_MODES = STUDIO_BLEND_MODE_IDS.filter((mode) => mode !== "invert");
  const SIDE = 48;
  const PAPER: StudioPixel = [240, 200, 120, 255];
  const paper = `rgb(${PAPER.slice(0, 3).join()})`;
  const byte = studioRandomBytes(17);
  /** 넷에 하나는 불투명하고, 넷에 하나는 비어 있다. */
  const mixed = (): StudioPixel => [byte(), byte(), byte(), [255, 0, byte(), byte()][byte() & 3] ?? 0];
  const pictures: StudioTestPictures = new Map(["base", "top", "light"].map((id) => [id, studioTestPicture(SIDE, SIDE, mixed)]));
  const imageCache = new Map([...pictures].map(([id, canvas]) => [id, Object.assign(canvas, { complete: true, naturalWidth: SIDE }) as unknown as HTMLImageElement]));
  const image = (id: string, extra: Partial<ImageEl> = {}): El => studioTestImage(id, { width: SIDE, height: SIDE, ...extra });
  const folder = (id: string, ...compositePath: readonly StudioCompositeFolder[]): LayerGroup => ({ id, name: id, compositePath });

  function previewOf(elements: readonly unknown[], { groups = [], transparent = false }: { readonly groups?: LayerGroup[]; readonly transparent?: boolean } = {}) {
    const canvas = document.createElement("canvas");
    renderStudioExportCompositePreviewToCanvas(canvas, {
      page: { id: "page", bg: paper, canvasH: SIDE, elements: elements as readonly ThumbElement[], groups }, canvasWidth: SIDE, canvasHeight: SIDE,
      exportFormat: "png", exportTransparent: transparent, watermark: DEFAULT_WATERMARK, maxPreviewEdge: SIDE, imageCache,
    });
    return readStudioTestCanvas(canvas);
  }
  /** 문서 레이어의 그림을 종이에 얹은 색. */
  const overPaper = (page: ArrayLike<number>) => Array.from({ length: page.length }, (_, index) => {
    const alpha = (page[index - (index % 4) + 3] ?? 0) / 255;
    return index % 4 === 3 ? 255 : (page[index] ?? 0) * alpha + PAPER[(index % 4) as 0 | 1 | 2] * (1 - alpha);
  });
  function expectClose(actual: ArrayLike<number>, wanted: ArrayLike<number>) {
    const differences = studioPixelDifferences(actual, wanted);
    expect(differences.reduce((sum, difference) => sum + difference, 0) / differences.length).toBeLessThan(1.2);
    // 반투명한 색은 캔버스가 알파를 곱해 8비트로 쥐므로 식의 문턱에 걸린 화소 몇 개는 갈린다.
    expect(differences.filter((difference) => difference > 4).length / differences.length).toBeLessThan(0.015);
  }
  const onScreen = (elements: readonly El[], groups: readonly LayerGroup[] = []) => drawStudioTestPage(elements, pictures, { width: SIDE, height: SIDE, groups });

  it.each(CANVAS_MODES)("%s: 요소를 화면처럼 아래 그림과만 섞고, 종이와는 섞지 않는다", (mode) => {
    const elements = [image("base", { opacity: 0.8 }), image("top", { opacity: 0.9, blendMode: mode })];
    expectClose(previewOf(elements), overPaper(onScreen(elements)));
    expectClose(previewOf(elements, { transparent: true }), onScreen(elements));
  });

  it.each(CANVAS_MODES)("%s: 폴더는 안에서 먼저 섞은 한 장을 자기 모드로 얹는다", (mode) => {
    const elements = [image("base"), image("top", { groupId: "color" }), image("light", { groupId: "color", blendMode: "divide" })];
    const groups = [folder("color", { id: "sheet", blendMode: mode, opacity: 0.7 })];
    expectClose(previewOf(elements, { groups }), overPaper(onScreen(elements, groups)));
  });

  it("화면이 보통으로 그리는 이름이 적혀 있으면 보통으로 그린다", () => {
    for (const blendMode of ["destination-out", "marker", "normal", "no-such-mode", ""]) {
      const single = [image("base"), image("top", { opacity: 0.6, blendMode })];
      expectClose(previewOf(single), overPaper(onScreen(single)));
      expectClose(previewOf(single), overPaper(onScreen(single.map((element) => ({ ...element, blendMode: undefined })))));
      // 한 장으로 합친 묶음과 폴더에는 지우기도 그대로 걸린다.
      const run = [image("base"), image("top", { blendMode }), image("light", { clipBelow: true, blendMode })];
      expectClose(previewOf(run), overPaper(onScreen(run)));
      const inside = [image("base"), image("top", { groupId: "color" })];
      const groups = [folder("color", { id: "sheet", blendMode: blendMode || "normal" })];
      expectClose(previewOf(inside, { groups }), overPaper(onScreen(inside, groups)));
    }
  });

  it.each(CANVAS_MODES)("%s: 클리핑한 레이어와 폴더는 기준의 모양 안에만 섞이고, 묶음은 기준의 모드로 얹힌다", (mode) => {
    const shaded = [image("base"), image("light"), image("top", { clipBelow: true, blendMode: mode, opacity: 0.8 })];
    expectClose(previewOf(shaded), overPaper(onScreen(shaded)));
    const based = [image("base"), image("light", { blendMode: mode }), image("top", { clipBelow: true })];
    expectClose(previewOf(based), overPaper(onScreen(based)));
    const elements = [image("base"), image("light"), image("top", { groupId: "color" })];
    const groups = [folder("color", { id: "sheet", clipBelow: true, blendMode: mode, opacity: 0.7 })];
    expectClose(previewOf(elements, { groups }), overPaper(onScreen(elements, groups)));
  });

  it("클리핑은 보통 모드에서도, 폴더 안에서도, 폴더를 기준으로도 화면과 같다", () => {
    const top = image("top", { clipBelow: true });
    for (const [elements, groups] of [
      [[image("base"), top], []],
      [[image("base", { groupId: "color" }), { ...top, groupId: "color" }, image("light")], [folder("color", { id: "sheet", opacity: 0.6 })]],
      [[image("base", { groupId: "color" }), top], [folder("color", { id: "sheet", blendMode: "screen" })]],
      // 다른 그룹의 클리핑한 레이어가 기준이면 묶음이 끊기고, 그 레이어의 모양으로 잘린다.
      [[image("base", { groupId: "a" }), image("light", { groupId: "a", clipBelow: true }), { ...top, groupId: "b" }], [{ id: "a", name: "가" }, { id: "b", name: "나" }]],
      // 기준을 숨겼거나 기준이 없으면 자르지 않는다.
      [[image("light"), image("base", { hidden: true }), top], []],
      [[top], []],
    ] as readonly [El[], LayerGroup[]][]) {
      const shown = elements.filter(({ hidden }) => !hidden);
      const wanted = elements.length === shown.length ? onScreen(elements, groups) : onScreen(shown.map((element) => ({ ...element, clipBelow: undefined })), groups);
      expectClose(previewOf(elements, { groups }), overPaper(wanted));
    }
  });

  /** 붉고 굵은 선. */
  const line = (id: string, points: number[], extra: object = {}) =>
    ({ id, type: "draw", kind: "freehand", mode: "pen", points, stroke: "#ff0000", strokeWidth: 20, opacity: 1, ...extra });

  it("지우개 바로 위에 클리핑한 레이어는 화면처럼 보이지 않는다. 지우개 획에는 자를 모양이 없다", () => {
    const drawn = previewOf([line("ink", [4, 24, 44, 24]), line("eraser", [24, 4, 24, 44], { mode: "eraser", strokeWidth: 10 }), line("shade", [4, 24, 44, 24], { stroke: "#0000ff", strokeWidth: 40, clipBelow: true })]);
    const at = (x: number, y: number) => [...drawn.slice((y * SIDE + x) * 4, (y * SIDE + x) * 4 + 3)];
    expect([at(10, 40), at(10, 24), at(24, 24)]).toEqual([PAPER.slice(0, 3), [255, 0, 0], PAPER.slice(0, 3)]);
  });

  it("클리핑한 지우개 획은 화면처럼 아무것도 지우지 않는다. 자를 기준을 숨기면 보통 지우개다", () => {
    const pageWith = (extra: object) => [line("ink", [4, 24, 44, 24], extra), line("eraser", [24, 4, 24, 44], { mode: "eraser", strokeWidth: 10, clipBelow: true })];
    const middleOf = (elements: readonly object[]) => [...previewOf(elements as never).slice((24 * SIDE + 24) * 4, (24 * SIDE + 24) * 4 + 3)];
    expect(middleOf(pageWith({}))).toEqual([255, 0, 0]);
    expect(middleOf([line("floor", [4, 24, 44, 24]), ...pageWith({ hidden: true })])).toEqual(PAPER.slice(0, 3));
  });

  it("보통만 있으면 종이에 바로 그리고, 숨긴 것의 모드 때문에 그림이 달라지지 않는다", () => {
    const elements = [image("base"), image("top")];
    const createElement = vi.spyOn(document, "createElement");
    const plain = previewOf(elements);
    expect(createElement).toHaveBeenCalledOnce();
    expect(previewOf([...elements, image("light", { hidden: true, blendMode: "multiply" })])).toEqual(plain);
    expect(createElement).toHaveBeenCalledTimes(2);
  });

  /** 화면을 다시 그리지 않고, 획만 그린 그림을 바탕과 섞어 견준다. */
  const strokes = {
    "굵은 획": { points: [6, 40, 30, 8, 47, 30], strokeWidth: 9 },
    "종이 밖으로 나간 획": { points: [-20, 10, 70, 30], strokeWidth: 12 },
    "한 점": { points: [20, 20], strokeWidth: 15 },
    "뾰족한 도형": { kind: "star", points: [8, 6, 40, 42], strokeWidth: 4, fill: "#30a0ff" },
    "필압이 있는 획": { points: [6, 6, 20, 30, 40, 12], strokeWidth: 10, pressures: [0.2, 1, 0.4], outlineStroke: { engine: "croquis-capsule-outline" } },
  };
  it.each(Object.entries(strokes))("%s: 획이 닿는 자리를 빠짐없이 섞는다", (_name, shape) => {
    const drawn = { id: "line", type: "draw", kind: "freehand", mode: "pen", stroke: "#c04080", opacity: 0.8, ...shape };
    const [below, alone] = [previewOf([image("base")], { transparent: true }), previewOf([drawn], { transparent: true })];
    const sheet = (data: Uint8ClampedArray) => ({ data, width: SIDE, height: SIDE });
    for (const mode of ["linear-burn", "subtract"].filter(isStudioExtendedBlendModeId)) {
      const wanted = blendExtended(sheet(below), sheet(alone), mode, 1).data;
      // 둥근 가장자리의 옅은 화소는 장의 어디에 그리느냐에 따라 조금 다르다. 잘린 획이면 수십 단계가 다르다.
      expect(Math.max(...studioPixelDifferences(previewOf([image("base"), { ...drawn, blendMode: mode }], { transparent: true }), wanted))).toBeLessThanOrEqual(12);
    }
  });

  it("종이 밖에만 있는 획도 받고, 획이 많아도 장을 획마다 새로 만들지 않는다", () => {
    const line = (index: number) => ({ id: `line-${index}`, type: "draw", kind: "freehand", mode: "pen", points: [index, 4, index + 8, 30], stroke: "#c04080", strokeWidth: 3, blendMode: index % 2 ? "divide" : "screen" });
    const createElement = vi.spyOn(document, "createElement");
    previewOf([image("base"), { ...line(1), points: [-90, -90, -80, -80] }, ...Array.from({ length: 30 }, (_, index) => line(index))]);
    // 보여 줄 캔버스, 종이와 떨어진 그림, 섞기 전에 요소를 그려 두는 장.
    expect(createElement).toHaveBeenCalledTimes(3);
  });

  it("모드가 걸린 레이어를 지우개로 지우면 그 자리에는 종이가 보인다", () => {
    const line = (id: string, points: number[], extra: object = {}) => ({ id, type: "draw", kind: "freehand", mode: "pen", points, stroke: "#ff0000", strokeWidth: 10, opacity: 1, ...extra });
    const elements = [line("ink", [4, 24, 44, 24], { blendMode: "multiply" }), line("eraser", [24, 4, 24, 44], { mode: "eraser", blendMode: "multiply" })];
    const drawn = previewOf(elements);
    const at = (x: number, y: number) => [...drawn.slice((y * SIDE + x) * 4, (y * SIDE + x) * 4 + 4)];
    expect(at(24, 24)).toEqual(PAPER);
    expect(at(10, 24)).toEqual([255, 0, 0, 255]);
  });

  describe("반전", () => {
    const pixel = (data: ArrayLike<number>, index: number) => [data[index * 4]!, data[index * 4 + 1]!, data[index * 4 + 2]!, data[index * 4 + 3]! / 255] as const;
    /** `below` 위에서 `over`의 알파만큼 뒤집힌 색. */
    const flipped = (below: ArrayLike<number>, over: ArrayLike<number>, opacity = 1) => Array.from({ length: SIDE * SIDE }, (_, index) => {
      const [red, green, blue] = pixel(below, index);
      const strength = pixel(over, index)[3] * opacity;
      return [...[red, green, blue].map((color) => strength * (255 - color) + (1 - strength) * color), 255];
    }).flat();
    const [top, light] = [readStudioTestCanvas(pictures.get("top")!), readStudioTestCanvas(pictures.get("light")!)];
    const largest = (actual: ArrayLike<number>, wanted: ArrayLike<number>) => Math.max(...studioPixelDifferences(actual, wanted));

    it("요소와 폴더 모두 종이까지 포함해 보이던 색을 뒤집는다", () => {
      const below = overPaper(onScreen([image("base")]));
      const wanted = flipped(below, top, 0.6);
      expect(largest(previewOf([image("base"), image("top", { opacity: 0.6, blendMode: "invert" })]), wanted)).toBeLessThanOrEqual(3);
      const groups = [folder("flash", { id: "sheet", blendMode: "invert", opacity: 0.6 })];
      expect(largest(previewOf([image("base"), image("top", { groupId: "flash" })], { groups }), wanted)).toBeLessThanOrEqual(3);
    });

    it("폴더 안에서는 종이가 비치지 않아 빈 자리가 흰색이 된다", () => {
      const groups = [folder("paint", { id: "sheet" })];
      const drawn = previewOf([image("top", { groupId: "paint", blendMode: "invert" })], { groups });
      expect(largest(drawn, overPaper(Array.from(top, (value, index) => (index % 4 === 3 ? value : 255))))).toBeLessThanOrEqual(2);
    });

    it("반전 레이어를 지우개로 지워 폴더가 되어도, 겹친 획은 전처럼 두 번 뒤집혀 본래 색이다", () => {
      const lines = [image("top", { groupId: "flash", blendMode: "invert" }), image("light", { groupId: "flash", blendMode: "invert" })];
      const wanted = flipped(flipped(overPaper(onScreen([image("base")])), top), light);
      for (const groups of [[{ id: "flash", name: "효과선" }], [folder("flash", { id: "erase:flash", blendMode: "invert" })]]) {
        expect(largest(previewOf([image("base"), ...lines], { groups }), wanted)).toBeLessThanOrEqual(4);
      }
      // 손으로 만든 반전 폴더는 안에서 겹친 모양을 합쳐 한 번만 뒤집는다.
      const together = top.map((value, index) => (index % 4 === 3 ? 255 - ((255 - value) * (255 - light[index]!)) / 255 : 0));
      const drawn = previewOf([image("base"), ...lines], { groups: [folder("flash", { id: "sheet", blendMode: "invert" })] });
      expect(largest(drawn, flipped(overPaper(onScreen([image("base")])), together))).toBeLessThanOrEqual(3);
    });
  });
  it.each(["tone", "main-line", "ordinary"] as const)("%s: exact live tree and 2D export preview agree on destination-out", (role) => {
    const source = role === "tone" ? `bg3d-lt-artifact://sha256/${"b".repeat(64)}`
      : role === "main-line" ? `studio-opfs-cas:sha256:${"b".repeat(64)}` : "ordinary-native-lookalike";
    const picturesForTest: StudioTestPictures = new Map([
      ["safe-lower", studioTestPicture(SIDE, SIDE, () => [255, 0, 0, 255])],
      [source, studioTestPicture(SIDE, SIDE, () => [0, 0, 255, 255])],
    ]);
    for (const [key, canvas] of picturesForTest) imageCache.set(key, Object.assign(canvas, { complete: true, naturalWidth: SIDE }) as unknown as HTMLImageElement);
    const nativeRole = role === "ordinary" ? "tone" : role;
    const reference = { kind: "bg3d-sixpass-bundle" as const, bundleId: "bundle", renderRevisionId: "revision", manifestHash: `sha256:${"a".repeat(64)}` as const, role: nativeRole, elementId: "native" };
    const top = image("native", { src: source, x: 12, y: 12, width: 24, height: 24, blendMode: "destination-out", groupId: "ordinary-folder",
      bg3dLtBundleReference: reference, bg3dLtBundleId: reference.bundleId, bg3dLtRole: nativeRole, bg3dLtRenderMode: "separated" });
    const elements = [image("safe-lower"), top];
    const groups = [{ id: "ordinary-folder", name: "ordinary pass-through folder" }];
    const live = drawStudioTestPage(elements, picturesForTest, { width: SIDE, height: SIDE, groups });
    const preview = previewOf(elements, { groups, transparent: true });
    const at = (pixels: ArrayLike<number>, x: number, y: number) => Array.from({ length: 4 }, (_, index) => pixels[(y * SIDE + x) * 4 + index]);
    expect(at(live, 4, 4)).toEqual([255, 0, 0, 255]);
    expect(at(live, 20, 20)).toEqual(role === "ordinary" ? [0, 0, 255, 255] : [0, 0, 0, 0]);
    expect(at(preview, 20, 20)).toEqual(at(live, 20, 20));
    expectClose(preview, live);
    expect(top.blendMode).toBe("destination-out");
    expect(top).toMatchObject({ src: source });
    for (const key of picturesForTest.keys()) imageCache.delete(key);
  });

});
