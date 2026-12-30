// @vitest-environment jsdom

import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import { hangulOnScreen, showStudioIn } from "../__fixtures__/studio-english-screen.test-support";
import { StudioBrushSizePresetGrid } from "../StudioBrushSizePresetGrid";
import { STUDIO_ALL_BRUSH_CATALOG_ITEMS } from "./studio-brush-catalog";
import { StudioBrushLibrarySheet } from "./StudioBrushLibrarySheet";
import { StudioDrawOptionsBar } from "./StudioDrawOptionsBar";

const drawOptionsSource = readFileSync(
  resolve(process.cwd(), "apps/web/src/domains/creator/brush/StudioDrawOptionsBar.tsx"),
  "utf8"
);
// 크기·불투명도 프리셋의 힌트 변형(preset-*)은 컴포넌트에서 분리된 상수 파일에 있다.
const drawOptionsConstantsSource = readFileSync(
  resolve(process.cwd(), "apps/web/src/domains/creator/brush/studio-draw-options-bar-constants.ts"),
  "utf8"
);
// 스튜디오 전용 규칙의 정본은 studio-route.css다 — globals.css 머리말 정책상 스튜디오
// 규칙은 그쪽에만 두고 스튜디오 라우트 청크에서만 로드한다(docs/perf/bundle-gate.md).
const studioRouteSource = readFileSync(resolve(process.cwd(), "apps/web/src/shared/styles/studio-route.css"), "utf8");

afterEach(cleanup);

function openAdvanced(): void {
  fireEvent.click(screen.getByRole("button", { name: "빠른 세부 옵션 펼치기" }));
}

