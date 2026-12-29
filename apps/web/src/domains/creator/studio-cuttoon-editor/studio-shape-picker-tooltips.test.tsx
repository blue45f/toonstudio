// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  StudioShapePickerGrid,
  StudioShapePickerStrip,
  STUDIO_DRAW_SHAPE_PICKER_KINDS,
} from "../studio-creative-visuals";
import { StudioShapeControls } from "./StudioShapeControls";
import { StudioToolHintPreferencesProvider } from "../inspector/StudioToolHint";

import type { ReactElement } from "react";

function withCompactHints(children: ReactElement): ReactElement {
  return (
    <StudioToolHintPreferencesProvider
      mode="compact"
      touchHoldDelayMs={480}
      reduceMotion
    >
      {children}
    </StudioToolHintPreferencesProvider>
  );
}

afterEach(() => {
  cleanup();
  vi.clearAllTimers();
  vi.useRealTimers();
});

describe("Studio shape picker rich hints", () => {
  it("keeps a single coordinated hint while keyboard focus moves across grid options", () => {
    render(withCompactHints(
      <StudioShapePickerGrid
        activeKind="line"
        kinds={STUDIO_DRAW_SHAPE_PICKER_KINDS}
        onSelect={() => undefined}
      />
    ));
    const line = screen.getByRole("option", { name: "선" });
    const rectangle = screen.getByRole("option", { name: "사각형" });

    fireEvent.focus(line);
    expect(screen.getAllByRole("tooltip")).toHaveLength(1);
    expect(screen.getByRole("tooltip").textContent).toContain("수평, 수직, 45°");
    expect(line.getAttribute("aria-describedby")).toBeTruthy();

    fireEvent.keyDown(line, { key: "ArrowRight" });
    expect(document.activeElement).toBe(rectangle);
    expect(screen.getAllByRole("tooltip")).toHaveLength(1);
    expect(screen.getByRole("tooltip").textContent).toContain("정사각형");
    expect(document.body.textContent).not.toContain("수평, 수직, 45°");
  });

  it("preserves native button selection and keyboard-focus semantics in the compact strip", () => {
    const onSelect = vi.fn();
    render(withCompactHints(
      <StudioShapePickerStrip
        activeKind="ellipse"
        kinds={STUDIO_DRAW_SHAPE_PICKER_KINDS}
        onSelect={onSelect}
      />
    ));
    const star = screen.getByRole("option", { name: "별" });
    const ellipse = screen.getByRole("option", { name: "타원" });

    expect(star.tagName).toBe("BUTTON");
    expect(ellipse.tabIndex).toBe(0);
    expect(star.tabIndex).toBe(-1);
    fireEvent.keyDown(ellipse, { key: "ArrowRight" });
    expect(document.activeElement).toBe(star);
    expect(star.tabIndex).toBe(0);
    expect(ellipse.tabIndex).toBe(-1);
    expect(ellipse.getAttribute("aria-selected")).toBe("true");
    expect(onSelect).not.toHaveBeenCalled();
    expect(screen.getByRole("tooltip").textContent).toContain("별 꼭짓점과 안쪽 반경");
    fireEvent.click(star);
    expect(onSelect).toHaveBeenCalledOnce();
    expect(onSelect).toHaveBeenCalledWith("star");
  });

  it("그리드 열 수에 따라 위아래로 이동하고 밖으로 나갔다 돌아오면 활성 도형부터 시작한다", () => {
    const onSelect = vi.fn();
    render(withCompactHints(<StudioShapePickerGrid activeKind="rect" onSelect={onSelect} />));
    const list = screen.getByRole("listbox");
    list.style.gridTemplateColumns = "48px 48px 48px 48px";
    const rect = screen.getByRole("option", { name: "사각형" });
    const triangle = screen.getByRole("option", { name: "삼각형" });
    expect(fireEvent.keyDown(rect, { key: "ArrowDown" })).toBe(false);
    expect(document.activeElement).toBe(triangle);
    fireEvent.keyDown(triangle, { key: "ArrowDown" });
    expect(document.activeElement).toBe(triangle);
    fireEvent.keyDown(triangle, { key: "ArrowUp" });
    expect(document.activeElement).toBe(rect);
    fireEvent.keyDown(rect, { key: "End" });
    const polygon = screen.getByRole("option", { name: "다각형" });
    expect(document.activeElement).toBe(polygon);
    fireEvent.keyDown(polygon, { key: "Home" });
    const line = screen.getByRole("option", { name: "선" });
    expect(document.activeElement).toBe(line);
    fireEvent.blur(line);
    expect(rect.tabIndex).toBe(0);
    expect(line.tabIndex).toBe(-1);
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("도구 막대에서 선택과 채우기를 바꿔도 목록의 순서와 이름은 유지된다", () => {
    const onSelect = vi.fn();
    const { rerender } = render(<StudioShapePickerStrip activeKind="line" onSelect={onSelect} />);
    const options = screen.getAllByRole("option");
    expect(options.map((item) => item.getAttribute("aria-label"))).toEqual(
      STUDIO_DRAW_SHAPE_PICKER_KINDS.map(({ label }) => label),
    );
    expect(options.every((item) => item.querySelector("svg")?.getAttribute("fill") === "none")).toBe(true);
    rerender(<StudioShapePickerStrip activeKind="polygon" onSelect={onSelect} filled showLabels />);
    const selected = screen.getByRole("option", { selected: true });
    expect(selected.textContent).toBe("다각형");
    expect(options.map((item) => item.querySelector("[data-studio-shape-glyph]")?.getAttribute("fill"))).toEqual([
      "none", "currentColor", "currentColor", "currentColor", "none", "currentColor", "currentColor",
    ]);
    expect(screen.getByRole("listbox").querySelector("[stroke-dasharray]")).toBeNull();
    expect(screen.getAllByRole("option").filter((item) => item.tabIndex === 0)).toEqual([selected]);
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("다른 패널에서 고른 도형이 가려져 있으면 좁은 막대만 필요한 만큼 옮긴다", () => {
    const onSelect = vi.fn();
    const { rerender } = render(<StudioShapePickerStrip activeKind="line" onSelect={onSelect} />);
    const list = screen.getByRole("listbox");
    Object.defineProperties(list, { scrollWidth: { value: 332 }, clientWidth: { value: 140 } });
    list.getBoundingClientRect = () => new DOMRect(20, 0, 140, 44);
    const polygon = screen.getByRole("option", { name: "다각형" });
    polygon.getBoundingClientRect = () => new DOMRect(308, 0, 44, 44);
    rerender(<StudioShapePickerStrip activeKind="polygon" onSelect={onSelect} />);
    expect(list.scrollLeft).toBe(192);
    expect(document.activeElement).not.toBe(polygon);
    const line = screen.getByRole("option", { name: "선" });
    line.getBoundingClientRect = () => new DOMRect(-172, 0, 44, 44);
    rerender(<StudioShapePickerStrip activeKind="line" onSelect={onSelect} />);
    expect(list.scrollLeft).toBe(0);
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("막힌 도형도 방향키로 이유를 확인하되 다른 단축키와 선택을 가로채지 않는다", () => {
    const onSelect = vi.fn();
    render(withCompactHints(
      <StudioShapePickerStrip
        activeKind="line"
        onSelect={onSelect}
        kinds={[
          { kind: "line", label: "선" },
          { kind: "star", label: "별", disabled: true, unavailableReason: "레이어가 잠겨 있어요." },
        ]}
      />
    ));
    const line = screen.getByRole("option", { name: "선" });
    const star = screen.getByRole("option", { name: "별" });
    expect(fireEvent.keyDown(line, { key: "ArrowRight" })).toBe(false);
    expect(document.activeElement).toBe(star);
    expect(screen.getByRole("tooltip").textContent).toContain("레이어가 잠겨 있어요.");
    fireEvent.click(star);
    expect(onSelect).not.toHaveBeenCalled();
    expect(fireEvent.keyDown(star, { key: "ArrowLeft", ctrlKey: true })).toBe(true);
    expect(document.activeElement).toBe(star);
  });

  it.each([
    ["grid", StudioShapePickerGrid],
    ["strip", StudioShapePickerStrip],
  ] as const)(
    "keeps unavailable shapes as keyboard-discoverable listbox options in the %s",
    (_surface, Picker) => {
      const onSelect = vi.fn();
      const { container } = render(withCompactHints(
        <Picker
          activeKind="line"
          kinds={[
            {
              kind: "arrow",
              label: "화살표",
              disabled: true,
              unavailableReason: "현재 레이어에서는 화살표를 만들 수 없습니다.",
            },
          ]}
          onSelect={onSelect}
        />
      ));
      const unavailableOption = screen.getByRole("option", { name: "화살표" });

      expect(unavailableOption.tagName).toBe("BUTTON");
      expect(unavailableOption.getAttribute("aria-disabled")).toBe("true");
      expect(unavailableOption.tabIndex).toBe(0);
      expect(container.querySelector('[data-studio-tool-hint-target="true"][role="button"]')).toBeNull();
      expect(container.querySelector("button[disabled]")).toBeNull();

      fireEvent.focus(unavailableOption);
      expect(unavailableOption.getAttribute("aria-describedby")).toBeTruthy();
      expect(screen.getByRole("tooltip").textContent).toContain(
        "현재 레이어에서는 화살표를 만들 수 없습니다."
      );
      fireEvent.click(unavailableOption);
      expect(onSelect).not.toHaveBeenCalled();
    }
  );

  it("provides a useful unavailable reason when a disabled shape omits one", () => {
    render(withCompactHints(
      <StudioShapePickerGrid
        activeKind="line"
        kinds={[{ kind: "star", label: "별", disabled: true }]}
        onSelect={() => undefined}
      />
    ));

    fireEvent.focus(screen.getByRole("option", { name: "별" }));
    expect(screen.getByRole("tooltip").textContent).toContain(
      "현재 작업 상태에서는 이 도형을 사용할 수 없어요."
    );
  });
});

describe("도형을 고르는 동안 보이는 견본", () => {
  it("모양·색·굵기와 채우기를 함께 표시하고 선과 화살표는 채우기를 잠근다", async () => {
    const setShapeFill = vi.fn(), setDrawShape = vi.fn();
    const props = { setDrawShape, setShapeFill, color: "tomato", strokeWidth: 4, brushOpacity: 0.6, shapeFill: true, viewScale: 0.5 };
    const show = (drawShape: "arrow" | "line" | "rect" | "star") => withCompactHints(
      <StudioShapeControls {...props} drawShape={drawShape} />,
    );
    const view = render(show("star"));
    await screen.findByRole("option", { name: "별" });
    const preview = screen.getByRole("img", { name: "도형 미리보기 · 4px · 60%" });
    const shape = preview.querySelector<SVGElement>('[data-studio-shape-glyph="star"]');
    expect(shape?.style.color).toBe("tomato");
    expect(shape?.style.opacity).toBe("0.6");
    expect(Number(shape?.getAttribute("stroke-width"))).toBeCloseTo(2 * 32 / 44);
    expect(shape?.getAttribute("fill")).toBe("currentColor");
    const fill = screen.getByRole("button", { name: "도형 채우기" });
    expect(fill.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(fill);
    expect(setShapeFill).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("option", { name: "화살표" }));
    expect(setDrawShape).toHaveBeenCalledExactlyOnceWith("arrow");
    for (const kind of ["arrow", "line"] as const) {
      view.rerender(show(kind));
      expect(fill.getAttribute("aria-pressed")).toBe("false");
      expect(fill.hasAttribute("disabled")).toBe(true);
      expect(preview.querySelector("svg")?.getAttribute("fill")).toBe("none");
      fireEvent.click(fill);
      expect(setShapeFill).toHaveBeenCalledOnce();
    }
    view.rerender(show("rect"));
    expect(fill.getAttribute("aria-pressed")).toBe("true");
    expect(fill.hasAttribute("disabled")).toBe(false);
  });
});
