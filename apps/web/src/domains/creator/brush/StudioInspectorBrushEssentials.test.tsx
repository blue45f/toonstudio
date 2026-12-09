// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioInspectorBrushEssentials } from "./StudioInspectorBrushEssentials";
import { STUDIO_BRUSH_OPACITY_RANGE, STUDIO_BRUSH_SIZE_RANGE } from "./studio-draw-ux";

afterEach(cleanup);

function setup(showSize = true) {
  const onSizeChange = vi.fn(), onSizeInteractionEnd = vi.fn();
  const onPresetCommit = vi.fn(), onOpacityChange = vi.fn();
  function Harness() {
    const [size, setSize] = useState(15), [opacity, setOpacity] = useState(0.84);
    return <StudioInspectorBrushEssentials showSize={showSize} strokeWidth={size} opacity={opacity} color="var(--color-accent)"
      recentSizes={[7, 12, 7]} onSizeChange={value => { onSizeChange(value); setSize(value); }}
      onSizeInteractionEnd={onSizeInteractionEnd}
      onPresetCommit={value => { onPresetCommit(value); setSize(value); }}
      onOpacityChange={value => { onOpacityChange(value); setOpacity(value); }} />;
  }
  const view = render(<Harness />);
  return { ...view, onSizeChange, onSizeInteractionEnd, onPresetCommit, onOpacityChange };
}

describe("브러시 기본 설정의 시각 선택과 실제 값", () => {
  it("px와 백분율을 읽으며 기존 범위 입력과 부모의 변경 경로를 그대로 사용한다", () => {
    const { container, onSizeChange, onSizeInteractionEnd, onOpacityChange, onPresetCommit } = setup();
    const size = screen.getByRole("slider", { name: "브러시 크기" });
    const sizeSample = container.querySelector('[data-studio-brush-setting-sample="size"]');
    const initialDrawnWidth = Number(sizeSample?.getAttribute("stroke-width"));
    expect(size.getAttribute("min")).toBe(String(STUDIO_BRUSH_SIZE_RANGE.min));
    expect(size.getAttribute("max")).toBe(String(STUDIO_BRUSH_SIZE_RANGE.max));
    expect(size.getAttribute("aria-valuetext")).toBe("15px");
    fireEvent.change(size, { target: { value: "24" } });
    expect(onSizeChange).toHaveBeenCalledExactlyOnceWith(24);
    expect(screen.getByText("24px")).toBeTruthy();
    expect(Number(sizeSample?.getAttribute("stroke-width"))).toBeGreaterThan(initialDrawnWidth);
    expect(sizeSample?.getAttribute("stroke")).toBe("var(--color-accent)");
    expect(onSizeInteractionEnd).not.toHaveBeenCalled();
    fireEvent.pointerUp(size);
    expect(onSizeInteractionEnd).toHaveBeenCalledExactlyOnceWith(24);
    expect(onPresetCommit).not.toHaveBeenCalled();

    const opacity = screen.getByRole("slider", { name: "브러시 불투명도" });
    expect(opacity.getAttribute("min")).toBe(String(STUDIO_BRUSH_OPACITY_RANGE.min * 100));
    expect(opacity.getAttribute("max")).toBe(String(STUDIO_BRUSH_OPACITY_RANGE.max * 100));
    expect(opacity.getAttribute("step")).toBe("1");
    fireEvent.change(opacity, { target: { value: "42" } });
    expect(onOpacityChange).toHaveBeenCalledExactlyOnceWith(0.42);
    expect(opacity.getAttribute("aria-valuetext")).toBe("42%");
    expect(screen.getByText("42%")).toBeTruthy();
    expect(container.querySelector('[data-studio-brush-setting-sample="opacity"]')?.getAttribute("opacity")).toBe("0.42");
  });

  it("네 개 크기 기호에서 즉시 고르고 추가 크기와 최근 크기도 같은 커밋 경로로 적용한다", () => {
    const { container, onPresetCommit, onSizeChange } = setup();
    const primary = container.querySelector('[data-studio-brush-primary-sizes="true"]');
    expect(primary).not.toBeNull();
    const primaryButtons = primary?.querySelectorAll("button") ?? [];
    expect(Array.from(primaryButtons, button => button.getAttribute("aria-label"))).toEqual([
      "브러시 크기 1px", "브러시 크기 5px", "브러시 크기 15px", "브러시 크기 50px",
    ]);
    fireEvent.click(screen.getByRole("button", { name: "브러시 크기 5px" }));
    expect(onPresetCommit).toHaveBeenLastCalledWith(5);
    expect(screen.getByRole("button", { name: "브러시 크기 5px" }).getAttribute("aria-pressed")).toBe("true");
    const disclosure = screen.getByText("더 많은 크기").closest("details");
    expect(disclosure?.open).toBe(false);
    fireEvent.click(screen.getByText("더 많은 크기"));
    expect(disclosure?.open).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "브러시 크기 80px" }));
    expect(onPresetCommit).toHaveBeenLastCalledWith(80);
    expect(screen.getByText("80px")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "최근 브러시 크기 7px" }));
    expect(onPresetCommit).toHaveBeenLastCalledWith(7);
    expect(screen.getAllByRole("button", { name: "최근 브러시 크기 7px" })).toHaveLength(1);
    fireEvent.click(screen.getByText("더 많은 크기"));
    expect(disclosure?.open).toBe(false);
    expect(screen.getByRole("slider", { name: "브러시 크기" }).getAttribute("aria-valuetext")).toBe("7px");
    expect(onPresetCommit).toHaveBeenCalledTimes(3);
    expect(onSizeChange).not.toHaveBeenCalled();
  });

  it("픽셀 도구에서는 기존 크기 숨김을 유지하고 불투명도는 계속 조절한다", () => {
    const { onOpacityChange } = setup(false);
    const region = screen.getByRole("region", { name: "브러시 기본 설정" });
    expect(within(region).queryByRole("slider", { name: "브러시 크기" })).toBeNull();
    expect(within(region).queryByRole("group", { name: "브러시 크기 프리셋" })).toBeNull();
    fireEvent.change(within(region).getByRole("slider", { name: "브러시 불투명도" }), { target: { value: "60" } });
    expect(onOpacityChange).toHaveBeenCalledExactlyOnceWith(0.6);
  });

  it("외부 프리셋 교체는 도식과 실제 값만 갱신하고 설정을 다시 커밋하지 않는다", () => {
    const change = vi.fn(), commit = vi.fn();
    const props = { showSize: true, recentSizes: [], onSizeChange: change, onSizeInteractionEnd: commit,
      onPresetCommit: commit, onOpacityChange: change };
    const view = render(<StudioInspectorBrushEssentials {...props} strokeWidth={8} opacity={0.3} color="var(--color-fg)" />);
    view.rerender(<StudioInspectorBrushEssentials {...props} strokeWidth={36} opacity={0.9} color="var(--color-accent)" />);
    expect(screen.getByRole("slider", { name: "브러시 크기" }).getAttribute("aria-valuetext")).toBe("36px");
    expect(screen.getByRole("slider", { name: "브러시 불투명도" }).getAttribute("aria-valuetext")).toBe("90%");
    expect(view.container.querySelector('[data-studio-brush-setting-sample="opacity"]')?.getAttribute("opacity")).toBe("0.9");
    expect(view.container.querySelector('[data-studio-brush-setting-sample="size"]')?.getAttribute("stroke")).toBe("var(--color-accent)");
    expect(change).not.toHaveBeenCalled();
    expect(commit).not.toHaveBeenCalled();
  });
});
