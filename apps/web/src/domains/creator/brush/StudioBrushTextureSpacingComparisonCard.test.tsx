// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioBrushTextureSpacingComparisonCard } from "./StudioBrushTextureSpacingComparisonCard";

afterEach(cleanup);

function setup(initialSpacing = 0.18) {
  const onChange = vi.fn();
  function Harness() {
    const [spacing, setSpacing] = useState(initialSpacing);
    return <StudioBrushTextureSpacingComparisonCard brushId="charcoal--mypaint-stamp" strokeWidth={15}
      color="var(--color-accent)" spacingRatio={spacing} onSpacingRatioChange={next => { onChange(next); setSpacing(next); }} />;
  }
  return { ...render(<Harness />), onChange };
}

function openInspection() {
  fireEvent.click(screen.getByText("확대·계산 보기"));
}

function marks(element: Element | null) {
  return Array.from(element?.querySelectorAll("circle") ?? [], circle => [
    circle.getAttribute("cx"), circle.getAttribute("cy"), circle.getAttribute("r"), circle.getAttribute("fill-opacity"),
  ]);
}

describe("간격 도식의 선택과 조회 경계", () => {
  it("그림 프리셋을 고르면 같은 비율을 한 번 적용하고 계산된 붓자국이 바뀐다", () => {
    const { onChange } = setup();
    openInspection();
    const before = marks(screen.getByRole("tabpanel"));
    const dense = screen.getByRole("button", { name: "촘촘 10%" });
    const denseMarks = marks(dense);
    expect(denseMarks.length).toBeGreaterThan(0);
    expect(denseMarks).not.toEqual(marks(screen.getByRole("button", { name: "결 강조 26%" })));
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.click(dense);
    expect(onChange).toHaveBeenCalledExactlyOnceWith(0.1);
    expect(dense.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByLabelText("도식 간격").textContent).toBe("10%");
    expect(marks(screen.getByRole("tabpanel"))).not.toEqual(before);
    expect(marks(screen.getByRole("tabpanel"))).toEqual(denseMarks);
  });

  it("확대·긴 획의 키보드 조회와 접기·재열기는 적용 간격을 바꾸지 않는다", () => {
    const { onChange } = setup();
    openInspection();
    const original = screen.getByRole("tab", { name: "100% 기준" });
    original.focus();
    fireEvent.keyDown(original, { key: "ArrowRight" });
    const zoom = screen.getByRole("tab", { name: "250% 확대" });
    expect(document.activeElement).toBe(zoom);
    expect(zoom.getAttribute("aria-selected")).toBe("true");
    expect(zoom.getAttribute("tabindex")).toBe("0");
    expect(original.getAttribute("tabindex")).toBe("-1");
    expect(screen.getByRole("tabpanel").id).toBe(zoom.getAttribute("aria-controls"));
    expect(within(screen.getByRole("tabpanel")).getByRole("img").getAttribute("viewBox")).toBe("40 6 76 36");
    fireEvent.keyDown(zoom, { key: "End" });
    const long = screen.getByRole("tab", { name: "긴 획 끝단" });
    expect(document.activeElement).toBe(long);
    fireEvent.keyDown(long, { key: "Home" });
    expect(document.activeElement).toBe(original);
    fireEvent.keyDown(original, { key: "ArrowRight" });
    openInspection();
    openInspection();
    expect(screen.getByRole("tab", { name: "250% 확대" }).getAttribute("aria-selected")).toBe("true");
    expect(screen.getByLabelText("도식 간격").textContent).toBe("18%");
    expect(onChange).not.toHaveBeenCalled();
  });

  it("상한 보정 안내는 접힌 계산 정보 밖에 남고 조회만으로 설정을 덮어쓰지 않는다", () => {
    const { onChange } = setup(0.8);
    const warning = screen.getByText("질감이 끊기지 않도록 도식 간격을 28%로 제한해요.");
    expect(warning.closest("details")).toBeNull();
    expect(screen.getByLabelText("도식 간격").textContent).toBe("28%");
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "결 강조 26%" }));
    expect(onChange).toHaveBeenCalledExactlyOnceWith(0.26);
    expect(screen.queryByText("질감이 끊기지 않도록 도식 간격을 28%로 제한해요.")).toBeNull();
  });

  it("변경 동작이 없으면 조회만 제공하고 대체 목탄 예시를 현재 브러시 획으로 표시하지 않는다", () => {
    render(<StudioBrushTextureSpacingComparisonCard brushId="pen" strokeWidth={15} color="var(--color-fg)" spacingRatio={0.18} />);
    expect(screen.queryByRole("group", { name: "브러시 간격 프리셋" })).toBeNull();
    expect(screen.getByRole("img", { name: "현재 간격 도식" })).toBeTruthy();
    expect(screen.getByText("목탄으로 보는 간격 도식")).toBeTruthy();
    openInspection();
    expect(screen.getByRole("tab", { name: "100% 기준" })).toBeTruthy();
  });
});
