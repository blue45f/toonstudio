// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type {
  CreatorMarketplaceResourceKind,
  CreatorMarketplaceResourceRecord,
} from "@/shared/lib/creator-marketplace-resource-contract";
import { CREATOR_MARKETPLACE_STARTER_RECORDS } from "@/shared/lib/creator-marketplace-starter-catalog";

import { resolveMarketTurntableSource } from "../models/market-turntable-source";

import { MarketInteractivePreviewStage } from "./MarketInteractivePreviewStage";
import { MarketQuickPreviewDialog } from "./MarketQuickPreviewDialog";

const turntableStage = { setView: vi.fn(), resize: vi.fn(), dispose: vi.fn() };
vi.mock("../models/market-turntable-renderer", () => ({
  createMarketTurntable: vi.fn(async () => turntableStage),
}));

function createCanvasContext() {
  return {
    arc: vi.fn(),
    beginPath: vi.fn(),
    clearRect: vi.fn(),
    fill: vi.fn(),
    lineTo: vi.fn(),
    moveTo: vi.fn(),
    restore: vi.fn(),
    save: vi.fn(),
    stroke: vi.fn(),
  };
}

function starterRecordByKind(kind: CreatorMarketplaceResourceKind): CreatorMarketplaceResourceRecord {
  const found = CREATOR_MARKETPLACE_STARTER_RECORDS.find((item) => item.kind === kind);
  if (!found) {
    throw new Error(`Starter record missing for kind: ${kind}`);
  }
  return found;
}

beforeEach(() => {
  localStorage.clear();
  const context = createCanvasContext();
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(((contextId: string) => (
    contextId === "2d" ? context as unknown as CanvasRenderingContext2D : null
  )) as typeof HTMLCanvasElement.prototype.getContext);
  HTMLDialogElement.prototype.showModal = vi.fn(function (this: HTMLDialogElement) {
    this.setAttribute("open", "");
  });
  HTMLDialogElement.prototype.close = vi.fn(function (this: HTMLDialogElement) {
    this.removeAttribute("open");
  });
});

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.restoreAllMocks();
});

