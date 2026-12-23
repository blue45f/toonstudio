// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";
import { StudioWritingPolishPanel } from "./StudioWritingPolishPanel";

const STORY = "문이 저절로 열려졌다.\n그는 다시 또 웃었다.\n“다시 또 왔구나.”\n바람이 불었다.";

function Editor({ initial = STORY }: { readonly initial?: string }) {
  const [text, setText] = useState(initial);
  return (
    <>
      <textarea aria-label="본문" value={text} onChange={(event) => setText(event.target.value)} />
      <StudioWritingPolishPanel text={text} onApplyText={setText} />
    </>
  );
}

const body = () => (screen.getByLabelText("본문") as HTMLTextAreaElement).value;
const type = (value: string) => fireEvent.change(screen.getByLabelText("본문"), { target: { value } });
const items = () => screen.queryAllByRole("listitem");
const undo = () => screen.getByRole("button", { name: "방금 고친 것 되돌리기" }) as HTMLButtonElement;

afterEach(() => {
  cleanup();
  act(() => useI18n.setState({ lang: "ko" }));
});

describe("글 다듬기 목록", () => {
  it("지문에서 찾은 문장만 보여 주고, 적용을 누르기 전에는 본문을 바꾸지 않는다", () => {
    render(<Editor />);
    expect(items().map((item) => within(item).getByRole("button", { name: "적용" }))).toHaveLength(2);
    expect(items()[0]?.textContent).toContain("문이 저절로 열렸다.");
    expect(items()[1]?.textContent).toContain("그는 다시 웃었다.");
    expect(body()).toBe(STORY);
  });

  it("적용하면 그 문장만 바뀌고, 되돌리기로 한 단계씩 원문을 되찾는다", () => {
    render(<Editor />);
    expect(undo().disabled).toBe(true);
    fireEvent.click(within(items()[0]!).getByRole("button", { name: "적용" }));
    expect(body()).toBe(STORY.replace("열려졌다", "열렸다"));
    fireEvent.click(within(items()[0]!).getByRole("button", { name: "적용" }));
    expect(body()).toBe(STORY.replace("열려졌다", "열렸다").replace("그는 다시 또", "그는 다시"));
    expect(items()).toHaveLength(0);
    fireEvent.click(undo());
    expect(body()).toBe(STORY.replace("열려졌다", "열렸다"));
    fireEvent.click(undo());
    expect(body()).toBe(STORY);
    expect(undo().disabled).toBe(true);
  });

  it("고친 뒤 직접 쓴 글은 되돌리기로 지우지 않는다", () => {
    render(<Editor />);
    fireEvent.click(within(items()[0]!).getByRole("button", { name: "적용" }));
    type(`${body()}\n새로 쓴 문장이다.`);
    expect(undo().disabled).toBe(true);
    expect(body()).toContain("새로 쓴 문장이다.");
  });

  it("무시한 제안은 다른 문장을 고쳐도 숨겨 두고, 다시 볼 수 있다", () => {
    render(<Editor />);
    fireEvent.click(within(items()[1]!).getByRole("button", { name: "무시" }));
    fireEvent.click(within(items()[0]!).getByRole("button", { name: "적용" }));
    expect(items()).toHaveLength(0);
    expect(body()).toContain("그는 다시 또 웃었다.");
    const showAgain = screen.getByRole("button", { name: "무시한 제안 1개 다시 보기" });
    showAgain.focus();
    fireEvent.click(showAgain);
    expect(items()).toHaveLength(1);
    expect(document.activeElement).toBe(within(items()[0]!).getByRole("button", { name: "적용" }));
  });

  it("적용한 뒤 초점은 다음 문장의 단추로, 남은 문장이 없으면 개수 안내로 옮긴다", () => {
    render(<Editor />);
    const apply = (index: number) => within(items()[index]!).getByRole("button", { name: "적용" });
    const press = (button: HTMLElement) => { button.focus(); fireEvent.click(button); };
    press(apply(0));
    expect(document.activeElement).toBe(apply(0));
    press(apply(0));
    expect(document.activeElement).toBe(screen.getByRole("status"));
    press(undo());
    expect(document.activeElement).toBe(undo());
    press(undo());
    expect(document.activeElement).toBe(apply(0));
  });

  it("글을 쓰고 있을 때는 목록이 바뀌어도 초점을 빼앗지 않는다", () => {
    render(<Editor />);
    screen.getByLabelText("본문").focus();
    type("그는 다시 또 웃었다.");
    expect(items()).toHaveLength(1);
    expect(document.activeElement).toBe(screen.getByLabelText("본문"));
  });

  it("똑같은 문장이 겹치면 고친 문장 대신 빼기를 보여 준다", () => {
    render(<Editor initial={"그는 문을 열고 안으로 들어갔다.\n방은 어두웠다.\n그는 문을 열고 안으로 들어갔다."} />);
    fireEvent.click(within(items()[0]!).getByRole("button", { name: "빼기" }));
    expect(body()).toBe("그는 문을 열고 안으로 들어갔다.\n방은 어두웠다.\n");
  });

  it("찾지 못하면 글이 좋다고 평가하지 않고, 빈 본문과 한글이 없는 글은 따로 알린다", () => {
    render(<Editor initial="그는 문을 열었다." />);
    expect(screen.getByRole("status").textContent).toMatch(/찾지 못했어요/u);
    expect(screen.getByRole("status").textContent).not.toMatch(/잘 쓰|훌륭|깨끗/u);
    type("");
    expect(screen.getByRole("status").textContent).toMatch(/본문을 쓰면/u);
    type("He opened the door.");
    expect(screen.getByRole("status").textContent).toMatch(/한국어로 쓴 글/u);
  });

  it("많이 찾으면 스무 개씩 나눠 보여 준다", () => {
    render(<Editor initial={Array.from({ length: 23 }, (_, index) => `${index}번 손님은 다시 또 웃었다.`).join("\n")} />);
    expect(items()).toHaveLength(20);
    const more = screen.getByRole("button", { name: "더 보기 (3개)" });
    more.focus();
    fireEvent.click(more);
    expect(items()).toHaveLength(23);
    expect(document.activeElement).toBe(within(items()[20]!).getByRole("button", { name: "적용" }));
  });

  it("본문이 바뀐 뒤 늦게 누른 제안도 지금 본문에서 자리를 다시 찾아 고친다", () => {
    const onApplyText = vi.fn();
    const { rerender } = render(<StudioWritingPolishPanel text={STORY} onApplyText={onApplyText} />);
    const apply = within(items()[1]!).getByRole("button", { name: "적용" });
    rerender(<StudioWritingPolishPanel text={`새 첫 줄이다.\n${STORY}`} onApplyText={onApplyText} />);
    fireEvent.click(apply);
    expect(onApplyText).toHaveBeenCalledWith(`새 첫 줄이다.\n${STORY.replace("그는 다시 또", "그는 다시")}`);
  });

  it("영어 화면에서는 원고 문장을 빼고 한국어 안내를 남기지 않는다", () => {
    act(() => useI18n.setState({ lang: "en" }));
    const { container } = render(<StudioWritingPolishPanel text={STORY} onApplyText={vi.fn()} />);
    expect(screen.getAllByRole("button", { name: "Apply" })).toHaveLength(2);
    for (const quoted of container.querySelectorAll('[lang="ko"]')) quoted.remove();
    expect(container.textContent).not.toMatch(/[가-힣]/u);
  });
});
