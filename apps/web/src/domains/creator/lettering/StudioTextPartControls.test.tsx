// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { StudioTextPartControls } from "./StudioTextPartControls";

import type { BubbleEl, TextEl } from "../studio-element-model";

const TEXT: TextEl = { id: "line", type: "text", text: "비가 오는 밤", x: 0, y: 0, width: 200, fontSize: 20, fill: "#111111", rotation: 0 };
const BUBBLE: BubbleEl = { id: "b", type: "bubble", variant: "speech", text: "비가 와", x: 0, y: 0, width: 200, height: 90, fill: "#ffffff", textFill: "#222222", rotation: 0, fontSize: 24 };

function pick(start: number, end: number) {
  const box = screen.getByRole<HTMLTextAreaElement>("textbox");
  box.setSelectionRange(start, end);
  fireEvent.select(box);
}

const show = (lang: "ko" | "en") => useI18n.setState({ lang });

beforeEach(() => show("ko"));
afterEach(() => { cleanup(); show("ko"); });

describe("고른 글자만 꾸미기", () => {
  it("글자를 고르기 전에는 고르라고 안내하고 조절기를 내지 않는다", () => {
    render(<StudioTextPartControls el={TEXT} onChange={vi.fn()} />);
    expect(screen.getByText("꾸밀 글자를 끌거나 Shift와 화살표 키로 고르세요.")).toBeTruthy();
    expect(screen.queryByLabelText("고른 글자 크기")).toBeNull();
  });

  it("키보드로도 고를 수 있게 읽기 전용 칸으로 두지 않고, 대신 입력을 막는다", () => {
    render(<StudioTextPartControls el={TEXT} onChange={vi.fn()} />);
    const box = screen.getByRole<HTMLTextAreaElement>("textbox");
    expect(box.readOnly).toBe(false);
    expect(box.getAttribute("aria-readonly")).toBe("true");
    expect(box.dispatchEvent(new InputEvent("beforeinput", { inputType: "insertText", data: "가", bubbles: true, cancelable: true }))).toBe(false);
  });

  it("고른 글자에만 크기·색·굵기를 준다", () => {
    const onChange = vi.fn();
    render(<StudioTextPartControls el={TEXT} onChange={onChange} />);
    pick(3, 5);
    expect(screen.getByText("고른 글자: “오는”")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("고른 글자 크기"), { target: { value: "150" } });
    expect(onChange).toHaveBeenLastCalledWith({ rangeFormats: [{ start: 3, end: 5, fontSize: 30 }] });
    fireEvent.change(screen.getByLabelText("고른 글자 색"), { target: { value: "#e11d48" } });
    expect(onChange).toHaveBeenLastCalledWith({ rangeFormats: [{ start: 3, end: 5, textColor: "#e11d48" }] });
    // 기본이 굵은 글자라 누르면 보통 굵기가 된다.
    const bold = screen.getByRole("button", { name: "굵게" });
    expect(bold.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(bold);
    expect(onChange).toHaveBeenLastCalledWith({ rangeFormats: [{ start: 3, end: 5, fontStyle: "normal" }] });
    fireEvent.click(screen.getByRole("button", { name: "기울임" }));
    expect(onChange).toHaveBeenLastCalledWith({ rangeFormats: [{ start: 3, end: 5, fontStyle: "bold italic" }] });
  });

  it("고른 글자를 옮기고, 원래대로 돌린다", () => {
    const onChange = vi.fn();
    const still = { dx: 0, dy: 0 };
    const el: TextEl = { ...TEXT, rangeFormats: [{ start: 0, end: 1, fontSize: 30 }], glyphOffsets: [{ dx: 0, dy: 8 }, still, still, still, still, still, still] };
    render(<StudioTextPartControls el={el} onChange={onChange} />);
    pick(1, 2);
    fireEvent.change(screen.getByLabelText("고른 글자 위아래로 옮기기"), { target: { value: "12" } });
    expect(onChange).toHaveBeenLastCalledWith({ glyphOffsets: [{ dx: 0, dy: 8 }, { dx: 0, dy: 12 }, still, still, still, still, still] });
    pick(0, 1);
    fireEvent.click(screen.getByRole("button", { name: "고른 글자 원래대로" }));
    expect(onChange).toHaveBeenLastCalledWith({ rangeFormats: undefined, glyphOffsets: undefined });
  });

  it("말풍선 대사도 꾸미되, 말풍선에는 없는 글자 이동은 내지 않는다", () => {
    const onChange = vi.fn();
    render(<StudioTextPartControls el={BUBBLE} onChange={onChange} />);
    pick(0, 2);
    expect(screen.getByLabelText<HTMLInputElement>("고른 글자 색").value).toBe("#222222");
    expect(screen.queryByLabelText("고른 글자 위아래로 옮기기")).toBeNull();
    fireEvent.change(screen.getByLabelText("고른 글자 크기"), { target: { value: "200" } });
    expect(onChange).toHaveBeenLastCalledWith({ rangeFormats: [{ start: 0, end: 2, fontSize: 48 }] });
    fireEvent.click(screen.getByRole("button", { name: "고른 글자 원래대로" }));
    expect(onChange).toHaveBeenLastCalledWith({ rangeFormats: undefined });
  });

  it.each([
    ["세로쓰기", { vertical: true }],
    ["도형 안", { flowInsideCircle: true }],
    ["도형에 연결", { flowShapeId: "circle" }],
    ["곡선", { textPath: { shape: "arcUp" as const, curve: 40 } }],
  ])("글자마다 다르게 그릴 수 없는 글에서는 까닭을 말한다: %s", (_name, extra) => {
    render(<StudioTextPartControls el={{ ...TEXT, ...extra }} onChange={vi.fn()} />);
    expect(screen.getByText("세로쓰기, 곡선, 도형 안에 흘린 글은 글자마다 다르게 꾸밀 수 없어요.")).toBeTruthy();
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("영어 화면에서는 영어로 보인다", () => {
    show("en");
    const { container } = render(<StudioTextPartControls el={{ ...TEXT, text: "Rainy night" }} onChange={vi.fn()} />);
    pick(0, 5);
    expect(screen.getByText("Selected: “Rainy”")).toBeTruthy();
    expect(container.textContent).not.toMatch(/[가-힣]/u);
  });
});
