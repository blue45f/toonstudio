// @vitest-environment jsdom

import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import { listStudioBrushTrayItems } from "../workspace/creative-ux";

import {
  filterStudioBrushCatalogItems,
  STUDIO_ALL_BRUSH_CATALOG_ITEMS,
  STUDIO_DEFAULT_QUALITY_PAINT_BRUSH_CATALOG_ITEMS,
  STUDIO_LISTED_ALL_BRUSH_CATALOG_ITEMS,
  STUDIO_BRUSH_LIBRARY_COUNTS,
  STUDIO_LIBRARY_PAINT_BRUSH_CATALOG_ITEMS,
  STUDIO_CORE_BRUSH_CATALOG_ITEMS,
  STUDIO_PRO_BRUSH_CATALOG_ITEMS,
} from "./studio-brush-catalog";
import * as brushCatalogModule from "./studio-brush-catalog";
import { loadStudioBrushCatalogItemById } from "./studio-brush-catalog-loader";
import { isStudioBrushMaterialGroup } from "./studio-brush-material-group";
import { STUDIO_BRUSH_CUSTOM_TIP_ALPHA_MAP_MAX_SIZE } from "./studio-brush-tip-stamp";
import { STUDIO_BRUSH_LIBRARY_TABS } from "./studio-draw-ux";
import {
  LargeBrushPreview,
  StudioBrushCatalogPortal,
  StudioBrushLibrarySheet,
} from "./StudioBrushLibrarySheet";

import type { StudioBrushTrayItem } from "../workspace/creative-ux";

// 가상화는 별도 테스트에서 검증한다. 상호작용 테스트는 전체 행을 렌더하는
// no-op virtualizer로 실행해 기존 선택/키보드/즐겨찾기 계약을 그대로 둔다.
vi.mock("@tanstack/react-virtual", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@tanstack/react-virtual")>();
  return {
    ...actual,
    useVirtualizer: (options: { count: number }) => {
      const items = Array.from({ length: options.count }, (_, index) => ({
        key: index,
        index,
        start: index * 100,
        end: (index + 1) * 100,
        size: 100,
        lane: 0,
      }));
      return {
        getVirtualItems: () => items,
        getTotalSize: () => options.count * 100,
        scrollToIndex: vi.fn(),
        scrollToOffset: vi.fn(),
        measureElement: vi.fn(),
        options,
      };
    },
  };
});

// 가상 격자의 열 수는 스크롤포트 너비에서 나온다. ResizeObserver와 clientWidth를
// 스텁해 반응형 리사이즈를 시뮬레이션한다.
function stubScrollportWidth(initialWidth: number) {
  let width = initialWidth;
  const callbacks = new Set<() => void>();
  vi.stubGlobal(
    "ResizeObserver",
    class {
      private callback: () => void;
      constructor(callback: () => void) {
        this.callback = callback;
      }
      observe() {
        callbacks.add(this.callback);
      }
      unobserve() {
        callbacks.delete(this.callback);
      }
      disconnect() {
        callbacks.delete(this.callback);
      }
    },
  );
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(
    function (this: HTMLElement) {
      return this.hasAttribute("data-studio-brush-catalog-scrollport") ? width : 0;
    },
  );
  return {
    resize(nextWidth: number) {
      act(() => {
        width = nextWidth;
        callbacks.forEach((callback) => callback());
      });
    },
  };
}


const catalog = new Map(listStudioBrushTrayItems("all").map((item) => [item.id, item]));
const beginnerCatalogItems = filterStudioBrushCatalogItems({
  operation: "paint",
  category: "beginner",
  query: "",
  favoriteIds: [],
  recentIds: [],
});
const beginnerCatalogCount = beginnerCatalogItems.length;
// The drawer's own header counts what it can OFFER, not what is registered — quarantined ids are
// registered but unreachable, so the listed paint inventory is the honest number.
const paintCatalogCount = STUDIO_LIBRARY_PAINT_BRUSH_CATALOG_ITEMS.length;
const nextGenCatalogCount = STUDIO_BRUSH_LIBRARY_COUNTS.v6;
const qualityPaintCatalogCount = STUDIO_DEFAULT_QUALITY_PAINT_BRUSH_CATALOG_ITEMS.length;

// 재질 탭은 티어 탭을 대체한다. 개수를 하드코딩하면 재질이 늘 때마다 테스트가 거짓말을 하므로
// 탭 매니페스트에서 파생한다.
const libraryTabCount = STUDIO_BRUSH_LIBRARY_TABS.length;
const materialTabCount = STUDIO_BRUSH_LIBRARY_TABS.filter(
  (chip) => isStudioBrushMaterialGroup(chip.id),
).length;
// 점진 로딩 검증은 명시적인 전체 탭이 맡는다. 모든 탭은 같은 비검역 인벤토리를
// 재질/개인 상태로 투영하고, 전체 탭은 품질 대표를 먼저 둔 뒤 48개씩 점진 노출한다.
const EXHAUSTIVE_TAB_LABEL = "전체";
const exhaustiveCatalogItems = filterStudioBrushCatalogItems({
  operation: "paint",
  category: "all",
  query: "",
  includeV6: true,
});
const exhaustiveCatalogCount = exhaustiveCatalogItems.length;
const exhaustiveProCount = exhaustiveCatalogItems
  .filter((item) => item.source === "pro" && !item.id.startsWith("v6:")).length;
const exhaustiveNextGenCount = exhaustiveCatalogItems
  .filter((item) => item.id.startsWith("v6:")).length;
// Synthetic inventories exercise pagination independently of the shipped selectable inventory.
const LARGE_CATALOG_FIXTURE_COUNT = 123;
function installLargeCatalogFixture(): void {
  const items = Array.from({ length: LARGE_CATALOG_FIXTURE_COUNT }, (_, index) => ({
    ...exhaustiveCatalogItems[index % exhaustiveCatalogItems.length]!,
    source: "core" as const,
    id: `synthetic-brush-${index}`,
    name: `synthetic brush ${index}`,
  }));
  vi.spyOn(brushCatalogModule, "filterStudioBrushCatalogItems").mockImplementation((options = {}) =>
    options.query ? items.slice(0, 71) : items,
  );
}
const sheetSource = readFileSync(
  resolve(process.cwd(), "apps/web/src/domains/creator/brush/StudioBrushLibrarySheet.tsx"),
  "utf8"
);
const selectionSource = readFileSync(
  resolve(process.cwd(), "apps/web/src/domains/creator/brush/studio-brush-selection.ts"),
  "utf8"
);

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function brush(id: string): StudioBrushTrayItem {
  const item = catalog.get(id);
  if (!item) throw new Error(`Missing brush fixture: ${id}`);
  return item;
}

function catalogBrush(id: string): StudioBrushTrayItem {
  const item = STUDIO_ALL_BRUSH_CATALOG_ITEMS.find((candidate) => candidate.id === id);
  if (!item) throw new Error(`Missing extended brush fixture: ${id}`);
  return item;
}

