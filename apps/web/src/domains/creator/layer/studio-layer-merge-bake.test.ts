import { describe, expect, it } from "vitest";

import { createStudioTestCanvas, readStudioTestCanvas, studioTestPicture } from "../__fixtures__/studio-page-pixels.test-support";
import { applyStudioLayerMergePlan, planStudioLayerMergeDown, type StudioLayerMergePlan } from "./studio-layer-merge";
import {
  bakeStudioMergeComposite,
  planStudioMergeBakeMode,
  studioMergeSourcesAreRasterizable,
  type StudioMergeBakeImageSource,
} from "./studio-layer-merge-bake";

const sources: StudioMergeBakeImageSource[] = [
  { id: "a", type: "image", src: "data:a", x: 0, y: 0, width: 10, height: 10 },
  { id: "b", type: "image", src: "data:b", x: 5, y: 5, width: 10, height: 10 },
];
const items = [{ id: "a", type: "image", name: "바탕" }, { id: "b", type: "image", name: "색" }];

function plan(): StudioLayerMergePlan {
  const planned = planStudioLayerMergeDown({ items, selectedId: "b" });
  if (!planned.ok) throw new Error(planned.reason);
  return planned.plan;
}

type BakeInput = Parameters<typeof bakeStudioMergeComposite>[0];
const bake = (overrides: Partial<BakeInput> = {}) => bakeStudioMergeComposite({
  plan: plan(), sources, newId: "merged", createCanvas: createStudioTestCanvas,
  loadImage: async (src) => studioTestPicture(10, 10, () => (src === "data:a" ? [255, 0, 0, 255] : [0, 0, 255, 255])),
  encodePng: async (canvas) => `data:image/png;base64,${canvas.width}x${canvas.height}`,
  ...overrides,
});

