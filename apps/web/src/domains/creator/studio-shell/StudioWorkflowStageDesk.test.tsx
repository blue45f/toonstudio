// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { studioProjectFormatProfile } from "../project/project-format-catalog";
import { StudioInspectorEmptyCoachSection } from "../StudioInspectorEmptyCoachSection";
import type { StudioInspectorAsideModel } from "../useStudioInspectorAsideModel";
import { setStudioCanvasFocusMode } from "./studio-canvas-focus-mode";
import { StudioCreateFormatStep } from "./StudioCreateChoiceSteps";
import { StudioCreateQuickPresetStrip } from "./StudioCreateQuickPresetStrip";
import { STUDIO_GUIDED_GENRE_STARTERS } from "./guided-flow/studio-guided-flow-catalog";
import {
  consumeStudioFormatStarterPenWidth,
  persistStudioFormatStarterBundle,
  readStudioFormatStarterBundle,
  resolveRecommendedExportPreset,
  resolveStudioFormatStarterBundle,
  setStudioWorkflowDeskStage,
} from "./studio-workflow-stage-desk";
import { StudioWorkflowStageSwitcher } from "./StudioWorkflowStageSwitcher";

const HANGUL_RE = /[가-힣]/u;

function createInspectorModel(
  overrides: Partial<Record<string, unknown>> = {},
): StudioInspectorAsideModel {
  return {
    activateCanvasTool: vi.fn(),
    announceDrawingShortcut: vi.fn(),
    changeInspectorLayout: vi.fn(),
    disarmAllPixelTools: vi.fn(),
    inspectorContentMode: "empty",
    inspectorLayout: { primary: "properties", document: "canvas", image: "quick" },
    openFeatureTutorial: vi.fn(),
    setEyedropperActive: vi.fn(),
    setMenu: vi.fn(),
    setShowWebtoonGuides: vi.fn(),
    setStrokeWidth: vi.fn(),
    setUnselectedImageToolsVisible: vi.fn(),
    showWebtoonGuides: false,
    unselectedImageToolsVisible: false,
    ...overrides,
  } as unknown as StudioInspectorAsideModel;
}

beforeEach(() => {
  window.localStorage.clear();
  useI18n.setState({ lang: "ko" });
  setStudioCanvasFocusMode("focus");
  setStudioWorkflowDeskStage("draw");
});

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  useI18n.setState({ lang: "ko" });
  setStudioCanvasFocusMode("focus");
  setStudioWorkflowDeskStage("draw");
});