function renderSheet(overrides: Partial<Parameters<typeof StudioBrushLibrarySheet>[0]> = {}): string {
  return renderToStaticMarkup(
    <StudioBrushLibrarySheet
      open
      activeBrushId="pen"
      onClose={vi.fn()}
      onSelect={vi.fn()}
      {...overrides}
    />
  );
}

describe("StudioBrushLibrarySheet", () => {
  it("does not render the catalog while closed", () => {
    expect(renderSheet({ open: false })).toBe("");
  });

  it("separates the full built-in catalogue from quick sub-tools and saved brushes", () => {
    const html = renderSheet();

    expect(html).toContain('data-studio-brush-catalog="built-in"');
    expect(html).toContain('data-studio-brush-surface-role="full-catalog-management"');
    expect(html).toContain("브러시 전체 라이브러리");
    expect(html).toContain(
      `브러시 ${paintCatalogCount}종 · 물리 재료 ${nextGenCatalogCount}종 · `
        + `품질 검증 ${qualityPaintCatalogCount}종 우선 · `
        + `재질 ${materialTabCount}갈래`,
    );
    expect(html).toContain('aria-label="브러시 전체 라이브러리 닫기"');
    expect(html).toContain('data-studio-brush-library-close="true"');
    expect(html).not.toContain('data-studio-brush-surface-role="quick-subtools"');
  });

  it("separates erasers into the shared picker and selects a stable eraser preset", async () => {
    const onSelect = vi.fn();
    const onClose = vi.fn();
    render(
      <StudioBrushLibrarySheet
        open
        operation="erase"
        activeBrushId="kneaded-eraser"
        onClose={onClose}
        onSelect={onSelect}
      />
    );

    expect(screen.getByRole("dialog", { name: "지우개 선택" })).toBeTruthy();
    expect(screen.getByRole("group", { name: "지우개 종류 선택" })).toBeTruthy();
    expect(screen.getByRole("button", { name: /일반 지우개, 100% 지움/u })).toBeTruthy();
    expect(screen.getByRole("button", { name: /떡지우개, 38% 지움/u, pressed: true })).toBeTruthy();
    expect(screen.queryByRole("group", { name: "벡터 교차점 지우개 방식" })).toBeNull();
    expect(screen.queryByRole("button", { name: /획 전체 지우기|교점까지 지우기/u })).toBeNull();
    expect(screen.queryByRole("button", { name: "매끈한 펜 선택" })).toBeNull();
    expect(screen.queryByRole("group", { name: "브러시 표시 방식" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: /일반 지우개, 100% 지움/u }));
    await waitFor(() => expect(onSelect).toHaveBeenCalledOnce());
    expect(onSelect.mock.calls[0]?.[0]).toMatchObject({
      operation: "erase",
      runtimeBrushId: "standard-eraser",
      catalogId: "standard-eraser",
      defaultWidth: 20,
      defaultOpacity: 1,
    });
    expect(onClose).toHaveBeenCalledWith("selection");
  });

  it(`keeps the unique ${STUDIO_ALL_BRUSH_CATALOG_ITEMS.length}-entry internal renderer registry while keeping the procedural runtime lazy`, () => {
    const coreItems = STUDIO_ALL_BRUSH_CATALOG_ITEMS.filter((item) => item.source === "core");
    const proItems = STUDIO_ALL_BRUSH_CATALOG_ITEMS.filter((item) => item.source === "pro");

    expect(coreItems).toEqual(STUDIO_CORE_BRUSH_CATALOG_ITEMS);
    expect(proItems).toEqual(STUDIO_PRO_BRUSH_CATALOG_ITEMS);
    expect(STUDIO_ALL_BRUSH_CATALOG_ITEMS).toEqual([
      ...STUDIO_CORE_BRUSH_CATALOG_ITEMS,
      ...STUDIO_PRO_BRUSH_CATALOG_ITEMS,
    ]);
    expect(new Set(STUDIO_ALL_BRUSH_CATALOG_ITEMS.map((item) => item.id))).toHaveProperty(
      "size",
      STUDIO_ALL_BRUSH_CATALOG_ITEMS.length
    );
    expect(selectionSource).toContain('import("./studio-brush-pack-runtime")');
    expect(sheetSource).toContain("materializeStudioBrushCatalogSelection");
    expect(sheetSource).not.toContain('import("./studio-brush-pack-runtime")');
    expect(sheetSource).not.toMatch(/from\s+["']\.\/studio-brush-pack-runtime["']/);
  });

  it("provides one controlled Portal host for desktop and mobile triggers", () => {
    expect(sheetSource.match(/createPortal\(/g)).toHaveLength(1);
    expect(sheetSource).toContain('type StudioBrushCatalogPlacement = "desktop-dock" | "mobile-sheet"');
    expect(sheetSource).toContain('data-studio-brush-catalog-session="true"');
    expect(sheetSource).toContain("triggerElement");
  });

  it("keeps mobile outside-pointer dismissal while desktop becomes a persistent comparison window", () => {
    expect(sheetSource).toContain('onClose("outside-pointer")');
    expect(sheetSource).toContain('onClose("escape")');
    expect(sheetSource).toContain('if (closeOnSelection) onClose("selection")');
    expect(sheetSource).toContain("dismissOnOutsidePointer={!desktop}");
    expect(sheetSource).toContain("closeOnSelection={!desktop}");
    expect(sheetSource).toContain("StudioFloatingSurface");
    expect(sheetSource).toContain("useStudioFloatingSurfaceLayout");
  });

  it("keeps catalog search, tabs, close, and favorites at 44px touch density", () => {
    const html = renderSheet({ onToggleFavorite: vi.fn() });

    const dom = new DOMParser().parseFromString(html, "text/html");
    expect(dom.querySelector('[data-studio-brush-library-close]')?.classList.contains("size-11")).toBe(true);
    expect(dom.querySelector('[data-studio-brush-favorite="pen"]')?.classList.contains("size-11")).toBe(true);
    expect(dom.querySelector('input[type="search"]')?.classList.contains("min-h-11")).toBe(true);
    const tabs = [...dom.querySelectorAll('[role="tab"]')];
    expect(tabs.length).toBeGreaterThan(0);
    for (const tab of tabs) {
      expect(tab.classList.contains("min-h-11") && tab.classList.contains("min-w-11")).toBe(true);
    }
    expect(html).toContain('role="group" aria-label="브러시 표시 방식"');
    expect(html).toContain('data-studio-brush-view-option="stroke"');
    expect(html).toContain('data-studio-brush-view-option="tile"');
    expect(html).toContain('data-studio-brush-view-option="text"');
  });

  it("compacts fixed chrome without shrinking 44px controls or the brush scrollport", () => {
    const html = renderSheet({ compact: true, onToggleFavorite: vi.fn() });

    expect(html).toContain('data-studio-brush-compact="true"');
    expect(html).toContain('data-studio-brush-catalog-header="true"');
    expect(html).toContain('data-studio-brush-catalog-controls="true"');
    expect(html).toContain('data-studio-brush-catalog-tabs="true"');
    expect(html).toContain('data-studio-brush-catalog-scrollport="true"');
    expect(html).toContain('data-studio-brush-catalog-reset="true"');
    expect(html).toContain("min-h-16 p-1");
    expect(html).toContain('aria-label="브러시 필터와 표시 방식"');
    expect(html).toContain("min-h-11 min-w-11");
    expect(html).toContain("shrink-0 border-t");
    expect(sheetSource).toContain(
      'sticky ? "sticky top-0 z-20" : "relative z-0"',
    );
    expect(sheetSource).toContain("sticky={false}");
    expect(sheetSource.match(/if \(embedded\) setFocusedBrushId\(item\.id\)/g)).toHaveLength(2);
    expect(html).toContain('data-studio-brush-stroke-details="true"');
    expect(html).toContain('<details data-studio-brush-info="true"');
  });

  it("keeps the compact fallback available for a genuinely short viewport", () => {
    const html = renderSheet();

    expect(html).toContain("[@media(max-height:32rem)]:min-h-16");
    expect(html).toContain("[@media(max-height:32rem)]:flex");
    expect(html).toContain("[@media(max-height:32rem)]:sr-only");
    expect(html).toContain("[@media(max-height:32rem)]:py-0");
  });

  it("forces the compact mobile layout while a software keyboard occludes the viewport", () => {
    render(
      <StudioBrushCatalogPortal
        open
        placement="mobile-sheet"
        triggerElement={null}
        activeBrushId="pen"
        mobileKeyboardInset={180.4}
        onClose={vi.fn()}
        onSelect={vi.fn()}
        onToggleFavorite={vi.fn()}
      />
    );

    const dialog = screen.getByRole("dialog", { name: "브러시 전체 라이브러리" });
    expect(dialog.dataset.studioBrushCompact).toBe("true");
    expect(dialog.style.bottom).toContain("180px");
    expect(
      dialog.querySelector<HTMLElement>("[data-studio-brush-catalog-scrollport]")?.className
    ).toContain("min-h-16");
    expect(
      dialog.querySelector<HTMLElement>("[data-studio-brush-catalog-reset]")
    ).toBeTruthy();
  });

  it("switches between CLIP-style stroke, small-tile, and text views without changing results", () => {
    const { container } = render(
      <StudioBrushLibrarySheet
        open
        activeBrushId="pen"
        onClose={vi.fn()}
        onSelect={vi.fn()}
        onToggleFavorite={vi.fn()}
      />
    );

    const viewGrid = () =>
      container.querySelector<HTMLElement>("[data-virtualized-brush-grid]");
    expect(viewGrid()?.dataset.studioBrushView).toBe("stroke");
    expect(screen.getByRole("button", { name: "획 미리보기" }).getAttribute("aria-pressed"))
      .toBe("true");
    expect(container.querySelector('[data-studio-brush-preview-density="stroke"]')).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "작은 타일" }));
    expect(viewGrid()?.dataset.studioBrushView).toBe("tile");
    expect(viewGrid()?.dataset.virtualizedBrushColumns).toBe("3");
    expect(screen.getByRole("button", { name: "작은 타일" }).getAttribute("aria-pressed"))
      .toBe("true");
    expect(container.querySelector('[data-studio-brush-preview-density="tile"]')).toBeTruthy();
    expect(screen.getByRole("button", { name: "매끈한 펜 선택" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "이름 목록" }));
    expect(viewGrid()?.dataset.studioBrushView).toBe("text");
    expect(viewGrid()?.dataset.virtualizedBrushColumns).toBe("1");
    expect(container.querySelector("[data-studio-brush-preview]")).toBeNull();
    expect(container.querySelectorAll('[data-studio-brush-text-row="true"]'))
      .toHaveLength(beginnerCatalogCount);
    expect(screen.getByRole("button", { name: "매끈한 펜 선택" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "G펜(필압) 선택" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "매끈한 펜 즐겨찾기" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "G펜(필압) 즐겨찾기" })).toBeTruthy();
  });

  it("keeps full-catalog search and roving selection intact after a density change", () => {
    render(
      <StudioBrushLibrarySheet
        open
        activeBrushId="pen"
        onClose={vi.fn()}
        onSelect={vi.fn()}
      />
    );

    fireEvent.click(screen.getByRole("button", { name: "이름 목록" }));
    fireEvent.change(screen.getByRole("searchbox", { name: "전체 브러시 검색" }), {
      target: { value: "leaf-cluster" },
    });

    const result = screen.getByRole("button", { name: "잎송이 선택" });
    expect(result.tabIndex).toBe(0);
    expect(screen.getByRole("status").textContent).toBe("1/1개의 브러시가 표시돼요.");
    expect(screen.getByText(`재질 분류와 관계없이 전체 ${paintCatalogCount}종에서 검색 중`)).toBeTruthy();
  });

  it("keeps a long brush name inside the 320px text-row flex boundary", () => {
    // The sheet can only render LISTED rows, so the longest name it must fit is the longest
    // listed name — reducing over the unfiltered SSOT can pick a quarantined id that the search
    // box will never return.
    const longestNameItem = STUDIO_LISTED_ALL_BRUSH_CATALOG_ITEMS.reduce((longest, item) =>
      item.name.length > longest.name.length ? item : longest
    );
    stubScrollportWidth(320);
    render(
      <StudioBrushLibrarySheet
        open
        activeBrushId="pen"
        onClose={vi.fn()}
        onSelect={vi.fn()}
        onToggleFavorite={vi.fn()}
      />
    );

    fireEvent.click(screen.getByRole("button", { name: "이름 목록" }));
    fireEvent.change(screen.getByRole("searchbox", { name: "전체 브러시 검색" }), {
      target: { value: longestNameItem.name },
    });

    const result = screen.getByRole("button", { name: `${longestNameItem.name} 선택` });
    const favorite = screen.getByRole("button", { name: `${longestNameItem.name} 즐겨찾기` });
    expect(result.parentElement).toBe(favorite.parentElement);
    expect(result.parentElement?.classList.contains("flex")).toBe(true);
    expect([...result.classList]).toEqual(expect.arrayContaining(["min-w-0", "flex-1"]));
    expect([...favorite.classList]).toEqual(expect.arrayContaining(["size-11", "shrink-0"]));
    expect(result.querySelector("span.min-w-0.flex-1")).toBeTruthy();
    expect(result.querySelector("span.break-words")?.textContent).toBe(longestNameItem.name);
  });

  it("exposes a non-modal dialog, one-tab-stop tablist, named panel, and live result count", () => {
    const html = renderSheet();

    expect(html).toContain('role="dialog"');
    expect(html).not.toContain('aria-modal="true"');
    expect(html).toContain('role="tablist"');
    // favorites/recent/beginner + 재질 10갈래 + all — 티어("프로"/"엔진") 탭은 없다.
    expect(html).not.toMatch(/role="tab"[^>]*>\s*(프로|엔진)/u);
    expect(html.match(/role="tab"/g)).toHaveLength(libraryTabCount);
    expect(html.match(/role="tab"[^>]*tabindex="0"/g)).toHaveLength(1);
    expect(html.match(/role="tab"[^>]*tabindex="-1"/g)).toHaveLength(libraryTabCount - 1);
    expect(html).toMatch(/role="tabpanel" aria-labelledby="[^"]+" tabindex="0"/);
    expect(html).toMatch(/aria-label="전체 브러시 검색" aria-controls="[^"]+"/);
    expect(html).toContain('data-studio-brush-search-scope="all"');
    expect(html).toContain('role="status" aria-live="polite"');
    expect(html).toContain(
      `${beginnerCatalogCount}/${beginnerCatalogCount}개의 브러시가 표시돼요.`,
    );
  });

  it("searches the full brush catalog regardless of the currently selected category", () => {
    render(
      <StudioBrushLibrarySheet
        open
        activeBrushId="pen"
        onClose={vi.fn()}
        onSelect={vi.fn()}
      />
    );

    expect(screen.getByRole("tab", { name: "시작 도구" }).getAttribute("aria-selected")).toBe("true");
    fireEvent.change(screen.getByRole("searchbox", { name: "전체 브러시 검색" }), {
      target: { value: "leaf-cluster" },
    });

    expect(screen.getByText(`재질 분류와 관계없이 전체 ${paintCatalogCount}종에서 검색 중`)).toBeTruthy();
    expect(screen.getByRole("status").textContent).toBe("1/1개의 브러시가 표시돼요.");
    expect(screen.getByRole("button", { name: "잎송이 선택" })).toBeTruthy();
  });

  it("previews the actual engine chain, traits, normalized size, and text-size policy before selection", () => {
    const { container } = render(
      <StudioBrushLibrarySheet
        open
        activeBrushId="pen"
        onClose={vi.fn()}
        onSelect={vi.fn()}
      />
    );

    fireEvent.change(screen.getByRole("searchbox", { name: "전체 브러시 검색" }), {
      target: { value: "소금결 과립 수채" },
    });
    fireEvent.focus(screen.getByRole("button", { name: "소금결 과립 수채 선택" }));

    const card = container.querySelector(
      '[data-studio-brush-profile-card="v6:salt-crystal-watercolor"]',
    );
    expect(card).not.toBeNull();
    expect(card?.textContent).toContain("Hokusai");
    expect(card?.textContent).toContain("습식 번짐");
    expect(card?.textContent).toContain("고과립");
    expect(card?.textContent).toContain("기본 30px");
    expect(card?.textContent).toContain("원본 34px 보정");
    expect(card?.querySelector('[data-studio-brush-text-size-policy="preserve"]')).not.toBeNull();
    expect(card?.querySelectorAll("[data-studio-brush-engine-stage]").length).toBeGreaterThan(6);
  });

  it("filters the product shelf by actual engine family independently of material tabs", () => {
    const { container } = render(
      <StudioBrushLibrarySheet
        open
        activeBrushId="pen"
        onClose={vi.fn()}
        onSelect={vi.fn()}
      />
    );

    fireEvent.click(screen.getByRole("tab", { name: "전체" }));
    const engineFilter = screen.getByRole("combobox", { name: "브러시 엔진 계열 필터" });
    expect(engineFilter.textContent).toContain("Hokusai");
    fireEvent.change(engineFilter, { target: { value: "hokusai" } });

    const tiles = Array.from(
      container.querySelectorAll<HTMLElement>("[data-studio-brush-engine-lane]"),
    );
    expect(tiles.length).toBeGreaterThan(0);
    expect(tiles.every((tile) => tile.dataset.studioBrushEngineLane === "hokusai")).toBe(true);
    expect(screen.getByRole("status").textContent).toMatch(/개의 브러시가 표시돼요/);
  });

  it("shows brush-kind badges and re-applies the active catalogue defaults", async () => {
    const onSelect = vi.fn();
    const onClose = vi.fn();
    const { container } = render(
      <StudioBrushLibrarySheet
        open
        activeBrushId="pen"
        onClose={onClose}
        onSelect={onSelect}
      />
    );

    expect(container.querySelector('[data-studio-brush-kind-badge="ink"]')?.textContent).toBe(
      "펜·잉크"
    );
    fireEvent.click(screen.getByRole("button", { name: "매끈한 펜 기본값 다시 적용" }));

    await waitFor(() => expect(onSelect).toHaveBeenCalledTimes(1));
    expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({
      catalogId: "pen",
      catalogName: "매끈한 펜",
      runtimeBrushId: "pen",
      defaultWidth: 6,
      defaultOpacity: 1,
    }));
    expect(onClose).toHaveBeenCalledWith("selection");
  });

  it("virtualizes the complete product catalog without batching and materializes a new durable material selection", async () => {
    const onSelect = vi.fn();
    const onClose = vi.fn();
    const { container } = render(
      <StudioBrushLibrarySheet
        open
        activeBrushId="pen"
        onClose={onClose}
        onSelect={onSelect}
      />
    );

    // 가상화: 배치 누적 없이 전체 카탈로그를 한 번에 제공한다.
    fireEvent.click(screen.getByRole("tab", { name: EXHAUSTIVE_TAB_LABEL }));

    expect(screen.getByRole("status").textContent).toBe(
      `${exhaustiveCatalogCount}/${exhaustiveCatalogCount}개의 브러시가 표시돼요.`
    );
    expect(container.querySelector("[data-studio-brush-progressive-sentinel]")).toBeNull();
    expect(container.querySelector("[data-studio-brush-progressive-fallback]")).toBeNull();
    expect(container.querySelector("[data-studio-brush-load-more]")).toBeNull();
    expect(container.querySelector("[data-virtualized-brush-grid]")).not.toBeNull();
    expect(container.querySelectorAll('[data-studio-brush-source="pro"]')).toHaveLength(
      exhaustiveProCount
    );
    expect(
      container.querySelectorAll('[data-studio-brush-quality-tier="verified"]'),
    ).toHaveLength(qualityPaintCatalogCount);
    expect(
      container.querySelectorAll('[data-studio-brush-quality-tier="nextgen"]'),
    ).toHaveLength(exhaustiveNextGenCount);
    expect(
      container.querySelectorAll('[data-studio-brush-quality-tier="extended"]'),
    ).toHaveLength(
      exhaustiveCatalogCount - qualityPaintCatalogCount - exhaustiveNextGenCount,
    );
    expect(container.querySelectorAll('[data-studio-brush-source="v6"]')).toHaveLength(exhaustiveNextGenCount);
    expect(container.querySelectorAll('[data-studio-brush-source]')).toHaveLength(exhaustiveCatalogCount);

    fireEvent.click(screen.getByRole("button", { name: "고사리 깃잎 선택" }));

    await waitFor(() => expect(onSelect).toHaveBeenCalledTimes(1));
    expect(onSelect).toHaveBeenCalledWith(
      expect.objectContaining({
        catalogId: "material-fern-frond",
        catalogName: "고사리 깃잎",
        runtimeBrushId: "ink-particle",
        defaultWidth: 42,
        defaultOpacity: 0.94,
        brushDynamics: expect.objectContaining({
          version: 1,
          tip: expect.objectContaining({
            alphaMapSize: STUDIO_BRUSH_CUSTOM_TIP_ALPHA_MAP_MAX_SIZE,
          }),
        }),
      })
    );
    expect(onClose).toHaveBeenCalledWith("selection");
  });

  it("renders the full catalog without batching, sentinels, or observers", () => {
    installLargeCatalogFixture();
    const { container } = render(
      <StudioBrushLibrarySheet
        open
        activeBrushId="pen"
        onClose={vi.fn()}
        onSelect={vi.fn()}
      />
    );

    fireEvent.click(screen.getByRole("tab", { name: "전체" }));

    // 가상화: 배치 분수 없이 전체 개수를 알리고, 센티넬/폴백을 만들지 않는다.
    expect(screen.getByRole("status").textContent).toBe(
      `${LARGE_CATALOG_FIXTURE_COUNT}/${LARGE_CATALOG_FIXTURE_COUNT}개의 브러시가 표시돼요.`,
    );
    expect(
      container.querySelector("[data-studio-brush-progressive-sentinel]"),
    ).toBeNull();
    expect(
      container.querySelector("[data-studio-brush-progressive-fallback]"),
    ).toBeNull();
    expect(container.querySelector("[data-virtualized-brush-grid]")).not.toBeNull();
  });

  it("resets the scroll position when a filter key changes", () => {
    installLargeCatalogFixture();
    const { container } = render(
      <StudioBrushLibrarySheet
        open
        activeBrushId="pen"
        onClose={vi.fn()}
        onSelect={vi.fn()}
      />
    );
    fireEvent.click(screen.getByRole("tab", { name: "전체" }));
    const scrollport = container.querySelector<HTMLElement>(
      "[data-studio-brush-catalog-scrollport]",
    )!;
    scrollport.scrollTop = 720;

    fireEvent.change(screen.getByRole("searchbox", { name: "전체 브러시 검색" }), {
      target: { value: "브러시" },
    });

    expect(scrollport.scrollTop).toBe(0);
    expect(screen.getByRole("status").textContent).toMatch(
      /^\d+\/\d+개의 브러시가 표시돼요\.$/u,
    );
  });

  it("keeps the virtualized scrollport keyboard-focusable at the end of the catalog", () => {
    installLargeCatalogFixture();
    const { container } = render(
      <StudioBrushLibrarySheet
        open
        activeBrushId="pen"
        onClose={vi.fn()}
        onSelect={vi.fn()}
      />
    );
    fireEvent.click(screen.getByRole("tab", { name: "전체" }));

    expect(screen.getByRole("status").textContent).toBe(
      `${LARGE_CATALOG_FIXTURE_COUNT}/${LARGE_CATALOG_FIXTURE_COUNT}개의 브러시가 표시돼요.`,
    );
    expect(container.querySelector("[data-studio-brush-progressive-sentinel]")).toBeNull();
    // 배치 로딩이 없으므로 키보드 사용자는 포커스 가능한 스크롤포트로 직접 이동한다.
    expect(
      container.querySelector<HTMLElement>("[data-studio-brush-catalog-scrollport]")?.tabIndex,
    ).toBe(0);
  });

  it("unmounts cleanly on close without observers or pending batches", () => {
    installLargeCatalogFixture();
    const { container, rerender } = render(
      <StudioBrushLibrarySheet
        open
        activeBrushId="pen"
        onClose={vi.fn()}
        onSelect={vi.fn()}
      />
    );
    fireEvent.click(screen.getByRole("tab", { name: EXHAUSTIVE_TAB_LABEL }));
    expect(container.querySelector("[data-virtualized-brush-grid]")).not.toBeNull();

    rerender(
      <StudioBrushLibrarySheet
        open={false}
        activeBrushId="pen"
        onClose={vi.fn()}
        onSelect={vi.fn()}
      />
    );
    expect(container.querySelector("[data-virtualized-brush-grid]")).toBeNull();
  });

  it("keeps one brush-selection tab stop and moves it with arrows", () => {
    render(
      <StudioBrushLibrarySheet
        open
        activeBrushId="pen"
        onClose={vi.fn()}
        onSelect={vi.fn()}
      />
    );

    const selections = screen.getAllByRole("button", { name: /선택$/ });
    expect(selections.filter((button) => button.tabIndex === 0)).toHaveLength(1);
    selections[0]?.focus();
    fireEvent.keyDown(selections[0]!, { key: "ArrowDown" });
    expect(document.activeElement).toBe(selections[2]);
    expect(selections[2]?.tabIndex).toBe(0);
    fireEvent.keyDown(selections[2]!, { key: "Home" });
    expect(document.activeElement).toBe(selections[0]);
  });

  it("uses responsive scrollport columns for arrow navigation and keeps the same roving brush across view changes", () => {
    const scrollport = stubScrollportWidth(500);
    const { container } = render(
      <StudioBrushLibrarySheet
        open
        activeBrushId="pen"
        onClose={vi.fn()}
        onSelect={vi.fn()}
      />
    );

    const grid = () =>
      container.querySelector<HTMLElement>("[data-virtualized-brush-grid]");
    expect(grid()).toBeTruthy();
    // 500px < sm(640px) → 획 보기 2열
    expect(grid()?.dataset.virtualizedBrushColumns).toBe("2");
    const selections = screen.getAllByRole("button", { name: /선택$/ });

    selections[0]!.focus();
    fireEvent.keyDown(selections[0]!, { key: "ArrowDown" });
    expect(document.activeElement).toBe(selections[2]);

    scrollport.resize(700);
    expect(grid()?.dataset.virtualizedBrushColumns).toBe("3");
    fireEvent.keyDown(selections[2]!, { key: "ArrowDown" });
    expect(document.activeElement).toBe(selections[5]);

    fireEvent.click(screen.getByRole("button", { name: "작은 타일" }));
    const tileSelections = screen.getAllByRole("button", { name: /선택$/ });
    expect(tileSelections[5]!.tabIndex).toBe(0);
    fireEvent.keyDown(tileSelections[5]!, { key: "ArrowDown" });
    expect(document.activeElement).toBe(tileSelections[8]);

    fireEvent.click(screen.getByRole("button", { name: "이름 목록" }));
    const textSelections = screen.getAllByRole("button", { name: /선택$/ });
    expect(textSelections[8]!.tabIndex).toBe(0);
    fireEvent.keyDown(textSelections[8]!, { key: "ArrowUp" });
    expect(document.activeElement).toBe(textSelections[7]);
  });

  it("keeps linear row edges and leaves focus in place when a vertical grid cell is missing", () => {
    stubScrollportWidth(700);
    render(
      <StudioBrushLibrarySheet
        open
        activeBrushId="pen"
        onClose={vi.fn()}
        onSelect={vi.fn()}
      />
    );

    const selections = screen.getAllByRole("button", { name: /선택$/ });
    const columns = 3;
    const lastIndex = selections.length - 1;
    const previousRowSameColumnIndex = lastIndex - columns;
    const missingBelowIndex = selections.length - columns;
    expect(selections).toHaveLength(beginnerCatalogCount);
    expect(previousRowSameColumnIndex).toBeGreaterThanOrEqual(0);
    expect(missingBelowIndex).toBeGreaterThanOrEqual(0);
    // 열 수 3을 스크롤포트 너비(700px >= sm 640px)로 고정한다.

    selections[0]!.focus();
    fireEvent.keyDown(selections[0]!, { key: "ArrowLeft" });
    expect(document.activeElement).toBe(selections[0]);
    fireEvent.keyDown(selections[0]!, { key: "ArrowDown" });
    expect(document.activeElement).toBe(selections[3]);
    fireEvent.keyDown(selections[3]!, { key: "ArrowLeft" });
    expect(document.activeElement).toBe(selections[2]);
    fireEvent.keyDown(selections[2]!, { key: "ArrowUp" });
    expect(document.activeElement).toBe(selections[2]);

    selections[0]!.focus();
    fireEvent.keyDown(selections[0]!, { key: "End" });
    expect(document.activeElement).toBe(selections[lastIndex]);
    fireEvent.keyDown(selections[lastIndex]!, { key: "ArrowRight" });
    expect(document.activeElement).toBe(selections[lastIndex]);
    fireEvent.keyDown(selections[lastIndex]!, { key: "ArrowDown" });
    expect(document.activeElement).toBe(selections[lastIndex]);
    fireEvent.keyDown(selections[lastIndex]!, { key: "ArrowUp" });
    expect(document.activeElement).toBe(selections[previousRowSameColumnIndex]);
    fireEvent.keyDown(selections[previousRowSameColumnIndex]!, { key: "Home" });
    expect(document.activeElement).toBe(selections[0]);

    selections[missingBelowIndex]!.focus();
    fireEvent.keyDown(selections[missingBelowIndex]!, { key: "ArrowDown" });
    expect(document.activeElement).toBe(selections[missingBelowIndex]);
  });

  it("keeps favorite actions out of the tab sequence and exposes F on the roving tile", () => {
    const onToggleFavorite = vi.fn();
    render(
      <StudioBrushLibrarySheet
        open
        activeBrushId="pen"
        onClose={vi.fn()}
        onSelect={vi.fn()}
        onToggleFavorite={onToggleFavorite}
      />
    );

    const favoriteActions = screen.getAllByRole("button", { name: /즐겨찾기/u });
    expect(favoriteActions.every((button) => button.tabIndex === -1)).toBe(true);

    const penTile = screen.getByRole("button", { name: "매끈한 펜 선택" });
    expect(penTile.getAttribute("aria-keyshortcuts")).toBe("F");
    penTile.focus();
    fireEvent.keyDown(penTile, { key: "f" });
    expect(onToggleFavorite).toHaveBeenCalledOnce();
    expect(onToggleFavorite).toHaveBeenCalledWith("pen");
    expect(document.activeElement).toBe(penTile);
  });

  it("cancels an in-flight selection when the controlled sheet closes", async () => {
    const onSelect = vi.fn();
    const onClose = vi.fn();
    const { rerender } = render(
      <StudioBrushLibrarySheet
        open
        activeBrushId="pen"
        onClose={onClose}
        onSelect={onSelect}
      />
    );

    fireEvent.click(screen.getByRole("button", { name: "매끈한 펜 선택" }));
    rerender(
      <StudioBrushLibrarySheet
        open={false}
        activeBrushId="pen"
        onClose={onClose}
        onSelect={onSelect}
      />
    );
    await act(async () => {
      await new Promise<void>((resolve) => globalThis.setTimeout(resolve, 0));
    });

    expect(onSelect).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("invalidates an in-flight selection before reporting an outside-pointer close", async () => {
    const onSelect = vi.fn();
    const onClose = vi.fn();
    render(
      <StudioBrushLibrarySheet
        open
        activeBrushId="pen"
        onClose={onClose}
        onSelect={onSelect}
      />
    );

    fireEvent.click(screen.getByRole("button", { name: "매끈한 펜 선택" }));
    fireEvent.pointerDown(document.body);
    expect(onClose).toHaveBeenCalledOnce();
    expect(onClose).toHaveBeenCalledWith("outside-pointer");

    await act(async () => {
      await new Promise<void>((resolve) => globalThis.setTimeout(resolve, 0));
    });
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("renders distinct motif details for patterned, foliage, and stamp profiles", () => {
    const heart = renderToStaticMarkup(
      <LargeBrushPreview item={catalogBrush("heart-stamp")} active={false} />
    );
    const footsteps = renderToStaticMarkup(
      <LargeBrushPreview item={catalogBrush("footstep-stamp")} active={false} />
    );
    const checker = renderToStaticMarkup(
      <LargeBrushPreview item={catalogBrush("checker-grid")} active={false} />
    );
    const leaf = renderToStaticMarkup(
      <LargeBrushPreview item={catalogBrush("leaf-cluster")} active={false} />
    );
    const hair = renderToStaticMarkup(
      <LargeBrushPreview item={catalogBrush("hair-fiber")} active={false} />
    );

    expect(heart).toContain("M72 13 C72 8");
    expect(footsteps).toContain('<ellipse cx="64" cy="20" rx="3.2" ry="6.2"></ellipse>');
    expect(checker).toContain('<rect x="55" y="10" width="6" height="6"></rect>');
    expect(leaf).toContain("M0 0 C2.2 -3.4 6.5 -3.1 8 0");
    expect(hair).toContain("M50 9 C62");
    expect(new Set([heart, footsteps, checker, leaf, hair])).toHaveProperty("size", 5);
  });

  it("keeps every procedural preview SVG dimension non-negative", () => {
    for (const item of STUDIO_ALL_BRUSH_CATALOG_ITEMS.filter(({ source }) => source === "pro")) {
      const html = renderToStaticMarkup(<LargeBrushPreview item={item} active={false} />);
      expect(html, item.id).not.toMatch(/\b(?:width|height|rx|ry|r)="-/);
    }
  });

  it("keeps the low-flow glaze marker visibly translucent in preview", () => {
    const glazeMarker = renderToStaticMarkup(
      <LargeBrushPreview item={catalogBrush("marker-colorless-blender")} active={false} />
    );

    expect(catalogBrush("marker-colorless-blender").name).toBe("저유량 글레이즈 마커");
    expect(catalogBrush("marker-colorless-blender").defaultOpacity).toBe(0.4);
    expect(glazeMarker).toContain('data-studio-brush-preview-opacity="0.4"');
    expect(glazeMarker).toContain('opacity="0.096"');
    expect(glazeMarker).toContain('opacity="0.192"');
  });

  it("marks the active preset and favorite action independently", () => {
    const html = renderSheet({
      favoriteIds: ["pen"],
      onToggleFavorite: vi.fn(),
    });

    expect(html).toMatch(/aria-label="매끈한 펜 선택" aria-pressed="true"/);
    expect(html).toMatch(/aria-label="G펜\(필압\) 선택" aria-pressed="false"/);
    expect(html).toContain('aria-label="매끈한 펜 즐겨찾기 해제"');
    expect(html).toContain('fill="currentColor"');
  });

  it.each([
    ["gpen", "calligraphy"],
    ["highlighter", "wash-marker"],
    ["chisel-highlighter", "wash-marker"],
    ["pastel-highlighter", "wash-marker"],
    ["marker-bold", "marker"],
    ["pencil", "pencil"],
    ["charcoal", "texture"],
    ["airbrush-fine", "soft-air"],
    ["spray", "particle"],
    ["splatter", "particle"],
    ["wash-brush", "soft-wash"],
    ["pastel", "soft-pigment"],
    ["oil", "oil"],
    ["neon", "neon"],
    ["soft-glow", "glow"],
    ["star-dust", "particle"],
    ["screentone", "tone"],
  ] as const)("renders %s with its %s visual contract", (id, expectedKind) => {
    const item = brush(id);
    const html = renderToStaticMarkup(<LargeBrushPreview item={item} active={false} />);

    expect(html).toContain(`data-studio-brush-preview-kind="${expectedKind}"`);
    expect(html).toContain(`data-studio-brush-preview-layer="${expectedKind}"`);
    expect(html).toContain('aria-hidden="true"');
    expect(html).toContain('focusable="false"');
  });

  it("shows the renderer-defining details instead of one generic line", () => {
    const highlighter = renderToStaticMarkup(
      <LargeBrushPreview item={brush("highlighter")} active={false} />
    );
    const glow = renderToStaticMarkup(
      <LargeBrushPreview item={brush("glow")} active={false} />
    );
    const tone = renderToStaticMarkup(
      <LargeBrushPreview item={brush("screentone")} active={false} />
    );
    const texture = renderToStaticMarkup(
      <LargeBrushPreview item={brush("charcoal")} active={false} />
    );

    expect(highlighter).toContain('data-studio-brush-preview-kind="wash-marker"');
    expect(highlighter).toContain('stroke-linecap="round"');
    expect(glow.match(/<path/g)?.length ?? 0).toBeGreaterThanOrEqual(4);
    expect(tone.match(/<circle/g)?.length ?? 0).toBeGreaterThan(12);
    expect(texture).toContain("stroke-dasharray");
    expect(texture.match(/<circle/g)?.length ?? 0).toBeGreaterThan(3);
  });

  it.each(["g-pen-flex", "pencil-grain", "watercolor"])("uses captured product output for %s in both preview densities", async (id) => {
    const item = await loadStudioBrushCatalogItemById(id);
    if (!item) throw new Error(`Missing brush catalogue item: ${id}`);
    for (const density of ["stroke", "tile"] as const) {
      const html = renderToStaticMarkup(<LargeBrushPreview item={item} active={false} density={density} />);
      expect(html).toContain(`src="/assets/studio/brush-samples/${id}.png"`);
      expect(html).toContain('alt=""');
      expect(html).toContain('loading="lazy"');
      expect(html).toContain('data-studio-brush-preview-kind="captured-stroke"');
      expect(html).toContain(`data-studio-brush-preview-density="${density}"`);
      expect(html).not.toContain("<svg");
    }
  });

  it("라이브러리에서 견본만 확대·닫고 후보를 선택하거나 원래 라이브러리를 닫지 않는다", () => {
    const onClose = vi.fn();
    const onSelect = vi.fn();
    render(<StudioBrushLibrarySheet open activeBrushId="pen" onClose={onClose} onSelect={onSelect} />);
    const search = screen.getByRole("searchbox", { name: "전체 브러시 검색" });
    fireEvent.change(search, { target: { value: "pencil-grain" } });
    expect(screen.getByRole("button", { name: "그레인 연필 선택" })).toBeTruthy();
    const trigger = screen.getByRole("button", { name: "그레인 연필 프리셋 획 견본 확대" });
    fireEvent.click(trigger);
    const sample = screen.getByRole("dialog", { name: "브러시 획 견본" });
    const actualSize = within(sample).getByRole("button", { name: "원본 크기" });
    fireEvent.pointerDown(actualSize);
    fireEvent.click(actualSize);
    expect(actualSize.getAttribute("aria-pressed")).toBe("true");
    expect(onClose).not.toHaveBeenCalled();
    expect(onSelect).not.toHaveBeenCalled();

    fireEvent.keyDown(actualSize, { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: "브러시 획 견본" })).toBeNull();
    expect(screen.getByRole("button", { name: "그레인 연필 프리셋 획 견본 확대" })).toBe(trigger);
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.pointerDown(document.body);
    expect(onClose).toHaveBeenCalledExactlyOnceWith("outside-pointer");
  });

  it("uses the selected-state ink without exposing the decorative SVG to assistive tech", () => {
    const html = renderToStaticMarkup(
      <LargeBrushPreview item={brush("neon")} active />
    );
    expect(html).toContain('fill="var(--print-paper)"');
    expect(html).toContain("text-(--print-ink)");
    expect(html).toContain('stroke="currentColor"');
    expect(html).not.toContain("oklch(0.96 0.02 85)");
  });

  it("keeps the same renderer-faithful preview in compact tile density", () => {
    const html = renderToStaticMarkup(
      <LargeBrushPreview item={brush("gpen")} active={false} density="tile" />
    );

    expect(html).toContain('data-studio-brush-preview-kind="calligraphy"');
    expect(html).toContain('data-studio-brush-preview-density="tile"');
    expect(html).toContain("h-7");
  });

  it("uses a preset's suggested effect color only while the preview is inactive", () => {
    const inactive = renderToStaticMarkup(
      <LargeBrushPreview item={brush("neon")} active={false} />
    );
    const active = renderToStaticMarkup(
      <LargeBrushPreview item={brush("neon")} active />
    );

    expect(inactive).toContain("#39ff14");
    expect(active).not.toContain("#39ff14");
  });
});

describe("StudioBrushLibrarySheet restored view", () => {
  afterEach(cleanup);

  it("reopens on the tab, search text, and density the artist left behind", () => {
    render(
      <StudioBrushLibrarySheet
        open
        activeBrushId="pen"
        restoredView={{ tab: "texture", query: "\ud06c\ub808\uc6d0", viewMode: "text" }}
        onClose={vi.fn()}
        onSelect={vi.fn()}
      />,
    );
    const search = screen.getByRole("searchbox") as HTMLInputElement;
    expect(search.value).toBe("\ud06c\ub808\uc6d0");
  });

  /**
   * The category set is product surface that gets reorganised. A tab id that has since been
   * removed must not strand the artist on an empty panel — the sheet falls back to its
   * operation default, which is what lets the persistence layer store the id opaquely.
   */
  it("falls back to the default tab when the remembered category no longer exists", () => {
    render(
      <StudioBrushLibrarySheet
        open
        activeBrushId="pen"
        restoredView={{ tab: "a-category-that-was-deleted", query: "", viewMode: "stroke" }}
        onClose={vi.fn()}
        onSelect={vi.fn()}
      />,
    );
    const selected = screen
      .getAllByRole("tab")
      .find((tab) => tab.getAttribute("aria-selected") === "true");
    expect(selected).toBeTruthy();
  });

  it("reports the place to return to once, on teardown rather than per keystroke", () => {
    const onViewStateChange = vi.fn();
    const view = render(
      <StudioBrushLibrarySheet
        open
        activeBrushId="pen"
        onViewStateChange={onViewStateChange}
        onClose={vi.fn()}
        onSelect={vi.fn()}
      />,
    );
    const search = screen.getByRole("searchbox");
    fireEvent.change(search, { target: { value: "\uc218\ucc44" } });
    fireEvent.change(search, { target: { value: "\uc218\ucc44\ud654" } });
    expect(onViewStateChange).not.toHaveBeenCalled();

    view.unmount();
    expect(onViewStateChange).toHaveBeenCalledTimes(1);
    expect(onViewStateChange.mock.calls[0]?.[0]).toMatchObject({ query: "\uc218\ucc44\ud654" });
  });
});

it("keeps a persistent drawing dock non-modal without stealing canvas focus or Escape", async () => {
  const onClose = vi.fn();
  const onSelect = vi.fn();
  const view = render(<>
    <button type="button">캔버스 입력 대상</button>
    <StudioBrushLibrarySheet open embedded workbench activeBrushId="pen"
      autoFocusSearch={false} dismissOnEscape={false}
      dismissOnOutsidePointer={false} closeOnSelection={false}
      onClose={onClose} onSelect={onSelect} />
  </>);
  const canvas = screen.getByRole("button", { name: "캔버스 입력 대상" });
  canvas.focus();
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 50)); });
  expect(document.activeElement).toBe(canvas);
  const escape = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
  window.dispatchEvent(escape);
  expect(escape.defaultPrevented).toBe(false);
  fireEvent.pointerDown(canvas);
  expect(onClose).not.toHaveBeenCalled();
  expect(screen.queryByLabelText("브러시 엔진 계열 필터")).toBeNull();
  const preset = view.container.querySelector<HTMLButtonElement>("[data-studio-brush-select]");
  expect(preset).not.toBeNull();
  fireEvent.click(preset!);
  await waitFor(() => expect(onSelect).toHaveBeenCalledOnce());
  expect(onClose).not.toHaveBeenCalled();
  expect(screen.getByRole("region", { name: "브러시 전체 라이브러리" })).toBeTruthy();
});

