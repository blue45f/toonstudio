// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { createRef } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createStudioUiPreferencesRepository } from "../studio-ui-preferences-sqlite";

import { StudioFilterDialog } from "./StudioFilterDialog";

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  document.body.replaceChildren();
});

function renderMotionBlur(options: { applying?: boolean } = {}) {
  const onApply = vi.fn();
  const values = new Map<string, string>();
  const repository = createStudioUiPreferencesRepository({
    get: async (key) => values.get(key) ?? null,
    set: async (key, value) => { values.set(key, value); },
    delete: async (key) => { values.delete(key); },
  });
  render(
    <StudioFilterDialog
      activeKey="filter:motion-blur"
      kind="motion-blur"
      image={{}}
      initialDraft={{ kind: "motion-blur", distance: 12, angle: -45 }}
      rootRef={createRef<HTMLElement>()}
      applying={options.applying}
      acquireUiPreferences={async () => repository}
      onPreview={vi.fn()}
      onApply={onApply}
      onClose={vi.fn()}
    />,
  );
  return { onApply };
}

const undoButton = (): HTMLButtonElement => screen.getByRole("button", { name: "되돌리기" }) as HTMLButtonElement;
const redoButton = (): HTMLButtonElement => screen.getByRole("button", { name: "다시 하기" }) as HTMLButtonElement;
const rangeValue = (label: string): string => (screen.getByLabelText(label) as HTMLInputElement).value;

describe("단일 필터 대화상자 실행 취소·다시 실행(Procreate Undo the last change)", () => {
  it("슬라이더 끌기는 한 걸음으로 묶고, 다른 값과 기본값은 따로 되돌린다", () => {
    const { onApply } = renderMotionBlur();
    expect(undoButton().disabled).toBe(true);
    for (const value of ["20", "25", "30"]) fireEvent.change(screen.getByLabelText("거리"), { target: { value } });
    fireEvent.change(screen.getByLabelText("각도"), { target: { value: "90" } });
    fireEvent.click(screen.getByRole("button", { name: "기본값" }));
    fireEvent.click(undoButton());
    expect([rangeValue("거리"), rangeValue("각도")]).toEqual(["30", "90"]);
    fireEvent.click(undoButton());
    expect([rangeValue("거리"), rangeValue("각도")]).toEqual(["30", "-45"]);
    fireEvent.click(undoButton());
    expect(rangeValue("거리")).toBe("12");
    expect(undoButton().disabled).toBe(true);
    fireEvent.click(redoButton());
    expect(rangeValue("거리")).toBe("30");
    fireEvent.click(screen.getByRole("button", { name: "적용" }));
    expect(onApply.mock.calls[0]?.[1]).toEqual({ kind: "motion-blur", distance: 30, angle: -45 });
  });

  it("Ctrl/⌘+Z·Ctrl/⌘+Shift+Z 로 오가고, 숫자 칸에서는 브라우저 글자 되돌리기에 맡긴다", () => {
    renderMotionBlur();
    fireEvent.change(screen.getByLabelText("거리"), { target: { value: "30" } });
    const dialog = screen.getByRole("dialog");
    fireEvent.keyDown(dialog, { key: "z", ctrlKey: true });
    expect(rangeValue("거리")).toBe("12");
    fireEvent.keyDown(dialog, { key: "z", metaKey: true, shiftKey: true });
    expect(rangeValue("거리")).toBe("30");
    fireEvent.keyDown(screen.getByRole("textbox", { name: "거리 숫자" }), { key: "z", ctrlKey: true });
    expect(rangeValue("거리")).toBe("30");
  });

  it("되돌리기 버튼이 꺼지면 다시 하기 버튼으로 포커스를 넘기고, 같은 값은 걸음을 늘리지 않는다", () => {
    renderMotionBlur();
    fireEvent.change(screen.getByLabelText("거리"), { target: { value: "12" } });
    expect(undoButton().disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("거리"), { target: { value: "18" } });
    const undo = undoButton();
    undo.focus();
    fireEvent.click(undo);
    expect(undo.disabled).toBe(true);
    expect(document.activeElement).toBe(redoButton());
  });

  it("다른 필터로 바꾸면 기록을 새로 시작한다", () => {
    renderMotionBlur();
    fireEvent.change(screen.getByLabelText("거리"), { target: { value: "30" } });
    const gallery = screen.getByRole("region", { name: "필터 갤러리" });
    fireEvent.click(within(gallery).getByRole("button", { name: /다른 필터 둘러보기/ }));
    fireEvent.change(within(gallery).getByRole("searchbox", { name: "필터 검색" }), { target: { value: "렌즈 플레어" } });
    fireEvent.click(within(gallery).getByRole("button", { name: "렌즈 플레어 필터 선택" }));
    expect(undoButton().disabled).toBe(true);
  });

  it("적용 중에는 되돌릴 수 없다", () => {
    renderMotionBlur({ applying: true });
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "z", ctrlKey: true });
    expect(undoButton().disabled).toBe(true);
    expect(redoButton().disabled).toBe(true);
  });
});
