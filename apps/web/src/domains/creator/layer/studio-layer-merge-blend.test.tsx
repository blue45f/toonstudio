import { STUDIO_BLEND_MODE_IDS } from "@toonstudio/contracts/studio-blend-mode";
import { describe, expect, it } from "vitest";

import {
  createStudioTestCanvas, drawStudioTestPage, readStudioTestCanvas, studioPixelDifferences, studioRandomBytes, studioTestImage, studioTestPicture,
  type StudioTestPictures,
} from "../__fixtures__/studio-page-pixels.test-support";
import { applyStudioLayerMergePlan, planStudioLayerMergeSelected } from "./studio-layer-merge";
import { bakeStudioMergeComposite } from "./studio-layer-merge-bake";
import { createStudioLayerMergeSources } from "./studio-layer-merge-source";

import type { StudioPixel } from "../__fixtures__/studio-konva-pixels.test-support";
import type { El, ImageEl } from "../studio-element-model";
import type { LayerGroup } from "./layers";
import type { StudioPagePaper } from "./studio-blend-sheet";

/** 반전은 캔버스가 아직 그리지 못해, 화면 대신 식과 견준다. */
const CANVAS_MODES = STUDIO_BLEND_MODE_IDS.filter((mode) => mode !== "invert");
const SIZE = 48;

const byte = studioRandomBytes(11);
const opaque = (): StudioPixel => [byte(), byte(), byte(), 255];
/** 넷에 하나는 불투명하고, 넷에 하나는 비어 있다. */
const mixed = (): StudioPixel => [byte(), byte(), byte(), [255, 0, byte(), byte()][byte() & 3] ?? 0];
const pictures = (): StudioTestPictures => new Map([
  ["floor", studioTestPicture(SIZE, SIZE, opaque)], ["solid", studioTestPicture(SIZE, SIZE, opaque)], ["cover", studioTestPicture(SIZE, SIZE, opaque)],
  ["soft", studioTestPicture(SIZE, SIZE, mixed)], ["veil", studioTestPicture(SIZE, SIZE, mixed)], ["card", studioTestPicture(40, 24, mixed)],
]);
const layer = (src: string, extra: Partial<ImageEl> = {}): El => studioTestImage(`${src}-layer`, { src, width: SIZE, height: SIZE, ...extra });

/** 고른 레이어를 합치고, 합친 그림과 합친 뒤의 페이지를 돌려준다. */
async function merge(
  elements: readonly El[], images: StudioTestPictures, selectedIds = elements.map(({ id }) => id),
  { paper = null, groups = [] }: { readonly paper?: StudioPagePaper | null; readonly groups?: readonly LayerGroup[] } = {},
) {
  const planned = planStudioLayerMergeSelected({ items: elements, selectedIds, groups });
  if (!planned.ok) throw new Error(planned.reason);
  const { plan } = planned;
  let baked: HTMLCanvasElement | undefined;
  const result = await bakeStudioMergeComposite({
    plan, sources: createStudioLayerMergeSources(elements, plan.removeIds, groups), newId: "merged", paper,
    loadImage: async (src) => images.get(src)!,
    createCanvas: createStudioTestCanvas,
    encodePng: async (canvas) => { baked = canvas; return "merged"; },
  });
  if (!result.ok || result.mode !== "raster" || !baked) throw new Error(JSON.stringify(result));
  images.set("merged", baked);
  return { composite: result.composite, canvas: baked, elements: applyStudioLayerMergePlan(elements, plan, result.composite as El) };
}

/** 합치기 전과 뒤의 화면이 얼마나 다른지. */
async function shift(elements: readonly El[], selectedIds?: readonly string[], size = { width: SIZE, height: SIZE }) {
  const images = pictures();
  const before = drawStudioTestPage(elements, images, size);
  const merged = await merge(elements, images, selectedIds && [...selectedIds]);
  return { ...merged, differences: studioPixelDifferences(drawStudioTestPage(merged.elements, images, size), before) };
}

