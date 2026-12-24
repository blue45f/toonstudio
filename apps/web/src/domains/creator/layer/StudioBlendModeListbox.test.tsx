// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { hangulOnScreen, showStudioIn } from "../__fixtures__/studio-english-screen.test-support";
import { STUDIO_LAYER_BLEND_MODE_OPTIONS } from "../studio-blend-preview";
import {
  StudioBlendModeListbox,
  type StudioBlendModeListboxProps,
} from "./StudioBlendModeListbox";

afterEach(() => {
  cleanup();
  showStudioIn("ko");
});

function renderListbox(overrides: Partial<StudioBlendModeListboxProps> = {}) {
  const props: StudioBlendModeListboxProps = {
    value: "source-over",
    options: STUDIO_LAYER_BLEND_MODE_OPTIONS,
    onCommit: vi.fn(),
    onPreview: vi.fn(),
    ...overrides,
  };
  const result = render(<StudioBlendModeListbox {...props} />);
  return { ...result, props };
}

function openListbox(buttonName = "보통 (Normal)") {
  fireEvent.click(screen.getByRole("button", { name: buttonName }));
  return screen.getByRole("listbox");
}

describe("StudioBlendModeListbox", () => {
  it("확정 모드 라벨을 버튼에 보여주고 목록은 닫힌 채로 시작한다", () => {
    renderListbox({ value: "multiply" });
    expect(screen.getByRole("button", { name: "곱하기 (Multiply)" })).toBeTruthy();
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  it("버튼 클릭 시 27개 모드를 모두 보여주고 확정 모드만 aria-selected이다", () => {
    renderListbox({ value: "screen" });
    openListbox("스크린 (Screen)");
    expect(screen.getAllByRole("option")).toHaveLength(27);
    expect(
      screen.getByRole("option", { name: "스크린 (Screen)" }).getAttribute("aria-selected"),
    ).toBe("true");
    expect(
      screen.getByRole("option", { name: "곱하기 (Multiply)" }).getAttribute("aria-selected"),
    ).toBe("false");
  });

  it("항목에 마우스를 올리면 미리보기만 걸고 문서는 바꾸지 않는다", () => {
    const { props } = renderListbox();
    openListbox();
    fireEvent.mouseEnter(screen.getByRole("option", { name: "곱하기 (Multiply)" }));
    expect(props.onPreview).toHaveBeenCalledWith("multiply");
    expect(props.onPreview).toHaveBeenCalledTimes(1);
    expect(props.onCommit).not.toHaveBeenCalled();
  });

  it("목록에서 마우스가 벗어나면 미리보기를 걷는다(복원)", () => {
    const { props } = renderListbox();
    const listbox = openListbox();
    fireEvent.mouseEnter(screen.getByRole("option", { name: "곱하기 (Multiply)" }));
    fireEvent.mouseLeave(listbox);
    expect(props.onPreview).toHaveBeenLastCalledWith(null);
    expect(props.onCommit).not.toHaveBeenCalled();
  });

  it("항목 클릭 시 확정하고 미리보기를 걷고 목록을 닫는다", () => {
    const { props } = renderListbox();
    openListbox();
    fireEvent.click(screen.getByRole("option", { name: "오버레이 (Overlay)" }));
    expect(props.onCommit).toHaveBeenCalledWith("overlay");
    expect(props.onCommit).toHaveBeenCalledTimes(1);
    expect(props.onPreview).toHaveBeenLastCalledWith(null);
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  it("ArrowDown으로 열고 이동하면 포커스한 모드를 미리보기로 건다", () => {
    const { props } = renderListbox();
    const button = screen.getByRole("button", { name: "보통 (Normal)" });
    fireEvent.keyDown(button, { key: "ArrowDown" });
    expect(screen.getByRole("listbox")).toBeTruthy();
    expect(props.onPreview).toHaveBeenCalledWith("multiply");
    fireEvent.keyDown(button, { key: "ArrowDown" });
    expect(props.onPreview).toHaveBeenCalledWith("darken");
    expect(props.onCommit).not.toHaveBeenCalled();
  });

  it("Enter는 포커스한 모드를 확정하고 Esc는 커밋 없이 닫고 복원한다", () => {
    const { props } = renderListbox();
    const button = screen.getByRole("button", { name: "보통 (Normal)" });
    fireEvent.keyDown(button, { key: "ArrowDown" });
    fireEvent.keyDown(button, { key: "Enter" });
    expect(props.onCommit).toHaveBeenCalledWith("multiply");
    expect(screen.queryByRole("listbox")).toBeNull();

    fireEvent.click(button);
    fireEvent.mouseEnter(screen.getByRole("option", { name: "차이 (Difference)" }));
    expect(props.onPreview).toHaveBeenCalledWith("difference");
    fireEvent.keyDown(button, { key: "Escape" });
    expect(props.onCommit).toHaveBeenCalledTimes(1);
    expect(props.onPreview).toHaveBeenLastCalledWith(null);
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  it("언마운트 시 미리보기를 걷는다", () => {
    const { props, unmount } = renderListbox();
    openListbox();
    fireEvent.mouseEnter(screen.getByRole("option", { name: "곱하기 (Multiply)" }));
    expect(props.onPreview).toHaveBeenCalledWith("multiply");
    unmount();
    expect(props.onPreview).toHaveBeenLastCalledWith(null);
  });

  it("disabled면 버튼이 잠기고 목록이 열리지 않는다", () => {
    renderListbox({ disabled: true });
    const button = screen.getByRole("button", { name: "보통 (Normal)" });
    expect((button as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(button);
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  it("영어 화면은 이름표의 괄호에 적힌 업계 이름만 쓰고 설명도 영어로 보여 준다", () => {
    showStudioIn("en");
    const { container } = renderListbox({ value: "multiply" });
    fireEvent.click(screen.getByRole("button", { name: "Multiply" }));
    const names = screen.getAllByRole("option").map((option) => option.getAttribute("aria-label"));
    const industryNames = STUDIO_LAYER_BLEND_MODE_OPTIONS.map(({ label }) => label.slice(label.indexOf(" (") + 2, -1));
    expect(names.toSorted()).toEqual(industryNames.toSorted());
    expect(hangulOnScreen(container)).toEqual([]);
  });
});
