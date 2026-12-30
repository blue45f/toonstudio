// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { analyzeStudioScrollRhythm } from "../studio-scroll-rhythm";

import { StudioWebtoonViewAreaOverlay } from "./StudioWebtoonViewAreaOverlay";

const initialLang = useI18n.getState().lang;

afterEach(() => {
  cleanup();
  useI18n.setState({ lang: initialLang });
});

describe("StudioWebtoonViewAreaOverlay", () => {
  beforeEach(() => {
    useI18n.setState({ lang: "ko" });
  });

  it("원고 길이가 한 화면 이하이면 어느 비율에서나 원고 전체를 보여 준다", () => {
    render(<StudioWebtoonViewAreaOverlay canvasWidth={720} canvasHeight={1_280} scrollTop={450} />);
    for (const ratio of ["9:19.5", "9:16", "9:20"]) {
      fireEvent.click(screen.getByRole("button", { name: ratio }));
      expect(screen.getByText("한 화면에 다 보여요")).toBeTruthy();
      const frame = document.querySelector("[data-view-area-window]");
      expect(frame?.getAttribute("data-window-top")).toBe("0");
      expect(frame?.getAttribute("data-window-height")).toBe("1280");
    }
  });

  it.each([
    { height: 4_000, top: -20, scale: 1, y: 0, position: "1 / 3화면" },
    { height: 4_000, top: 1_560, scale: 0.5, y: 1_560, position: "2 / 3화면" },
    { height: 4_000, top: 2_440, scale: 2, y: 2_440, position: "3 / 3화면" },
    { height: 3_120, top: 9_999, scale: 1, y: 1_560, position: "2 / 2화면" },
    { height: 1_561, top: 1, scale: 1, y: 1, position: "2 / 2화면" },
  ])("원고 높이 $height, 스크롤 $top, 배율 $scale에서 $position 표시", ({ height, top, scale, y, position }) => {
    render(<StudioWebtoonViewAreaOverlay canvasWidth={720} canvasHeight={height} scrollTop={top} scale={scale} />);
    const frame = document.querySelector<HTMLElement>("[data-view-area-window]");
    expect(frame?.style.top).toBe(`${y * scale}px`);
    expect(frame?.style.height).toBe(`${1_560 * scale}px`);
    expect(screen.getByRole("toolbar").contains(screen.getByText(position))).toBe(true);
  });

  it("안전선만 숨겨도 현재 위치와 화면비를 유지하고, 지정한 안전선 설정을 우선한다", () => {
    const props = { canvasWidth: 720, canvasHeight: 4_000, scrollTop: 600 };
    const view = render(<StudioWebtoonViewAreaOverlay {...props} />);
    const margins = () => document.querySelectorAll("[data-view-area-safe-margin]");
    const button = screen.getByRole("button", { name: "안전선" });
    expect(margins()).toHaveLength(2);
    fireEvent.click(button);
    expect(button.getAttribute("aria-pressed")).toBe("false");
    expect(margins()).toHaveLength(0);
    expect(document.querySelector("[data-view-area-window]")?.getAttribute("data-window-top")).toBe("600");
    expect(screen.getByRole("button", { name: "9:19.5" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(button);
    expect(margins()).toHaveLength(2);
    view.rerender(<StudioWebtoonViewAreaOverlay {...props} showSafeMargins={false} />);
    expect(screen.queryByRole("button", { name: "안전선" })).toBeNull();
    expect(margins()).toHaveLength(0);
    view.rerender(<StudioWebtoonViewAreaOverlay {...props} showSafeMargins />);
    expect(screen.queryByRole("button", { name: "안전선" })).toBeNull();
    expect(margins()).toHaveLength(2);
  });

  it("영어로 화면비를 바꾸면 끝 위치를 다시 계산하고 조작부와 번호는 확대된 원고 밖에 남긴다", () => {
    useI18n.setState({ lang: "en" });
    const host = document.createElement("div");
    const onToggleVisible = vi.fn();
    render(
      <StudioWebtoonViewAreaOverlay canvasWidth={720} canvasHeight={1_600} scrollTop={400}
        maskHost={host} maskTransform="scale(2)" visible onToggleVisible={onToggleVisible} />,
    );
    expect(screen.getByText("Screen 2 of 2")).toBeTruthy();
    expect(host.textContent).toBe("");
    fireEvent.click(screen.getByRole("button", { name: "9:20" }));
    expect(screen.getByText("Fits on one screen")).toBeTruthy();
    expect(host.querySelector("[data-view-area-window]")?.getAttribute("data-window-top")).toBe("0");
    const opacity = screen.getByRole("slider", { name: "Mask opacity" });
    fireEvent.change(opacity, { target: { value: "35" } });
    expect(opacity.getAttribute("aria-valuetext")).toBe("35%");
    fireEvent.click(screen.getByRole("button", { name: "Close phone preview" }));
    expect(onToggleVisible).toHaveBeenCalledWith(false);
  });

  it("9:16 / 9:19.5 / 9:20 스마트폰 시야 비율에 맞춰 실시간 반투명 마스크와 창 높이를 갱신한다", () => {
    render(
      <StudioWebtoonViewAreaOverlay
        canvasWidth={720}
        canvasHeight={4_000}
        scrollTop={500}
        panels={[
          { id: "cut-normal", y: 100, height: 900 },
          { id: "cut-tall", y: 1_200, height: 2_300 },
        ]}
      />,
    );

    const overlay = document.querySelector('[data-webtoon-view-area-overlay="true"]')!;
    const windowEl = () => document.querySelector('[data-view-area-window="true"]')!;

    // 기본 9:19.5 -> round(720 * 19.5 / 9) = 1560px
    expect(overlay.getAttribute("data-aspect-ratio")).toBe("9:19.5");
    expect(windowEl().getAttribute("data-window-top")).toBe("500");
    expect(windowEl().getAttribute("data-window-height")).toBe("1560");
    // 2300 / 1560 = 1.47 > 1.4 -> 긴 컷 1건 경고 표시
    expect(screen.getByText("긴 컷 1건")).toBeTruthy();

    // 9:16 전환 -> round(720 * 16 / 9) = 1280px
    fireEvent.click(screen.getByRole("button", { name: "9:16" }));
    expect(overlay.getAttribute("data-aspect-ratio")).toBe("9:16");
    expect(windowEl().getAttribute("data-window-height")).toBe("1280");

    // 9:20 전환 -> round(720 * 20 / 9) = 1600px
    fireEvent.click(screen.getByRole("button", { name: "9:20" }));
    expect(overlay.getAttribute("data-aspect-ratio")).toBe("9:20");
    expect(windowEl().getAttribute("data-window-height")).toBe("1600");

    // 마스크 토글 끄기
    fireEvent.click(screen.getByRole("button", { name: "시야 마스크 켜짐" }));
    expect(overlay.getAttribute("data-mask-visible")).toBe("false");
    expect(document.querySelector('[data-view-area-mask-layer="true"]')).toBeNull();
  });
});

describe("analyzeStudioScrollRhythm — OVERSIZED_PANEL 감지", () => {
  it("panel.height / viewportHeight <= 1.4 컷에는 경고를 내지 않고, > 1.4 초과 컷에는 OVERSIZED_PANEL을 감지한다", () => {
    const safeResult = analyzeStudioScrollRhythm(
      [
        {
          id: "safe-page",
          canvasH: 3_000,
          elements: [{ id: "p-ok", type: "frame", y: 100, height: 1_792 }], // 1792 / 1280 = 1.40
        },
      ],
      { viewportHeightPx: 1_280 },
    );
    expect(safeResult.pages[0]?.oversizedPanelCount).toBe(0);
    expect(safeResult.insights.some((i) => i.code === "OVERSIZED_PANEL")).toBe(false);

    const warnResult = analyzeStudioScrollRhythm(
      [
        {
          id: "warn-page",
          canvasH: 3_200,
          elements: [{ id: "p-tall", type: "panel", y: 100, height: 2_048 }], // 2048 / 1280 = 1.60
        },
      ],
      { viewportHeightPx: 1_280 },
    );
    expect(warnResult.pages[0]?.oversizedPanelCount).toBe(1);
    expect(warnResult.pages[0]?.tallestPanelScreens).toBe(1.6);
    expect(warnResult.insights).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: "OVERSIZED_PANEL",
          severity: "warning",
          pageId: "warn-page",
          params: { panelScreens: "1.6", count: "1" },
        }),
      ]),
    );

    const criticalResult = analyzeStudioScrollRhythm(
      [
        {
          id: "crit-page",
          canvasH: 4_000,
          elements: [{ id: "p-huge", type: "frame", y: 50, height: 3_200 }], // 3200 / 1280 = 2.50
        },
      ],
      { viewportHeightPx: 1_280 },
    );
    expect(criticalResult.insights).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: "OVERSIZED_PANEL",
          severity: "critical",
          pageId: "crit-page",
        }),
      ]),
    );
  });
});
