// @vitest-environment jsdom
/**
 * 콘티 대본 되돌리기 — 단추가 대본을 바꿔도 작가가 쓴 글을 잃지 않는지 사용자가 보는 화면으로 확인한다.
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { StudioDocumentRuntimeBoundary } from "../studio-router/StudioDocumentRuntimeBoundary";

import { StudioScriptHistoryBar } from "./StudioScriptHistoryBar";
import { useScriptHistory } from "./use-script-history";

import { useI18n } from "@/shared/lib/i18n";

const AUTHORED = "민지: 약속은 지켜.\n준호: 늦었어.";
const TEMPLATE = "주인공이 검을 뽑는다.\n마수가 포효한다.\n기사단이 물러선다.";
const previousLanguage = useI18n.getState().lang;

function ScriptWindow({ name = "" }: { readonly name?: string }) {
  const history = useScriptHistory("예시 대본");
  return (
    <section aria-label={`창${name}`}>
      <textarea aria-label={`대본${name}`} value={history.script} onChange={(event) => history.type(event.target.value)} />
      <button type="button" onClick={() => history.apply(TEMPLATE)}>전체 바꾸기{name}</button>
      <button type="button" onClick={() => history.apply((script) => `${script}\n연출: 비가 온다`)}>한 줄 넣기{name}</button>
      <button type="button" onClick={() => history.apply((script) => script.replace("늦었어", "늦지 않았어"))}>대사 고치기{name}</button>
      <StudioScriptHistoryBar history={history} />
    </section>
  );
}

/** 실제 편집기처럼 원고 경계 안에서 창을 여닫는다. 저장하지 않은 새 원고의 열쇠에는 계정이 들어 있지 않다. */
function Editor({ windows, documentKey = '["new",0]' }: { readonly windows: readonly string[]; readonly documentKey?: string }) {
  return (
    <StudioDocumentRuntimeBoundary documentKey={documentKey}>
      {windows.map((name) => <ScriptWindow key={name} name={name} />)}
    </StudioDocumentRuntimeBoundary>
  );
}

const script = (name = "") => (screen.getByRole("textbox", { name: `대본${name}` }) as HTMLTextAreaElement).value;
const write = (text: string) => fireEvent.change(screen.getByRole("textbox", { name: "대본" }), { target: { value: text } });
const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const status = () => screen.getByRole("status").textContent;

beforeEach(() => useI18n.setState({ lang: "ko" }));
afterEach(() => {
  cleanup();
  useI18n.setState({ lang: previousLanguage });
});

describe("콘티 대본 되돌리기", () => {
  it("단추가 대본을 통째로 바꾸면 바꿨다고 알리고, 되돌리기로 쓰던 대본을 찾는다", () => {
    render(<ScriptWindow />);
    write(AUTHORED);
    press("전체 바꾸기");
    expect(script()).toBe(TEMPLATE);
    expect(status()).toBe("대본 전체를 새 내용으로 바꿨어요.");

    press("되돌리기");
    expect(script()).toBe(AUTHORED);
    expect(status()).toBe("바꾸기 전 대본으로 되돌렸어요.");
    expect((screen.getByRole("button", { name: "되돌리기" }) as HTMLButtonElement).disabled).toBe(true);

    press("다시 적용");
    expect(script()).toBe(TEMPLATE);
    expect(status()).toBe("바꾼 대본을 다시 적용했어요.");
  });

  it("줄을 넣었는지, 있던 줄을 고쳤는지 구분해서 알린다", () => {
    render(<ScriptWindow />);
    write(AUTHORED);
    press("한 줄 넣기");
    expect(status()).toBe("대본에 1줄을 넣었어요.");
    press("대사 고치기");
    expect(status()).toBe("대본을 고쳤어요.");
    write("");
    press("전체 바꾸기");
    expect(status()).toBe("대본에 3줄을 넣었어요.");
  });

  it("단추를 여러 번 눌러도 처음 대본까지 차례로 돌아간다", () => {
    render(<ScriptWindow />);
    write(AUTHORED);
    press("전체 바꾸기");
    press("한 줄 넣기");
    press("한 줄 넣기");
    expect(script()).toBe(`${TEMPLATE}\n연출: 비가 온다\n연출: 비가 온다`);
    press("되돌리기");
    press("되돌리기");
    press("되돌리기");
    expect(script()).toBe(AUTHORED);
  });

  it("단추로 바꾼 뒤 직접 고친 글도 잃지 않는다", () => {
    render(<ScriptWindow />);
    write(AUTHORED);
    press("전체 바꾸기");
    write(`${TEMPLATE}\n민지: 내가`);
    write(`${TEMPLATE}\n민지: 내가 갈게.`);

    press("되돌리기");
    expect(script()).toBe(TEMPLATE);
    press("되돌리기");
    expect(script()).toBe(AUTHORED);
    press("다시 적용");
    press("다시 적용");
    expect(script()).toBe(`${TEMPLATE}\n민지: 내가 갈게.`);
  });

  it("직접 쓰기만 했거나 대본이 그대로면 되돌리기 줄을 띄우지 않는다", () => {
    render(<ScriptWindow />);
    write(AUTHORED);
    write(TEMPLATE);
    press("전체 바꾸기");
    expect(screen.queryByRole("button", { name: "되돌리기" })).toBeNull();
    expect(status()).toBe("");
  });

  it("편집기를 열어 둔 동안에는 창을 닫았다 열거나 다른 창에서 열어도 대본과 되돌리기가 이어진다", () => {
    const editor = render(<Editor windows={[""]} />);
    write(AUTHORED);
    press("전체 바꾸기");
    editor.rerender(<Editor windows={[]} />);
    expect(screen.queryByRole("textbox")).toBeNull();

    editor.rerender(<Editor windows={["", " 둘째"]} />);
    expect(script()).toBe(TEMPLATE);
    expect(script(" 둘째")).toBe(TEMPLATE);
    fireEvent.click(screen.getAllByRole("button", { name: "되돌리기" })[0]!);
    expect(script()).toBe(AUTHORED);
    expect(script(" 둘째")).toBe(AUTHORED);
  });

  it("편집기를 나간 뒤 연 새 원고나 다른 원고에는 앞사람의 대본이 보이지 않는다", () => {
    const editor = render(<Editor windows={[""]} />);
    write(AUTHORED);
    editor.unmount();

    // 같은 탭에서 다른 계정이 새 원고를 열어도 열쇠는 똑같다.
    const next = render(<Editor windows={[""]} />);
    expect(script()).toBe("예시 대본");
    write(AUTHORED);
    next.rerender(<Editor windows={[""]} documentKey='["new",1]' />);
    expect(script()).toBe("예시 대본");
  });

  it("원고 밖에서 열면 창마다 예시 대본으로 시작한다", () => {
    const first = render(<ScriptWindow />);
    write(AUTHORED);
    first.unmount();
    render(<ScriptWindow />);
    expect(script()).toBe("예시 대본");
  });

  it("영어 화면에서는 안내와 단추가 영어로 나온다", () => {
    useI18n.setState({ lang: "en" });
    render(<ScriptWindow />);
    write(AUTHORED);
    press("한 줄 넣기");
    expect(status()).toBe("Lines added to the script: 1.");
    press("Undo");
    expect(script()).toBe(AUTHORED);
    press("Redo");
    for (const text of [status(), ...screen.getAllByRole("button").slice(-2).map((button) => button.textContent)]) {
      expect(text).not.toMatch(/[가-힣]/u);
    }
  });
});
