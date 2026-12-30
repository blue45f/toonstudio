// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioPreciseNumberInput } from "./StudioPreciseNumberInput";
import { normalizeStudioPreciseNumber } from "./studio-precise-number";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("StudioPreciseNumberInput", () => {
  it("keeps an editable draft and commits one exact value on Enter", () => {
    const onChange = vi.fn();
    render(
      <StudioPreciseNumberInput
        label="브러시 크기 직접 입력"
        value={12}
        min={1}
        max={400}
        suffix="px"
        onChange={onChange}
      />,
    );

    const input = screen.getByRole("spinbutton", { name: "브러시 크기 직접 입력" });
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "128" } });
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onChange).toHaveBeenCalledExactlyOnceWith(128);
  });

  it("clamps invalid drafts on blur and Escape restores the canonical value", () => {
    const onChange = vi.fn();
    render(
      <StudioPreciseNumberInput
        label="브러시 불투명도 직접 입력"
        value={80}
        min={5}
        max={100}
        suffix="%"
        onChange={onChange}
      />,
    );

    const input = screen.getByRole("spinbutton", { name: "브러시 불투명도 직접 입력" });
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "170" } });
    fireEvent.blur(input);
    expect(onChange).toHaveBeenCalledExactlyOnceWith(100);

    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "" } });
    fireEvent.keyDown(input, { key: "Escape" });
    expect((input as HTMLInputElement).value).toBe("80");
  });

  it("빈칸은 초점을 옮겨도 최솟값으로 덮어쓰지 않는다", () => {
    const onChange = vi.fn();
    const props = { label: "지우기 강도", value: 38, min: 5, max: 100, suffix: "%", onChange };
    const view = render(<StudioPreciseNumberInput {...props} />);
    const input = screen.getByRole<HTMLInputElement>("spinbutton", { name: props.label });
    input.focus();
    fireEvent.change(input, { target: { value: "" } });
    expect(input.value).toBe("");
    expect(input.getAttribute("aria-valuetext")).toBeNull();
    fireEvent.blur(input);
    expect(input.value).toBe("38");
    expect(onChange).not.toHaveBeenCalled();
    view.rerender(<StudioPreciseNumberInput {...props} value={75} />);
    expect(input.value).toBe("75");
  });

  it("입력 중 Esc는 바뀐 적용값으로 복귀하고 초점을 유지한다", () => {
    const onChange = vi.fn();
    const onPreview = vi.fn();
    const field = (value: number) => (
      <StudioPreciseNumberInput label="펜 굵기" min={1} max={80} value={value} onChange={onChange} onPreview={onPreview} />
    );
    const view = render(field(12));
    const input = screen.getByRole<HTMLInputElement>("spinbutton");
    input.focus();
    fireEvent.change(input, { target: { value: "40" } });
    expect(onPreview).toHaveBeenLastCalledWith(40);
    view.rerender(field(17));
    expect(input.value).toBe("40");
    fireEvent.keyDown(input, { key: "Escape" });
    expect(onPreview).toHaveBeenLastCalledWith(null);
    expect(input.value).toBe("17");
    expect(document.activeElement).toBe(input);
    fireEvent.blur(input);
    expect(onChange).not.toHaveBeenCalled();
  });

  it("소수 눈금은 소수 키패드를 쓰고 확정한 뒤 초점이 옮겨져도 중복 반영하지 않는다", () => {
    const onChange = vi.fn();
    render(<StudioPreciseNumberInput label="강도" value={0.5} min={0.05} max={1} step={0.05} onChange={onChange} />);
    const input = screen.getByRole<HTMLInputElement>("spinbutton");
    expect(input.inputMode).toBe("decimal");
    fireEvent.change(input, { target: { value: "0.83" } });
    fireEvent.keyDown(input, { key: "Enter" });
    fireEvent.blur(input);
    expect(onChange).toHaveBeenCalledExactlyOnceWith(0.85);
  });

  it("normalizes fractional steps without floating point drift", () => {
    expect(normalizeStudioPreciseNumber(0.83, 0.05, 1, 0.05)).toBe(0.85);
    expect(normalizeStudioPreciseNumber(-10, 0, 10, 1)).toBe(0);
    expect(normalizeStudioPreciseNumber(99, 0, 10, 1)).toBe(10);
  });
});
