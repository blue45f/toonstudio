// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createStarterEasyComicProject } from "./easy-comic-director";
import type { EasyComicPanel } from "./easy-comic-catalog";
import type { EasyComicDialogueTranslation, EasyComicDialogueTranslator as Translate } from "./easy-comic-dialogue-translation";
import type { EasyComicTranslatedLine, EasyComicTranslationReceipt } from "./easy-comic-localization-and-cast-lock";
import { EasyComicDialogueTranslator } from "./EasyComicDialogueTranslator";

const PANELS: readonly EasyComicPanel[] = createStarterEasyComicProject("four-cut-grid").panels
  .map((panel, index) => ({ ...panel, bubble: { ...panel.bubble, text: ["첫 대사", "둘째 대사", "", "넷째 대사"][index] ?? "" } }));

const receiveAll = () => vi.fn<(lines: readonly EasyComicTranslatedLine[]) => EasyComicTranslationReceipt>((lines) => ({
  replaced: lines.map((line) => PANELS.findIndex((panel) => panel.id === line.panelId) + 1), truncated: [],
}));

function open(translate: Translate, onApply = receiveAll(), selectedIndex = 0) {
  render(<EasyComicDialogueTranslator panels={PANELS} selectedIndex={selectedIndex} onApply={onApply} translate={translate} />);
  return { onApply, status: () => screen.getByTestId("easy-comic-translate-status").textContent ?? "" };
}
const translated = (entries: readonly (readonly [number, string])[]): EasyComicDialogueTranslation =>
  ({ ok: true, texts: new Map(entries.map(([number, text]) => [PANELS[number - 1]!.id, text])) });

afterEach(cleanup);

describe("쉬운 웹툰 제작실 대사 번역 칸", () => {
  it("고른 컷의 대사만 보내고, 실제로 바뀐 컷과 되돌리는 방법을 알린다", async () => {
    const translate = vi.fn<Translate>(async () => translated([[2, "Second line"]]));
    const view = open(translate, receiveAll(), 1);
    fireEvent.click(screen.getByTestId("easy-comic-localize-bubble-btn"));

    await waitFor(() => expect(view.status()).toContain("2번 컷 대사를 영어로 바꿨어요"));
    expect(view.status()).toContain("실행 취소");
    expect(translate.mock.calls[0]!.slice(0, 2)).toEqual([[{ id: PANELS[1]!.id, text: "둘째 대사" }], "en"]);
    expect(view.onApply).toHaveBeenCalledWith([{ panelId: PANELS[1]!.id, sourceText: "둘째 대사", translatedText: "Second line" }]);
  });

  it("모든 컷 번역은 대사가 있는 컷만 고른 언어로 한 번에 보낸다", async () => {
    const translate = vi.fn<Translate>(async () => translated([[1, "一つ目"], [2, "二つ目"], [4, "四つ目"]]));
    const view = open(translate);
    fireEvent.change(screen.getByLabelText("번역할 언어"), { target: { value: "ja" } });
    fireEvent.click(screen.getByTestId("easy-comic-translate-all-btn"));

    await waitFor(() => expect(view.status()).toContain("3컷의 대사를 일본어로 바꿨어요"));
    expect(translate).toHaveBeenCalledTimes(1);
    expect(translate.mock.calls[0]![0].map((line) => line.text)).toEqual(["첫 대사", "둘째 대사", "넷째 대사"]);
  });

  it("번역하지 못하면 원고를 건드리지 않고 이유를 알린다", async () => {
    const view = open(async () => ({ ok: false, code: "free_exhausted", error: "무료 한도를 다 썼어요." }));
    fireEvent.click(screen.getByTestId("easy-comic-localize-bubble-btn"));
    await screen.findByText("무료 한도를 다 썼어요.");
    expect(view.status()).toContain("대사는 그대로예요");
    expect(view.onApply).not.toHaveBeenCalled();
  });

  it("손님에게는 로그인하면 보관함이 바뀐다는 점과 작품을 옮기는 방법을 먼저 알린다", async () => {
    open(async () => ({ ok: false, code: "login_required", error: "현재 입력은 그대로 유지돼요." }));
    fireEvent.click(screen.getByTestId("easy-comic-localize-bubble-btn"));
    const notice = await screen.findByText(/계정마다 보관함이 달라/u);
    expect(notice.textContent).toContain("JSON 저장");
    expect(notice.textContent).toContain("JSON 가져오기");
    expect(screen.queryByText(/현재 입력은 그대로 유지돼요/u)).toBeNull();
  });

  it("번역 결과가 같거나 그 사이 대사가 바뀌었으면 바꿨다고 말하지 않는다", async () => {
    const same = open(async () => translated([[1, "첫 대사"]]));
    fireEvent.click(screen.getByTestId("easy-comic-localize-bubble-btn"));
    await waitFor(() => expect(same.status()).toContain("지금 대사와 같아서"));
    expect(same.onApply).not.toHaveBeenCalled();
    cleanup();

    const stale = open(async () => translated([[1, "First"]]), vi.fn(() => ({ replaced: [], truncated: [] })));
    fireEvent.click(screen.getByTestId("easy-comic-localize-bubble-btn"));
    await waitFor(() => expect(stale.status()).toContain("넣지 않았어요"));
    expect(stale.status()).not.toContain("바꿨어요");
  });

  it("일부만 바뀌었거나 뒷부분이 잘리면 몇 컷인지 함께 알린다", async () => {
    const view = open(async () => translated([[1, "First"], [2, "Second"]]), vi.fn(() => ({ replaced: [1, 2], truncated: [2] })));
    fireEvent.click(screen.getByTestId("easy-comic-translate-all-btn"));
    await waitFor(() => expect(view.status()).toContain("2컷의 대사를 영어로 바꿨어요"));
    expect(view.status()).toContain("1컷은");
    expect(view.status()).toContain("2번 컷은 번역문이 길어");
  });

  it("멈추면 늦게 온 번역문을 넣지 않고, 대사가 없는 컷에서는 버튼을 잠근다", async () => {
    let finish: (value: EasyComicDialogueTranslation) => void = () => undefined;
    let signal: AbortSignal | undefined;
    const view = open((_lines, _locale, received) => {
      signal = received;
      return new Promise((resolve) => { finish = resolve; });
    });
    fireEvent.click(screen.getByTestId("easy-comic-localize-bubble-btn"));
    fireEvent.click(await screen.findByRole("button", { name: "번역 멈추기" }));
    expect(signal?.aborted).toBe(true);
    finish(translated([[1, "Late"]]));
    await waitFor(() => expect(view.status()).toContain("멈췄어요"));
    expect(view.onApply).not.toHaveBeenCalled();
    cleanup();

    open(vi.fn<Translate>(), receiveAll(), 2);
    expect(screen.getByTestId<HTMLButtonElement>("easy-comic-localize-bubble-btn").disabled).toBe(true);
    expect(screen.getByTestId<HTMLButtonElement>("easy-comic-translate-all-btn").disabled).toBe(false);
  });
});
