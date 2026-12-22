// @vitest-environment jsdom
/**
 * 콘티 대본은 한 줄이 한 컷이다. AI가 쓴 연출 지시까지 컷으로 세면 그릴 장면이 늘고, 마지막 컷 연출이 엉뚱한 줄에 붙는다.
 * 지시는 ※로 시작하는 작업 메모로 넣고, 대본을 읽는 모든 곳이 메모를 컷으로 세지 않는지 확인한다.
 */
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { assistParse } from "@/shared/ai/assist/assist-transport";
import { useI18n } from "@/shared/lib/i18n";

import { appendStageDirectionToCut } from "./assist/ai-webtoon-production-assist";
import { describeAssistScript, isAssistScriptShortened, readScriptCast } from "./assist/assist-script-context";
import { findDialogueCut, readScriptCuts, readScriptNotes, replaceCutDialogue, scriptCutsId, toScriptNote } from "./assist/script-cut-lines";
import { StudioAiStoryboardDirector } from "./studio-ai-storyboard-director";
import { formatStoryboardDirectionMarkdown } from "./studio-ai-super-suite-chain";
import { StudioAiStoryboardDirectorSection } from "./StudioAiStoryboardDirectorSection";
import { StudioContiScrollSimulatorStrip } from "./StudioContiScrollSimulatorStrip";

vi.mock("@/shared/ai/assist/assist-transport", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/ai/assist/assist-transport")>()),
  assistParse: vi.fn(),
}));

const SCRIPT = '교실 앞에서 민지가 멈춘다.\n민지: "늦었어."\n준호: "괜찮아."';
const DIRECTION = "[옷깃 유지] 민지 교복 단추는 맨 위 하나만 풀어 두기";
const WITH_NOTE = `${SCRIPT}\n※ ${DIRECTION}`;
const director = new StudioAiStoryboardDirector();
const parseMock = vi.mocked(assistParse);
const previousLanguage = useI18n.getState().lang;

/** 실제 콘티 화면. 대본은 부모가 갖고 있다. */
function Conti({ initial = SCRIPT }: { readonly initial?: string }) {
  const [script, setScript] = useState(initial);
  return (
    <MemoryRouter>
      <StudioAiStoryboardDirectorSection
        idPrefix="conti"
        scriptInput={script}
        onScriptInputChange={setScript}
        onApplyScript={setScript}
        statusForCopy={() => null}
        onCopy={() => {}}
      />
    </MemoryRouter>
  );
}
const scriptBox = () => screen.getByRole<HTMLTextAreaElement>("textbox", { name: "대본 / 시나리오 줄글 입력" });

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
  parseMock.mockReset();
});
afterEach(() => {
  cleanup();
  useI18n.setState({ lang: previousLanguage });
});