describe("studio layer merge bake", () => {
  it("detects rasterizable image-only sources", () => {
    expect(studioMergeSourcesAreRasterizable(sources)).toBe(true);
    expect(planStudioMergeBakeMode(sources)).toEqual({ mode: "raster" });
    expect(
      planStudioMergeBakeMode([
        ...sources,
        { id: "c", type: "draw", x: 0, y: 0, width: 1, height: 1 },
      ]).mode
    ).toBe("group");
  });

  it("bakes the union of the sources in stacking order, whatever order the sources come in", async () => {
    let drawn: Uint8ClampedArray | undefined;
    const baked = await bake({
      sources: sources.toReversed(),
      encodePng: async (canvas) => { drawn = readStudioTestCanvas(canvas); return "data:image/png;base64,merged"; },
    });
    expect(baked).toEqual({
      ok: true, mode: "raster",
      composite: { id: "merged", type: "image", src: "data:image/png;base64,merged", x: 0, y: 0, width: 15, height: 15, rotation: 0, name: "색 병합", opacity: 1 },
    });
    const at = (x: number, y: number) => [...(drawn ?? []).slice((y * 15 + x) * 4, (y * 15 + x) * 4 + 4)];
    expect([at(2, 2), at(7, 7), at(12, 12), at(12, 2)]).toEqual([[255, 0, 0, 255], [0, 0, 255, 255], [0, 0, 255, 255], [0, 0, 0, 0]]);
    if (!baked.ok || baked.mode !== "raster") return;
    expect(applyStudioLayerMergePlan(items, plan(), baked.composite).map((item) => item.id)).toEqual(["merged"]);
  });

  it("lays only the upper layer with the chosen mode and strength; an inverting layer below keeps its own", async () => {
    let drawn: Uint8ClampedArray | undefined;
    const baked = await bake({
      sources: [{ ...sources[0]!, blendMode: "invert" }, { ...sources[1]!, blendMode: "multiply" }],
      upperBlend: { mode: "linear-dodge", opacity: 0.5 }, paper: { width: 15, height: 15, bg: "#ffffff" },
      encodePng: async (canvas) => { drawn = readStudioTestCanvas(canvas); return "merged"; },
    });
    expect(baked).toMatchObject({ ok: true, mode: "raster", composite: { name: "확장 블렌드 선형 닷지(더하기)" } });
    const at = (x: number, y: number) => [...(drawn ?? []).slice((y * 15 + x) * 4, (y * 15 + x) * 4 + 4)];
    // 흰 종이가 뒤집힌 검정, 거기에 절반만 더한 파랑, 파랑만 있는 자리.
    expect([at(2, 2), at(7, 7), at(12, 12)]).toEqual([[0, 0, 0, 255], [0, 0, 128, 255], [0, 0, 255, 128]]);
  });

  it("reuses its sheets however many layers it bakes", async () => {
    const many = Array.from({ length: 9 }, (_, index) => ({ ...sources[index % 2]!, id: `layer-${index}`, blendMode: "multiply", ...(index % 3 === 1 ? { clipBelow: true, clipBase: `layer-${index - 1}` } : {}) }));
    let created = 0;
    const baked = await bake({
      sources: many, plan: { ...plan(), sources: many.map(({ id }, zIndex) => ({ id, zIndex })) },
      createCanvas: (width, height) => { created += 1; return createStudioTestCanvas(width, height); },
    });
    expect(baked).toMatchObject({ ok: true, mode: "raster" });
    // 합친 그림, 묶음을 섞는 장, 레이어를 홀로 그리는 장.
    expect(created).toBe(3);
  });

  it.each([`bg3d-lt-artifact://sha256/${"c".repeat(64)}`, `studio-opfs-cas:sha256:${"d".repeat(64)}`])("refuses reserved native source %s before any decode", async (src) => {
    let decoded = false;
    let encoded = false;
    const result = await bake({
      sources: [sources[0]!, { ...sources[1]!, src, blendMode: "destination-out" }],
      loadImage: async () => { decoded = true; return studioTestPicture(1, 1, () => [1, 2, 3, 255]); },
      encodePng: async () => { encoded = true; return "merged"; },
    });
    expect(result.ok).toBe(false);
    expect([decoded, encoded]).toEqual([false, false]);
  });

  it("rejects an oversized union before any source decode or canvas allocation", async () => {
    let loaded = 0;
    let allocated = 0;
    const result = await bake({
      sources: [{ ...sources[0]!, width: 100_000 }, sources[1]!],
      loadImage: async () => { loaded += 1; return studioTestPicture(1, 1, () => [1, 2, 3, 255]); },
      createCanvas: (width, height) => { allocated += 1; return createStudioTestCanvas(width, height); },
    });
    expect(result.ok).toBe(false);
    expect([loaded, allocated]).toEqual([0, 0]);
  });

  it("decodes source images in sequence, not an unbounded concurrent batch", async () => {
    let active = 0;
    let peak = 0;
    await bake({ loadImage: async () => {
      active += 1;
      peak = Math.max(peak, active);
      await Promise.resolve();
      active -= 1;
      return studioTestPicture(1, 1, () => [1, 2, 3, 255]);
    } });
    expect(peak).toBe(1);
  });

  it("leaves mixed sources to a group and reports what it could not read, draw or encode", async () => {
    const failed = async (): Promise<never> => { throw new Error("막힘"); };
    expect(await bake({ sources: [sources[0]!, { ...sources[1]!, type: "draw" }] })).toMatchObject({ ok: true, mode: "group" });
    expect(await bake({ plan: { ...plan(), sources: [{ id: "a", zIndex: 0 }] } })).toEqual({ ok: false, reason: "병합할 이미지 소스가 부족해요." });
    expect(await bake({ loadImage: failed })).toEqual({ ok: false, reason: "이미지 소스를 불러오지 못했어요." });
    expect(await bake({ createCanvas: () => { throw new RangeError("너무 커요."); } })).toEqual({ ok: false, reason: "병합 이미지를 인코딩하지 못했어요." });
    expect(await bake({ encodePng: failed })).toEqual({ ok: false, reason: "병합 이미지를 인코딩하지 못했어요." });
  });
});
