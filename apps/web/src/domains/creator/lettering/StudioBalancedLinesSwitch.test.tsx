// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { StudioBalancedLinesSwitch } from "./StudioBalancedLinesSwitch";

import type { BubbleEl, TextEl } from "../studio-element-model";

const TEXT: TextEl = { id: "line", type: "text", text: "비가 오는 밤", x: 0, y: 0, width: 200, fontSize: 20, fill: "#111111", rotation: 0 };
const BUBBLE: BubbleEl = { id: "b", type: "bubble", variant: "speech", text: "비가 와", x: 0, y: 0, width: 200, height: 90, fill: "#ffffff", textFill: "#222222", rotation: 0 };

beforeEach(() => useI18n.setState({ lang: "ko" }));
afterEach(() => { cleanup(); useI18n.setState({ lang: "ko" }); });

describe("줄 길이 고르게 스위치", () => {
  it.each([["글자", TEXT], ["말풍선", BUBBLE]])("%s에서 켜고 끈다", (_name, el) => {
    const onChange = vi.fn();
    const view = render(<StudioBalancedLinesSwitch el={el} onChange={onChange} />);
    fireEvent.click(screen.getByRole("checkbox", { name: "줄 길이 고르게" }));
    expect(onChange).toHaveBeenLastCalledWith({ dynamicText: true });
    view.rerender(<StudioBalancedLinesSwitch el={{ ...el, dynamicText: true }} onChange={onChange} />);
    fireEvent.click(screen.getByRole("checkbox"));
    expect(onChange).toHaveBeenLastCalledWith({ dynamicText: undefined });
  });

  it.each([
    ["세로쓰기", { vertical: true }], ["원 안", { flowInsideCircle: true }], ["도형에 연결", { flowShapeId: "circle" }], ["곡선", { textPath: { shape: "arcUp" as const, curve: 40 } }],
  ])("줄을 따로 정하는 글에서는 끄고 까닭을 말한다: %s", (_name, extra) => {
    render(<StudioBalancedLinesSwitch el={{ ...TEXT, dynamicText: true, ...extra }} onChange={vi.fn()} />);
    const box = screen.getByRole<HTMLInputElement>("checkbox");
    expect([box.disabled, box.checked]).toEqual([true, false]);
    expect(screen.getByTitle("세로쓰기, 곡선, 도형 안에 흘린 글은 줄을 따로 정해서 쓸 수 없어요.")).toBeTruthy();
  });

  it("영어 화면에서는 영어로 보인다", () => {
    useI18n.setState({ lang: "en" });
    const { container } = render(<StudioBalancedLinesSwitch el={BUBBLE} onChange={vi.fn()} />);
    expect(screen.getByRole("checkbox", { name: "Even line lengths" })).toBeTruthy();
    expect(container.innerHTML).not.toMatch(/[가-힣]/u);
  });
});