describe("작업 메모 줄", () => {
  it("메모를 넣어도 컷과 마지막 컷 연출이 그대로다", () => {
    const noted = director.direct(WITH_NOTE);
    expect(noted.cuts).toEqual(director.direct(SCRIPT).cuts);
    expect(noted.totalCuts).toBe(3);
    expect(noted.notes).toEqual([DIRECTION]);
  });

  it("※와 //로 시작하는 줄만 메모로 보고, 대괄호 지시가 붙은 장면은 컷으로 둔다", () => {
    const script = "[클로즈업] 민지가 웃는다.\n  ※ 앞머리 유지\n// 배경은 나중에\n준호: ※표는 뭐야?";
    expect(readScriptCuts(script)).toEqual(["[클로즈업] 민지가 웃는다.", "준호: ※표는 뭐야?"]);
    expect(readScriptNotes(script)).toEqual(["앞머리 유지", "배경은 나중에"]);
  });

  it("배경음악이나 메모, 제목만 적은 줄도 그릴 컷으로 세지 않는다", () => {
    const script = "제목: 첫눈\n민지가 웃는다.\n- BGM: 잔잔한 피아노\n(메모: 여기서 숨 고르기)\n준호: \"왔어?\"\n3컷: (음악: 멈춤)\n민지가 돌아선다. (BGM: 빗소리)";
    expect(readScriptCuts(script)).toEqual(["민지가 웃는다.", '준호: "왔어?"', "3컷: (음악: 멈춤)", "민지가 돌아선다. (BGM: 빗소리)"]);
    expect(readScriptNotes(script)).toEqual(["제목: 첫눈", "- BGM: 잔잔한 피아노", "(메모: 여기서 숨 고르기)"]);
    expect(director.direct(script).totalCuts).toBe(4);
  });

  it("배경음악은 어느 컷에서 바뀌는지가 중요하므로 자리와 함께 AI에 보낸다", () => {
    const script = `제목: 첫눈\n민지가 웃는다.\nBGM: 잔잔한 피아노\n준호: "왔어?"\n※ ${DIRECTION}\n※`;
    expect(describeAssistScript(script)).toEqual([
      "현재 대본 초안(한 줄 = 한 컷):",
      "1. 민지가 웃는다.",
      '2. 준호: "왔어?"',
      "작가 메모(컷이 아니에요):",
      "- (1번 컷 앞) 제목: 첫눈",
      "- (1번과 2번 컷 사이) BGM: 잔잔한 피아노",
      `- ${DIRECTION}`,
    ]);
  });

  it("여러 줄로 온 지시도 메모 한 줄로 만들고, 이미 메모인 글에는 표시를 또 붙이지 않는다", () => {
    expect(toScriptNote(" [빛] 왼쪽에서 비춰요.\n\n그림자는 오른쪽 ")).toBe("※ [빛] 왼쪽에서 비춰요. 그림자는 오른쪽");
    expect(toScriptNote("※ 앞머리 유지")).toBe("※ 앞머리 유지");
    expect(toScriptNote(" \n ")).toBe("");
  });

  it("메모만 있는 대본은 컷이 없고, 스케치를 고르면 스케치로 한 컷을 만든다", () => {
    expect(director.direct(`※ ${DIRECTION}`).totalCuts).toBe(0);
    const sketched = director.direct(`※ ${DIRECTION}`, { defaultSketch: { sketchNote: "※ 왼쪽 아래에 주인공" } });
    expect(sketched.cuts.map((cut) => cut.summary)).toEqual(["왼쪽 아래에 주인공"]);
    expect(sketched.notes).toEqual([DIRECTION]);
  });

  it("메모나 대괄호 지시를 더해도 같은 장면으로 보고, 장면 글이 바뀌면 다른 대본으로 본다", () => {
    expect(scriptCutsId(WITH_NOTE)).toBe(scriptCutsId(SCRIPT));
    expect(scriptCutsId(SCRIPT.replace("멈춘다.", "멈춘다. [바스트 샷]"))).toBe(scriptCutsId(SCRIPT));
    expect(scriptCutsId(`${SCRIPT}\n민지: "고마워."`)).not.toBe(scriptCutsId(SCRIPT));
  });
});

describe("AI에 보내는 대본", () => {
  it("메모에는 컷 번호를 붙이지 않고 따로 보내되, 컷 사이에 적었으면 그 자리를 알린다", () => {
    expect(describeAssistScript(`교실.\n※ ${DIRECTION}\n민지: "늦었어."`)).toEqual([
      "현재 대본 초안(한 줄 = 한 컷):",
      "1. 교실.",
      '2. 민지: "늦었어."',
      "작가 메모(컷이 아니에요):",
      `- (1번과 2번 컷 사이) ${DIRECTION}`,
    ]);
  });

  it("메모가 너무 많으면 최근 메모부터 보내고, 일부만 보냈다고 알릴 수 있다", () => {
    const notes = Array.from({ length: 80 }, (_, index) => `※ ${index + 1}번째 메모: 소품과 옷차림을 컷마다 똑같이 그려 주세요.`);
    const sent = describeAssistScript(`${SCRIPT}\n${notes.join("\n")}`).join("\n");
    expect(sent).toContain("80번째 메모");
    expect(sent).not.toContain("- 1번째 메모");
    expect(sent).toMatch(/앞선 메모 \d+개는 길이 제한으로 생략/u);
    expect(isAssistScriptShortened(`${SCRIPT}\n${notes.join("\n")}`)).toBe(true);
    expect(isAssistScriptShortened(WITH_NOTE)).toBe(false);
  });

  it("메모에 적은 이름은 등장인물로 읽지 않는다", () => {
    expect(readScriptCast('// 지우: 넥타이 없음\n민지: "안녕."')).toEqual(["민지"]);
  });
});

