// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { pushCharacterShaperKeyLayer } from "../character-platform/sculpt-workspace/character-sculpt-ui-model";
import { StudioVrmPoseSave } from "./StudioVrmPoseSave";

const trigger = () => screen.getByRole("button", { name: "현재 포즈 저장" });
const start = () => {
  fireEvent.click(trigger());
  return screen.getByRole<HTMLInputElement>("textbox", { name: "포즈 이름" });
};
const save = () => screen.getByRole("button", { name: "이 이름으로 저장" });
const panel = (onSave: (name: string) => boolean, disabled = false, key = "첫 인물") =>
  <StudioVrmPoseSave key={key} count={2} disabled={disabled} label="현재 포즈 저장" onSave={onSave} />;

afterEach(cleanup);

describe("작업실에서 포즈 이름 정하기", () => {
  it("기본 이름을 선택하고 조합 중인 Enter를 무시한 뒤 정리한 이름을 한 번만 전달한다", () => {
    const store = vi.fn(() => true);
    render(panel(store));
    const input = start();
    expect(document.activeElement).toBe(input);
    expect(input.value).toBe("내 포즈 3");
    expect([input.selectionStart, input.selectionEnd]).toEqual([0, input.value.length]);
    fireEvent.change(input, { target: { value: "  반가운   인사 １  " } });
    fireEvent.keyDown(input, { key: "Enter", isComposing: true });
    fireEvent.keyDown(input, { key: "Enter", keyCode: 229 });
    expect(store).not.toHaveBeenCalled();
    fireEvent.keyDown(input, { key: "Enter" });
    expect(store).toHaveBeenCalledOnce();
    expect(store).toHaveBeenCalledWith("반가운 인사 1");
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(document.activeElement).toBe(trigger());
  });

  it("Escape는 이름 입력만 취소하고 작업실과 그 아래 단축키는 유지한다", () => {
    const dismiss = vi.fn(() => true);
    const pop = pushCharacterShaperKeyLayer(dismiss, window);
    try {
      const store = vi.fn(() => true);
      render(panel(store));
      const input = start();
      fireEvent.keyDown(input, { key: "Escape", isComposing: true });
      expect(document.activeElement).toBe(input);
      fireEvent.keyDown(input, { key: "Escape" });
      expect(document.activeElement).toBe(trigger());
      expect(store).not.toHaveBeenCalled();
      expect(dismiss).not.toHaveBeenCalled();
      fireEvent.keyDown(trigger(), { key: "Escape" });
      expect(dismiss).toHaveBeenCalledOnce();
    } finally { pop(); }
  });

  it("빈 이름, 정규화 후 길이 초과, 저장 실패에는 입력을 보존하고 다시 시도할 수 있다", () => {
    const store = vi.fn().mockReturnValueOnce(false).mockReturnValue(true);
    render(panel(store));
    const input = start();
    for (const value of ["   ", "㍍".repeat(22)]) {
      fireEvent.change(input, { target: { value } });
      expect(save()).toHaveProperty("disabled", true);
      expect(input.getAttribute("aria-invalid")).toBe("true");
      fireEvent.keyDown(input, { key: "Enter" });
    }
    expect(store).not.toHaveBeenCalled();
    fireEvent.change(input, { target: { value: "햇빛 가리기" } });
    fireEvent.click(save());
    expect(screen.getByRole("alert").textContent).toContain("저장하지 못했어요");
    expect(input.value).toBe("햇빛 가리기");
    fireEvent.click(save());
    expect(store).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("다른 사람의 모델이 열리면 이름을 넘기지 않고 편집이 잠기면 저장하지 않는다", () => {
    const store = vi.fn(() => true);
    const page = render(panel(store));
    const input = start();
    page.rerender(panel(store, true));
    fireEvent.keyDown(input, { key: "Enter" });
    expect(save()).toHaveProperty("disabled", true);
    page.rerender(panel(store, false, "다른 인물"));
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(store).not.toHaveBeenCalled();
  });
});