it("keeps the persistent dock pending until the selected brush becomes active", async () => {
  const onClose = vi.fn();
  const onSelect = vi.fn();
  const props = {
    open: true,
    embedded: true,
    workbench: true,
    autoFocusSearch: false,
    dismissOnEscape: false,
    dismissOnOutsidePointer: false,
    closeOnSelection: false,
    onClose,
    onSelect,
  };
  const view = render(
    <StudioBrushLibrarySheet {...props} activeBrushId="pen" />,
  );

  const gpen = screen.getByRole("button", { name: "G펜(필압) 선택" });
  fireEvent.click(gpen);
  await waitFor(() => expect(onSelect).toHaveBeenCalledOnce());
  expect(gpen.getAttribute("aria-busy")).toBe("true");
  expect((gpen as HTMLButtonElement).disabled).toBe(true);
  expect(
    screen.getByRole("region", { name: "브러시 전체 라이브러리" })
      .getAttribute("data-studio-brush-selection-pending"),
  ).toBe("true");

  view.rerender(
    <StudioBrushLibrarySheet {...props} activeBrushId="gpen" />,
  );
  await waitFor(() => expect(gpen.getAttribute("aria-busy")).toBeNull());
  expect((gpen as HTMLButtonElement).disabled).toBe(false);
  expect(gpen.getAttribute("aria-pressed")).toBe("true");
  expect(
    screen.getByRole("region", { name: "브러시 전체 라이브러리" })
      .getAttribute("data-studio-brush-selection-pending"),
  ).toBeNull();
  expect(onClose).not.toHaveBeenCalled();
});