const largest = (differences: readonly number[]) => Math.max(...differences);
/** 반투명한 색은 캔버스가 알파를 곱해 8비트로 쥐므로 식의 문턱에 걸린 화소 몇 개는 갈린다. `strays`는 그런 화소의 비율이다. */
function expectClose(differences: readonly number[], strays = 0.015) {
  expect(differences.reduce((sum, difference) => sum + difference, 0) / differences.length).toBeLessThan(1);
  expect(differences.filter((difference) => difference > 4).length / differences.length).toBeLessThan(strays);
}

describe("그림 레이어 합치기", () => {
  it.each(CANVAS_MODES)("%s: 불투명한 두 장을 합쳐도 화면이 그대로다", async (mode) => {
    const { differences } = await shift([layer("solid"), layer("cover", { blendMode: mode })]);
    // 어두운·밝은 색상은 밝기가 딱 절반에 걸린 화소에서 반올림이 갈릴 수 있다.
    expect(differences.filter((difference) => difference > 1).length).toBeLessThanOrEqual(mode.endsWith("-color") ? 2 : 0);
  });

  it.each(CANVAS_MODES)("%s: 반투명하고 비어 있는 곳, 어긋난 자리, 레이어의 불투명도까지 그대로다", async (mode) => {
    expectClose((await shift([layer("soft"), layer("veil", { blendMode: mode })])).differences);
    const placed = [layer("soft", { x: 3, y: 5, opacity: 0.7 }), layer("veil", { x: 9, y: 2, opacity: 0.6, blendMode: mode })];
    expectClose((await shift(placed, undefined, { width: SIZE + 12, height: SIZE + 8 })).differences);
  });

  it.each(CANVAS_MODES)("%s: 아래 레이어의 모드는 합친 레이어가 이어받는다", async (mode) => {
    const { composite, differences } = await shift([layer("soft", { blendMode: mode }), layer("veil", { blendMode: "multiply" })]);
    expect(composite.blendMode ?? "source-over").toBe(mode);
    expectClose(differences);
  });

  it.each(CANVAS_MODES)("%s: 합치는 레이어가 아래 그림을 가리고 있으면, 그 아래에 그림이 있어도 화면이 그대로다", async (mode) => {
    expectClose((await shift([layer("floor"), layer("solid"), layer("veil", { blendMode: mode })], ["solid-layer", "veil-layer"])).differences);
  });

  it("화면이 보통으로 그리는 이름이 적혀 있으면 보통으로 합친다. 다른 프로그램에서 가져온 그림에는 지우기가 적혀 있을 수 있다", async () => {
    for (const blendMode of ["destination-out", "marker", "normal", "no-such-mode", ""]) {
      expect(largest((await shift([layer("soft"), layer("veil", { blendMode, opacity: 0.6 })])).differences), blendMode).toBeLessThanOrEqual(2);
      if (blendMode === "destination-out") {
        // The ordinary clipped path must not reinterpret imported names as an eraser.
        // Compare identical source bytes, not a second random fixture. Keep the clipping
        // coverage/alpha exact independently of rounding in the two color pipelines.
        const images = pictures();
        const size = { width: SIZE, height: SIZE };
        const ordinary = [layer("soft"), layer("veil", { clipBelow: true })];
        const imported = [layer("soft"), layer("veil", { clipBelow: true, blendMode })];
        const before = drawStudioTestPage(imported, images, size);
        expect(before, blendMode).toEqual(drawStudioTestPage(ordinary, images, size));
        const importedMerge = await merge(imported, images);
        const after = drawStudioTestPage(importedMerge.elements, images, size);
        const ordinaryMerge = await merge(ordinary, images);
        expect(readStudioTestCanvas(importedMerge.canvas), blendMode).toEqual(readStudioTestCanvas(ordinaryMerge.canvas));
        expect(after, blendMode).toEqual(drawStudioTestPage(ordinaryMerge.elements, images, size));
        expect(after.filter((_, index) => index % 4 === 3), blendMode)
          .toEqual(before.filter((_, index) => index % 4 === 3));
        const differences = studioPixelDifferences(after, before);
        expectClose(differences);
        // Clipping temporarily expands straight RGB, restores the base alpha and
        // draws the baked sheet. The editor independently rounds its cached group.
        // Three byte-level round trips can differ by up to three premultiplied
        // color levels (Linux Skia measured 2.7294, browser max 1.9922).
        // This is a per-pixel outer bound in addition to exact alias/alpha and
        // the same average/stray-pixel quality checks as regular clipping.
        expect(largest(differences), blendMode).toBeLessThanOrEqual(3);
      } else {
        expect(largest((await shift([layer("soft"), layer("veil", { clipBelow: true, blendMode })])).differences), blendMode).toBeLessThanOrEqual(2);
      }
      // 한 장으로 합친 묶음에는 지우기도 그대로 걸린다.
      expect(largest((await shift([layer("floor"), layer("soft", { blendMode }), layer("veil", { clipBelow: true })])).differences), blendMode).toBeLessThanOrEqual(2);
    }
  });

  it("여러 장이면 아래부터 차례로, 저마다의 모드로 얹는다", async () => {
    const modes = ["multiply", "linear-light", undefined, "screen", "divide"];
    expectClose((await shift([layer("soft"), ...modes.map((blendMode, index) => layer(index % 2 ? "veil" : "cover", { id: `upper-${index}`, x: index, opacity: 0.5, blendMode }))])).differences);
  });

  it("돌리고 뒤집은 레이어도 화면에 놓인 자리 그대로 합친다", async () => {
    for (const [rotation, box] of [[90, [36, 40, 52, 60]], [180, [20, 36, 68, 52]], [270, [40, 20, 48, 68]], [30, [40, 40, 55, 61]], [-75.5, [40, 21, 54, 67]]] as const) {
      const turned = layer("card", { x: 60, y: 60, width: 40, height: 24, rotation, flipped: true, flippedY: rotation === 30, blendMode: "multiply" });
      const { composite, differences } = await shift([layer("soft", { x: 40, y: 40 }), turned], undefined, { width: 120, height: 120 });
      expect(largest(differences), `${rotation}도`).toBeLessThanOrEqual(2);
      // 돌린 그림은 어차피 다시 찍히므로 페이지의 화소에 맞춰야 한 번만 번진다. 직각이면 빈 줄도 없다.
      expect([composite.x, composite.y, composite.width, composite.height]).toEqual(box);
    }
  });
});

