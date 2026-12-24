import { describe, expect, it, vi } from "vitest";

import { countStudioFillRasterChoices, resolveStudioAdvancedFillEntry } from "../fill/advanced-fill-entry";

import type { DrawEl, El } from "../studio-element-model";
import type { StudioAdvancedFillVectorTargetInput } from "../drawing/vector-fill-reference";

interface RasterCandidate {
  readonly id: string;
  readonly groupId?: string;
  readonly unusableReason?: string;
}

function line(id = "line-1"): DrawEl {
  return {
    id,
    type: "draw",
    kind: "freehand",
    mode: "pen",
    points: [0, 0, 40, 40],
    stroke: "#111111",
    strokeWidth: 4,
  };
}

function vectorInput(elements: readonly El[] = [line()]): StudioAdvancedFillVectorTargetInput {
  return {
    pageId: "page-1",
    width: 800,
    height: 1200,
    elements,
    name: "벡터 채색",
  };
}

function resolve(
  rasterLayers: readonly RasterCandidate[],
  options: {
    readonly selectedRasterId?: string | null;
    readonly elements?: readonly El[];
    readonly layerId?: string | null;
    readonly selectedByArtist?: boolean;
    readonly existingRasterOnly?: boolean;
    readonly unsupportedReason?: (raster: RasterCandidate) => string | null;
  } = {},
) {
  return resolveStudioAdvancedFillEntry({
    selectedRasterId: options.selectedRasterId ?? null,
    rasterLayers,
    getRasterUnsupportedReason:
      options.unsupportedReason ?? ((raster) => raster.unusableReason ?? null),
    vectorInput: vectorInput(options.elements),
    layerId: options.layerId,
    selectedByArtist: options.selectedByArtist,
    existingRasterOnly: options.existingRasterOnly,
  });
}

describe("Studio Advanced Fill entry decision", () => {
  it("prefers the selected eligible raster even when other raster targets exist", () => {
    const decision = resolve([{ id: "image-a" }, { id: "image-b" }], {
      selectedRasterId: "image-b",
    });

    expect(decision).toMatchObject({
      mode: "selected-raster",
      target: { id: "image-b" },
    });
  });

  it("auto-selects exactly one eligible raster and evaluates each target policy once", () => {
    const getRasterUnsupportedReason = vi.fn((raster: RasterCandidate) =>
      raster.unusableReason ?? null);
    const decision = resolve(
      [{ id: "hidden", unusableReason: "숨긴 레이어" }, { id: "editable" }],
      { unsupportedReason: getRasterUnsupportedReason },
    );

    expect(decision).toMatchObject({
      mode: "auto-select-raster",
      target: { id: "editable" },
      ineligibleRasters: [{ raster: { id: "hidden" }, reason: "숨긴 레이어" }],
    });
    expect(getRasterUnsupportedReason).toHaveBeenCalledTimes(2);
  });

  it("requires an explicit choice for multiple eligible rasters before considering vectors", () => {
    const decision = resolve([{ id: "image-a" }, { id: "image-b" }]);

    expect(decision).toMatchObject({
      mode: "ambiguous-raster",
      candidates: [{ id: "image-a" }, { id: "image-b" }],
    });
    expect("target" in decision ? decision.target : null).toBeNull();
  });

  it.each([
    ["hidden", "숨긴 레이어"],
    ["locked", "잠긴 레이어"],
    ["animated", "애니메이션 레이어"],
    ["immutable", "원본 소재는 직접 편집할 수 없음"],
  ])("falls back to visible vectors when the only raster is %s", (id, unusableReason) => {
    const decision = resolve([{ id, unusableReason }]);

    expect(decision).toMatchObject({
      mode: "virtual-vector-fill",
      target: { pageId: "page-1", sourceElementCount: 1 },
      ineligibleRasters: [{ raster: { id }, reason: unusableReason }],
    });
  });

  it("continues the one color layer the bucket made when other images share the page", () => {
    const own = "advanced-fill-vector-page-1";
    expect(resolve([{ id: "photo" }, { id: own }, { id: "sketch" }])).toMatchObject({ mode: "auto-select-raster", target: { id: own } });
    // 작가가 다른 그림을 골랐으면 그 그림에 칠한다. 색 레이어가 둘이면 여전히 물어본다.
    expect(resolve([{ id: "photo" }, { id: own }], { selectedRasterId: "photo" })).toMatchObject({ mode: "selected-raster", target: { id: "photo" } });
    expect(resolve([{ id: "photo" }, { id: own }, { id: `${own}-b` }]).mode).toBe("ambiguous-raster");
  });

  it("returns the vector planner failure when neither eligible rasters nor visible vectors exist", () => {
    const decision = resolve(
      [{ id: "locked", unusableReason: "잠긴 레이어" }],
      { selectedRasterId: "locked", elements: [] },
    );

    expect(decision).toMatchObject({
      mode: "unavailable",
      vectorFailure: { ok: false, code: "no-visible-vector-draw" },
      ineligibleRasters: [{ raster: { id: "locked" }, reason: "잠긴 레이어" }],
    });
  });

  it("does not let a selected ineligible raster outrank another unique eligible target", () => {
    const decision = resolve(
      [
        { id: "selected-hidden", unusableReason: "숨긴 레이어" },
        { id: "editable" },
      ],
      { selectedRasterId: "selected-hidden" },
    );

    expect(decision).toMatchObject({
      mode: "auto-select-raster",
      target: { id: "editable" },
    });
  });
});