it("hydrates an untouched dock's saved search but never replaces an artist's in-session search", async () => {
  const props = { open: true, embedded: true, autoFocusSearch: false,
    activeBrushId: "pen", onClose: vi.fn(), onSelect: vi.fn() };
  const view = render(<StudioBrushLibrarySheet {...props} />);
  view.rerender(<StudioBrushLibrarySheet {...props}
    restoredView={{ tab: "all", query: "gpen", viewMode: "text" }} />);
  const search = screen.getByRole("searchbox") as HTMLInputElement;
  await waitFor(() => expect(search.value).toBe("gpen"));
  fireEvent.change(search, { target: { value: "내 검색" } });
  view.rerender(<StudioBrushLibrarySheet {...props}
    restoredView={{ tab: "all", query: "marker", viewMode: "stroke" }} />);
  expect(search.value).toBe("내 검색");
});


it("선택 callback 실패 시 준비 상태를 풀고 명시적인 실패 수명주기를 전달한다", async () => {
  const onSelectionLifecycle = vi.fn();
  const onSelect = vi.fn(() => { throw new Error("선택 적용 실패"); });
  render(<StudioBrushLibrarySheet open embedded workbench activeBrushId="pen"
    closeOnSelection={false} onClose={vi.fn()} onSelect={onSelect}
    onSelectionLifecycle={onSelectionLifecycle} />);
  const gpen = screen.getByRole("button", { name: "G펜(필압) 선택" });
  fireEvent.click(gpen);
  await waitFor(() => expect(onSelect).toHaveBeenCalledOnce());
  expect(onSelectionLifecycle.mock.calls.map(([event]) => event.phase)).toEqual(["preparing", "failed"]);
  expect(gpen.getAttribute("aria-busy")).toBeNull();
  expect((gpen as HTMLButtonElement).disabled).toBe(false);
});

it("clears the active search query when switching to a specific material category tab", () => {
  render(
    <StudioBrushLibrarySheet
      open
      activeBrushId="pen"
      onClose={vi.fn()}
      onSelect={vi.fn()}
    />,
  );
  const search = screen.getByRole("searchbox", { name: "전체 브러시 검색" }) as HTMLInputElement;
  fireEvent.change(search, { target: { value: "leaf-cluster" } });
  expect(search.value).toBe("leaf-cluster");

  const inkTab = screen.getByRole("tab", { name: "펜·잉크" });
  fireEvent.click(inkTab);
  expect(search.value).toBe("");
  expect(inkTab.getAttribute("aria-selected")).toBe("true");
});
