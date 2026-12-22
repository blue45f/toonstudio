// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createLayerGroup, type LayerGroup } from "./layers";
import { StudioLayerGroupCompositeControls } from "./StudioLayerGroupCompositeControls";

afterEach(cleanup);

function show(group: LayerGroup, others: readonly LayerGroup[] = [], disabled = false) {
  const onChange = vi.fn();
  render(
    <StudioLayerGroupCompositeControls
      group={group} groups={[group, ...others]} disabled={disabled} controlClassName="" selectClassName="" onChange={onChange}
    />,
  );
  return onChange;
}

const passThrough = createLayerGroup("ink", "선화");
const composite: LayerGroup = { ...createLayerGroup("shade", "그림자"), compositePath: [{ id: "outer", blendMode: "multiply", opacity: 0.6 }] };
const mode = () => screen.getByRole<HTMLSelectElement>("combobox", { name: /폴더 혼합 모드/u });
const slider = () => screen.getByRole<HTMLInputElement>("slider", { name: "폴더 불투명도" });
const clipping = () => screen.getByRole("button", { name: "폴더 클리핑" });

describe("그룹의 폴더 합성 고르기", () => {
  it("통과 폴더를 통과로 보이고, 혼합 모드를 고르면 새 폴더를 만들게 한다", () => {
    const onChange = show(passThrough);
    expect(mode().value).toBe("pass-through");
    expect(slider().value).toBe("100");
    expect(clipping().getAttribute("aria-pressed")).toBe("false");
    fireEvent.change(mode(), { target: { value: "screen" } });
    fireEvent.click(clipping());
    expect(onChange.mock.calls).toEqual([[null, { blendMode: "screen" }], [null, { clipBelow: true }]]);
  });

  it("폴더의 값을 보이고, 통과를 고르면 폴더를 지우게 한다", () => {
    const onChange = show(composite);
    expect(mode().value).toBe("multiply");
    expect(slider().value).toBe("60");
    fireEvent.change(mode(), { target: { value: "pass-through" } });
    expect(onChange.mock.calls).toEqual([["outer", null]]);
  });

  it("불투명도는 끄는 동안 알리지 않고 놓을 때 한 번만 알린다", () => {
    const onChange = show(composite);
    fireEvent.change(slider(), { target: { value: "40" } });
    fireEvent.change(slider(), { target: { value: "35" } });
    expect(slider().getAttribute("aria-valuetext")).toBe("35%");
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.pointerUp(slider());
    fireEvent.blur(slider());
    expect(onChange.mock.calls).toEqual([["outer", { opacity: 0.35 }]]);
  });

  it("끌었다가 제자리에 놓으면 알리지 않는다", () => {
    const onChange = show(composite);
    fireEvent.change(slider(), { target: { value: "40" } });
    fireEvent.change(slider(), { target: { value: "60" } });
    fireEvent.pointerUp(slider());
    expect(onChange).not.toHaveBeenCalled();
  });

  it("클리핑한 폴더는 다시 누르면 클리핑을 푼다", () => {
    const onChange = show({ ...passThrough, compositePath: [{ id: "clip", clipBelow: true }] });
    expect(clipping().getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(clipping());
    expect(onChange.mock.calls).toEqual([["clip", { clipBelow: false }]]);
  });

  it("여러 겹이면 안쪽 폴더부터 고치고 바깥 폴더도 고를 수 있다", () => {
    const onChange = show({ ...passThrough, compositePath: [{ id: "outer", blendMode: "multiply" }, { id: "inner", opacity: 0.5 }] });
    expect(slider().value).toBe("50");
    const level = screen.getByRole<HTMLSelectElement>("combobox", { name: /고칠 폴더/u });
    expect([...level.options].map(({ text }) => text)).toEqual(["1단계(바깥) · 곱하기", "2단계(안쪽) · 50%"]);
    fireEvent.change(level, { target: { value: "outer" } });
    expect(mode().value).toBe("multiply");
    fireEvent.change(mode(), { target: { value: "source-over" } });
    expect(onChange.mock.calls).toEqual([["outer", { blendMode: "source-over" }]]);
  });

  it("같은 폴더에 든 다른 그룹이 몇 개 함께 바뀌는지 알린다", () => {
    show(composite, [passThrough, { ...composite, id: "glow" }, { ...composite, id: "tone", compositePath: [{ id: "else" }] }]);
    expect(screen.getByText(/다른 그룹 1개도 함께 바뀌어요/u)).toBeTruthy();
  });

  it("목록에 없는 혼합 모드도 그대로 보이고, 고칠 수 없는 때에는 모두 잠근다", () => {
    show({ ...passThrough, compositePath: [{ id: "f", blendMode: "linear-burn" }] }, [], true);
    expect(mode().value).toBe("linear-burn");
    expect([mode(), slider(), clipping()].map((control) => control.hasAttribute("disabled"))).toEqual([true, true, true]);
  });
});
