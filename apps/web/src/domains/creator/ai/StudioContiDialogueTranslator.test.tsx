// @vitest-environment jsdom
/**
 * 콘티 대사 번역 — 단추를 눌렀을 때만 실제 번역을 받아 컷 아래에 보여 주는지 확인한다.
 * 서버 AI의 답만 가짜로 넣고, 대본을 컷으로 나누고 번역을 붙이는 과정은 실제 화면 그대로 쓴다.
 */
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { StudioDocumentRuntimeBoundary } from "../studio-router/StudioDocumentRuntimeBoundary";
import { completeStudioServerText } from "../workspace/server-ai-client";

import { StudioAiStoryboardDirectorSection } from "./StudioAiStoryboardDirectorSection";

import { useI18n } from "@/shared/lib/i18n";

vi.mock("../workspace/server-ai-client", () => ({ completeStudioServerText: vi.fn() }));

type Completion = Awaited<ReturnType<typeof completeStudioServerText>>;

const SCRIPT = '민지: "약속은 지켜."\n비가 내리는 골목.\n준호: "늦었어." (나레이션: 그날 밤이었다)';
const ENGLISH: Readonly<Record<string, string>> = {
  "약속은 지켜.": "I keep my promises, whatever it takes.",
  "늦었어.": "You're late.",
  "그날 밤이었다": "It was that night",
  "비켜.": "Move.",
};
const previousLanguage = useI18n.getState().lang;
const complete = vi.mocked(completeStudioServerText);
const copied = vi.fn<(id: string, text: string) => void>();
const applied = vi.fn<(next: string) => void>();

/** 요청 하나에 담긴 줄. */
const sentLines = (call: number) =>
  (JSON.parse(complete.mock.calls[call]![0].user) as { readonly text: string }[]).map((line) => line.text);

const reply = (user: string, translate: (text: string) => string | undefined): Completion => ({
  ok: true,
  data: {
    content: JSON.stringify(
      (JSON.parse(user) as { readonly id: string; readonly text: string }[]).flatMap(({ id, text }) => {
        const translated = translate(text);
        return translated ? [{ id, text: translated }] : [];
      }),
    ),
  } as Extract<Completion, { ok: true }>["data"],
});

function Conti({ initial = SCRIPT }: { readonly initial?: string }) {
  const [script, setScript] = useState(initial);
  return (
    <StudioAiStoryboardDirectorSection
      idPrefix="conti"
      scriptInput={script}
      onScriptInputChange={setScript}
      onApplyScript={applied}
      statusForCopy={() => null}
      onCopy={copied}
    />
  );
}

const translator = () => within(screen.getByRole("region", { name: "대사 번역" }));
const translateButton = () => translator().getByRole("button", { name: /번역하기$/u }) as HTMLButtonElement;
const cut = (number: number) => {
  const item = screen.getByText(`컷 #${number}`, { exact: true }).closest("li");
  if (!item) throw new Error(`${number}번 컷이 없습니다.`);
  return within(item);
};
const writeScript = (text: string) =>
  fireEvent.change(screen.getByRole("textbox", { name: "대본 / 시나리오 줄글 입력" }), { target: { value: text } });

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
  complete.mockReset();
  copied.mockReset();
  applied.mockReset();
  complete.mockImplementation(async ({ user }) => reply(user, (text) => ENGLISH[text]));
});
afterEach(() => {
  cleanup();
  useI18n.setState({ lang: previousLanguage });
});