describe("첫 선택 1회 자동 프리셋 번들", () => {
  it("세로 웹툰·4컷 SNS·출판 페이지 규격을 캔버스·펜·말풍선·출고 프리셋으로 묶고 EN 한글을 남기지 않는다", () => {
    const vertical = resolveStudioFormatStarterBundle("vertical-webtoon");
    expect(vertical).toMatchObject({
      canvasWidth: 1080,
      canvasHeight: 8000,
      penWidth: 4,
      balloonFontSize: 28,
      exportPresetId: "generic-webtoon",
      penApplied: false,
    });
    expect(resolveRecommendedExportPreset("vertical-webtoon")?.id).toBe("generic-webtoon");
    expect(vertical.summaryKo).toBe("세로 웹툰에 맞춰 펜·말풍선·분할 규격을 바로 준비해요");
    expect(HANGUL_RE.test(vertical.summaryEn)).toBe(false);

    const cuttoon = resolveStudioFormatStarterBundle("cuttoon");
    expect(cuttoon).toMatchObject({
      canvasWidth: 1080,
      canvasHeight: 1080,
      penWidth: 5,
      balloonFontSize: 36,
      exportPresetId: "sns-card",
    });
    expect(resolveRecommendedExportPreset("cuttoon")?.id).toBe("sns-card");
    expect(HANGUL_RE.test(cuttoon.summaryEn)).toBe(false);

    const pageComic = resolveStudioFormatStarterBundle("page-comic");
    expect(pageComic).toMatchObject({
      canvasWidth: 1600,
      canvasHeight: 2400,
      penWidth: 3,
      balloonFontSize: 24,
      exportPresetId: "print-edition",
    });
    expect(resolveRecommendedExportPreset("page-comic")?.id).toBe("print-edition");
    expect(HANGUL_RE.test(pageComic.summaryEn)).toBe(false);

    expect(resolveStudioFormatStarterBundle(undefined).formatId).toBe("vertical-webtoon");
  });

  it("저장된 펜 굵기를 정확히 한 번만 적용해 이후 사용자 수정을 덮어쓰지 않는다", () => {
    persistStudioFormatStarterBundle("cuttoon");
    expect(readStudioFormatStarterBundle()?.penApplied).toBe(false);
    expect(consumeStudioFormatStarterPenWidth()).toBe(5);
    expect(readStudioFormatStarterBundle()?.penApplied).toBe(true);
    expect(consumeStudioFormatStarterPenWidth()).toBeNull();
  });

  it("형식 선택 카드 클릭 시 번들을 저장하고 1줄 친절 요약을 표시한다", () => {
    const onFormat = vi.fn();
    const { rerender } = render(
      <StudioCreateFormatStep
        format={studioProjectFormatProfile("vertical-webtoon")}
        auxiliary={null}
        locale="ko"
        onFormat={onFormat}
        onAuxiliary={vi.fn()}
        primaryAction={null}
      />,
    );

    const summary = screen.getByTestId("studio-format-starter-summary");
    expect(summary.textContent).toBe("세로 웹툰에 맞춰 펜·말풍선·분할 규격을 바로 준비해요");
    expect(summary.getAttribute("data-starter-canvas")).toBe("1080x8000");
    expect(summary.getAttribute("data-starter-pen-width")).toBe("4");
    expect(summary.getAttribute("data-starter-balloon-font-size")).toBe("28");
    expect(summary.getAttribute("data-starter-export-preset")).toBe("generic-webtoon");

    const cuttoonButton = document.querySelector<HTMLButtonElement>('[data-studio-create-format="cuttoon"]');
    if (!cuttoonButton) throw new Error("4컷 SNS 형식 버튼이 없습니다.");
    fireEvent.click(cuttoonButton);

    expect(onFormat).toHaveBeenCalledTimes(1);
    expect(readStudioFormatStarterBundle()?.formatId).toBe("cuttoon");

    rerender(
      <StudioCreateFormatStep
        format={studioProjectFormatProfile("page-comic")}
        auxiliary={null}
        locale="ko"
        onFormat={onFormat}
        onAuxiliary={vi.fn()}
        primaryAction={null}
      />,
    );
    expect(screen.getByTestId("studio-format-starter-summary").textContent).toBe(
      "출판 페이지에 맞춰 펜·말풍선·인쇄 규격을 바로 준비해요",
    );
  });

  it("장르 예시 선택 시에도 번들을 저장하고 준비 바에 1줄 요약을 보여 준다", () => {
    const daily = STUDIO_GUIDED_GENRE_STARTERS[2]!;
    const onSelectPreset = vi.fn();
    render(
      <StudioCreateQuickPresetStrip
        activePresetId={daily.quickPresetId}
        onSelectPreset={onSelectPreset}
        onQuickStart={vi.fn()}
      />,
    );

    expect(screen.getByTestId("studio-quick-preset-starter-summary").textContent).toBe(
      "4컷 SNS 규격에 맞춰 펜·말풍선·카드 크기를 바로 준비해요",
    );

    fireEvent.click(screen.getByTestId(`studio-quick-preset-${daily.quickPresetId}`));
    expect(readStudioFormatStarterBundle()?.formatId).toBe("cuttoon");
    expect(onSelectPreset).toHaveBeenCalledWith(daily);
  });

  it("빈 캔버스 시작 안내에서 펜을 처음 누를 때만 번들 펜 굵기를 적용한다", () => {
    persistStudioFormatStarterBundle("cuttoon");
    const setStrokeWidth = vi.fn();
    const model = createInspectorModel({ setStrokeWidth });
    render(<StudioInspectorEmptyCoachSection model={model} />);

    expect(screen.getByTestId("studio-starter-bundle-notice").textContent).toContain("4컷 SNS");

    const penButton = screen.getByRole("button", { name: "펜으로 그리기" });
    fireEvent.click(penButton);
    fireEvent.click(penButton);

    expect(setStrokeWidth).toHaveBeenCalledTimes(1);
    expect(setStrokeWidth).toHaveBeenCalledWith(5);
  });
});