describe("MarketInteractivePreviewStage", () => {
  it("renders cover mode by default and mounts MarketBrushPreview only after clicking 직접 그어보기", () => {
    const brushRecord = starterRecordByKind("brush");
    render(
      <MarketInteractivePreviewStage
        record={brushRecord}
        cover={<div data-testid="stage-cover">표지 영역</div>}
      />,
    );

    const stage = screen.getByTestId("market-interactive-preview-stage");
    expect(stage.getAttribute("data-preview-mode")).toBe("cover");
    expect(screen.getByTestId("stage-cover")).toBeTruthy();
    expect(screen.queryByRole("application")).toBeNull();

    const coverButton = screen.getByRole("button", { name: "표지 보기" });
    const tryButton = screen.getByRole("button", { name: "직접 그어보기" });
    expect(coverButton.getAttribute("aria-pressed")).toBe("true");
    expect(tryButton.getAttribute("aria-pressed")).toBe("false");
    expect(coverButton.className).toContain("min-h-11");
    expect(tryButton.className).toContain("min-h-11");
    expect(tryButton.className).toContain("[word-break:keep-all]");
    expect(tryButton.className).toContain("motion-reduce:transition-none");

    fireEvent.click(tryButton);
    expect(stage.getAttribute("data-preview-mode")).toBe("interactive");
    expect(screen.queryByTestId("stage-cover")).toBeNull();
    expect(screen.getByRole("application", { name: /브러시 연습 캔버스/u })).toBeTruthy();

    fireEvent.click(coverButton);
    expect(stage.getAttribute("data-preview-mode")).toBe("cover");
    expect(screen.getByTestId("stage-cover")).toBeTruthy();
    expect(screen.queryByRole("application")).toBeNull();
  });

  it("mounts MarketFilterPreview slider when clicking 전후 비교", () => {
    const filterRecord = starterRecordByKind("filter");
    render(
      <MarketInteractivePreviewStage
        record={filterRecord}
        cover={<div data-testid="stage-cover">필터 표지</div>}
      />,
    );

    expect(screen.queryByRole("slider", { name: "필터 전후 비교 슬라이더" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "전후 비교" }));

    expect(screen.getByRole("slider", { name: "필터 전후 비교 슬라이더" })).toBeTruthy();
    expect(screen.queryByTestId("stage-cover")).toBeNull();
  });

  it("mounts MarketPalettePreview swatches when clicking 색상 체험 and forwards buildStudioColorHref", () => {
    const paletteRecord = starterRecordByKind("palette");
    render(
      <MarketInteractivePreviewStage
        record={paletteRecord}
        cover={<div data-testid="stage-cover">팔레트 표지</div>}
        buildStudioColorHref={(hex) => `/studio?installMarketResource=${paletteRecord.id}&installMarketColor=${encodeURIComponent(hex)}`}
      />,
    );

    expect(screen.queryByRole("button", { name: /색상 복사/u })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "색상 체험" }));

    const swatches = screen.getAllByRole("button", { name: /색상 복사/u });
    expect(swatches.length).toBeGreaterThan(0);
    expect(screen.queryByTestId("stage-cover")).toBeNull();

    const drawLink = screen.getByRole("link", { name: "이 색으로 Studio에서 그리기" });
    expect(drawLink.className).toContain("min-h-11");
    expect(drawLink.getAttribute("href")).toContain("installMarketColor=");
  });

  it("mounts MarketTemplatePreview layout when clicking 컷 구성 보기", () => {
    const templateRecord = starterRecordByKind("template");
    render(
      <MarketInteractivePreviewStage
        record={templateRecord}
        cover={<div data-testid="stage-cover">템플릿 표지</div>}
      />,
    );

    expect(screen.queryByRole("region", { name: /템플릿 참고 레이아웃/u })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "컷 구성 보기" }));

    expect(screen.getByRole("region", { name: /템플릿 참고 레이아웃/u })).toBeTruthy();
  });

  it("switches between multiple preview entries and resets mode & entry index when record changes", () => {
    const baseBrush = starterRecordByKind("brush");
    const firstEntry = baseBrush.entries[0];
    if (!firstEntry) throw new Error("Expected at least one brush entry");

    const multiBrush: CreatorMarketplaceResourceRecord = {
      ...baseBrush,
      id: "multi-brush-a",
      entries: [
        { ...firstEntry, id: "brush/first", name: "기본 먹선 펜" },
        { ...firstEntry, id: "brush/second", name: "거친 4B 연필" },
      ],
    };
    const nextBrush: CreatorMarketplaceResourceRecord = {
      ...baseBrush,
      id: "multi-brush-b",
      name: "다른 브러시",
    };

    const { rerender } = render(
      <MarketInteractivePreviewStage
        record={multiBrush}
        cover={<div data-testid="stage-cover">브러시 표지</div>}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "직접 그어보기" }));
    expect(screen.getByRole("application", { name: "기본 먹선 펜 브러시 연습 캔버스" })).toBeTruthy();

    const secondEntryButton = screen.getByRole("button", { name: "거친 4B 연필" });
    expect(secondEntryButton.className).toContain("min-h-11");
    fireEvent.click(secondEntryButton);
    expect(screen.getByRole("application", { name: "거친 4B 연필 브러시 연습 캔버스" })).toBeTruthy();

    rerender(
      <MarketInteractivePreviewStage
        record={nextBrush}
        cover={<div data-testid="stage-cover">브러시 표지</div>}
      />,
    );

    expect(screen.getByTestId("market-interactive-preview-stage").getAttribute("data-preview-mode")).toBe("cover");
    expect(screen.getByTestId("stage-cover")).toBeTruthy();
    expect(screen.queryByRole("application")).toBeNull();

    // Switching back to the original record stays reset to cover and entry index 0.
    rerender(
      <MarketInteractivePreviewStage
        record={multiBrush}
        cover={<div data-testid="stage-cover">브러시 표지</div>}
      />,
    );
    expect(screen.getByTestId("market-interactive-preview-stage").getAttribute("data-preview-mode")).toBe("cover");
    fireEvent.click(screen.getByRole("button", { name: "직접 그어보기" }));
    expect(screen.getByRole("application", { name: "기본 먹선 펜 브러시 연습 캔버스" })).toBeTruthy();
  });

  it("mounts Market2dManuscriptPreview for asset records only after clicking 원고 컷 시험", () => {
    const assetRecord = starterRecordByKind("asset");
    render(
      <MarketInteractivePreviewStage
        record={assetRecord}
        cover={<div data-testid="stage-cover">소재 표지</div>}
      />,
    );

    const stage = screen.getByTestId("market-interactive-preview-stage");
    expect(stage.getAttribute("data-preview-mode")).toBe("cover");
    expect(screen.getByTestId("stage-cover")).toBeTruthy();
    expect(screen.queryByTestId("market-2d-manuscript-preview")).toBeNull();

    const tryButton = screen.getByRole("button", { name: "원고 컷 시험" });
    expect(tryButton.className).toContain("min-h-11");
    fireEvent.click(tryButton);

    expect(stage.getAttribute("data-preview-mode")).toBe("interactive");
    expect(screen.queryByTestId("stage-cover")).toBeNull();
    expect(screen.getByRole("region", { name: `${assetRecord.name} 원고 컷 시험` })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "표지 보기" }));
    expect(screen.getByTestId("stage-cover")).toBeTruthy();
    expect(screen.queryByTestId("market-2d-manuscript-preview")).toBeNull();
  });

  it("shows 3D 회전 보기 for 3d-asset and 3d-preset in compact mode only when a turntable source exists", async () => {
    const turntable3dAsset = CREATOR_MARKETPLACE_STARTER_RECORDS.find(
      (item) => item.kind === "3d-asset" && resolveMarketTurntableSource(item) !== null,
    );
    const turntable3dPreset = CREATOR_MARKETPLACE_STARTER_RECORDS.find(
      (item) => item.kind === "3d-preset" && resolveMarketTurntableSource(item) !== null,
    );
    if (!turntable3dAsset || !turntable3dPreset) {
      throw new Error("Expected starter 3d-asset and 3d-preset with turntable sources");
    }

    // Non-compact (DetailPage) keeps returning cover directly because DetailPage mounts turntable itself.
    const { rerender } = render(
      <MarketInteractivePreviewStage
        record={turntable3dAsset}
        cover={<div data-testid="stage-cover">3D 표지</div>}
      />,
    );
    expect(screen.getByTestId("stage-cover")).toBeTruthy();
    expect(screen.queryByTestId("market-interactive-preview-stage")).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();

    // Compact (Quick Preview) offers 표지 보기 / 3D 회전 보기 toggle and defaults to cover.
    rerender(
      <MarketInteractivePreviewStage
        record={turntable3dAsset}
        cover={<div data-testid="stage-cover">3D 표지</div>}
        compact
      />,
    );
    expect(screen.getByTestId("stage-cover")).toBeTruthy();
    expect(screen.queryByTestId("market-3d-turntable-card")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "3D 회전 보기" }));
    expect(await screen.findByTestId("market-3d-turntable-card")).toBeTruthy();

    // Switching to a 3d-preset resets back to cover mode synchronously and supports 3D 회전 보기.
    rerender(
      <MarketInteractivePreviewStage
        record={turntable3dPreset}
        cover={<div data-testid="stage-cover">3D 프리셋 표지</div>}
        compact
      />,
    );
    expect(screen.getByTestId("market-interactive-preview-stage").getAttribute("data-preview-mode")).toBe("cover");
    expect(screen.getByTestId("stage-cover")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "3D 회전 보기" }));
    expect(await screen.findByTestId("market-3d-turntable-card")).toBeTruthy();
  });

  it("renders cover cleanly with no toggle buttons when an asset or 3D record lacks preview sources", () => {
    const emptyAsset: CreatorMarketplaceResourceRecord = {
      ...starterRecordByKind("asset"),
      id: "asset-without-preview",
      entries: [],
    };
    const builtin3dWithoutTurntable = CREATOR_MARKETPLACE_STARTER_RECORDS.find(
      (item) => item.kind === "3d-asset" && resolveMarketTurntableSource(item) === null,
    );
    if (!builtin3dWithoutTurntable) {
      throw new Error("Expected at least one 3d-asset without turntable source");
    }

    const { rerender } = render(
      <MarketInteractivePreviewStage
        record={emptyAsset}
        cover={<div data-testid="stage-cover">빈 소재 표지</div>}
        compact
      />,
    );

    expect(screen.getByTestId("stage-cover")).toBeTruthy();
    expect(screen.queryByTestId("market-interactive-preview-stage")).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();

    rerender(
      <MarketInteractivePreviewStage
        record={builtin3dWithoutTurntable}
        cover={<div data-testid="stage-cover">3D 표지</div>}
        compact
      />,
    );

    expect(screen.getByTestId("stage-cover")).toBeTruthy();
    expect(screen.queryByTestId("market-interactive-preview-stage")).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("lets users toggle interactive preview directly inside MarketQuickPreviewDialog", () => {
    const brushRecord = starterRecordByKind("brush");
    render(
      <MemoryRouter>
        <MarketQuickPreviewDialog record={brushRecord} onClose={vi.fn()} />
      </MemoryRouter>,
    );

    expect(screen.getByTestId("market-quick-preview-cover")).toBeTruthy();
    expect(screen.queryByRole("application")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "직접 그어보기" }));
    expect(screen.getByRole("application", { name: /브러시 연습 캔버스/u })).toBeTruthy();
    expect(screen.queryByTestId("market-quick-preview-cover")).toBeNull();
  });
});