describe("Studio Advanced Fill entry for the chosen layer", () => {
  const own = "advanced-fill-vector-page-1";
  const colorInOne = { id: own, groupId: "one" };
  const colorInTwo = { id: `${own}-2`, groupId: "two" };

  it("continues the color layer inside the chosen layer", () => {
    const rasters = [colorInOne, colorInTwo, { id: "photo" }];
    expect(resolve(rasters, { layerId: "one" })).toMatchObject({ mode: "auto-select-raster", target: { id: own } });
    expect(resolve(rasters, { layerId: "two" })).toMatchObject({ mode: "auto-select-raster", target: { id: colorInTwo.id } });
    // 도구가 골라 둔 다른 레이어의 색 레이어는 작가의 선택이 아니다.
    expect(resolve(rasters, { layerId: "two", selectedRasterId: own }))
      .toMatchObject({ mode: "auto-select-raster", target: { id: colorInTwo.id } });
    expect(resolve(rasters, { layerId: "one", selectedRasterId: own }).mode).toBe("selected-raster");
  });

  it("starts a new color layer when only another layer was painted", () => {
    for (const selectedRasterId of [null, own]) {
      expect(resolve([colorInOne, { id: "photo" }], { layerId: "two", selectedRasterId })).toMatchObject({
        mode: "virtual-vector-fill",
        target: { pageId: "page-1", sourceElementCount: 1 },
      });
    }
    // 레이어 밖에 있는 색 레이어와 잠긴 레이어의 색 레이어도 다른 곳에 칠한 색이다.
    expect(resolve([{ id: own }], { layerId: "two" }).mode).toBe("virtual-vector-fill");
    expect(resolve([{ ...colorInOne, unusableReason: "잠긴 레이어" }, { id: "photo" }], { layerId: "two" }).mode)
      .toBe("virtual-vector-fill");
  });

  it("keeps a picture the artist selected, wherever it lies", () => {
    expect(resolve([colorInOne, { id: "photo", groupId: "one" }], { layerId: "two", selectedRasterId: "photo" }))
      .toMatchObject({ mode: "selected-raster", target: { id: "photo" } });
  });

  it("uses the color the artist picked after choosing another layer", () => {
    expect(resolve([colorInOne, colorInTwo], { layerId: "two", selectedRasterId: own, selectedByArtist: true }))
      .toMatchObject({ mode: "selected-raster", target: { id: own } });
  });

  it("lets the lasso eraser change the selected color wherever it lies", () => {
    const erase = { layerId: "two", existingRasterOnly: true };
    expect(resolve([colorInOne], { ...erase, selectedRasterId: own })).toMatchObject({ mode: "selected-raster", target: { id: own } });
    // 지우개는 새 색 레이어를 만들 수 없으므로 있는 그림에서 찾는다.
    expect(resolve([colorInOne], erase)).toMatchObject({ mode: "auto-select-raster", target: { id: own } });
    expect(resolve([colorInOne, { ...colorInTwo, groupId: "three" }], erase).mode).toBe("ambiguous-raster");
    expect(resolve([colorInOne, colorInTwo], { existingRasterOnly: true }).mode).toBe("ambiguous-raster");
  });

  it("continues the topmost color when no layer is chosen and several layers own one", () => {
    // 작품을 다시 열면 고른 레이어가 없다. 레이어마다 색이 있어도 채우기는 켜져야 한다.
    expect(resolve([colorInOne, colorInTwo, { id: "photo" }])).toMatchObject({ mode: "auto-select-raster", target: { id: colorInTwo.id } });
    expect(resolve([colorInOne, { ...colorInTwo, unusableReason: "잠긴 레이어" }])).toMatchObject({ mode: "auto-select-raster", target: { id: own } });
  });

  it("counts the rasters to weigh the same way the tool starts", () => {
    const photos = [{ id: "a", groupId: "two" }, { id: "b", groupId: "two" }];
    for (const [rasters, layerId, existingRasterOnly, count] of [
      [[colorInOne, colorInTwo], "one", false, 1], [[colorInOne, colorInTwo], "three", false, 0],
      [[colorInOne, colorInTwo], null, false, 1], [[colorInOne, colorInTwo], "three", true, 2],
      [[...photos, colorInOne], "two", false, 2], [photos, null, false, 2], [[colorInOne], null, false, 1], [[], "one", false, 0],
    ] as const) {
      expect(countStudioFillRasterChoices<RasterCandidate>({ eligibleRasters: rasters, rasterLayers: rasters, layerId, existingRasterOnly })).toBe(count);
      expect(resolve(rasters, { layerId, existingRasterOnly }).mode)
        .toBe(count === 0 ? "virtual-vector-fill" : count === 1 ? "auto-select-raster" : "ambiguous-raster");
    }
  });

  it("asks only about pictures inside the chosen layer", () => {
    expect(resolve(
      [{ id: "a", groupId: "two" }, { id: "b", groupId: "two" }, { id: "c", groupId: "one" }],
      { layerId: "two" },
    )).toMatchObject({ mode: "ambiguous-raster", candidates: [{ id: "a" }, { id: "b" }] });
    expect(resolve([{ id: "a", groupId: "two" }, colorInTwo, colorInOne], { layerId: "two" }))
      .toMatchObject({ mode: "auto-select-raster", target: { id: colorInTwo.id } });
  });

  it("decides by the whole page when the chosen layer is empty and nothing was painted", () => {
    expect(resolve([{ id: "scan" }], { layerId: "two" })).toMatchObject({ mode: "auto-select-raster", target: { id: "scan" } });
    expect(resolve([{ id: "scan" }, { id: "photo" }], { layerId: "two" }).mode).toBe("ambiguous-raster");
    expect(resolve([], { layerId: "two" }).mode).toBe("virtual-vector-fill");
  });

  it("falls back to the existing color layer when no line art can be planned", () => {
    expect(resolve([colorInOne], { layerId: "two", elements: [] }))
      .toMatchObject({ mode: "auto-select-raster", target: { id: own } });
    expect(resolve([colorInOne], { layerId: "two", elements: [], selectedRasterId: own }).mode).toBe("selected-raster");
    expect(resolve([{ ...colorInOne, unusableReason: "잠긴 레이어" }], { layerId: "two", elements: [] }))
      .toMatchObject({ mode: "unavailable", vectorFailure: { code: "no-visible-vector-draw" } });
  });

  it("keeps the page-wide decision without a chosen layer and checks each raster once", () => {
    expect(resolve([colorInOne, { id: "photo" }], { layerId: null })).toMatchObject({ mode: "auto-select-raster", target: { id: own } });
    expect(resolve([colorInOne, colorInTwo], { selectedRasterId: own }).mode).toBe("selected-raster");
    const unsupportedReason = vi.fn(() => null);
    resolve([colorInOne, colorInTwo, { id: "photo" }], { layerId: "two", selectedRasterId: own, unsupportedReason });
    expect(unsupportedReason).toHaveBeenCalledTimes(3);
  });
});