describe("스튜디오 4단계 책상 전환기(전체 도구 모드용)", () => {
  it("집중 캔버스 기본 모드에서는 숨기고, 전체 도구 모드에서만 표시한다", () => {
    const model = createInspectorModel();
    render(<StudioInspectorEmptyCoachSection model={model} />);
    expect(screen.queryByTestId("studio-workflow-stage-switcher")).toBeNull();

    act(() => setStudioCanvasFocusMode("full-tools"));
    expect(screen.getByTestId("studio-workflow-stage-switcher")).toBeTruthy();
  });

  it("콘티·그리기·식자·내보내기 4단계 전환(min-h-11, aria-pressed)과 닫힌 단일 깊이 다른 단계 도구를 유지한다", () => {
    persistStudioFormatStarterBundle("page-comic");
    const model = createInspectorModel();
    const { container } = render(<StudioWorkflowStageSwitcher model={model} />);

    const stageIds = ["conti", "draw", "lettering", "export"] as const;
    for (const id of stageIds) {
      const button = screen.getByTestId(`studio-stage-tab-${id}`);
      expect(button.className).toContain("min-h-11");
      expect(button.getAttribute("aria-pressed")).toBe(id === "draw" ? "true" : "false");
    }

    const otherTools = screen.getByTestId<HTMLDetailsElement>("studio-stage-desk-other-tools");
    expect(otherTools.open).toBe(false);
    expect(container.querySelectorAll("details details")).toHaveLength(0);
    expect(otherTools.querySelector("summary")?.textContent).toContain("다른 단계 도구");

    fireEvent.click(screen.getByTestId("studio-stage-apply-pen-preset"));
    expect(model.setStrokeWidth).toHaveBeenCalledWith(3);

    fireEvent.click(screen.getByTestId("studio-stage-tab-conti"));
    expect(screen.getByTestId("studio-stage-tab-conti").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("studio-stage-tab-draw").getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(screen.getByTestId("studio-stage-action-conti-cut"));
    expect(model.setMenu).toHaveBeenCalledWith("cut");
    fireEvent.click(screen.getByTestId("studio-stage-action-conti-guides"));
    expect(model.setShowWebtoonGuides).toHaveBeenCalledWith(true);

    fireEvent.click(screen.getByTestId("studio-stage-tab-lettering"));
    expect(screen.getByTestId("studio-stage-desk-active-panel").textContent).toContain("24px");
    fireEvent.click(screen.getByTestId("studio-stage-action-lettering-bubble"));
    expect(model.setMenu).toHaveBeenCalledWith("bubble");

    fireEvent.click(screen.getByTestId("studio-stage-tab-export"));
    expect(screen.getByTestId("studio-stage-desk-active-panel").textContent).toContain("단행본 인쇄");
    fireEvent.click(screen.getByTestId("studio-stage-action-export-publish"));
    expect(model.disarmAllPixelTools).toHaveBeenCalled();
    expect(model.changeInspectorLayout).toHaveBeenCalledWith(
      expect.objectContaining({ primary: "publish" }),
    );

    const summary = otherTools.querySelector("summary");
    if (!summary) throw new Error("다른 단계 도구 요약이 없습니다.");
    fireEvent.click(summary);
    expect(otherTools.open).toBe(true);
    const otherDrawPen = within(otherTools).getByTestId("studio-stage-other-action-draw-pen");
    fireEvent.click(otherDrawPen);
    expect(screen.getByTestId("studio-stage-tab-draw").getAttribute("aria-pressed")).toBe("true");
    expect(model.activateCanvasTool).toHaveBeenCalledWith("draw", "pen");
  });

  it("영어 모드에서는 모든 단계와 접힘 도구 목록에 한글이 남지 않는다", () => {
    useI18n.setState({ lang: "en" });
    persistStudioFormatStarterBundle("cuttoon");
    const model = createInspectorModel();
    const { container } = render(<StudioWorkflowStageSwitcher model={model} />);

    for (const id of ["conti", "draw", "lettering", "export"] as const) {
      fireEvent.click(screen.getByTestId(`studio-stage-tab-${id}`));
      expect(HANGUL_RE.test(container.textContent ?? "")).toBe(false);
    }

    const otherTools = screen.getByTestId<HTMLDetailsElement>("studio-stage-desk-other-tools");
    const summary = otherTools.querySelector("summary");
    if (summary) fireEvent.click(summary);
    expect(HANGUL_RE.test(container.textContent ?? "")).toBe(false);
  });
});
