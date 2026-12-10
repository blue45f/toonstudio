// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { SentencePractice } from "./SentencePractice";
import { PRACTICE_SAMPLE, preparePractice, scoreTyping } from "./sentence-practice";

const auth = vi.hoisted(() => ({
  actor: "student-a",
  listeners: new Set<(session: { user: { id: string } }) => void>(),
}));
vi.mock("@/domains/auth/public/session/auth-session-state", () => ({
  getAuthUserId: () => auth.actor,
  listeners: auth.listeners,
}));
const save = vi.hoisted(() => vi.fn(() => true));
vi.mock("@/shared/components/contract-review/contract-review-export", () => ({ downloadTextFile: save }));

afterEach(() => {
  cleanup();
  save.mockClear();
  auth.actor = "student-a";
});

function button(name: string) {
  return screen.getByRole("button", { name });
}

function fill(name: string, value: string) {
  fireEvent.change(screen.getByRole("textbox", { name }), { target: { value } });
}

describe("문장 연습", () => {
  it("연습용 줄바꿈과 공백을 정리하고 같은 정답은 모두 가린다", () => {
    const article = preparePractice("  우산이   우산이! 다음 장면.\n별빛이 내려와요.");
    expect(article.items.map((item) => item.text)).toEqual(["우산이 우산이!", "다음 장면.", "별빛이 내려와요."]);
    expect(article.items[0]?.prompt).toBe("____ ____!");
    expect(preparePractice("...  \n ").error).toBe("empty");
    expect(preparePractice("글".repeat(181)).error).toBe("sentence");
    expect(preparePractice("글\n".repeat(1_001)).error).toBe("length");
  });

  it("한글 자모를 정규화하고 삽입 한 번을 오타 한 번으로 계산한다", () => {
    expect(scoreTyping("겨울", "겨울".normalize("NFD"))).toEqual({ correct: true, percent: 100, firstMismatch: null });
    expect(scoreTyping("달이떠", "달이곧떠")).toEqual({ correct: false, percent: 75, firstMismatch: 3 });
    expect(scoreTyping("달이떠", "달이")).toEqual({ correct: false, percent: 67, firstMismatch: 3 });
  });

  it("글을 덮어쓰지 않고 원문 저장에 실패하면 복사 방법을 안내한다", () => {
    render(<SentencePractice />);
    const text = "  하나  둘.\n\n셋.  ";
    fill("연습할 글", text);
    expect(screen.queryByText("예시 불러오기")).toBeNull();
    save.mockReturnValueOnce(false);
    fireEvent.click(button("글 TXT 저장"));
    expect(save).toHaveBeenCalledWith("practice.txt", text, "text/plain;charset=utf-8");
    expect(screen.getByRole("alert").textContent).toContain("복사");
    expect(screen.getByRole("textbox", { name: "연습할 글" })).toHaveProperty("value", text);
  });

  it("조합 중 Enter는 채점하지 않고 문장·방식마다 결과를 구분한다", () => {
    render(<SentencePractice />);
    fireEvent.click(button("예시 불러오기"));
    fireEvent.click(button("읽기"));
    fireEvent.click(button("읽음 표시"));
    expect(screen.getByText("읽음 1 / 3")).toBeTruthy();
    fireEvent.click(button("타자"));
    const input = screen.getByRole("textbox", { name: "따라 쓸 문장" });
    fireEvent.compositionStart(input);
    fill("따라 쓸 문장", "지우가 파란 우산을 펼쳤다.");
    fireEvent.keyDown(input, { key: "Enter" });
    expect(screen.queryByText(/정확도/)).toBeNull();
    fireEvent.compositionEnd(input);
    fireEvent.keyDown(input, { key: "Enter", keyCode: 229 });
    expect(screen.queryByText(/정확도/)).toBeNull();
    fireEvent.keyDown(input, { key: "Enter" });
    expect(screen.getByText(/정확도 100%/)).toBeTruthy();
    fireEvent.click(button("빈칸 퀴즈"));
    expect(screen.getByText("정답 0 / 3")).toBeTruthy();
    fill("빈칸에 들어갈 말", "하늘");
    fireEvent.click(button("채점"));
    expect(screen.getByText("지우가")).toBeTruthy();
    fireEvent.click(button("다음 문장"));
    fireEvent.click(button("오답 다시 풀기"));
    expect(screen.getByText("____ 파란 우산을 펼쳤다.")).toBeTruthy();
    expect(screen.queryByText("지우가")).toBeNull();
    fill("빈칸에 들어갈 말", " 지우가 ");
    fireEvent.click(button("채점"));
    expect(screen.getByText("정답 1 / 3")).toBeTruthy();
    fireEvent.click(button("글쓰기"));
    fill("연습할 글", PRACTICE_SAMPLE + "\n시작.");
    fireEvent.click(button("타자"));
    expect(screen.getByText("정답 0 / 4")).toBeTruthy();
    expect(screen.queryByText(/정확도/)).toBeNull();
  });

  it("계정 전환 시 원문, 연습 문장 및 답안을 남기지 않는다", () => {
    render(<SentencePractice />);
    fill("연습할 글", "개인 원고.");
    fireEvent.click(button("타자"));
    fill("따라 쓸 문장", "개인 답안");
    act(() => {
      auth.actor = "student-b";
      auth.listeners.forEach((notify) => notify({ user: { id: auth.actor } }));
    });
    expect(screen.getByRole("textbox", { name: "연습할 글" })).toHaveProperty("value", "");
    expect(button("타자").matches(":disabled")).toBe(true);
    expect(screen.queryByDisplayValue("개인 답안")).toBeNull();
  });
});
