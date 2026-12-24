import { describe, expect, it, vi } from "vitest";

import { bindStudioAdvancedFillRun } from "../studio-cuttoon-editor/studio-cuttoon-advanced-fill-run";
import { countStudioFillRasterChoices, resolveStudioAdvancedFillEntry } from "./advanced-fill-entry";
import { DEFAULT_STUDIO_ADVANCED_FILL_SETTINGS } from "./advanced-fill-settings";
import { STUDIO_FILL_LAYER_ID_PREFIX } from "./studio-fill-layer";

import type { El } from "../studio-element-model";

const PAGE = { width: 720, height: 2_400 };
const line = { id: "line", type: "draw", kind: "freehand", mode: "pen", points: [100, 200, 300, 400], stroke: "#111111", strokeWidth: 4 } as El;
/** 채우기가 스스로 만든 페이지 크기의 색 레이어. */
const color = (over: object = {}) => ({ id: `${STUDIO_FILL_LAYER_ID_PREFIX}one`, x: 0, y: 0, ...PAGE, ...over });
const photo = { id: "photo", x: 60, y: 130, width: 600, height: 480 };

type Raster = { readonly id: string; readonly groupId?: string; readonly x: number; readonly y: number; readonly width: number; readonly height: number };
const pick = (rasterLayers: readonly Raster[], options: { readonly selectedRasterId?: string; readonly layerId?: string; readonly selectedByArtist?: boolean; readonly existingRasterOnly?: boolean; readonly page?: typeof PAGE } = {}) => {
  const { page = PAGE, selectedRasterId = null, ...rest } = options;
  const entry = resolveStudioAdvancedFillEntry({ rasterLayers, getRasterUnsupportedReason: () => null, vectorInput: { pageId: "p1", ...page, elements: [line] }, selectedRasterId, ...rest });
  const count = countStudioFillRasterChoices({ eligibleRasters: rasterLayers, rasterLayers, page, layerId: rest.layerId, existingRasterOnly: rest.existingRasterOnly });
  return { mode: entry.mode, target: "target" in entry ? entry.target.id : null, count };
};

describe("페이지를 다 덮지 못하는 색 레이어", () => {
  it("컷과 함께 내려갔거나 페이지가 길어졌으면 새 색 레이어를 만들어 어디든 칠할 수 있게 한다", () => {
    expect(pick([color()])).toEqual({ mode: "auto-select-raster", target: color().id, count: 1 });
    for (const [rasters, page] of [[[color({ y: 240 })], PAGE], [[color()], { ...PAGE, height: 2_720 }]] as const) {
      expect(pick(rasters, { page })).toMatchObject({ mode: "virtual-vector-fill", count: 0 });
      // 방금 칠해서 골라져 있어도 같다.
      expect(pick(rasters, { page, selectedRasterId: color().id })).toMatchObject({ mode: "virtual-vector-fill" });
    }
  });

  it("색 레이어를 잇지 못해도 옆의 사진에 칠하지 않는다", () => {
    expect(pick([photo, color({ y: 240 })])).toMatchObject({ mode: "virtual-vector-fill", count: 0 });
    expect(pick([{ ...photo, groupId: "ink" }, color({ y: 240, groupId: "ink" })], { layerId: "ink" })).toMatchObject({ mode: "virtual-vector-fill", count: 0 });
  });

  it("다 덮는 색 레이어가 따로 있으면 그것을 잇는다", () => {
    const whole = color({ id: `${STUDIO_FILL_LAYER_ID_PREFIX}two` });
    expect(pick([color({ y: 240 }), whole])).toEqual({ mode: "auto-select-raster", target: whole.id, count: 1 });
  });

  it("작가가 직접 고른 레이어와, 있는 그림만 고치는 지우개는 그대로 쓴다", () => {
    expect(pick([color({ y: 240 })], { selectedRasterId: color().id, selectedByArtist: true })).toMatchObject({ mode: "selected-raster" });
    expect(pick([color({ y: 240 })], { existingRasterOnly: true })).toMatchObject({ mode: "auto-select-raster", target: color().id, count: 1 });
  });

  it("채우기를 켜 둔 채 그 밖을 누르면 칠할 수 있는 색 레이어로 바꿔 준다", async () => {
    const tap = async (selected: object, position: { x: number; y: number }) => {
      const setAdvancedFillStatus = vi.fn(), moveAdvancedFillToChosenLayer = vi.fn();
      const run = bindStudioAdvancedFillRun({
        advancedFillAbortRef: { current: null }, advancedFillBusy: false, advancedFillArmed: true, advancedFillRasterArmed: true, selected, activeElementsRef: { current: [selected] },
        advancedFillSettings: DEFAULT_STUDIO_ADVANCED_FILL_SETTINGS, advancedFillRasterLayers: [], setAdvancedFillStatus, moveAdvancedFillToChosenLayer,
      });
      await run(position, selected as Parameters<typeof run>[1]);
      return { moved: moveAdvancedFillToChosenLayer.mock.calls.length, said: setAdvancedFillStatus.mock.calls.length };
    };
    const outside = { x: 300, y: 120 };
    expect(await tap({ type: "image", rotation: 0, src: "asset:color", ...color({ y: 240 }) }, outside)).toEqual({ moved: 1, said: 0 });
    // 작가가 불러온 그림 밖을 누른 것은 전처럼 안내만 한다.
    expect(await tap({ type: "image", rotation: 0, src: "asset:photo", ...photo }, outside)).toEqual({ moved: 0, said: 1 });
  });
});