describe("아래에 클리핑한 레이어 합치기", () => {
  it.each(CANVAS_MODES)("%s: 클리핑한 레이어는 기준의 모양 안에만 섞이고, 기준의 투명도는 그대로다", async (mode) => {
    const shaded = [layer("soft", { x: 3, opacity: 0.7 }), layer("veil", { y: 2, opacity: 0.8, clipBelow: true, blendMode: mode })];
    expectClose((await shift(shaded, undefined, { width: SIZE + 4, height: SIZE + 4 })).differences);
    // 기준의 모드는 클리핑한 것까지 다 섞은 한 장에 걸린다. 그 한 장이 합친 그림이다.
    const { composite, differences } = await shift(
      [layer("floor"), layer("soft", { blendMode: mode }), layer("cover", { clipBelow: true, opacity: 0.5 }), layer("veil", { clipBelow: true, blendMode: "multiply" })],
      ["soft-layer", "cover-layer", "veil-layer"],
    );
    expect(composite).toMatchObject({ blendMode: mode });
    expect(composite.clipBelow).toBeUndefined();
    // 섞은 색을 옅은 기준에 담았다가 다시 섞으므로, 비비드 라이트처럼 색을 크게 벌리는 모드에서 갈리는 화소가 조금 더 있다.
    expectClose(differences, 0.03);
  });

  it("다른 레이어 위에 놓인 묶음도, 묶음끼리 이어져도 저마다의 기준으로 자른다", async () => {
    expectClose((await shift([
      layer("floor"), layer("soft", { blendMode: "screen" }), layer("cover", { clipBelow: true, blendMode: "linear-burn" }),
      layer("card", { width: 40, height: 24, blendMode: "divide" }), layer("veil", { clipBelow: true }),
    ])).differences);
  });

  it("클리핑한 레이어끼리 합치면, 합친 레이어도 같은 기준에 클리핑된다", async () => {
    const { composite, differences } = await shift([layer("soft"), layer("cover", { clipBelow: true, opacity: 0.6 }), layer("veil", { clipBelow: true })], ["cover-layer", "veil-layer"]);
    expect(composite).toMatchObject({ clipBelow: true });
    expect(largest(differences)).toBeLessThanOrEqual(2);
  });

  it("자를 기준이 없거나 다른 그룹에 있으면 화면처럼 자르지 않는다", async () => {
    // 합성 폴더 밖에서는 다른 그룹의 클리핑한 레이어가 바로 아래에 있으면 그것이 기준이다.
    const elements = [layer("floor"), layer("soft", { groupId: "a" }), layer("card", { width: 40, height: 24, groupId: "a", clipBelow: true }), layer("cover", { groupId: "b", clipBelow: true })];
    const groups = [{ id: "a", name: "가" }, { id: "b", name: "나" }];
    const images = pictures();
    const before = drawStudioTestPage(elements, images, { width: SIZE, height: SIZE, groups });
    const merged = await merge(elements, images, elements.map(({ id }) => id), { groups });
    expect(largest(studioPixelDifferences(drawStudioTestPage(merged.elements, images, { width: SIZE, height: SIZE, groups }), before))).toBeLessThanOrEqual(2);
    expect(largest((await shift([layer("soft", { clipBelow: true }), layer("veil")])).differences)).toBeLessThanOrEqual(2);
  });
});