describe("StudioDrawOptionsBar", () => {
  it("allows a saved material brush to edit its full size and opacity ranges", () => {
    const onWidth = vi.fn();
    const onOpacity = vi.fn();
    render(<StudioDrawOptionsBar
      drawMode="pen" brushId="brush" materialBrush strokeWidth={240} brushOpacity={0.01}
      stabilizer={0} color="#112233" quickShapeActive={false}
      onSelectBrush={vi.fn()} onStrokeWidthChange={onWidth} onOpacityChange={onOpacity}
      onStabilizerChange={vi.fn()} onColorChange={vi.fn()} onToggleQuickShape={vi.fn()}
    />);
    const width = screen.getByRole("slider", { name: "브러시 크기" }) as HTMLInputElement;
    const opacity = screen.getByRole("slider", { name: "브러시 불투명도" }) as HTMLInputElement;
    expect(width.max).toBe("240");
    expect(width.value).toBe("240");
    expect(opacity.min).toBe("0");
    expect(opacity.value).toBe("1");
    fireEvent.change(width, { target: { value: "180" } });
    fireEvent.change(opacity, { target: { value: "2" } });
    expect(onWidth).toHaveBeenCalledWith(180);
    expect(onOpacity).toHaveBeenCalledWith(0.02);
  });

  it("accepts exact numeric size and opacity values beside the visual sliders", () => {
    const onWidth = vi.fn();
    const onOpacity = vi.fn();
    render(
      <StudioDrawOptionsBar
        drawMode="pen"
        brushId="pen"
        strokeWidth={12}
        brushOpacity={0.8}
        stabilizer={4}
        color="#112233"
        quickShapeActive={false}
        onSelectBrush={vi.fn()}
        onStrokeWidthChange={onWidth}
        onOpacityChange={onOpacity}
        onStabilizerChange={vi.fn()}
        onColorChange={vi.fn()}
        onToggleQuickShape={vi.fn()}
      />
    );

    const width = screen.getByRole("spinbutton", { name: "브러시 크기 직접 입력" });
    fireEvent.focus(width);
    fireEvent.change(width, { target: { value: "37" } });
    fireEvent.keyDown(width, { key: "Enter" });
    expect(onWidth).toHaveBeenCalledExactlyOnceWith(37);

    const opacity = screen.getByRole("spinbutton", { name: "브러시 불투명도 직접 입력" });
    fireEvent.focus(opacity);
    fireEvent.change(opacity, { target: { value: "43" } });
    fireEvent.keyDown(opacity, { key: "Enter" });
    expect(onOpacity).toHaveBeenCalledExactlyOnceWith(0.43);
  });

  it.each([["pen", 1], ["shape", 0], ["pixel", 0], ["eraser", 0]] as const)(
    "offers erasing with the current brush in %s mode: %i button",
    (drawMode, count) => {
      render(
        <StudioDrawOptionsBar
          drawMode={drawMode} brushId="pen" strokeWidth={12} brushOpacity={0.8} stabilizer={4} color="#112233"
          quickShapeActive={false} onSelectBrush={vi.fn()} onStrokeWidthChange={vi.fn()} onOpacityChange={vi.fn()}
          onStabilizerChange={vi.fn()} onColorChange={vi.fn()} onToggleQuickShape={vi.fn()}
        />,
      );
      expect(screen.queryAllByRole("button", { name: "투명색으로 칠하기" })).toHaveLength(count);
    },
  );

  it("offers named stabilizer strength presets and exact advanced input", () => {
    const onStabilizerChange = vi.fn();
    render(
      <StudioDrawOptionsBar
        drawMode="pen"
        brushId="pen"
        strokeWidth={12}
        brushOpacity={0.8}
        stabilizer={5}
        color="#112233"
        quickShapeActive={false}
        onSelectBrush={vi.fn()}
        onStrokeWidthChange={vi.fn()}
        onOpacityChange={vi.fn()}
        onStabilizerChange={onStabilizerChange}
        onColorChange={vi.fn()}
        onToggleQuickShape={vi.fn()}
      />
    );

    openAdvanced();
    const presets = screen.getByRole("group", { name: "손떨림 보정 강도 프리셋" });
    expect(within(presets).getByRole("button", { name: "손떨림 보정 선화 5" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(within(presets).getByRole("button", { name: "손떨림 보정 정밀 8" }));
    expect(onStabilizerChange).toHaveBeenCalledWith(8);

    const exact = screen.getByRole("spinbutton", { name: "손떨림 보정 직접 입력" });
    fireEvent.focus(exact);
    fireEvent.change(exact, { target: { value: "7" } });
    fireEvent.keyDown(exact, { key: "Enter" });
    expect(onStabilizerChange).toHaveBeenCalledWith(7);
  });

  it("renders a compact primary dock with continuous size, opacity, and smart-shape controls", () => {
    const html = renderToStaticMarkup(
      <StudioDrawOptionsBar
        drawMode="pen"
        brushId="pen"
        strokeWidth={8}
        brushOpacity={0.85}
        stabilizer={6}
        color="#112233"
        secondaryColor="#445566"
        recentSwatches={["#000000", "#ffffff"]}
        quickShapeActive
        onSelectBrush={vi.fn()}
        onStrokeWidthChange={vi.fn()}
        onOpacityChange={vi.fn()}
        onStabilizerChange={vi.fn()}
        onColorChange={vi.fn()}
        onSecondaryColorChange={vi.fn()}
        onSwapColors={vi.fn()}
        eyedropperActive
        onToggleEyedropper={vi.fn()}
        onToggleQuickShape={vi.fn()}
      />
    );
    expect(html).toContain('data-studio-draw-options="true"');
    expect(html).toContain('data-studio-icon-first="true"');
    // The persistent row keeps only current-tool properties; expert actions live behind More.
    expect(html).not.toContain('aria-label="스마트 도형"');
    expect(html).not.toContain('aria-label="스포이드 사용 중"');
    expect(html).toContain('aria-label="브러시 크기"');
    expect(html).toContain('aria-label="브러시 불투명도"');
    expect(html).toContain('data-studio-draw-options-end="true"');
    expect(html).not.toContain("브러시 크기 프리셋");
    expect(html).not.toContain('data-studio-size-chip="');
    expect(html).toContain('data-studio-core-draw-control="stabilizer"');
    // CSP/Photopea dual well on the commercial options strip
    expect(html).toContain('data-studio-dual-color-well="true"');
    expect(html).toContain('data-studio-color-swap="true"');
    expect(html).not.toContain('data-studio-eyedropper-trigger="true"');
    expect(html).toContain('data-studio-size-preview="true"');
    expect(html).toContain('data-studio-opacity-glyph="true"');
    // Active brush pill + continuous controls + progressive disclosure
    expect(html).toContain('data-studio-brush-active-pill="true"');
    expect(html).toContain('data-studio-draw-advanced-toggle="true"');
  });

  it("keeps the shared basic-preset catalog reachable from the compact active-brush control", () => {
    // Advanced row is closed by default; stabilizer lives behind toggle.
    // The library pill and two continuous controls remain visible; preset chips are progressive.
    const html = renderToStaticMarkup(
      <StudioDrawOptionsBar
        drawMode="pen"
        brushId="neon"
        strokeWidth={18}
        brushOpacity={0.75}
        stabilizer={6}
        color="#39ff14"
        quickShapeActive={false}
        onSelectBrush={vi.fn()}
        onStrokeWidthChange={vi.fn()}
        onOpacityChange={vi.fn()}
        onStabilizerChange={vi.fn()}
        onColorChange={vi.fn()}
        onToggleQuickShape={vi.fn()}
        favoriteBrushIds={["neon", "pen"]}
        onToggleFavoriteBrush={vi.fn()}
      />
    );
    expect(html).toContain("브러시 선택 열기");
    expect(html).toContain("네온");
  });

  it("keeps a Pro catalogue identity visible and favoriteable while rendering canonically", () => {
    const onToggleFavoriteBrush = vi.fn();
    const onSelectBrush = vi.fn();
    render(
      <StudioDrawOptionsBar
        drawMode="pen"
        brushId="ink-particle"
        activeCatalogBrushId="heart-stamp"
        activeCatalogBrushName="하트 도장"
        brushCatalogItems={STUDIO_ALL_BRUSH_CATALOG_ITEMS}
        strokeWidth={26}
        brushOpacity={0.94}
        stabilizer={4}
        color="#cc3366"
        quickShapeActive={false}
        favoriteBrushIds={["heart-stamp"]}
        recentBrushIds={["hair-fiber", "ink-particle"]}
        onSelectBrush={onSelectBrush}
        onStrokeWidthChange={vi.fn()}
        onOpacityChange={vi.fn()}
        onStabilizerChange={vi.fn()}
        onColorChange={vi.fn()}
        onToggleQuickShape={vi.fn()}
        onToggleFavoriteBrush={onToggleFavoriteBrush}
      />
    );

    const activePill = screen.getByRole("button", {
      name: "현재 도구 하트 도장, 26px, 불투명도 94%, 브러시 선택 열기",
    });
    expect(activePill.textContent).toContain("하트");
    // Icon/raster routing stays on the canonical renderer id, never the catalogue id.
    expect(activePill.querySelector('[data-studio-brush-icon-for="ink-particle"]')).toBeTruthy();
    expect(activePill.querySelector('[data-studio-brush-icon-for="heart-stamp"]')).toBeNull();

    openAdvanced();
    const favorite = screen.getByRole("button", { name: "즐겨찾기 해제" });
    expect(favorite.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(favorite);
    expect(onToggleFavoriteBrush).toHaveBeenCalledWith("heart-stamp");

    // Quick shelf is always on the primary strip (wash/favorites one-tap; no expand required).
    const activeQuickBrush = screen.getByRole("option", {
      name: /즐겨찾기 브러시 하트 도장/,
    });
    expect(activeQuickBrush.getAttribute("aria-selected")).toBe("true");
    fireEvent.click(screen.getByRole("option", { name: /최근 사용 브러시 머리카락 결/ }));
    expect(onSelectBrush.mock.calls[0]?.[0]).toMatchObject({ id: "hair-fiber" });
  });

  it("surfaces wash and air starter chips without expanding advanced options", () => {
    render(
      <StudioDrawOptionsBar
        drawMode="pen"
        brushId="pen"
        strokeWidth={6}
        brushOpacity={1}
        stabilizer={0}
        color="#111111"
        quickShapeActive={false}
        onSelectBrush={vi.fn()}
        onStrokeWidthChange={vi.fn()}
        onOpacityChange={vi.fn()}
        onStabilizerChange={vi.fn()}
        onColorChange={vi.fn()}
        onToggleQuickShape={vi.fn()}
      />,
    );

    openAdvanced();
    expect(
      screen.getByRole("option", { name: /추천 브러시 수채 번짐/ }),
    ).toBeTruthy();
    expect(
      screen.getByRole("option", { name: /추천 브러시 소프트 에어브러시/ }),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "빠른 세부 옵션 접기" })).toBeTruthy();
  });

  it("presents the selected brush as the current tool and reapplies its full preset in one click", () => {
    const onSelectBrush = vi.fn();
    render(
      <StudioDrawOptionsBar
        drawMode="pen"
        brushId="marker"
        strokeWidth={9}
        brushOpacity={0.9}
        stabilizer={4}
        color="#224466"
        quickShapeActive={false}
        onSetDrawMode={vi.fn()}
        onSelectBrush={onSelectBrush}
        onStrokeWidthChange={vi.fn()}
        onOpacityChange={vi.fn()}
        onStabilizerChange={vi.fn()}
        onColorChange={vi.fn()}
        onToggleQuickShape={vi.fn()}
      />
    );

    expect(
      screen
        .getByRole("toolbar", {
          name: "그리기 옵션 · 현재 반투명 마커",
        })
        .getAttribute("data-studio-active-draw-mode")
    ).toBe("pen");
    const activeTool = screen.getByRole("button", {
      name: "현재 도구 반투명 마커, 9px, 불투명도 90%, 브러시 선택 열기",
    });
    expect(activeTool.getAttribute("data-studio-active-tool-summary")).toBe("pen");
    expect(activeTool.textContent).toContain("반투명 마커");
    expect(activeTool.textContent).toContain("9px · 90%");

    openAdvanced();
    const reset = screen.getByRole("button", {
      name: "반투명 마커 기본값으로 복원, 변경된 설정 1개",
    });
    expect(reset.getAttribute("data-studio-brush-preset-modified")).toBe("true");
    fireEvent.click(reset);
    expect(onSelectBrush).toHaveBeenCalledOnce();
    expect(onSelectBrush.mock.calls[0]?.[0]).toMatchObject({
      id: "marker",
      defaultWidth: 16,
      defaultOpacity: 0.6,
    });

    const quickDetails = screen.getByRole("button", { name: "빠른 세부 옵션 접기" });
    expect(quickDetails.getAttribute("data-studio-draw-advanced-toggle")).toBe("true");
    expect(quickDetails.getAttribute("aria-expanded")).toBe("true");
  });

  it("uses the canonical full-brush restore action and exposes its exact modified count", () => {
    const onRestoreBrushDefaults = vi.fn();
    render(
      <StudioDrawOptionsBar
        drawMode="pen"
        brushId="gpen"
        strokeWidth={11}
        brushOpacity={0.72}
        stabilizer={9}
        color="#224466"
        quickShapeActive={false}
        brushDefaultRestore={{
          sourceName: "G펜",
          modifiedCount: 4,
          loading: false,
          available: true,
        }}
        onRestoreBrushDefaults={onRestoreBrushDefaults}
        onSelectBrush={vi.fn()}
        onStrokeWidthChange={vi.fn()}
        onOpacityChange={vi.fn()}
        onStabilizerChange={vi.fn()}
        onColorChange={vi.fn()}
        onToggleQuickShape={vi.fn()}
      />
    );

    openAdvanced();
    const reset = screen.getByRole("button", {
      name: "G펜 기본값으로 복원, 변경된 설정 4개",
    });
    expect(reset.getAttribute("data-studio-brush-preset-modified-count")).toBe("4");
    fireEvent.click(reset);
    expect(onRestoreBrushDefaults).toHaveBeenCalledOnce();
  });

  it("turns the clean post-restore control into an explicit one-step undo", () => {
    const onRestoreBrushDefaults = vi.fn();
    render(
      <StudioDrawOptionsBar
        drawMode="pen"
        brushId="gpen"
        strokeWidth={7}
        brushOpacity={1}
        stabilizer={5}
        color="#111111"
        quickShapeActive={false}
        brushDefaultRestore={{
          sourceName: "G펜",
          modifiedCount: 0,
          loading: false,
          available: true,
          undoAvailable: true,
        }}
        onRestoreBrushDefaults={onRestoreBrushDefaults}
        onSelectBrush={vi.fn()}
        onStrokeWidthChange={vi.fn()}
        onOpacityChange={vi.fn()}
        onStabilizerChange={vi.fn()}
        onColorChange={vi.fn()}
        onToggleQuickShape={vi.fn()}
      />
    );

    openAdvanced();
    const undo = screen.getByRole("button", { name: "G펜 기본값 복원 취소" });
    expect(undo.getAttribute("aria-label")).toBe("G펜 기본값 복원 취소");
    fireEvent.click(undo);
    expect(onRestoreBrushDefaults).toHaveBeenCalledOnce();
  });

  it("fails closed with a clear reselect instruction when a safe brush baseline is unavailable", () => {
    render(
      <StudioDrawOptionsBar
        drawMode="pen"
        brushId="gpen"
        strokeWidth={7}
        brushOpacity={1}
        stabilizer={5}
        color="#111111"
        quickShapeActive={false}
        brushDefaultRestore={{
          sourceName: "삭제된 저장 브러시",
          modifiedCount: 0,
          loading: false,
          available: false,
        }}
        onRestoreBrushDefaults={vi.fn()}
        onSelectBrush={vi.fn()}
        onStrokeWidthChange={vi.fn()}
        onOpacityChange={vi.fn()}
        onStabilizerChange={vi.fn()}
        onColorChange={vi.fn()}
        onToggleQuickShape={vi.fn()}
      />
    );

    openAdvanced();
    const reset = screen.getByRole("button", {
      name: "삭제된 저장 브러시 기본값 없음, 브러시를 다시 선택하세요",
    });
    expect((reset as HTMLButtonElement).disabled).toBe(true);
    expect(reset.getAttribute("aria-label")).toContain("기본값 없음");
  });

  it("keeps preset reapplication available without falsely marking untouched defaults as changed", () => {
    render(
      <StudioDrawOptionsBar
        drawMode="pen"
        brushId="gpen"
        strokeWidth={7}
        brushOpacity={1}
        stabilizer={5}
        color="#111111"
        quickShapeActive={false}
        onSelectBrush={vi.fn()}
        onStrokeWidthChange={vi.fn()}
        onOpacityChange={vi.fn()}
        onStabilizerChange={vi.fn()}
        onColorChange={vi.fn()}
        onToggleQuickShape={vi.fn()}
      />
    );

    expect(screen.queryByRole("button", { name: "G펜(필압) 기본값 다시 적용" })).toBeNull();
    openAdvanced();
    const reset = screen.getByRole("button", { name: "G펜(필압) 기본값 다시 적용" });
    expect(reset.getAttribute("data-studio-brush-preset-modified")).toBe("false");
    expect(screen.getByRole("button", { name: /현재 도구 G펜\(필압\), 7px/ }).textContent).toContain(
      "7px · 100%",
    );
  });

  it("keeps locked size and opacity explicit in the advanced brush context", () => {
    render(
      <StudioDrawOptionsBar
        drawMode="pen"
        brushId="marker"
        strokeWidth={9}
        brushOpacity={0.9}
        stabilizer={4}
        color="#111111"
        quickShapeActive={false}
        sizeLocked
        opacityLocked
        onSelectBrush={vi.fn()}
        onStrokeWidthChange={vi.fn()}
        onOpacityChange={vi.fn()}
        onStabilizerChange={vi.fn()}
        onColorChange={vi.fn()}
        onToggleQuickShape={vi.fn()}
        onToggleSizeLock={vi.fn()}
        onToggleOpacityLock={vi.fn()}
      />
    );

    openAdvanced();
    expect(
      screen.getByRole("button", { name: "반투명 마커 기본값 다시 적용" }).getAttribute(
        "data-studio-brush-preset-modified",
      ),
    ).toBe("false");
    expect(screen.getByRole("button", { name: "브러시 크기 잠금 해제" }).getAttribute("aria-pressed")).toBe(
      "true",
    );
    expect(
      screen.getByRole("button", { name: "브러시 불투명도 잠금 해제" }).getAttribute("aria-pressed"),
    ).toBe("true");
  });

  it.each([
    ["pixel", "픽셀 펜"],
    ["eraser", "지우개"],
    ["shape", "도형"],
  ] as const)("makes the active %s mode visible without relying on icon recognition", (drawMode, label) => {
    const html = renderToStaticMarkup(
      <StudioDrawOptionsBar
        drawMode={drawMode}
        brushId="pen"
        strokeWidth={6}
        brushOpacity={1}
        stabilizer={4}
        color="#112233"
        quickShapeActive={false}
        onSetDrawMode={vi.fn()}
        onSelectBrush={vi.fn()}
        onStrokeWidthChange={vi.fn()}
        onOpacityChange={vi.fn()}
        onStabilizerChange={vi.fn()}
        onColorChange={vi.fn()}
        onToggleQuickShape={vi.fn()}
      />
    );

    expect(html).toContain(`data-studio-active-draw-mode="${drawMode}"`);
    expect(html).toContain(`data-studio-context-kind="${drawMode}"`);
    expect(html).toContain(label);
    expect(html).not.toContain('aria-label="그리기 모드"');
  });

  it("keeps a named low-density eraser visible while generic eraser mode has no brush identity", () => {
    const named = renderToStaticMarkup(
      <StudioDrawOptionsBar
        drawMode="eraser"
        brushId="kneaded-eraser"
        activeCatalogBrushId="kneaded-eraser"
        activeCatalogBrushName="떡지우개(저농도)"
        brushCatalogItems={STUDIO_ALL_BRUSH_CATALOG_ITEMS}
        strokeWidth={26}
        brushOpacity={0.38}
        stabilizer={0}
        color="#112233"
        quickShapeActive={false}
        onSelectBrush={vi.fn()}
        onStrokeWidthChange={vi.fn()}
        onOpacityChange={vi.fn()}
        onStabilizerChange={vi.fn()}
        onColorChange={vi.fn()}
        onToggleQuickShape={vi.fn()}
      />
    );
    expect(named).toContain("그리기 옵션 · 현재 떡지우개(저농도)");
    expect(named).toContain("현재 도구 떡지우개(저농도), 26px, 지우기 강도 38%");
    expect(named).toContain('data-studio-active-tool-summary="eraser"');

    const generic = renderToStaticMarkup(
      <StudioDrawOptionsBar
        drawMode="eraser"
        brushId="pen"
        strokeWidth={26}
        brushOpacity={0.38}
        stabilizer={0}
        color="#112233"
        quickShapeActive={false}
        onSelectBrush={vi.fn()}
        onStrokeWidthChange={vi.fn()}
        onOpacityChange={vi.fn()}
        onStabilizerChange={vi.fn()}
        onColorChange={vi.fn()}
        onToggleQuickShape={vi.fn()}
      />
    );
    expect(generic).toContain("그리기 옵션 · 현재 지우개");
    expect(generic).not.toContain('data-studio-brush-active-pill="true"');
  });

  it.each([
    ["pen", "브러시 크기", "브러시 불투명도", true],
    ["pixel", "픽셀 펜 굵기", "픽셀 불투명도", false],
    ["eraser", "지우개 크기", "지우기 강도", true],
    ["shape", "도형 선 굵기", "도형 불투명도", false],
  ] as const)(
    "keeps %s properties contextual and hides irrelevant advanced brush settings",
    (drawMode, sizeLabel, opacityLabel, advancedAvailable) => {
      render(
        <StudioDrawOptionsBar
          drawMode={drawMode}
          brushId="pen"
          strokeWidth={6}
          brushOpacity={0.8}
          stabilizer={4}
          color="#112233"
          quickShapeActive={false}
          shapeKind="rect"
          onShapeKindChange={vi.fn()}
          onSelectBrush={vi.fn()}
          onStrokeWidthChange={vi.fn()}
          onOpacityChange={vi.fn()}
          onStabilizerChange={vi.fn()}
          onColorChange={vi.fn()}
          onToggleQuickShape={vi.fn()}
        />
      );

      const size = screen.getByRole<HTMLInputElement>("slider", { name: sizeLabel });
      expect(size.value).toBe("6");
      if (drawMode === "pixel") {
        expect([size.min, size.max]).toEqual(["1", "64"]);
        expect(screen.getByRole("spinbutton", { name: "픽셀 펜 굵기 직접 입력" }).getAttribute("max")).toBe("64");
      }
      expect(screen.getByRole("slider", { name: opacityLabel })).toBeTruthy();
      expect(
        screen.queryByRole("button", { name: "빠른 세부 옵션 펼치기" }) !== null
      ).toBe(advancedAvailable);
    }
  );

  it("uses the StudioPage-owned catalog session instead of mounting a second sheet", () => {
    expect(drawOptionsSource).toContain("brushCatalogOpen?: boolean");
    expect(drawOptionsSource).toContain("onToggleBrushCatalog?: (trigger: HTMLButtonElement) => void");
    expect(drawOptionsSource).not.toContain('import { StudioBrushLibrarySheet }');
    expect(drawOptionsSource).not.toContain("<StudioBrushLibrarySheet");
    expect(drawOptionsSource).not.toContain("setLibraryOpen");
    expect(drawOptionsSource).toContain("toggleBrushCatalog(event.currentTarget)");
    expect(drawOptionsSource).not.toContain("brushLibraryTriggerRef");
  });

  it("keeps every core control reachable in a visible, keyboard-navigable narrow-dock scroller", () => {
    const primaryIndex = drawOptionsSource.indexOf('data-studio-draw-options-primary="true"');
    const utilityIndex = drawOptionsSource.indexOf('data-studio-draw-options-end="true"');
    const advancedIndex = drawOptionsSource.indexOf('data-studio-draw-advanced-toggle="true"');

    expect(primaryIndex).toBeGreaterThan(0);
    expect(utilityIndex).toBeGreaterThan(primaryIndex);
    expect(advancedIndex).toBeGreaterThan(utilityIndex);
    expect(drawOptionsSource).toContain('data-studio-draw-options-scroll="visible"');
    expect(drawOptionsSource).toContain('role="group"');
    expect(drawOptionsSource).toContain("좌우로 스크롤할 수 있어요");
    expect(drawOptionsSource).toContain("overflow-x-auto overflow-y-hidden");
    expect(drawOptionsSource).not.toContain(
      'data-studio-draw-options-primary="true"\n          className="flex min-w-0 flex-1 flex-nowrap items-center gap-1.5 overflow-hidden"'
    );
    for (const control of ["brush", "shape", "size", "opacity", "stabilizer"]) {
      expect(drawOptionsSource).toContain(`data-studio-core-draw-control="${control}"`);
    }
    expect(studioRouteSource).toContain("container-name: studio-draw-options");
    expect(studioRouteSource).toContain("@container studio-draw-options (max-width: 60rem)");
    expect(studioRouteSource).toContain('[data-studio-draw-secondary-action="favorite"]');
    expect(studioRouteSource).toContain('[data-studio-draw-options-primary="true"]::-webkit-scrollbar');
    expect(studioRouteSource).toContain("scrollbar-width: auto");
  });

  it("gives high-frequency primary controls one rich coach target without native-title duplication", () => {
    const html = renderToStaticMarkup(
      <StudioDrawOptionsBar
        drawMode="pen"
        brushId="pen"
        strokeWidth={8}
        brushOpacity={0.85}
        stabilizer={6}
        color="#112233"
        quickShapeActive={false}
        onSetDrawMode={vi.fn()}
        onSelectBrush={vi.fn()}
        onStrokeWidthChange={vi.fn()}
        onOpacityChange={vi.fn()}
        onStabilizerChange={vi.fn()}
        onColorChange={vi.fn()}
        onToggleQuickShape={vi.fn()}
        onToggleFavoriteBrush={vi.fn()}
        onToggleCanvasFlipH={vi.fn()}
        onOpenBrushStudio={vi.fn()}
      />
    );

    const visibleCoachTargets = html.match(/data-studio-tool-hint-target="true"/g)?.length ?? 0;
    expect(visibleCoachTargets).toBeGreaterThanOrEqual(6);
    expect(visibleCoachTargets).toBeLessThanOrEqual(8);
    expect(html).not.toContain('title="캔버스 좌우 반전"');
    expect(html).not.toContain('title="브러시 스튜디오');
    expect(html).not.toContain('title="스마트 도형');
    expect(html).toContain('aria-label="브러시 크기"');
    expect(html).toContain('aria-label="브러시 불투명도"');
  });

  it("assigns semantic animated previews across advanced drawing workflows", () => {
    for (const preview of [
      "brush-size",
      "brush-library",
      "brush-slot",
      "draw-settings",
      "opacity",
      "shape-fill",
      "stabilizer",
      "pressure",
      "symmetry",
      "shape",
      "erase",
    ]) {
      expect(drawOptionsSource).toContain(`"${preview}"`);
    }
    expect(drawOptionsSource).toContain("`symmetry-${item.id}`");
    // 미리보기 변형은 활성 보정 방식을 따르되, 미리보기 변형이 없는 weighted는 adaptive로 보낸다
    // (stabilizer-standard·adaptive·precision만 정의돼 있다). 빠른 도크와 상세 패널 두 곳 모두 같은 규칙이다.
    const modeKeyedStabilizerPreview = '`stabilizer-${stabilizerMode === "weighted" ? "adaptive" : stabilizerMode}`';
    expect(drawOptionsSource.split(modeKeyedStabilizerPreview).length - 1).toBeGreaterThanOrEqual(2);
    // 보정 방식 선택기는 방식별 미리보기 변형을 명시한다(weighted→adaptive 폴백 포함).
    expect(drawOptionsSource).toContain("`stabilizer-${item.previewVariant}`");
    expect(drawOptionsSource).toContain('{ id: "weighted" as const, label: "무게 추", previewVariant: "adaptive" as const }');
    expect(drawOptionsSource).toContain('"post-correction"');
    expect(drawOptionsSource).toContain("`pressure-${item.id}`");

    expect(drawOptionsSource.match(/<StudioToolHintTarget/g)?.length ?? 0).toBeGreaterThanOrEqual(16);
    expect(drawOptionsSource).not.toContain('title="캔버스 좌우 반전"');
    expect(drawOptionsSource).not.toContain('title="브러시 스튜디오');
    expect(drawOptionsSource).not.toContain('title="스마트 도형');
    expect(drawOptionsSource).not.toContain("title={`손떨림 보정");
    expect(drawOptionsSource).not.toContain("title={`후처리");
    expect(drawOptionsSource).not.toContain("title={`보정 방식:");
    expect(drawOptionsSource).not.toContain("title={`필압:");
    expect(drawOptionsSource).not.toContain("title={`대칭:");
  });

  it("describes the next stateful drawing-dock action with an exact preview variant", () => {
    for (const [preview, variantExpression] of [
      ["shape-fill", 'shapeFill ? "disable" : "enable"'],
      ["draw-settings", 'advancedOpen ? "collapse" : "expand"'],
    ]) {
      const previewIndex = drawOptionsSource.indexOf(`"${preview}"`);
      expect(previewIndex, `missing preview family: ${preview}`).toBeGreaterThanOrEqual(0);
      expect(drawOptionsSource.slice(previewIndex, previewIndex + 180)).toContain(variantExpression);
    }
  });

  it("uses exact rich previews for every size and opacity preset without native titles", () => {
    for (const sizeVariant of ["xs", "s", "m", "l", "xl", "xxl"]) {
      expect(drawOptionsConstantsSource).toContain(`preset-${sizeVariant}`);
    }
    for (const opacityVariant of [20, 40, 60, 80, 100]) {
      expect(drawOptionsConstantsSource).toContain(`preset-${opacityVariant}`);
    }
    expect(drawOptionsSource).toContain("BRUSH_SIZE_HINT_VARIANT[chip.id]");
    expect(drawOptionsSource).toContain("BRUSH_OPACITY_HINT_VARIANT[chip.id]");
    expect(drawOptionsSource).toContain('sizeLocked ? "unlock" : "lock"');
    expect(drawOptionsSource).toContain('opacityLocked ? "unlock" : "lock"');
    expect(drawOptionsSource).not.toContain("title=");
    expect(drawOptionsSource).toContain("이후 새로 그리는 획부터 이 크기가 적용돼요.");
    expect(drawOptionsSource).toContain("브러시 프리셋을 선택할 때 해당 프리셋의 기본 크기");
    expect(drawOptionsSource).toContain("브러시 프리셋을 선택할 때 해당 프리셋의 기본 불투명도");
  });

  it("keeps advanced size and opacity presets keyboard-named, stateful, and actionable", () => {
    const onStrokeWidthChange = vi.fn();
    const onOpacityChange = vi.fn();
    const onToggleSizeLock = vi.fn();
    const onToggleOpacityLock = vi.fn();

    render(
      <StudioDrawOptionsBar
        drawMode="pen"
        brushId="pen"
        strokeWidth={24}
        brushOpacity={0.8}
        stabilizer={4}
        color="#112233"
        quickShapeActive={false}
        sizeLocked
        opacityLocked={false}
        onSelectBrush={vi.fn()}
        onStrokeWidthChange={onStrokeWidthChange}
        onOpacityChange={onOpacityChange}
        onStabilizerChange={vi.fn()}
        onColorChange={vi.fn()}
        onToggleQuickShape={vi.fn()}
        onToggleSizeLock={onToggleSizeLock}
        onToggleOpacityLock={onToggleOpacityLock}
      />
    );

    fireEvent.click(screen.getByRole("button", { name: "빠른 세부 옵션 펼치기" }));

    const sizeGroup = screen.getByRole("group", { name: "브러시 크기 프리셋" });
    const activeSize = within(sizeGroup).getByRole("button", {
      name: "브러시 크기 L 24픽셀",
    });
    expect(activeSize.getAttribute("aria-pressed")).toBe("true");
    expect(activeSize.hasAttribute("title")).toBe(false);
    fireEvent.click(within(sizeGroup).getByRole("button", { name: "브러시 크기 XS 2픽셀" }));
    expect(onStrokeWidthChange).toHaveBeenCalledWith(2);

    const sizeUnlock = within(sizeGroup).getByRole("button", {
      name: "브러시 크기 잠금 해제",
    });
    expect(sizeUnlock.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(sizeUnlock);
    expect(onToggleSizeLock).toHaveBeenCalledOnce();

    const opacityGroup = screen.getByRole("group", { name: "브러시 불투명도 프리셋" });
    const activeOpacity = within(opacityGroup).getByRole("button", {
      name: "브러시 불투명도 80%",
    });
    expect(activeOpacity.getAttribute("aria-pressed")).toBe("true");
    expect(activeOpacity.hasAttribute("title")).toBe(false);
    fireEvent.click(
      within(opacityGroup).getByRole("button", { name: "브러시 불투명도 20%" })
    );
    expect(onOpacityChange).toHaveBeenCalledWith(0.2);

    const opacityLock = within(opacityGroup).getByRole("button", {
      name: "브러시 불투명도 잠금",
    });
    expect(opacityLock.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(opacityLock);
    expect(onToggleOpacityLock).toHaveBeenCalledOnce();
  });

  it("keeps symmetry and slots behind the advanced disclosure", () => {
    const html = renderToStaticMarkup(
      <StudioDrawOptionsBar
        drawMode="pen"
        brushId="pen"
        strokeWidth={6}
        brushOpacity={1}
        stabilizer={4}
        color="#112233"
        brushSlots={[
          { brushId: "pen", strokeWidth: 6, brushOpacity: 1 },
          null,
          null,
          null,
          null,
          null,
        ]}
        symmetryType="vertical"
        quickShapeActive={false}
        onSelectBrush={vi.fn()}
        onStrokeWidthChange={vi.fn()}
        onOpacityChange={vi.fn()}
        onStabilizerChange={vi.fn()}
        onColorChange={vi.fn()}
        onToggleQuickShape={vi.fn()}
        onRecallBrushSlot={vi.fn()}
        onAssignBrushSlot={vi.fn()}
        onSymmetryTypeChange={vi.fn()}
      />
    );
    // Progressive disclosure: slots only when advanced is open
    expect(html).not.toContain("브러시 슬롯 1");
    expect(html).toContain('data-studio-draw-advanced-toggle="true"');
    expect(html).not.toContain("대칭 그리기");
    expect(html).not.toContain('aria-label="대칭 세로"');
  });

  it("renders commercial shape strip and fill when shape mode is active", () => {
    const html = renderToStaticMarkup(
      <StudioDrawOptionsBar
        drawMode="shape"
        brushId="pen"
        strokeWidth={4}
        brushOpacity={1}
        stabilizer={0}
        color="#112233"
        quickShapeActive={false}
        shapeKind="rect"
        shapeFill
        onShapeKindChange={vi.fn()}
        onShapeFillChange={vi.fn()}
        onSetDrawMode={vi.fn()}
        onSelectBrush={vi.fn()}
        onStrokeWidthChange={vi.fn()}
        onOpacityChange={vi.fn()}
        onStabilizerChange={vi.fn()}
        onColorChange={vi.fn()}
        onToggleQuickShape={vi.fn()}
      />
    );
    expect(html).toContain('data-studio-shape-strip="true"');
    expect(html).toContain("도형 채우기");
    expect(html).toContain("도형");
    expect(html).toContain('data-studio-context-kind="shape"');
    expect(html).not.toContain('aria-label="그리기 모드"');
  });

  it("keeps unavailable shape fill discoverable from a named disabled coach", () => {
    const html = renderToStaticMarkup(
      <StudioDrawOptionsBar
        drawMode="shape"
        brushId="pen"
        strokeWidth={4}
        brushOpacity={1}
        stabilizer={0}
        color="#112233"
        quickShapeActive={false}
        shapeKind="line"
        shapeFill={false}
        onShapeKindChange={vi.fn()}
        onShapeFillChange={vi.fn()}
        onSelectBrush={vi.fn()}
        onStrokeWidthChange={vi.fn()}
        onOpacityChange={vi.fn()}
        onStabilizerChange={vi.fn()}
        onColorChange={vi.fn()}
        onToggleQuickShape={vi.fn()}
      />
    );

    const unavailableCoach = html.slice(
      html.indexOf('data-studio-tool-hint-unavailable="true"'),
      html.indexOf('data-studio-tool-hint-unavailable="true"') + 900,
    );
    expect(unavailableCoach).toContain('role="group"');
    expect(unavailableCoach).not.toContain('role="button"');
    expect(unavailableCoach).toContain('aria-label="도형 채우기"');
    expect(unavailableCoach).toContain('aria-disabled="true"');
    expect(unavailableCoach).toContain('tabindex="0"');
  });

  it("keeps the fixed dock inside the canvas column when desktop panels are open", () => {
    const html = renderToStaticMarkup(
      <StudioDrawOptionsBar
        docked
        dockInsets={{ left: 308, right: 420 }}
        drawMode="pen"
        brushId="pen"
        strokeWidth={6}
        brushOpacity={1}
        stabilizer={4}
        color="#112233"
        quickShapeActive={false}
        onSelectBrush={vi.fn()}
        onStrokeWidthChange={vi.fn()}
        onOpacityChange={vi.fn()}
        onStabilizerChange={vi.fn()}
        onColorChange={vi.fn()}
        onToggleQuickShape={vi.fn()}
      />
    );
    expect(html).toContain('data-studio-draw-options-dock-left="308"');
    expect(html).toContain('data-studio-draw-options-dock-right="420"');
    expect(html).toContain("100vw - 752px");
    expect(html).toContain("max(calc(100vw - 752px), 20rem)");
    expect(html).toContain("clamp(10.75rem");
    expect(drawOptionsSource).toContain(
      'bottom: "max(0.75rem, env(safe-area-inset-bottom))"',
    );
  });

  it("widens the dock when chrome is intentionally hidden", () => {
    const html = renderToStaticMarkup(
      <StudioDrawOptionsBar
        docked
        dockInsets={{ left: 0, right: 0 }}
        drawMode="pen"
        brushId="pen"
        strokeWidth={6}
        brushOpacity={1}
        stabilizer={4}
        color="#112233"
        quickShapeActive={false}
        onSelectBrush={vi.fn()}
        onStrokeWidthChange={vi.fn()}
        onOpacityChange={vi.fn()}
        onStabilizerChange={vi.fn()}
        onColorChange={vi.fn()}
        onToggleQuickShape={vi.fn()}
      />
    );
    expect(html).toContain('data-studio-draw-options-dock-left="0"');
    expect(html).toContain('data-studio-draw-options-dock-right="0"');
    expect(html).toContain("100vw - 24px");
    expect(html).toContain("max(calc(100vw - 24px), 20rem)");
  });

  it("keeps the brush library a keyboard-friendly non-modal popover", () => {
    const html = renderToStaticMarkup(
      <StudioBrushLibrarySheet
        open
        activeBrushId="pen"
        onClose={vi.fn()}
        onSelect={vi.fn()}
      />
    );
    expect(html).toContain('role="dialog"');
    expect(html).toContain('aria-describedby="');
    expect(html).not.toContain('aria-modal="true"');
  });

  it("세부 옵션 행이 열린 상태에서 Escape 키 입력 시 세부 행을 닫고 토글 버튼으로 포커스를 복원한다", () => {
    const { container } = render(
      <StudioDrawOptionsBar
        drawMode="pen"
        brushId="pen"
        strokeWidth={6}
        brushOpacity={1}
        stabilizer={4}
        color="#112233"
        quickShapeActive={false}
        onSelectBrush={vi.fn()}
        onStrokeWidthChange={vi.fn()}
        onOpacityChange={vi.fn()}
        onStabilizerChange={vi.fn()}
        onColorChange={vi.fn()}
        onToggleQuickShape={vi.fn()}
      />
    );
    const toggle = container.querySelector<HTMLButtonElement>('[data-studio-draw-advanced-toggle="true"]');
    expect(toggle).not.toBeNull();
    expect(toggle?.getAttribute("aria-expanded")).toBe("false");

    fireEvent.click(toggle!);
    expect(toggle?.getAttribute("aria-expanded")).toBe("true");
    const advancedRow = container.querySelector<HTMLElement>("#studio-draw-advanced");
    expect(advancedRow).not.toBeNull();

    fireEvent.keyDown(advancedRow!, { key: "Escape" });
    expect(toggle?.getAttribute("aria-expanded")).toBe("false");
    expect(container.querySelector("#studio-draw-advanced")).toBeNull();
    expect(document.activeElement).toBe(toggle);
  });

  it("세부 옵션 그룹을 3개의 접기 패널로 분리하고 44px 촉각 타깃 및 쉬운 한국어 라벨을 유지한다", () => {
    const pixelRender = render(
      <StudioDrawOptionsBar
        drawMode="pixel"
        brushId="pen"
        strokeWidth={6}
        brushOpacity={1}
        stabilizer={4}
        color="#112233"
        quickShapeActive={false}
        onSelectBrush={vi.fn()}
        onStrokeWidthChange={vi.fn()}
        onOpacityChange={vi.fn()}
        onStabilizerChange={vi.fn()}
        onColorChange={vi.fn()}
        onToggleQuickShape={vi.fn()}
      />
    );
    expect(pixelRender.container.textContent).toContain("6px 도트 펜 · 번짐 없음");
    pixelRender.unmount();
    const { container } = render(
      <StudioDrawOptionsBar
        drawMode="pen"
        brushId="pen"
        strokeWidth={6}
        brushOpacity={1}
        stabilizer={4}
        stampTuning={{ flow: 0.8, hardness: 0.9, minSize: 0.2 }}
        onStampTuningChange={vi.fn()}
        color="#112233"
        symmetryType="silk"
        quickShapeActive={false}
        onSelectBrush={vi.fn()}
        onStrokeWidthChange={vi.fn()}
        onOpacityChange={vi.fn()}
        onStabilizerChange={vi.fn()}
        onColorChange={vi.fn()}
        onToggleQuickShape={vi.fn()}
        onRecallBrushSlot={vi.fn()}
        onAssignBrushSlot={vi.fn()}
        onSymmetryTypeChange={vi.fn()}
      />
    );

    const toggle = container.querySelector<HTMLButtonElement>('[data-studio-draw-advanced-toggle="true"]');
    expect(toggle).not.toBeNull();
    expect(toggle?.className).toContain("min-h-11");
    fireEvent.click(toggle!);

    const groupIds = [
      "draw-advanced-group-stabilizer",
      "draw-advanced-group-symmetry",
      "draw-advanced-group-slots",
    ] as const;
    for (const id of groupIds) {
      const details = container.querySelector<HTMLDetailsElement>(`[data-testid="${id}"]`);
      expect(details).not.toBeNull();
      expect(details?.open).toBe(false);
      const summary = details?.querySelector("summary");
      expect(summary?.className).toContain("min-h-11");
    }

    const advancedRow = container.querySelector<HTMLElement>("#studio-draw-advanced");
    expect(advancedRow?.textContent).toContain("칠 농도");
    expect(advancedRow?.textContent).toContain("테두리 선명도");
    const symmetryGroup = container.querySelector<HTMLDetailsElement>('[data-testid="draw-advanced-group-symmetry"]');
    expect(symmetryGroup?.textContent).toContain("부드러운 선 · 실크");
  });

  it("크기·불투명도·보정 프리셋 칩에 44px 터치 영역, 고정폭 수치, 촉각 반응을 적용하고 모션 축소 시 진동을 생략한다", () => {
    const originalVibrateDescriptor = Object.getOwnPropertyDescriptor(navigator, "vibrate");
    const originalMatchMedia = window.matchMedia;
    const setReducedMotion = (reduced: boolean) => {
      window.matchMedia = vi.fn().mockImplementation((query: string) => ({
        matches: query === "(prefers-reduced-motion: reduce)" ? reduced : false,
        media: query,
        onchange: null,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        addListener: vi.fn(),
        removeListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })) as unknown as typeof window.matchMedia;
    };
    const vibrate = vi.fn().mockReturnValue(true);
    Object.defineProperty(navigator, "vibrate", {
      configurable: true,
      writable: true,
      value: vibrate,
    });

    try {
      setReducedMotion(false);
      const onStrokeWidthChange = vi.fn();
      const onOpacityChange = vi.fn();
      const onStabilizerChange = vi.fn();
      const onCycleStabilizer = vi.fn();

      const { container } = render(
        <StudioDrawOptionsBar
          drawMode="pen"
          brushId="pen"
          strokeWidth={12}
          brushOpacity={0.8}
          stabilizer={5}
          postCorrection={3}
          color="#112233"
          quickShapeActive={false}
          onSelectBrush={vi.fn()}
          onStrokeWidthChange={onStrokeWidthChange}
          onOpacityChange={onOpacityChange}
          onStabilizerChange={onStabilizerChange}
          onCycleStabilizer={onCycleStabilizer}
          onPostCorrectionChange={vi.fn()}
          onColorChange={vi.fn()}
          onToggleQuickShape={vi.fn()}
        />
      );

      // 크기 미리보기는 불필요한 contents 래퍼 없이 직접 컨테이너 쿼리 속성을 가진다.
      const sizePreview = container.querySelector('[data-studio-draw-size-preview="true"]');
      expect(sizePreview?.getAttribute("data-studio-size-preview")).toBe("true");

      // 기본 바 보정 순환 칩: 44px, 고정폭 2ch 수치, 촉각 진동.
      const primaryStabilizer = container.querySelector<HTMLButtonElement>(
        '[data-studio-core-draw-control="stabilizer"]'
      );
      expect(primaryStabilizer).not.toBeNull();
      expect(primaryStabilizer?.className).toContain("min-h-11");
      expect(primaryStabilizer?.className).toContain("min-w-11");
      expect(primaryStabilizer?.className).toContain("motion-safe:enabled:active:scale-[0.98]");
      expect(primaryStabilizer?.className).toContain("motion-reduce:transform-none");
      expect(primaryStabilizer?.querySelector(".tabular-nums")?.className).toContain("min-w-[2ch]");
      fireEvent.click(primaryStabilizer!);
      expect(onCycleStabilizer).toHaveBeenCalledOnce();
      expect(vibrate).toHaveBeenCalledWith(8);

      openAdvanced();
      const presetGroups = [
        screen.getByRole("group", { name: "브러시 크기 프리셋" }),
        screen.getByRole("group", { name: "브러시 불투명도 프리셋" }),
        screen.getByRole("group", { name: "손떨림 보정 강도 프리셋" }),
      ];
      for (const group of presetGroups) {
        const chips = within(group).getAllByRole("button");
        expect(chips.length).toBeGreaterThan(0);
        for (const chip of chips) {
          expect(chip.className).toContain("min-h-11");
          expect(chip.className).toContain("min-w-11");
          expect(chip.className).toContain("tabular-nums");
          expect(chip.className).toContain("transition-[background-color,border-color,color,scale]");
          expect(chip.className).toContain("motion-safe:enabled:active:scale-[0.98]");
          expect(chip.className).toContain("motion-reduce:transition-none");
          expect(chip.className).toContain("motion-reduce:transform-none");
          expect(chip.className).not.toContain("transition-all");
          expect(chip.className).not.toContain("backdrop-blur");
        }
      }

      vibrate.mockClear();
      fireEvent.click(screen.getByRole("button", { name: "브러시 크기 M 12픽셀" }));
      fireEvent.click(screen.getByRole("button", { name: "브러시 불투명도 60%" }));
      fireEvent.click(screen.getByRole("button", { name: "손떨림 보정 정밀 8" }));
      expect(onStrokeWidthChange).toHaveBeenCalledWith(12);
      expect(onOpacityChange).toHaveBeenCalledWith(0.6);
      expect(onStabilizerChange).toHaveBeenCalledWith(8);
      expect(vibrate).toHaveBeenCalledTimes(3);

      // prefers-reduced-motion: reduce 활성화 시 진동은 생략하고 값 반영만 유지한다.
      setReducedMotion(true);
      vibrate.mockClear();
      fireEvent.click(screen.getByRole("button", { name: "브러시 크기 S 6픽셀" }));
      fireEvent.click(screen.getByRole("button", { name: "브러시 불투명도 40%" }));
      fireEvent.click(screen.getByRole("button", { name: "손떨림 보정 스케치 2" }));
      expect(onStrokeWidthChange).toHaveBeenCalledWith(6);
      expect(onOpacityChange).toHaveBeenCalledWith(0.4);
      expect(onStabilizerChange).toHaveBeenCalledWith(2);
      expect(vibrate).not.toHaveBeenCalled();
    } finally {
      window.matchMedia = originalMatchMedia;
      if (originalVibrateDescriptor) {
        Object.defineProperty(navigator, "vibrate", originalVibrateDescriptor);
      } else {
        Reflect.deleteProperty(navigator, "vibrate");
      }
    }
  });

  it("StudioBrushSizePresetGrid는 44px 촉각 칩과 고정폭 수치를 유지하고 영어 화면에서 한글을 노출하지 않는다", () => {
    const originalVibrateDescriptor = Object.getOwnPropertyDescriptor(navigator, "vibrate");
    const originalMatchMedia = window.matchMedia;
    const setReducedMotion = (reduced: boolean) => {
      window.matchMedia = vi.fn().mockImplementation((query: string) => ({
        matches: query === "(prefers-reduced-motion: reduce)" ? reduced : false,
        media: query,
        onchange: null,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        addListener: vi.fn(),
        removeListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })) as unknown as typeof window.matchMedia;
    };
    const vibrate = vi.fn().mockReturnValue(true);
    Object.defineProperty(navigator, "vibrate", {
      configurable: true,
      writable: true,
      value: vibrate,
    });

    try {
      setReducedMotion(false);
      showStudioIn("en");
      const onCommit = vi.fn();
      const { container } = render(
        <StudioBrushSizePresetGrid activeSize={15} recentSizes={[13, 27]} onCommit={onCommit} />
      );
      fireEvent.click(screen.getByText("More sizes"));
      expect(hangulOnScreen(container)).toEqual([]);

      const buttons = screen.getAllByRole("button");
      expect(buttons.length).toBeGreaterThanOrEqual(13);
      for (const button of buttons) {
        expect(button.className).toContain("min-h-11");
        expect(button.className).toContain("min-w-11");
        expect(button.className).toContain("tabular-nums");
        expect(button.className).toContain("transition-[background-color,border-color,color,scale]");
        expect(button.className).toContain("motion-safe:enabled:active:scale-[0.98]");
        expect(button.className).toContain("motion-reduce:transition-none");
        expect(button.className).toContain("motion-reduce:transform-none");
        expect(button.className).not.toContain("transition-all");
        expect(button.className).not.toContain("backdrop-blur");
      }

      fireEvent.click(screen.getByRole("button", { name: "Brush size 50px" }));
      fireEvent.click(screen.getByRole("button", { name: "Recent brush size 13px" }));
      expect(onCommit).toHaveBeenNthCalledWith(1, 50);
      expect(onCommit).toHaveBeenNthCalledWith(2, 13);
      expect(vibrate).toHaveBeenCalledTimes(2);
      expect(vibrate).toHaveBeenLastCalledWith(8);

      setReducedMotion(true);
      vibrate.mockClear();
      fireEvent.click(screen.getByRole("button", { name: "Brush size 5px" }));
      expect(onCommit).toHaveBeenLastCalledWith(5);
      expect(vibrate).not.toHaveBeenCalled();
    } finally {
      showStudioIn("ko");
      window.matchMedia = originalMatchMedia;
      if (originalVibrateDescriptor) {
        Object.defineProperty(navigator, "vibrate", originalVibrateDescriptor);
      } else {
        Reflect.deleteProperty(navigator, "vibrate");
      }
    }
  });
});

