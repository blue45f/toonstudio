// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioDialogueBatchPanel, type StudioDialogueBatchPanelProps } from "../StudioDialogueBatchPanel";
import { applyReplacePlanToPages, type DialoguePageLike, type DialogueReplacePlan } from "./studio-dialogue-batch";

afterEach(cleanup);

const original: DialoguePageLike[] = [
  { id: "one", elements: [
    { id: "hello", type: "bubble", text: "왔어?", x: 25, y: 38 },
    { id: "locked", type: "text", text: "비 오는 날", x: 4, y: 70, locked: true },
  ] },
  { id: "two", elements: [{ id: "reply", type: "text", text: "응", x: 32, y: 40 }] },
];

function setup() {
  const onPatchText = vi.fn<StudioDialogueBatchPanelProps["onPatchText"]>();
  const onClose = vi.fn();
  const onApply = vi.fn<(plan: DialogueReplacePlan) => boolean>(() => true);
  const history: (readonly DialoguePageLike[])[] = [];
  function Editor() {
    const [pages, setPages] = useState<readonly DialoguePageLike[]>(original);
    return (
      <StudioDialogueBatchPanel
        currentPageId="one" pages={pages} selectedId={null} onSelectElement={vi.fn()}
        onClose={onClose} onPatchText={onPatchText}
        onApplyReplace={(plan) => {
          if (!onApply(plan)) return false;
          const next = applyReplacePlanToPages(pages, plan);
          history.push(next);
          setPages(next);
          return true;
        }}
      />
    );
  }
  render(<Editor />);
  return { onApply, onClose, onPatchText, history };
}

function editEpisode() {
  fireEvent.click(screen.getByText(/회차 전체 편집/u));
  const first = screen.getByLabelText("1페이지 1번째 대사 편집");
  const reply = screen.getByLabelText("2페이지 1번째 대사 편집");
  fireEvent.change(first, { target: { value: "벌써 왔어?" } });
  fireEvent.change(reply, { target: { value: "우산 가져왔어." } });
  const save = screen.getByRole("button", { name: /모두 저장/u });
  fireEvent.click(save);
  return { first, reply, save };
}

describe("회차 대사 반영", () => {
  it("기본 화면에 대사를 두고 선택한 도구만 펼친다", () => {
    const { onApply } = setup();
    expect(screen.getByRole("button", { name: "대사" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.queryByRole("button", { name: "서식" })).toBeNull();
    expect(screen.queryByRole("textbox", { name: "찾을 대사" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "바꾸기" }));
    const find = screen.getByRole("textbox", { name: "찾을 대사" });
    expect(document.activeElement).toBe(find);
    fireEvent.change(find, { target: { value: "왔어" } });
    fireEvent.click(screen.getByRole("button", { name: "검토" }));
    expect(screen.getByRole("region", { name: "대사 낭독 검수" })).toBeTruthy();
    expect(screen.queryByRole("textbox", { name: "찾을 대사" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "바꾸기" }));
    expect(find).toHaveProperty("value", "왔어");
    expect(onApply).not.toHaveBeenCalled();
  });

  it("미저장 회차 대사가 있으면 도구를 옮겨도 남기고 닫기 전 다시 확인한다", () => {
    const { onClose, history } = setup();
    fireEvent.click(screen.getByText("회차 전체 편집"));
    const line = screen.getByLabelText("1페이지 1번째 대사 편집");
    fireEvent.change(line, { target: { value: "계속 입력할 내용" } });
    fireEvent.click(screen.getByRole("button", { name: "검토" }));
    fireEvent.click(screen.getByRole("button", { name: "대사 일괄 편집 닫기" }));
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "계속 편집" }));
    fireEvent.click(screen.getByRole("button", { name: "대사" }));
    expect(line).toHaveProperty("value", "계속 입력할 내용");
    fireEvent.click(screen.getByRole("button", { name: "대사 일괄 편집 닫기" }));
    fireEvent.click(screen.getByRole("button", { name: "버리고 닫기" }));
    expect(onClose).toHaveBeenCalledOnce();
    expect(history).toHaveLength(0);
  });

  it("두 페이지에서 고친 대사를 한 번에 넣고 잠긴 행과 원본은 그대로 둔다", () => {
    const { onApply, onPatchText, history } = setup();
    editEpisode();
    expect(onPatchText).not.toHaveBeenCalled();
    expect(onApply).toHaveBeenCalledTimes(1);
    expect(onApply).toHaveBeenCalledWith(expect.objectContaining({ elementCount: 2, pageCount: 2, totalCount: 2 }));
    expect(history).toHaveLength(1);
    expect(history[0][0].elements[0].text).toBe("벌써 왔어?");
    expect(history[0][0].elements[1]).toBe(original[0].elements[1]);
    expect(history[0][1].elements[0].text).toBe("우산 가져왔어.");
    expect(original[0].elements[0].text).toBe("왔어?");
    expect(screen.getByText(/저장 결과 · 2개 반영/u)).toBeTruthy();
  });

  it("거절된 두 페이지의 초안을 보존하고 재시도한 결과만 기록한다", () => {
    const { onApply, history } = setup();
    onApply.mockReturnValueOnce(false);
    const { first, reply, save } = editEpisode();
    expect(history).toHaveLength(0);
    expect(screen.queryByText(/저장 결과 · 2개 반영/u)).toBeNull();
    expect(screen.getByRole("alert").textContent).toMatch(/초안/u);
    expect(first).toHaveProperty("value", "벌써 왔어?");
    expect(reply).toHaveProperty("value", "우산 가져왔어.");
    fireEvent.click(save);
    expect(onApply).toHaveBeenCalledTimes(2);
    expect(history).toHaveLength(1);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByText(/저장 결과 · 2개 반영/u)).toBeTruthy();
  });

  it.each(["이 수정 취소", "다시 반영"])("거절 뒤 %s 버튼으로 초점을 옮겨도 저장을 재시도하지 않는다", (button) => {
    const { onPatchText } = setup();
    onPatchText.mockReturnValueOnce(false).mockReturnValue(true);
    const first = screen.getByRole("textbox", { name: /1페이지 말풍선.*대사 수정/u });
    fireEvent.change(first, { target: { value: "비 많이 와?" } });
    fireEvent.keyDown(first, { key: "Enter", ctrlKey: true });
    const action = screen.getByRole("button", { name: button });
    fireEvent.blur(first, { relatedTarget: action });
    expect(onPatchText).toHaveBeenCalledOnce();
    fireEvent.click(action);
    expect(onPatchText).toHaveBeenCalledTimes(button === "다시 반영" ? 2 : 1);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("한 줄을 반영하지 못한 상태에서는 닫기를 눌러도 내용을 잃지 않는다", () => {
    const { onPatchText, onClose } = setup();
    onPatchText.mockReturnValue(false);
    const first = screen.getByRole("textbox", { name: /1페이지 말풍선.*대사 수정/u });
    fireEvent.change(first, { target: { value: "고치는 중" } });
    fireEvent.blur(first);
    const close = screen.getByRole("button", { name: "대사 일괄 편집 닫기" });
    fireEvent.click(close);
    expect(onClose).not.toHaveBeenCalled();
    expect(first).toHaveProperty("value", "고치는 중");
    expect(screen.getByRole("alert").textContent).toContain("반영");
    onPatchText.mockReturnValue(true);
    fireEvent.click(screen.getByRole("button", { name: "다시 반영" }));
    expect(onPatchText).toHaveBeenLastCalledWith("one", "hello", "고치는 중");
    fireEvent.click(close);
    expect(onClose).toHaveBeenCalledOnce();
  });
});