describe("반전 레이어 합치기", () => {
  /** 위에서 아래로 번져, 종이를 어긋나게 칠하면 드러난다. */
  const PAPER: StudioPagePaper = { width: SIZE, height: SIZE, bg: "#ffffff", bgGrad: ["#f0c878", "#2850b4"] };
  const paperAt = (index: number, channel: number) => {
    const down = (Math.floor(index / SIZE) + 0.5) / SIZE;
    return [240 - 200 * down, 200 - 120 * down, 120 + 60 * down][channel] ?? 0;
  };

  /**
   * 보통과 반전만 있는 페이지를 식으로 계산한다. 반전은 그 자리에 보이던 색을 알파만큼 뒤집는다. 종이가 없으면 종이가 비치지 않는 폴더의 장이다.
   * 클리핑한 반전은 바로 아래 한 장의 색만 뒤집고, 반전에 클리핑한 것은 보이지 않는다.
   */
  function paintByRule(elements: readonly El[], images: StudioTestPictures, hasPaper: boolean): readonly number[] {
    const page = Array.from({ length: SIZE * SIZE }, (): StudioPixel => [0, 0, 0, 0]);
    const paperOf = (index: number, channel: number) => (hasPaper ? paperAt(index, channel) : 0);
    for (const [order, { src, x: left, y: top, width, height, opacity = 1, blendMode, clipBelow }] of (elements as readonly (El & ImageEl)[]).entries()) {
      if (clipBelow && elements[order - 1]?.blendMode === "invert") continue;
      const data = readStudioTestCanvas(images.get(src)!);
      page.forEach(([red, green, blue, covered], index) => {
        const [x, y] = [(index % SIZE) - left, Math.floor(index / SIZE) - top];
        if (x < 0 || x >= width || y < 0 || y >= height) return;
        const at = (y * width + x) * 4;
        const strength = (data[at + 3]! / 255) * opacity;
        if (clipBelow) {
          const flip = (below: number) => strength * (255 * covered - below) + (1 - strength) * below;
          page[index] = [flip(red), flip(green), flip(blue), covered];
          return;
        }
        const lay = (below: number, channel: number) =>
          strength * (blendMode === "invert" ? 255 - (below + (1 - covered) * paperOf(index, channel)) : data[at + channel]!) + (1 - strength) * below;
        page[index] = [lay(red, 0), lay(green, 1), lay(blue, 2), strength + (1 - strength) * covered];
      });
    }
    return page.flatMap(([red, green, blue, covered], index) => (hasPaper
      ? [...[red, green, blue].map((color, channel) => color + (1 - covered) * paperOf(index, channel)), 255]
      : covered > 0 ? [red / covered, green / covered, blue / covered, covered * 255] : [0, 0, 0, 0]));
  }

  const invert = { blendMode: "invert" };
  const [soft, veil] = [layer("soft", { x: 2, y: 1, opacity: 0.8 }), layer("veil", { x: 5, y: 3, opacity: 0.6 })];
  const [flippingSoft, flippingVeil] = [{ ...soft, ...invert }, { ...veil, ...invert }] as El[];

  it.each([
    { name: "보통 위의 반전", elements: [soft, flippingVeil!], hasPaper: true, kept: undefined },
    { name: "반전 위의 보통", elements: [flippingSoft!, veil], hasPaper: true, kept: undefined },
    { name: "폴더 안에서 보통 위의 반전", elements: [soft, flippingVeil!], hasPaper: false, kept: undefined },
    { name: "폴더 안에서 반전 위의 보통", elements: [flippingSoft!, veil], hasPaper: false, kept: undefined },
    // 반전끼리 합치면 반전으로 남아, 그 아래의 그림도 전과 똑같이 뒤집는다.
    { name: "반전 위의 반전", elements: [flippingSoft!, flippingVeil!], hasPaper: true, kept: "invert" },
    { name: "그림 위에 놓인 반전 두 장", elements: [layer("floor"), flippingSoft!, flippingVeil!], hasPaper: true, kept: "invert" },
    { name: "폴더 안에서 그림 위에 놓인 반전 두 장", elements: [layer("floor"), flippingSoft!, flippingVeil!], hasPaper: false, kept: "invert" },
    { name: "반전에 클리핑한 보통. 반전은 모양만 쓰므로 클리핑한 것은 보이지 않는다", elements: [layer("floor"), flippingSoft!, { ...veil, clipBelow: true }], hasPaper: true, kept: "invert" },
    { name: "보통에 클리핑한 반전. 기준에는 종이가 비치지 않는다", elements: [soft, { ...flippingVeil!, clipBelow: true }], hasPaper: true, kept: undefined },
  ])("$name: 보이던 그림 그대로다", async ({ elements, hasPaper, kept }) => {
    const images = pictures();
    const before = paintByRule(elements, images, hasPaper);
    const merged = await merge(elements, images, ["soft-layer", "veil-layer"], { paper: hasPaper ? PAPER : null });
    expect(merged.composite.blendMode).toBe(kept);
    expect(largest(studioPixelDifferences(paintByRule(merged.elements, images, hasPaper), before))).toBeLessThanOrEqual(3);
  });
});

