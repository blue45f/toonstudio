// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";
import { StudioInspectorTypographySection } from "../StudioInspectorTypographySection";
import {
  resetStudioInspectorSectionStateCache,
  STUDIO_INSPECTOR_SECTION_STATE_STORAGE_KEY,
} from "../inspector/inspector-section-state";
import { listTextFlowShapes } from "./studio-text-shape-flow";
import type { TextEl } from "../studio-element-model";

describe("StudioInspectorTypographySection", () => {
  const initialLang = useI18n.getState().lang;
  afterEach(() => {
    cleanup();
    localStorage.removeItem(STUDIO_INSPECTOR_SECTION_STATE_STORAGE_KEY);
    resetStudioInspectorSectionStateCache();
    useI18n.setState({ lang: initialLang });
  });

  const dummyTextEl: TextEl = {
    id: "txt-1",
    type: "text",
    text: "콰아아아",
    x: 50,
    y: 50,
    width: 120,
    fontSize: 28,
    fill: "#000000",
    rotation: 0,
  };

  const flowShapes = listTextFlowShapes([
    { type: "draw", id: "rect", kind: "rect", points: [10, 20, 310, 220], stroke: "#000", strokeWidth: 2 },
  ]);

  it("연결한 도형이 줄바꿈을 맡는 동안 이전 줄바꿈 설정을 유지한다", () => {
    const patchEl = vi.fn();
    const text = { ...dummyTextEl, flowShapeId: "rect", flowInsideTriangle: true, flowEllipseHeight: 90, wrapInBox: true };
    const view = render(<StudioInspectorTypographySection selected={text} flowShapes={flowShapes} patchEl={patchEl} />);
    fireEvent.click(screen.getByText("외형"));

    const circle = screen.getByTestId<HTMLInputElement>("text-flow-in-circle");
    const triangle = screen.getByTestId<HTMLInputElement>("text-flow-in-triangle");
    const height = screen.getByRole<HTMLInputElement>("slider", { name: "삼각형 높이" });
    const box = screen.getByTestId<HTMLInputElement>("text-wrap-in-box");
    expect([circle.disabled, triangle.disabled, height.disabled, box.disabled]).toEqual([true, true, true, true]);

    const select = screen.getByRole<HTMLSelectElement>("combobox", { name: "도형 안에 글자 흘리기" });
    expect(select.disabled).toBe(false);
    expect(screen.getByRole("option", { name: "사각형 1" })).toBeDefined();
    fireEvent.change(select, { target: { value: "" } });
    expect(patchEl.mock.calls).toEqual([[text.id, { flowShapeId: undefined }]]);
    view.rerender(
      <StudioInspectorTypographySection selected={{ ...text, flowShapeId: undefined }} flowShapes={flowShapes} patchEl={patchEl} />,
    );
    expect([circle.disabled, triangle.disabled, height.disabled, box.disabled]).toEqual([false, false, false, false]);
    expect([circle.checked, triangle.checked, height.value, box.checked]).toEqual([false, true, "90", true]);
    fireEvent.click(box);
    expect(patchEl).toHaveBeenLastCalledWith(text.id, { wrapInBox: false });
  });

  it("연결 대상이 없어진 글자는 상자 줄바꿈을 수정할 수 있다", () => {
    const patchEl = vi.fn();
    render(
      <StudioInspectorTypographySection selected={{ ...dummyTextEl, flowShapeId: "missing" }} patchEl={patchEl} />,
    );
    fireEvent.click(screen.getByText("외형"));

    const select = screen.getByRole<HTMLSelectElement>("combobox", { name: "도형 안에 글자 흘리기" });
    expect(select.value).toBe("missing");
    expect(select.getAttribute("aria-describedby")).toBeNull();
    const box = screen.getByTestId<HTMLInputElement>("text-wrap-in-box");
    expect(box.disabled).toBe(false);
    fireEvent.click(box);
    expect(patchEl).toHaveBeenCalledWith(dummyTextEl.id, { wrapInBox: true });
  });

  it("연결된 도형의 초과 글자 위치와 연결 해제 방법을 선택 상자의 설명으로 제공한다", () => {
    render(
      <StudioInspectorTypographySection
        selected={{ ...dummyTextEl, flowShapeId: "rect" }}
        flowShapes={flowShapes}
        patchEl={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByText("외형"));

    expect(screen.getByRole("combobox", {
      name: "도형 안에 글자 흘리기",
      description: /넘치는 글자는 도형 아래.*없음.*기존 조판/u,
    })).toBe(screen.getByTestId("text-flow-in-shape"));
  });

  it("영문 검사기에 실제 연결 대상의 도형 이름을 영어로 표시한다", () => {
    useI18n.setState({ lang: "en" });
    render(<StudioInspectorTypographySection selected={dummyTextEl} flowShapes={flowShapes} patchEl={vi.fn()} />);
    fireEvent.click(screen.getByText("외형"));

    const select = screen.getByRole<HTMLSelectElement>("combobox", { name: "Flow text inside a shape" });
    expect(Array.from(select.options).find((option) => option.value === "rect")?.text).toBe("Rectangle 1");
  });

  it("renders circular text panel and toggles circle textPath", async () => {
    const patchEl = vi.fn();

    render(
      <StudioInspectorTypographySection
        selected={dummyTextEl}
        patchEl={patchEl}
      />,
    );

    // 원형 텍스트는 고급 조판 섹션이 소유한다(UX 감사 2026-09-02: 타이포그래피를 글꼴 / 외형 /
    // 고급 조판 세 섹션으로 나눴다). 기본 접힘이므로 그 섹션을 열어야 패널이 마운트된다.
    const accordionBtn = screen.getByText("고급 조판");
    fireEvent.click(accordionBtn);

    const titleEl = await screen.findByText("원형 글자 배치", {}, { timeout: 5000 });
    expect(titleEl).toBeDefined();

    const toggleBtn = await screen.findByText("사용 안 함", {}, { timeout: 5000 });
    expect(toggleBtn).toBeDefined();

    fireEvent.click(toggleBtn);
    expect(patchEl).toHaveBeenCalledWith("txt-1", {
      textPath: { shape: "circleUp", curve: 50 },
    });
  });

  it("restores the last authored outline and shadow settings when re-enabled", () => {
    const patchEl = vi.fn();
    const styled: TextEl = {
      ...dummyTextEl,
      stroke: "#123456",
      strokeWidth: 7,
      shadowColor: "#654321",
      shadowBlur: 9,
      shadowOffsetX: -4,
      shadowOffsetY: 6,
      shadowOpacity: 0.35,
    };
    const view = render(
      <StudioInspectorTypographySection selected={styled} patchEl={patchEl} />,
    );

    if (!screen.queryByLabelText("글자 외곽선 사용")) {
      fireEvent.click(screen.getByText("외형"));
    }

    fireEvent.click(screen.getByLabelText("글자 외곽선 사용"));
    expect(patchEl).toHaveBeenLastCalledWith("txt-1", {
      stroke: undefined,
      strokeWidth: 0,
    });

    view.rerender(
      <StudioInspectorTypographySection
        selected={{ ...styled, stroke: undefined, strokeWidth: 0 }}
        patchEl={patchEl}
      />,
    );
    fireEvent.click(screen.getByLabelText("글자 외곽선 사용"));
    expect(patchEl).toHaveBeenLastCalledWith("txt-1", {
      stroke: "#123456",
      strokeWidth: 7,
    });

    fireEvent.click(screen.getByLabelText("글자 그림자 사용"));
    expect(patchEl).toHaveBeenLastCalledWith("txt-1", {
      shadowColor: undefined,
      shadowBlur: undefined,
      shadowOffsetX: undefined,
      shadowOffsetY: undefined,
      shadowOpacity: undefined,
    });

    view.rerender(
      <StudioInspectorTypographySection
        selected={{
          ...styled,
          shadowColor: undefined,
          shadowBlur: undefined,
          shadowOffsetX: undefined,
          shadowOffsetY: undefined,
          shadowOpacity: undefined,
        }}
        patchEl={patchEl}
      />,
    );
    fireEvent.click(screen.getByLabelText("글자 그림자 사용"));
    expect(patchEl).toHaveBeenLastCalledWith("txt-1", {
      shadowColor: "#654321",
      shadowBlur: 9,
      shadowOffsetX: -4,
      shadowOffsetY: 6,
      shadowOpacity: 0.35,
    });
  });

});