describe("컷 번호로 대본을 고칠 때", () => {
  it("연출 지문은 메모를 건너뛰고 그 컷에 붙이며, 그 컷이 없으면 새 컷 대신 메모로 남긴다", () => {
    expect(appendStageDirectionToCut("※ 앞머리 유지\n첫 컷\n둘째 컷", 2, "롱 샷")).toBe("※ 앞머리 유지\n첫 컷\n둘째 컷 [롱 샷]");
    expect(appendStageDirectionToCut("한 컷", 5, "롱 샷")).toBe("한 컷\n※ 롱 샷");
    expect(appendStageDirectionToCut("한 컷\n※ 롱 샷", 5, "롱 샷")).toBe("한 컷\n※ 롱 샷");
  });

  it.each([
    ["따옴표 대사", '민지: "늦었어."', '민지: "먼저 가."'],
    ["따옴표 없는 대사", "민지: 늦었어.", '민지: "먼저 가."'],
    ["표정 지문이 있는 대사", "민지: (작게) 늦었어. [클로즈업]", '민지: (작게) "먼저 가." [클로즈업]'],
    ["대사가 없는 장면", "비가 내린다. [롱 샷]", '비가 내린다. [롱 샷] "먼저 가."'],
  ])("%s: 원래 대사 자리에 새 대사가 들어간다", (_label, line, expected) => {
    expect(replaceCutDialogue(`※ 앞머리 유지\n첫 컷\n${line}\n셋째 컷`, 2, "먼저 가.")).toBe(`※ 앞머리 유지\n첫 컷\n${expected}\n셋째 컷`);
    expect(director.direct(expected).cuts[0]?.dialogue).toBe("먼저 가.");
    expect(director.direct(expected).cuts[0]?.backgroundPrompt).not.toContain("늦었어");
  });

  it("없는 컷 번호면 대본을 바꾸지 않는다", () => {
    expect(replaceCutDialogue(WITH_NOTE, 9, "먼저 가.")).toBe(WITH_NOTE);
  });

  it("새 대사 안의 큰따옴표 때문에 대사가 중간에 끊기지 않는다", () => {
    const next = replaceCutDialogue("민지: 늦었어.", 1, '"먼저 가" 라고 했잖아.');
    expect(director.direct(next).cuts[0]?.dialogue).toBe("'먼저 가' 라고 했잖아.");
    expect(replaceCutDialogue("민지: 늦었어.", 1, "“먼저 가.”")).toBe('민지: "먼저 가."');
  });

  it.each([
    ["AI가 알려 준 컷에 있으면 그 컷", ["늦었어!"], 2, 2],
    ["같은 대사가 두 컷에 있어도 AI가 알려 준 컷", ["(작게) 늦었어."], 4, 4],
    ["AI가 컷 번호를 틀렸으면 그 대사가 있는 단 한 컷", ["“괜찮아.”"], 1, 3],
    ["이미 바꾼 대사로도 그 컷", ["지워진 대사", "괜찮아."], 3, 3],
    ["두 컷에 있고 번호도 틀렸으면 고르지 않음", ["늦었어."], 9, null],
    ["장면 글에 섞인 글자는 대사로 보지 않음", ["응."], 5, null],
    ["나레이션은 인물의 대사로 바꾸지 않음", ["그날 밤은 길었다."], 6, null],
    ["한 줄에 두 사람이 말하면 다른 사람 대사까지 지우지 않음", ["가자."], 7, null],
  ])("고쳐 쓴 대사를 넣을 컷: %s", (_label, lines, expectedCut, found) => {
    const script = [
      "※ 늦었어.", "비가 내린다.", "민지: (작게) 늦었어.", '준호: "괜찮아."', '민지: "늦었어." [클로즈업]',
      "준호가 반응한다.", "나레이션: 그날 밤은 길었다.", '민지: "가자." 준호: "그래."',
    ].join("\n");
    expect(findDialogueCut(script, lines, expectedCut)).toBe(found);
  });

  it("스크롤 다듬기와 엔딩 강화는 메모를 건드리지 않는다", () => {
    const onApply = vi.fn<(next: string) => void>();
    render(<StudioContiScrollSimulatorStrip storyboardResult={director.direct(WITH_NOTE)} scriptInput={WITH_NOTE} onApplyRefinedScript={onApply} />);
    fireEvent.click(screen.getByTestId("conti-boost-cliffhanger-btn"));
    expect(onApply.mock.lastCall?.[0].split("\n").slice(2)).toEqual([
      '준호: "괜찮아." [세로 여백 클리프행어 · 로우앵글 반전 컷]',
      `※ ${DIRECTION}`,
    ]);
    fireEvent.click(screen.getByTestId("conti-show-dont-tell-btn"));
    expect(onApply.mock.lastCall?.[0].split("\n").at(-1)).toBe(`※ ${DIRECTION}`);
  });
});

