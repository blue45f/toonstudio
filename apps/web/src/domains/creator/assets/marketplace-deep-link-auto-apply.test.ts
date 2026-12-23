import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  applyInstalledStudioCreatorPackNow,
  isDirectlyApplicablePackKind,
  loadOfficialStarterMarketplaceRecordFallback,
} from "./marketplace-deep-link-auto-apply";
import type { StudioCreatorPackDefinition } from "../workspace/creator-pack-catalog";

const mockBrushGetById = vi.fn();
const mockPaletteList = vi.fn();
const mockFilterGetById = vi.fn();

vi.mock("../brush/studio-brush-library-sqlite-repository", () => ({
  openProductBrushLibraryRepository: async () => ({
    repository: { getById: mockBrushGetById },
  }),
}));
vi.mock("../color/palette-sqlite-repository", () => ({
  getProductStudioPaletteSqliteRepository: async () => ({
    list: mockPaletteList,
  }),
}));
vi.mock("../filter/studio-filter-library-sqlite-repository", () => ({
  openProductFilterLibraryRepository: async () => ({
    repository: { getById: mockFilterGetById },
  }),
}));

function stubPack(
  kind: StudioCreatorPackDefinition["resourceKind"],
  packageId: string,
  entryIds: string | readonly string[],
): StudioCreatorPackDefinition {
  const ids = typeof entryIds === "string" ? [entryIds] : entryIds;
  return {
    metadata: {
      id: packageId,
      name: `테스트 ${kind}`,
    } as StudioCreatorPackDefinition["metadata"],
    resourceKind: kind,
    entries: ids.map((id) => ({ id, name: id, kind }) as StudioCreatorPackDefinition["entries"][number]),
    runtimeDescriptor: { engines: ["canvas2d"], budget: { entries: ids.length } },
  };
}

