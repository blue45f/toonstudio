// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { StudioTextAlignButtons } from "./StudioTextAlignButtons";

import type { BubbleEl, TextEl } from "../studio-element-model";

const TEXT: TextEl = { id: "line", type: "text", text: "비가 오는 밤", x: 0, y: 0, width: 200, fontSize: 20, fill: "#111111", rotation: 0 };
const BUBBLE: BubbleEl = { id: "b", type: "bubble", variant: "speech", text: "비가 와", x: 0, y: 0, width: 200, height: 90, fill: "#ffffff", textFill: "#222222", rotation: 0 };
const pressed = () => screen.getAllByRole("button", { pressed: true }).map((button) => button.textContent);

beforeEach(() => useI18n.setState({ lang: "ko" }));
afterEach(() => { cleanup(); useI18n.setState({ lang: "ko" }); });

describe("글자 정렬 단추", () => {
  it("정렬을 정하지 않은 글은 실제로 그려지는 쪽을 눌린 것으로 보인다", () => {
    const view = render(<StudioTextAlignButtons el={TEXT} onChange={vi.fn()} />);
    expect(pressed()).toEqual(["왼쪽"]);
    view.rerender(<StudioTextAlignButtons el={BUBBLE} onChange={vi.fn()} />);
    expect(pressed()).toEqual(["가운데"]);
    view.rerender(<StudioTextAlignButtons el={{ ...TEXT, align: "right" }} onChange={vi.fn()} />);
    expect(pressed()).toEqual(["오른쪽"]);
  });

  it("고른 쪽만 바꾼다", () => {
    const onChange = vi.fn();
    render(<StudioTextAlignButtons el={TEXT} onChange={onChange} />);
    fireEvent.click(screen.getByRole("button", { name: "가운데" }));
    expect(onChange.mock.calls).toEqual([[{ align: "center" }]]);
  });

  it("영어 화면에서는 영어로 보인다", () => {
    useI18n.setState({ lang: "en" });
    const { container } = render(<StudioTextAlignButtons el={TEXT} onChange={vi.fn()} />);
    expect(pressed()).toEqual(["Left"]);
    expect(container.innerHTML).not.toMatch(/[가-힣]/u);
  });
});