describe("콘티 화면", () => {
  it("AI가 쓴 지시를 대본에 넣어도 콘티 컷 수가 늘지 않는다", async () => {
    parseMock.mockResolvedValue({
      message: { model: "claude-sonnet-5-5", usage: { input_tokens: 10, output_tokens: 20 } } as never,
      parsed: {
        unbuttonedTopButtonCount: 1,
        collarAndLapelSpecKo: "교복 셔츠",
        tieCravatBroochRuleKo: "넥타이 없음",
        readyNecklineGuardLine: DIRECTION,
      } as never,
    });
    render(<Conti />);
    expect(screen.getByText("자동 생성된 컷별 콘티 (3개 컷)")).toBeTruthy();
    await act(async () => { fireEvent.click(screen.getByTestId("wave15-collar-tie-lock-btn")); });
    expect(scriptBox().value).toBe(WITH_NOTE);
    expect(screen.getByText("자동 생성된 컷별 콘티 (3개 컷)")).toBeTruthy();
  });

  it("추천 대사는 메모가 앞에 있어도 고른 컷의 대사를 바꾼다", () => {
    render(<Conti initial={`※ ${DIRECTION}\n${SCRIPT}`} />);
    const cut = screen.getByText("컷 #2", { exact: true }).closest("li")!;
    fireEvent.click(within(cut).getByRole("button", { name: "이 컷 추천 대사·나레이션 보기" }));
    fireEvent.click(within(cut).getAllByRole("button", { name: "이 대사로 반영" })[0]!);
    const lines = scriptBox().value.split("\n");
    expect(lines[0]).toBe(`※ ${DIRECTION}`);
    expect(lines[1]).toBe("교실 앞에서 민지가 멈춘다.");
    expect(lines[2]).not.toContain("늦었어");
    expect(lines).toHaveLength(4);
  });

  it("메모 줄과 대사 표기를 쓰는 법을 대본 칸 아래에 알린다", () => {
    render(<Conti />);
    expect(scriptBox().getAttribute("aria-describedby")).toBeTruthy();
    expect(screen.getByText("※로 시작하는 줄은 작업 메모예요. 컷으로 세지 않아요.")).toBeTruthy();
    expect(screen.getByText(/^‘민지: 안녕\?’, .*‘효과음: 쾅’처럼 적으면/u)).toBeTruthy();
    act(() => useI18n.setState({ lang: "en" }));
    expect(screen.getByText("Lines that start with ※ are working notes. They are not counted as cuts.")).toBeTruthy();
    expect(screen.getByText(/^Write lines like ‘Mia: Hi!’, .*‘SFX: Bang’ to keep/u)).toBeTruthy();
  });

  it("연출표에는 메모를 컷과 나눠 적는다", () => {
    const markdown = formatStoryboardDirectionMarkdown(director.direct(WITH_NOTE), "");
    expect(markdown).toContain("- 총 컷 수: 3컷");
    expect(markdown).not.toContain("컷 #4");
    expect(markdown).toContain(`## 작업 메모\n- ${DIRECTION}`);
    expect(formatStoryboardDirectionMarkdown(director.direct(SCRIPT), "")).not.toContain("작업 메모");
  });
});