describe("marketplace-deep-link-auto-apply", () => {
  beforeEach(() => {
    mockBrushGetById.mockReset();
    mockPaletteList.mockReset();
    mockFilterGetById.mockReset();
  });

  it("직접 적용 가능한 패키지 종류만 판별한다", () => {
    expect(isDirectlyApplicablePackKind("brush")).toBe(true);
    expect(isDirectlyApplicablePackKind("palette")).toBe(true);
    expect(isDirectlyApplicablePackKind("filter")).toBe(true);
    expect(isDirectlyApplicablePackKind("template")).toBe(false);
    expect(isDirectlyApplicablePackKind("3d-preset")).toBe(false);
    expect(isDirectlyApplicablePackKind("3d-asset")).toBe(false);
  });

  it("설치된 브러시·팔레트·필터를 각각 올바른 스튜디오 액션으로 즉시 적용한다", async () => {
    const applySavedBrush = vi.fn();
    const applyColor = vi.fn();
    const openStudioFilter = vi.fn(async () => undefined);
    const actions = { applySavedBrush, applyColor, openStudioFilter };

    const savedBrush = { id: "creator-pack:pkg-b:b1", name: "리얼 G펜" };
    mockBrushGetById.mockResolvedValueOnce(savedBrush);
    const brushResult = await applyInstalledStudioCreatorPackNow(stubPack("brush", "pkg-b", "b1"), actions);
    expect(brushResult.status).toBe("applied");
    expect(applySavedBrush).toHaveBeenCalledWith(savedBrush);

    mockPaletteList.mockResolvedValueOnce([
      { id: "creator-pack:pkg-p:p1", name: "노을 팔레트", colors: ["#F4A261", "#264653"] },
    ]);
    const paletteResult = await applyInstalledStudioCreatorPackNow(stubPack("palette", "pkg-p", "p1"), actions);
    expect(paletteResult.status).toBe("applied");
    expect(applyColor).toHaveBeenCalledWith("#f4a261", "노을 팔레트");

    mockFilterGetById.mockResolvedValueOnce({
      id: "creator-pack:pkg-f:f1",
      name: "필름 그레인",
      engine: "film-camera-style",
      values: { amount: 72, scale: 88, detail: 124, seed: 1975 },
    });
    const filterResult = await applyInstalledStudioCreatorPackNow(stubPack("filter", "pkg-f", "f1"), actions);
    expect(filterResult.status).toBe("applied");
    expect(openStudioFilter).toHaveBeenCalledWith("film-camera-style", {
      kind: "film-camera-style",
      values: { amount: 72, scale: 88, detail: 124, seed: 1975 },
    });
  });

  it("저장소에 없는 항목은 missing으로 정직하게 보고한다", async () => {
    mockBrushGetById.mockResolvedValueOnce(null);
    const res = await applyInstalledStudioCreatorPackNow(stubPack("brush", "pkg-miss", "b0"), {
      applySavedBrush: vi.fn(),
      applyColor: vi.fn(),
      openStudioFilter: vi.fn(async () => undefined),
    });
    expect(res.status).toBe("missing");
  });

  it("다중 항목 패키지에서 entryId로 지정한 브러시·필터·팔레트 항목을 적용하고 없는 entryId는 첫 항목으로 안전하게 폴백한다", async () => {
    const applySavedBrush = vi.fn();
    const applyColor = vi.fn();
    const openStudioFilter = vi.fn(async () => undefined);
    const actions = { applySavedBrush, applyColor, openStudioFilter };

    const secondBrush = { id: "creator-pack:pkg-multi-b:b2", name: "콘티 2B 연필" };
    mockBrushGetById.mockResolvedValueOnce(secondBrush);
    const brushResult = await applyInstalledStudioCreatorPackNow(
      stubPack("brush", "pkg-multi-b", ["b1", "b2", "b3"]),
      actions,
      { entryId: "b2" },
    );
    expect(brushResult.status).toBe("applied");
    expect(mockBrushGetById).toHaveBeenCalledWith("creator-pack:pkg-multi-b:b2");
    expect(applySavedBrush).toHaveBeenCalledWith(secondBrush);

    const firstBrush = { id: "creator-pack:pkg-multi-b:b1", name: "연재 G펜" };
    mockBrushGetById.mockResolvedValueOnce(firstBrush);
    const fallbackBrushResult = await applyInstalledStudioCreatorPackNow(
      stubPack("brush", "pkg-multi-b", ["b1", "b2"]),
      actions,
      { entryId: "non-existent" },
    );
    expect(fallbackBrushResult.status).toBe("applied");
    expect(mockBrushGetById).toHaveBeenCalledWith("creator-pack:pkg-multi-b:b1");
    expect(applySavedBrush).toHaveBeenCalledWith(firstBrush);

    mockFilterGetById.mockResolvedValueOnce({
      id: "creator-pack:pkg-multi-f:f2",
      name: "야간 듀오톤",
      engine: "duotone",
      values: { shadow: "#172038", highlight: "#f4cf9a" },
    });
    const filterResult = await applyInstalledStudioCreatorPackNow(
      stubPack("filter", "pkg-multi-f", ["f1", "f2"]),
      actions,
      { entryId: "f2" },
    );
    expect(filterResult.status).toBe("applied");
    expect(mockFilterGetById).toHaveBeenCalledWith("creator-pack:pkg-multi-f:f2");
    expect(openStudioFilter).toHaveBeenCalledWith("duotone", {
      kind: "duotone",
      values: { shadow: "#172038", highlight: "#f4cf9a" },
    });

    mockPaletteList.mockResolvedValueOnce([
      { id: "creator-pack:pkg-multi-p:p1", name: "로맨스 팔레트", colors: ["#2F2430", "#F28F9D"] },
      { id: "creator-pack:pkg-multi-p:p2", name: "도시 야간 조명", colors: ["#111827", "#58C8D8"] },
    ]);
    const paletteResult = await applyInstalledStudioCreatorPackNow(
      stubPack("palette", "pkg-multi-p", ["p1", "p2"]),
      actions,
      { entryId: "p2" },
    );
    expect(paletteResult.status).toBe("applied");
    expect(applyColor).toHaveBeenCalledWith("#111827", "도시 야간 조명");
  });

  it("팔레트 스와치 colorHex를 지정하면 대소문자를 무시해 개별 색상을 현재 그리기 색에 바로 적용한다", async () => {
    const applySavedBrush = vi.fn();
    const applyColor = vi.fn();
    const openStudioFilter = vi.fn(async () => undefined);
    const actions = { applySavedBrush, applyColor, openStudioFilter };

    mockPaletteList.mockResolvedValueOnce([
      { id: "creator-pack:pkg-swatch:p1", name: "로맨스 팔레트", colors: ["#2F2430", "#F28F9D"] },
      { id: "creator-pack:pkg-swatch:p2", name: "도시 야간 조명", colors: ["#111827", "#58C8D8", "#F2BD66"] },
    ]);
    const swatchMatchResult = await applyInstalledStudioCreatorPackNow(
      stubPack("palette", "pkg-swatch", ["p1", "p2"]),
      actions,
      { entryId: "p2", colorHex: "#58c8d8" },
    );
    expect(swatchMatchResult).toEqual({
      status: "applied",
      message: "“도시 야간 조명” 팔레트 색상(#58C8D8)을 현재 그리기 색에 바로 적용했어요.",
    });
    expect(applyColor).toHaveBeenCalledWith("#58c8d8", "도시 야간 조명");

    mockPaletteList.mockResolvedValueOnce([
      { id: "creator-pack:pkg-swatch:p2", name: "도시 야간 조명", colors: ["#111827", "#58C8D8"] },
    ]);
    const customValidHexResult = await applyInstalledStudioCreatorPackNow(
      stubPack("palette", "pkg-swatch", ["p1", "p2"]),
      actions,
      { entryId: "p2", colorHex: "#3B82F6" },
    );
    expect(customValidHexResult).toEqual({
      status: "applied",
      message: "“도시 야간 조명” 팔레트 색상(#3B82F6)을 현재 그리기 색에 바로 적용했어요.",
    });
    expect(applyColor).toHaveBeenCalledWith("#3b82f6", "도시 야간 조명");

    mockPaletteList.mockResolvedValueOnce([
      { id: "creator-pack:pkg-swatch:p2", name: "도시 야간 조명", colors: ["#111827", "#58C8D8"] },
    ]);
    const invalidHexFallback = await applyInstalledStudioCreatorPackNow(
      stubPack("palette", "pkg-swatch", ["p1", "p2"]),
      actions,
      { entryId: "p2", colorHex: "not-a-hex" },
    );
    expect(invalidHexFallback.status).toBe("applied");
    expect(invalidHexFallback.message).toContain("첫 색(#111827)");
    expect(applyColor).toHaveBeenCalledWith("#111827", "도시 야간 조명");
  });

  it("공식 스타터 폴백 로더가 실제 스타터 레코드를 반환하고 없는 ID는 null을 반환한다", async () => {
    expect(await loadOfficialStarterMarketplaceRecordFallback("e0000003-0000-4000-8000-000000000001")).not.toBeNull();
    expect(await loadOfficialStarterMarketplaceRecordFallback("00000000-0000-4000-8000-999999999999")).toBeNull();
  });

  it("필터 열기가 false를 반환하면 skipped를 돌려줘 호출부가 기존 오류를 가짜 성공으로 지우지 않게 한다", async () => {
    mockFilterGetById.mockResolvedValueOnce({
      id: "creator-pack:pkg-f-skip:f1",
      name: "필름 그레인",
      engine: "film-camera-style",
      values: { amount: 72 },
    });
    const skipped = await applyInstalledStudioCreatorPackNow(
      stubPack("filter", "pkg-f-skip", "f1"),
      {
        applySavedBrush: vi.fn(),
        applyColor: vi.fn(),
        openStudioFilter: vi.fn(async () => false),
      },
    );
    expect(skipped).toEqual({ status: "skipped", message: "" });

    mockFilterGetById.mockResolvedValueOnce({
      id: "creator-pack:pkg-f-ok:f1",
      name: "필름 그레인",
      engine: "film-camera-style",
      values: { amount: 72 },
    });
    const applied = await applyInstalledStudioCreatorPackNow(
      stubPack("filter", "pkg-f-ok", "f1"),
      {
        applySavedBrush: vi.fn(),
        applyColor: vi.fn(),
        openStudioFilter: vi.fn(async () => true),
      },
    );
    expect(applied.status).toBe("applied");
  });
});
