// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PastedDialogueQaSection } from "./PastedDialogueQaSection";

import { copyText } from "@/shared/lib/copy-text";
import { useI18n } from "@/shared/lib/i18n";

vi.mock("@/shared/lib/copy-text", () => ({ copyText: vi.fn() }));

const HANGUL = /[가-힣]/u;

function paste(text: string) {
  fireEvent.change(screen.getByTestId("qa-pasted-input"), { target: { value: text } });
}

beforeEach(() => {
  vi.mocked(copyText).mockReset().mockResolvedValue(true);
});

afterEach(() => {
  cleanup();
  useI18n.getState().setLang("ko");
});

describe("내 대사 검사", () => {
  it("붙여 넣은 대사를 바로 검사해 줄 번호와 고칠 말을 보여 준다", () => {
    render(<PastedDialogueQaSection />);
    expect(screen.getByTestId("qa-pasted-summary").textContent).toContain("붙여 넣으면");
    expect(screen.queryByTestId("qa-pasted-hits")).toBeNull();

    paste("안녕!\n담배 있어?\n지금 갈께!");
    const hits = within(screen.getByTestId("qa-pasted-hits")).getAllByRole("listitem");
    expect(hits).toHaveLength(2);
    expect(hits[0]?.textContent).toContain("2번째 줄");
    expect(hits[0]?.textContent).toContain("흡연");
    expect(hits[1]?.textContent).toContain("3번째 줄");
    expect(hits[1]?.textContent).toContain("갈게");
    expect(screen.getByTestId("qa-pasted-summary").textContent).toBe(
      "3줄을 검사했어요. 확인할 낱말 1건, 맞춤법 1건이 있어요.",
    );
  });

  it("걸린 곳이 없어도 심의를 통과했다고 말하지 않는다", () => {
    render(<PastedDialogueQaSection />);
    paste("다음주에 봐");
    const section = screen.getByTestId("qa-pasted-section").textContent ?? "";
    expect(screen.getByTestId("qa-pasted-summary").textContent).toContain("목록에 걸린 곳이 없어요");
    expect(section).toContain("심의 결과나 법률 검토를 대신하지 않아요");
    expect(section).not.toMatch(/PASS|통과|안전해요|승인/u);
  });

  it("지역과 등급을 바꾸면 같은 대사를 다시 판단한다", () => {
    render(<PastedDialogueQaSection />);
    paste("담배 있어?");
    expect(screen.getByTestId("qa-pasted-hits").textContent).toContain("꼭 확인");
    fireEvent.change(screen.getByTestId("qa-pasted-rating"), { target: { value: "19+" } });
    expect(screen.queryByTestId("qa-pasted-hits")).toBeNull();
    fireEvent.change(screen.getByTestId("qa-pasted-rating"), { target: { value: "15+" } });
    expect(screen.getByTestId("qa-pasted-hits").textContent).toContain("참고");
    fireEvent.change(screen.getByTestId("qa-pasted-region"), { target: { value: "SEA" } });
    expect(screen.getByTestId("qa-pasted-hits").textContent).toContain("꼭 확인");
  });

  it("맞춤법을 고친 대사를 복사하고, 복사하지 못하면 그렇게 알려 준다", async () => {
    render(<PastedDialogueQaSection />);
    paste("담배 있어?");
    expect(screen.queryByTestId("qa-pasted-copy-btn")).toBeNull();

    paste("할수있어!\n몇일 뒤에 봐.");
    fireEvent.click(screen.getByTestId("qa-pasted-copy-btn"));
    expect(copyText).toHaveBeenCalledWith("할 수 있어!\n며칠 뒤에 봐.");
    expect((await screen.findByTestId("qa-pasted-copy-status")).textContent).toContain("복사했어요");

    vi.mocked(copyText).mockResolvedValue(false);
    fireEvent.click(screen.getByTestId("qa-pasted-copy-btn"));
    expect(await screen.findByText(/복사하지 못했어요/u)).toBeTruthy();

    // 글을 고치면 앞서 복사한 결과 안내가 남아 있지 않다.
    paste("몇일 뒤에 봐.");
    expect(screen.queryByTestId("qa-pasted-copy-status")).toBeNull();
  });

  it("한도를 넘은 줄은 검사하지 않았다고 알려 준다", () => {
    render(<PastedDialogueQaSection />);
    paste(Array.from({ length: 303 }, () => "안녕!").join("\n"));
    expect(screen.getByTestId("qa-pasted-section").textContent).toContain("검사하지 않은 3줄");
  });

  it("영어 화면에서는 작가가 넣은 글과 고칠 말 말고는 한글이 없다", () => {
    useI18n.getState().setLang("en");
    render(<PastedDialogueQaSection />);
    expect(screen.getByTestId("qa-pasted-section").textContent).not.toMatch(HANGUL);
    paste("Smoking behind Starbucks again?\nI saw blood.");
    expect(screen.getByTestId("qa-pasted-hits").textContent).toContain("Brand name");
    expect(screen.getByTestId("qa-pasted-section").textContent).not.toMatch(HANGUL);
  });
});