describe("콘티 대사 번역", () => {
  it("누르기 전에는 번역문도 번역 점수도 보이지 않고 AI를 부르지 않는다", () => {
    render(<Conti />);
    fireEvent.click(cut(1).getByRole("button", { name: "이 컷 추천 대사·나레이션 보기" }));

    expect(document.body.textContent).not.toMatch(/no turning back|I won't let this chance|もう後戻り|¡|번역 말풍선 안전율|팽창 \d+%/u);
    expect(complete).not.toHaveBeenCalled();
  });

  it("한 번의 요청으로 모든 컷의 대사와 나레이션을 번역해 그 컷 아래에 보여 주고, 대본은 바꾸지 않는다", async () => {
    render(<Conti />);
    fireEvent.click(translateButton());

    expect(await cut(1).findByText("I keep my promises, whatever it takes.")).toBeTruthy();
    expect(cut(3).getByText("You're late.").getAttribute("lang")).toBe("en");
    expect(cut(3).getByText("It was that night")).toBeTruthy();
    expect(complete).toHaveBeenCalledTimes(1);
    expect(complete.mock.calls[0]![0]).toMatchObject({ task: "translation" });
    expect(complete.mock.calls[0]![0].system).toContain("into English");
    expect(sentLines(0)).toEqual(["약속은 지켜.", "늦었어.", "그날 밤이었다"]);
    expect(translator().getByRole("status").textContent).toBe("3줄을 영어로 번역했어요.");
    expect(applied).not.toHaveBeenCalled();
    expect((screen.getByRole("textbox", { name: "대본 / 시나리오 줄글 입력" }) as HTMLTextAreaElement).value).toBe(SCRIPT);
  });

  it("번역문이 원문보다 길면 얼마나 긴지 실제 글자 폭으로 알려 준다", async () => {
    render(<Conti />);
    fireEvent.click(translateButton());
    await cut(1).findByText("I keep my promises, whatever it takes.");

    // 원문 6.1자 폭, 번역문 21.3자 폭.
    expect(cut(1).getByText(/원문보다 약 [\d.]+배 길어요/u).textContent).toContain("약 3.5배");
    expect(cut(3).queryByText(/나레이션.*배 길어요/u)).toBeNull();
  });

  it("번역문을 콘티 연출표에도 넣는다", async () => {
    render(<Conti />);
    const copySheet = () => {
      fireEvent.click(screen.getByRole("button", { name: "전체 콘티 연출표 복사" }));
      return copied.mock.calls.at(-1)![1];
    };
    expect(copySheet()).not.toContain("번역");
    fireEvent.click(translateButton());
    await cut(1).findByText("I keep my promises, whatever it takes.");

    expect(copySheet()).toContain('- 대사: "약속은 지켜."\n- 대사 번역(영어): "I keep my promises, whatever it takes."');
    expect(copySheet()).toContain("- 나레이션: (그날 밤이었다)\n- 나레이션 번역(영어): (It was that night)");
  });

  it("한 컷에서 두 사람이 말하면 이름과 함께 모두 보여 주고, 모두 번역해 연출표에도 넣는다", async () => {
    render(<Conti initial={'민지: "약속은 지켜." 준호: "늦었어."\n민지(속마음): "비켜."'} />);
    expect(cut(1).getByText("대사(민지): “약속은 지켜.”")).toBeTruthy();
    expect(cut(1).getByText("대사(준호): “늦었어.”")).toBeTruthy();
    expect(cut(2).getByText("나레이션(민지): (비켜.)")).toBeTruthy();

    fireEvent.click(translateButton());
    expect(await cut(1).findByText("You're late.")).toBeTruthy();
    expect(cut(2).getByText("Move.")).toBeTruthy();
    expect(sentLines(0)).toEqual(["약속은 지켜.", "늦었어.", "비켜."]);

    fireEvent.click(screen.getByRole("button", { name: "전체 콘티 연출표 복사" }));
    const sheet = copied.mock.calls.at(-1)![1];
    expect(sheet).toContain('- 대사(민지): "약속은 지켜."\n- 대사 번역(영어): "I keep my promises, whatever it takes."\n- 대사(준호): "늦었어."\n- 대사 번역(영어): "You\'re late."');
    expect(sheet).toContain("- 나레이션(민지): (비켜.)\n- 나레이션 번역(영어): (Move.)");
  });

  it("영어 화면에서는 대사와 나레이션 이름표도 영어로 보인다", () => {
    useI18n.setState({ lang: "en" });
    render(<Conti />);
    expect(cut(1).getByText("Dialogue: “약속은 지켜.”")).toBeTruthy();
    expect(cut(3).getByText("Narration: (그날 밤이었다)")).toBeTruthy();
  });

  it("대본을 고친 줄은 번역이 사라지고, 다시 누르면 그 줄만 보낸다", async () => {
    render(<Conti />);
    fireEvent.click(translateButton());
    await cut(1).findByText("I keep my promises, whatever it takes.");

    // 1번 컷을 새로 쓰고, 번역해 둔 줄은 2번 컷으로 밀린다.
    writeScript('민지: "비켜."\n민지: "약속은 지켜."');
    expect(cut(1).queryByText(/promises/u)).toBeNull();
    expect(cut(2).getByText("I keep my promises, whatever it takes.")).toBeTruthy();
    expect(translateButton().textContent).toBe("남은 1줄 번역하기");

    fireEvent.click(translateButton());
    expect(await cut(1).findByText("Move.")).toBeTruthy();
    expect(sentLines(1)).toEqual(["비켜."]);
    expect(translateButton().textContent).toBe("2줄 다시 번역하기");
  });

  it("위에서 고른 연재 언어로 번역하고, 번역할 언어를 따로 바꿀 수도 있다", async () => {
    render(<Conti />);
    fireEvent.change(screen.getByRole("combobox", { name: "글로벌 K-콘텐츠 연재 타깃 언어" }), { target: { value: "ja" } });
    const language = translator().getByRole("combobox", { name: "번역할 언어" }) as HTMLSelectElement;
    expect(language.value).toBe("ja");
    fireEvent.click(translateButton());
    await waitFor(() => expect(complete).toHaveBeenCalledTimes(1));
    expect(complete.mock.calls[0]![0].system).toContain("into Japanese");

    await waitFor(() => expect(translateButton().disabled).toBe(false));
    fireEvent.change(language, { target: { value: "es" } });
    expect(translateButton().textContent).toBe("대사 3줄 번역하기");
  });

  it("번역하지 못하면 이유를 알리고, 다시 시도하면 이어서 번역한다", async () => {
    complete.mockResolvedValueOnce({ ok: false, code: "network_error", error: "연결이 끊겼어요." });
    render(<Conti />);
    fireEvent.click(translateButton());

    expect(await translator().findByText("연결이 끊겼어요.")).toBeTruthy();
    expect(translator().getAllByRole("status")[0]!.textContent).toBe("번역하지 못했어요. 대본은 그대로예요.");
    fireEvent.click(translator().getByRole("button", { name: "다시 시도" }));
    expect(await cut(1).findByText("I keep my promises, whatever it takes.")).toBeTruthy();
  });

  it("로그인해야 하면 대본을 먼저 복사하라고 알린다", async () => {
    complete.mockResolvedValueOnce({ ok: false, code: "login_required", error: "로그인이 필요해요." });
    render(<Conti />);
    fireEvent.click(translateButton());
    expect(await translator().findByText(/로그인하면 무료 AI로 번역할 수 있어요.*대본을 먼저 복사해/u)).toBeTruthy();
  });

  it("대사가 40줄이 넘으면 나눠 보내고, 도중에 실패해도 받은 번역은 남긴다", async () => {
    const lines = Array.from({ length: 45 }, (_, index) => `민지: "대사 ${index + 1}번"`);
    complete
      .mockImplementationOnce(async ({ user }) => reply(user, (text) => `EN ${text}`))
      .mockResolvedValueOnce({ ok: false, code: "http_error", error: "잠시 뒤에 다시 시도해 주세요." });
    render(<Conti initial={lines.join("\n")} />);
    expect(translator().getByText(/2번에 나눠 보내요/u)).toBeTruthy();
    fireEvent.click(translateButton());

    expect(await translator().findByText("잠시 뒤에 다시 시도해 주세요.")).toBeTruthy();
    expect([sentLines(0).length, sentLines(1).length]).toEqual([40, 5]);
    expect(cut(40).getByText("EN 대사 40번")).toBeTruthy();
    expect(cut(41).queryByText(/^EN /u)).toBeNull();
    expect(translator().getAllByRole("status")[0]!.textContent).toBe("40줄은 번역했고, 5줄은 번역하지 못했어요.");
  });

  it("AI 답에 빠진 줄이 있으면 몇 줄인지 알린다", async () => {
    complete.mockImplementationOnce(async ({ user }) => reply(user, (text) => (text === "늦었어." ? undefined : ENGLISH[text])));
    render(<Conti />);
    fireEvent.click(translateButton());
    await cut(1).findByText("I keep my promises, whatever it takes.");
    expect(translator().getByRole("status").textContent).toBe("2줄을 영어로 번역했어요. 1줄은 AI 답에 없었어요. 다시 누르면 그 줄만 보내요.");
  });

  it("번역을 멈추면 늦게 온 답을 버린다", async () => {
    let answer: (value: Completion) => void = () => undefined;
    complete.mockImplementationOnce(() => new Promise((resolve) => { answer = resolve; }));
    render(<Conti />);
    fireEvent.click(translateButton());
    await waitFor(() => expect(complete).toHaveBeenCalledTimes(1));
    fireEvent.click(translator().getByRole("button", { name: "번역 멈추기" }));
    expect(translator().getByRole("status").textContent).toBe("번역을 멈췄어요.");

    answer(reply(complete.mock.calls[0]![0].user, (text) => ENGLISH[text]));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(cut(1).queryByText(/promises/u)).toBeNull();
  });

  it("대사가 없는 대본이면 단추를 막고 이유를 적는다", () => {
    render(<Conti initial="비가 내리는 골목." />);
    expect(translateButton().disabled).toBe(true);
    expect(translator().getByText(/번역할 대사나 나레이션이 없어요/u)).toBeTruthy();
  });

  it("편집기를 열어 둔 동안에는 창을 닫았다 열어도 받은 번역이 남는다", async () => {
    const editor = (open: boolean) => (
      <StudioDocumentRuntimeBoundary documentKey='["new",0]'>{open ? <Conti /> : null}</StudioDocumentRuntimeBoundary>
    );
    const view = render(editor(true));
    fireEvent.click(translateButton());
    await cut(1).findByText("I keep my promises, whatever it takes.");
    view.rerender(editor(false));
    view.rerender(editor(true));
    expect(cut(1).getByText("I keep my promises, whatever it takes.")).toBeTruthy();
    expect(complete).toHaveBeenCalledTimes(1);
  });

  it("영어 화면에서는 번역 칸이 영어로 나온다", async () => {
    useI18n.setState({ lang: "en" });
    render(<Conti />);
    const panel = within(screen.getByRole("region", { name: "Translate dialogue" }));
    fireEvent.click(panel.getByRole("button", { name: "Translate 3 lines" }));
    await waitFor(() => expect(panel.getByRole("status").textContent).toBe("Translated 3 lines into English."));
    expect(screen.getByRole("region", { name: "Translate dialogue" }).textContent).not.toMatch(/[가-힣]/u);
  });
});