describe("backdrop-dependent merge safety", () => {
  it.each(["multiply", "source-over"])("keeps originals when %s lower shape and upper blend depend on an unmerged backdrop", async (lowerMode) => {
    const elements = [layer("floor"), layer("soft", { blendMode: lowerMode }), layer("veil", { blendMode: "screen" })];
    const images = pictures();
    const planned = planStudioLayerMergeSelected({ items: elements, selectedIds: ["soft-layer", "veil-layer"] });
    if (!planned.ok) throw new Error(planned.reason);
    const plan = planned.plan;
    let baked: HTMLCanvasElement | undefined;
    const before = drawStudioTestPage(elements, images, { width: SIZE, height: SIZE });
    const result = await bakeStudioMergeComposite({
      plan, sources: createStudioLayerMergeSources(elements, plan.removeIds, []), newId: "merged",
      loadImage: async (src) => images.get(src)!, createCanvas: createStudioTestCanvas,
      encodePng: async (canvas) => { baked = canvas; return "merged"; },
    });
    if (result.ok && result.mode === "raster" && baked) {
      images.set("merged", baked);
      const after = drawStudioTestPage(applyStudioLayerMergePlan(elements, plan, result.composite as El), images, { width: SIZE, height: SIZE });
      expect(largest(studioPixelDifferences(after, before)), "destructive merge must preserve the visible backdrop").toBeLessThanOrEqual(4);
    }
    expect(result.ok).toBe(false);
    expect(baked).toBeUndefined();
    expect(drawStudioTestPage(elements, images, { width: SIZE, height: SIZE })).toEqual(before);
  });

  it("does not clip an unclipped upper layer to the excluded lower clipping base", async () => {
    const elements = [layer("card", { width: 40, height: 24 }), layer("soft", { clipBelow: true }), layer("veil")];
    const images = pictures();
    const planned = planStudioLayerMergeSelected({ items: elements, selectedIds: ["soft-layer", "veil-layer"] });
    if (!planned.ok) throw new Error(planned.reason);
    let baked: HTMLCanvasElement | undefined;
    const before = drawStudioTestPage(elements, images, { width: SIZE, height: SIZE });
    const result = await bakeStudioMergeComposite({
      plan: planned.plan, sources: createStudioLayerMergeSources(elements, planned.plan.removeIds, []), newId: "merged",
      loadImage: async (src) => images.get(src)!, createCanvas: createStudioTestCanvas,
      encodePng: async (canvas) => { baked = canvas; return "merged"; },
    });
    if (result.ok && result.mode === "raster" && baked) {
      images.set("merged", baked);
      const after = drawStudioTestPage(applyStudioLayerMergePlan(elements, planned.plan, result.composite as El), images, { width: SIZE, height: SIZE });
      expect(largest(studioPixelDifferences(after, before))).toBeLessThanOrEqual(4);
    }
    expect(result.ok).toBe(false);
    expect(baked).toBeUndefined();
  });

  it("refuses to turn a destination-out clip-run into an ordinary opaque image", async () => {
    const elements = [layer("floor"), layer("soft", { blendMode: "destination-out" }), layer("veil", { clipBelow: true })];
    const images = pictures();
    const planned = planStudioLayerMergeSelected({ items: elements, selectedIds: ["soft-layer", "veil-layer"] });
    if (!planned.ok) throw new Error(planned.reason);
    const before = drawStudioTestPage(elements, images, { width: SIZE, height: SIZE });
    let baked: HTMLCanvasElement | undefined;
    const result = await bakeStudioMergeComposite({
      plan: planned.plan, sources: createStudioLayerMergeSources(elements, planned.plan.removeIds, []), newId: "merged",
      loadImage: async (src) => images.get(src)!, createCanvas: createStudioTestCanvas,
      encodePng: async (canvas) => { baked = canvas; return "merged"; },
    });
    if (result.ok && result.mode === "raster" && baked) {
      images.set("merged", baked);
      const after = drawStudioTestPage(applyStudioLayerMergePlan(elements, planned.plan, result.composite as El), images, { width: SIZE, height: SIZE });
      expect(largest(studioPixelDifferences(after, before))).toBeLessThanOrEqual(4);
    }
    expect(result.ok).toBe(false);
    expect(baked).toBeUndefined();
  });

});
