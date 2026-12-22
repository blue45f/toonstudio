// @vitest-environment jsdom
/**
 * AI 제작 보조 화면은 대본 글만 읽는다. 그림이나 독자를 재 본 것처럼 말하면 안 된다.
 * 기본 템플릿과 AI 결과를 늘 구분하고, 대본에는 거짓 검사 결과나 예시 인물을 끼워 넣지 않는다.
 */
import { act, cleanup, fireEvent, render, renderHook, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { assistParse } from "@/shared/ai/assist/assist-transport";

import { runAssistScrollEyePathDoctor } from "./assist/ai-webtoon-production-assist";
import {
  AssistHandPropGripLockSchema,
  AssistPanelBorderGutterLockSchema,
  runAiWebtoonStoryboardAssist,
} from "./assist/ai-webtoon-storyboard-assist";
import { readScriptCast } from "./assist/assist-script-context";
import {
  buildLocalSketchToLineartLayerSplit,
  buildLocalStyleTransferAndRelighting,
  runAssist3dHandHeadPoseAndLtRigDirector,
  runAssistActionWeaponMotionArcDirector,
  runAssistBackgroundPerspectivePropScaleDirector,
  runAssistSakugaMotionAndFacialMatrixDirector,
  runAssistScreenplayBeatAndLoraLockBridge,
  runAssistSketchToLineartLayerSplitter,
  runAssistSpeechBubbleTailOcclusionDirector,
  runAssistStyleTransferAndRelightingDirector,
  runAssistTurnaroundOrthographicSheetDirector,
} from "./assist/assist-competitor-full-suite";
import {
  buildLocalMangaFlowIdentityVerificationReport,
  runAssistMangaFlowIdentityVerificationDirector,
} from "./assist/assist-ecosystem-suite";
import { runSnaptoonFrameoShaper3dDirectorAssist } from "./assist/assist-rea15-webtoon-ecosystem-suite";
import { EPISODE_CHECK_REPLIES } from "./assist/__fixtures__/episode-check-replies";
import { EPISODE_CHECKS } from "./assist/assist-webtoon-episodic-doctor";
import type { WebtoonProductionAssistInput } from "./assist/assist-webtoon-production-schemas";
import { HERITAGE_DIRECTION_GROUP, SCENE_DIRECTION_GROUP } from "./studio-one-click-directions";
import { StudioAiStoryboardDirectorSection } from "./StudioAiStoryboardDirectorSection";
import { StudioAssistResultSource } from "./StudioAssistResultSource";
import { StudioCompetitorFullSuitePanel } from "./StudioCompetitorFullSuitePanel";
import { StudioPhase6EcosystemSuitePanel } from "./StudioEcosystemSuitePanel";
import { StudioOneClickDirectionBar } from "./StudioOneClickDirectionBar";
import { StudioWebtoonMasterPipelineCard } from "./StudioWebtoonMasterPipelineCard";
import { useAssistTemplateRun } from "./use-assist-template-run";

vi.mock("@/shared/ai/assist/assist-transport", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/ai/assist/assist-transport")>()),
  assistParse: vi.fn(),
}));

/** 재 본 적 없는 것을 잰 것처럼 말하는 문구. 설정값(예: 안개 40%)이나 대본에서 센 값은 걸리지 않는다. */
const INVENTED_CLAIMS: readonly RegExp[] = [
  /ArcFace/u,
  /(?:일관성|정합성|안전도|신뢰도|적합도|통과율|무결성|완독률|도파민(?: 피크)?|클리프행어|호환성|연속성|보존율?|억제율|정밀도|동일성|절감|압축|달성도|유지율|자동 포징|계층 분리)(?: 점수)?[\s:(]{0,3}\d[\d.,]*\s*(?:%|점|분|\/100)/u,
  /(?:단축|절감)[^.]{0,6}\d+\s*%|\d+\s*%\s*(?:단축|절감|압축)/u,
  /(?<!\d)0\s*(?:%|건)[^.]{0,10}(?:보장|잠금|검증|일관성)|(?:가림률?|침범)\s*0\s*(?:%|건)/u,
  /100\s*%[^.]{0,8}(?:통과|고정|동기화|보장)/u,
  /\(점수 \d+점\)|원천 차단(?:했|한 )|오차 없이/u,
];
const EXAMPLE_CAST = /서진|하윤/u;

const SCRIPT = "학교 앞 분식집. 민지가 떡볶이를 먹는다.\n민지: 맵다!\n준호: 물 마셔.";
const INPUT = { scriptText: SCRIPT, genre: "일상 코미디", coreConflict: "떡볶이 값을 누가 낼지 다툰다" };
const COLLAR_REPLY = {
  unbuttonedTopButtonCount: 1,
  collarAndLapelSpecKo: "교복 셔츠",
  tieCravatBroochRuleKo: "넥타이 없음",
  readyNecklineGuardLine: "[옷깃 유지] 민지 교복 단추는 맨 위 하나만 풀어 두기",
};
const TEST_ROUTE = { apiKey: "sk-ant-test-key", revision: 1, model: "claude-opus-5-5" };

const parseMock = vi.mocked(assistParse);

/** 요청마다 AI가 읽는 사용자 글. */
function sentTexts(): string[] {
  return parseMock.mock.calls.map(([, request]) => (request as { messages: { content: string }[] }).messages[0]!.content);
}

/** 첫 요청에서 AI가 읽는 사용자 글. */
function sentText(): string {
  return sentTexts()[0]!;
}

/** 한 줄이 한 컷인 대본. */
function scriptOf(cutCount: number): string {
  return Array.from({ length: cutCount }, (_, index) => `민지: ${index + 1}번째 컷에서 하는 말이에요. 조금 길게 이어 가요.`).join("\n");
}

function liveReply<T>(parsed: T) {
  return { message: { model: "claude-sonnet-5-5", usage: { input_tokens: 10, output_tokens: 20 } } as never, parsed: parsed as never };
}

function claimsIn(text: string): string[] {
  const flat = text.replace(/\s+/gu, " ");
  return INVENTED_CLAIMS.flatMap((pattern) => pattern.exec(flat)?.[0] ?? []);
}

/** 글자를 가진 가장 안쪽 요소마다 한 줄. 요소를 이어 붙여 읽어서 생기는 우연한 일치를 막는다. */
function visibleLines(root: HTMLElement): string[] {
  const lines: string[] = [];
  const walk = (element: Element): void => {
    const hasOwnText = Array.from(element.childNodes).some((node) => node.nodeType === 3 && (node.textContent ?? "").trim());
    if (hasOwnText) lines.push((element.textContent ?? "").replace(/\s+/gu, " ").trim());
    else Array.from(element.children).forEach(walk);
  };
  walk(root);
  return lines;
}

function card(scriptInput: string, onApplyScript: (next: string) => void, story = INPUT) {
  return (
    <MemoryRouter>
      <StudioWebtoonMasterPipelineCard
        scriptInput={scriptInput}
        storyGenre={story.genre}
        coreConflict={story.coreConflict}
        creatorLevel="pro"
        targetLocale="ko"
        activeArtistStyle={null}
        onApplyScript={onApplyScript}
      />
    </MemoryRouter>
  );
}

beforeEach(() => {
  parseMock.mockReset();
  parseMock.mockRejectedValue(new Error("오늘 쓸 수 있는 AI 사용량을 다 썼어요."));
});
afterEach(cleanup);

describe("생태계 확장 탭 10종", () => {
  const openPanel = (onAppend = vi.fn(), input = INPUT) => {
    const view = render(<StudioPhase6EcosystemSuitePanel assistInput={input} onAppendDirectionLine={onAppend} />);
    return { ...view, onAppend };
  };
  const tabs = () => Array.from(document.querySelectorAll<HTMLElement>("[data-testid^='phase6-ecosystem-tab-']"));

  it("어느 탭에도 그림을 검사했다는 점수나 보장 문구가 없다", () => {
    const { container } = openPanel();
    expect(tabs()).toHaveLength(10);
    const found = tabs().flatMap((tab) => {
      fireEvent.click(tab);
      return visibleLines(container).filter((line) => claimsIn(line).length > 0);
    });
    expect([...new Set(found)]).toEqual([]);
  });

  it("기본 템플릿을 대본에 붙여도 거짓 검사 결과와 예시 인물이 들어가지 않는다", () => {
    const { onAppend } = openPanel();
    for (const tab of tabs()) {
      fireEvent.click(tab);
      fireEvent.click(screen.getByRole("button", { name: "콘티 지시문에 추가" }));
    }
    const lines = onAppend.mock.calls.map(([line]) => String(line));
    expect(lines).toHaveLength(10);
    expect(lines.filter((line) => claimsIn(line).length > 0 || EXAMPLE_CAST.test(line))).toEqual([]);
  });

  it("실행 전에는 기본 템플릿이고 인물이 예시라고 알린다", () => {
    openPanel();
    const source = screen.getByTestId("phase6-ecosystem-result-source");
    expect(source.textContent).toContain("기본 템플릿 (AI 결과 아님)");
    expect(source.textContent).toContain("서진·하윤은 예시 인물");
  });

  it("모델 이름은 실제로 답한 결과에만 붙인다", async () => {
    // 키 없이 쓰면 서버가 고른 모델이 답한다. 누르기 전에 모델 이름을 적어 두면 사실과 다를 수 있다.
    const { container } = openPanel();
    const modelName = /Haiku|Sonnet|Opus|claude-/u;
    expect(visibleLines(container).filter((line) => modelName.test(line))).toEqual([]);

    parseMock.mockResolvedValue(liveReply(buildLocalMangaFlowIdentityVerificationReport(INPUT)));
    fireEvent.click(screen.getByTestId("phase6-ecosystem-tab-mangaflow-identity-audit"));
    await act(async () => { fireEvent.click(screen.getByTestId("phase6-ecosystem-run-claude-btn")); });
    expect(screen.getByTestId("phase6-ecosystem-result-source").textContent).toContain("claude-sonnet-5-5");
  });

  it("AI 실행이 실패하면 이유를 알리고 계속 템플릿이라고 말한다", async () => {
    openPanel();
    await act(async () => { fireEvent.click(screen.getByTestId("phase6-ecosystem-run-claude-btn")); });
    const source = screen.getByTestId("phase6-ecosystem-result-source");
    expect(source.textContent).toContain("AI 결과를 받지 못해 기본 템플릿을 보여 드려요");
    expect(source.textContent).toContain("오늘 쓸 수 있는 AI 사용량을 다 썼어요.");
  });

  it("AI 결과는 글만 읽은 제안이라고 알리고, 대본을 고치면 바뀌기 전 결과라고 알린다", async () => {
    const template = buildLocalMangaFlowIdentityVerificationReport(INPUT);
    parseMock.mockResolvedValue(liveReply({ ...template, identityGuideKo: "민지의 앞머리와 교복 명찰을 컷마다 똑같이 그려 주세요." }));
    const { rerender } = openPanel();
    fireEvent.click(screen.getByTestId("phase6-ecosystem-tab-mangaflow-identity-audit"));
    await act(async () => { fireEvent.click(screen.getByTestId("phase6-ecosystem-run-claude-btn")); });
    const source = () => screen.getByTestId("phase6-ecosystem-result-source").textContent ?? "";
    expect(source()).toContain("그림은 검사하지 않았어요");
    expect(source()).not.toContain("바뀌기 전에 받은 결과");
    expect(screen.getByText(/민지의 앞머리와 교복 명찰/u)).toBeTruthy();

    rerender(<StudioPhase6EcosystemSuitePanel assistInput={{ ...INPUT, scriptText: `${SCRIPT}\n민지: 고마워.` }} onAppendDirectionLine={() => {}} />);
    expect(source()).toContain("바뀌기 전에 받은 결과");
    expect(screen.getByText(/민지의 앞머리와 교복 명찰/u)).toBeTruthy();
  });
});

describe("작화 지시 탭 9종", () => {
  const panel = (input: WebtoonProductionAssistInput, onAppend: (line: string) => void = () => {}) => (
    <StudioCompetitorFullSuitePanel assistInput={input} onAppendDirectionLine={onAppend} />
  );
  const directions = () => screen.getByTestId("competitor-suite-directions");
  const tabs = () => Array.from(document.querySelectorAll<HTMLElement>("[data-testid^='competitor-suite-tab-']"));
  const source = () => screen.getByTestId("competitor-suite-result-source").textContent ?? "";
  const runButton = () => screen.getByTestId<HTMLButtonElement>("run-claude-competitor-suite-btn");
  const runActiveTab = () => act(async () => { fireEvent.click(runButton()); });
  /** 탭을 하나씩 열며 보이는 줄을 모은다. */
  const linesOfEveryTab = () => tabs().flatMap((tab) => {
    fireEvent.click(tab);
    return visibleLines(directions());
  });

  it("어느 탭에도 점수·보장 문구, 다른 제품 이름, 실행 전 모델 이름이 없다", () => {
    render(panel(INPUT));
    expect(tabs()).toHaveLength(9);
    const names = /Komiko|LlamaGen|SkyReels|Mootion|Katalist|Anifusion|Posemaniacs|AiD|CSP|Clip ?Studio|클립스튜디오|Snaptoon|SketchUp|Blender|FLUX|Animagine|LoRA|REA|Claude|Opus|Sonnet|Haiku/u;
    const lines = linesOfEveryTab();
    expect([...new Set(lines.filter((line) => claimsIn(line).length > 0 || names.test(line)))]).toEqual([]);
  });

  it("기본 템플릿을 대본에 붙여도 거짓 검사 결과·예시 인물·첫 컷 내용이 들어가지 않는다", () => {
    const onAppend = vi.fn();
    render(panel(INPUT, onAppend));
    for (const tab of tabs()) {
      fireEvent.click(tab);
      fireEvent.click(within(directions()).getByRole("button", { name: "콘티 지시문에 추가" }));
    }
    const lines = onAppend.mock.calls.map(([line]) => String(line));
    expect(lines).toHaveLength(9);
    expect(lines.filter((line) => claimsIn(line).length > 0 || EXAMPLE_CAST.test(line) || /분식집|#\d/u.test(line))).toEqual([]);
  });

  it("대본에 없는 무기·흉터·마법을 그리라고 하지 않고, 화자가 없는 컷에 이름을 붙이지 않는다", () => {
    render(panel(INPUT));
    const lines = linesOfEveryTab();
    expect(lines.filter((line) => /단검|검집|검끝|흉터|마력|검기|창염|견장|망토/u.test(line) || EXAMPLE_CAST.test(line))).toEqual([]);
    fireEvent.click(screen.getByTestId("competitor-suite-tab-speech-bubble-tail-occlusion"));
    expect(within(directions()).getByText(/#1컷 화자 없음/u)).toBeTruthy();
    fireEvent.click(screen.getByTestId("competitor-suite-tab-turnaround-orthographic-sheet"));
    expect(directions().textContent).toContain("민지");
  });

  it("실행 전에는 정해진 규칙으로 만든 기본값이라고 알리고, 대본이 비었으면 예시 이야기라고 알리며 AI를 부르지 않는다", async () => {
    const { rerender } = render(panel(INPUT));
    expect(source()).toContain("기본 템플릿 (AI 결과 아님)");
    expect(source()).toContain("대본 앞 네 컷에 정해진 규칙을 적용한 기본값");
    expect(source()).not.toContain("서진·하윤");

    rerender(panel({ ...INPUT, scriptText: "  \n" }));
    expect(source()).toContain("예시 이야기");
    expect(runButton().disabled).toBe(true);
    await runActiveTab();
    expect(parseMock).not.toHaveBeenCalled();
  });

  it("AI가 답하지 못하면 이유를 알리고 계속 템플릿이라고 말한다", async () => {
    render(panel(INPUT));
    await runActiveTab();
    expect(source()).toContain("AI 결과를 받지 못해 기본 템플릿을 보여 드려요");
    expect(source()).toContain("오늘 쓸 수 있는 AI 사용량을 다 썼어요.");
  });

  it("AI 답이 비어 있으면 템플릿으로 메워 AI 결과라고 하지 않는다", async () => {
    parseMock.mockResolvedValue(liveReply({ ...buildLocalSketchToLineartLayerSplit(INPUT), cutSpecs: [] }));
    render(panel(INPUT));
    await runActiveTab();
    expect(source()).toContain("기본 템플릿 (AI 결과 아님)");
    expect(source()).toContain("AI 답에 쓸 내용이 없어요");
  });

  it("AI 결과를 받은 뒤 화풍을 바꾸면 바뀌기 전 결과라고 알린다", async () => {
    parseMock.mockResolvedValue(liveReply(buildLocalStyleTransferAndRelighting(INPUT, "rofan-watercolor-glow")));
    render(panel(INPUT));
    fireEvent.click(screen.getByTestId("competitor-suite-tab-komiko-style-relighting"));
    await runActiveTab();
    expect(source()).toContain("claude-sonnet-5-5");
    expect(source()).not.toContain("바뀌기 전에 받은 결과");
    fireEvent.change(screen.getByTestId("komiko-style-preset-select"), { target: { value: "noir-high-contrast-ink" } });
    expect(source()).toContain("바뀌기 전에 받은 결과");
  });

  it.each([
    ["선 굵기", runAssistSketchToLineartLayerSplitter],
    ["화풍", runAssistStyleTransferAndRelightingDirector],
    ["표정", runAssistSakugaMotionAndFacialMatrixDirector],
    ["손 모양", runAssist3dHandHeadPoseAndLtRigDirector],
    ["칸 나누기", runAssistScreenplayBeatAndLoraLockBridge],
    ["인물 시트", runAssistTurnaroundOrthographicSheetDirector],
    ["배경 원근", runAssistBackgroundPerspectivePropScaleDirector],
    ["말풍선", runAssistSpeechBubbleTailOcclusionDirector],
    ["액션", runAssistActionWeaponMotionArcDirector],
  ] as const)("%s: 그림을 보지 않는 AI에게 점수나 검사 결과를 묻지 않는다", async (_label, run) => {
    await run(INPUT, { route: TEST_ROUTE });
    const [, request, schema] = parseMock.mock.calls[0]! as unknown as [unknown, { system: { text: string }[] }, z.ZodType];
    expect(JSON.stringify(z.toJSONSchema(schema))).not.toMatch(/Score|Preservation|Reduction|Verified|OcclusionPct|Obligation|modelRouter|lora/iu);
    expect(request.system[0]!.text).toContain("그림은 받지 않았습니다");
    expect(JSON.stringify(request)).not.toMatch(/정수로, 모든|보존율|FLUX|Animagine|REA/u);
  });
});

describe("AI 결과 줄의 비용", () => {
  const live = { modelUsed: "ToonStudio AI", totalTokens: 1540, estimatedCostUsd: 0, outdated: false, scriptShortened: false };

  it("작가가 내는 비용이 없으면 비용을 적지 않고, 있으면 적는다", () => {
    const { rerender } = render(<StudioAssistResultSource status={{ live, failure: null }} template="example-scene" testId="source" />);
    expect(screen.getByTestId("source").textContent).toContain("토큰 1,540개");
    expect(screen.getByTestId("source").textContent).not.toContain("$");
    rerender(<StudioAssistResultSource status={{ live: { ...live, estimatedCostUsd: 0.0123 }, failure: null }} template="example-scene" testId="source" />);
    expect(screen.getByTestId("source").textContent).toContain("예상 비용 $0.0123");
  });
});

describe("AI가 읽은 범위", () => {
  it("대본이 너무 길어 가운데를 빼고 보냈으면 결과 옆에 알린다", async () => {
    parseMock.mockResolvedValue(liveReply(buildLocalMangaFlowIdentityVerificationReport(INPUT)));
    const input = { ...INPUT, scriptText: scriptOf(400) };
    const { rerender } = render(<StudioPhase6EcosystemSuitePanel assistInput={input} onAppendDirectionLine={() => {}} />);
    fireEvent.click(screen.getByTestId("phase6-ecosystem-tab-mangaflow-identity-audit"));
    await act(async () => { fireEvent.click(screen.getByTestId("phase6-ecosystem-run-claude-btn")); });
    const source = () => screen.getByTestId("phase6-ecosystem-result-source").textContent ?? "";
    expect(source()).toContain("대본이 길어 가운데를 빼고");
    expect(sentText()).toContain("400. 민지: 400번째 컷에서");

    rerender(<StudioPhase6EcosystemSuitePanel assistInput={INPUT} onAppendDirectionLine={() => {}} />);
    await act(async () => { fireEvent.click(screen.getByTestId("phase6-ecosystem-run-claude-btn")); });
    expect(source()).not.toContain("대본이 길어");
  });

  it("한 줄 연출 버튼도 대본을 다 보내지 못했으면 알린다", async () => {
    parseMock.mockResolvedValue(liveReply(COLLAR_REPLY));
    render(<StudioOneClickDirectionBar group={SCENE_DIRECTION_GROUP} assistInput={{ ...INPUT, scriptText: scriptOf(400) }} onAppendLine={() => {}} />);
    await act(async () => { fireEvent.click(screen.getByTestId("wave15-collar-tie-lock-btn")); });
    expect(screen.getByRole("status").textContent).toContain("대본이 길어 가운데를 빼고");
  });
});

describe("AI에 보내는 요청", () => {
  it("대본의 화자를 나온 순서대로 읽고 내레이션과 연출 지시는 뺀다", () => {
    expect(readScriptCast("장소: 우주선\n[컷 1] 선장 라일라: 추진기를 꺼!\n나레이션: 정적.\n도윤: 이미 늦었습니다.\n라일라: 저건…")).toEqual(["선장 라일라", "도윤"]);
    expect(readScriptCast("그날 밤, 비가 내렸다.")).toEqual([]);
  });

  const DIRECTORS: readonly [string, (input: WebtoonProductionAssistInput) => Promise<unknown>][] = [
    ["제작 감수", (input) => runAssistScrollEyePathDoctor(input, { route: TEST_ROUTE })],
    ["생태계 확장", (input) => runAssistMangaFlowIdentityVerificationDirector(input, { route: TEST_ROUTE })],
    ["선화·화풍", (input) => runAssistSketchToLineartLayerSplitter(input, { route: TEST_ROUTE })],
    ["3D 연출", (input) => runSnaptoonFrameoShaper3dDirectorAssist(input, { route: TEST_ROUTE })],
    ["연재 점검", (input) => EPISODE_CHECKS[0]!.run(input)],
  ];

  it.each(DIRECTORS)("%s: 예시 인물이 아니라 대본의 인물을 보낸다", async (_label, run) => {
    await run(INPUT);
    expect(sentText()).toContain("주요 인물: 민지, 준호");
    expect(sentText()).not.toMatch(EXAMPLE_CAST);
  });

  it.each([
    ...DIRECTORS,
    ["스토리보드", (input) => runAiWebtoonStoryboardAssist(input)],
    ["고증 버튼", (input) => HERITAGE_DIRECTION_GROUP.directions[0]!.write(input).catch(() => "")],
  ] satisfies typeof DIRECTORS)("%s: 한 화 대본을 가운데와 마지막 컷까지 보낸다", async (_label, run) => {
    await run({ ...INPUT, scriptText: scriptOf(70) });
    for (const cut of [1, 35, 70]) expect(sentText()).toContain(`${cut}. 민지: ${cut}번째 컷에서 하는 말이에요.`);
    expect(sentText()).not.toContain("생략");
  });

  it.each([
    ...DIRECTORS,
    ["스토리보드", (input) => runAiWebtoonStoryboardAssist(input)],
  ] satisfies typeof DIRECTORS)("%s: 작가가 적지 않은 장르·갈등·화풍을 지어내 보내지 않는다", async (_label, run) => {
    await run({ scriptText: SCRIPT });
    expect(sentText()).toContain("핵심 갈등: 작가가 적지 않았어요");
    expect(sentText()).not.toMatch(/판타지|봉인|작가 화풍|custom_artist_style|fated-rivals|dynamic-slash/u);
  });

  it.each([
    [
      "선화·화풍",
      buildLocalSketchToLineartLayerSplit(INPUT),
      (input: WebtoonProductionAssistInput) => runAssistSketchToLineartLayerSplitter(input, { route: TEST_ROUTE }),
    ],
    ["연재 점검", EPISODE_CHECK_REPLIES["reading-flow"], (input: WebtoonProductionAssistInput) => EPISODE_CHECKS[0]!.run(input)],
  ])("%s: 대본의 컷 번호가 50번을 넘어도 그대로 보여 준다", async (_label, answer, run) => {
    const reply = JSON.parse(JSON.stringify(answer).replace(/"cutNumber":\d+/u, '"cutNumber":72')) as unknown;
    parseMock.mockResolvedValue(liveReply(reply));
    const result = await run({ ...INPUT, scriptText: scriptOf(80) });
    expect(JSON.stringify(result)).toContain('"cutNumber":72');
  });

  it("대본에 이름이 없으면 예시 이름 대신 이름을 짓지 말라고 부탁한다", async () => {
    await runAssistMangaFlowIdentityVerificationDirector({ ...INPUT, scriptText: "비가 내린다." }, { route: TEST_ROUTE });
    expect(sentText()).not.toMatch(EXAMPLE_CAST);
    expect(sentText()).toContain("이름을 새로 짓지 마세요");
  });

  it("그림을 보지 않는 AI에게 얼굴 유사도 점수를 묻지 않는다", async () => {
    await runAssistMangaFlowIdentityVerificationDirector(INPUT, { route: TEST_ROUTE });
    const [, request, schema] = parseMock.mock.calls[0]! as unknown as [unknown, unknown, { shape: object }];
    expect(JSON.stringify(request)).not.toMatch(/ArcFace|동일성 점수/u);
    expect(Object.keys(schema.shape)).not.toEqual(expect.arrayContaining(["averageArcFaceScore"]));
  });
});

describe("한 번에 대본에 넣는 연출 버튼", () => {
  it("AI 결과를 받지 못하면 대본을 건드리지 않고 이유를 알린다", async () => {
    const onAppend = vi.fn();
    render(<StudioOneClickDirectionBar group={SCENE_DIRECTION_GROUP} assistInput={INPUT} onAppendLine={onAppend} />);
    for (const button of within(screen.getByTestId("wave15-17-consistency-quick-bar")).getAllByRole("button")) {
      await act(async () => { fireEvent.click(button); });
    }
    expect(onAppend).not.toHaveBeenCalled();
    expect(screen.getByRole("status").textContent).toContain("대본은 그대로예요");
    expect(screen.getByRole("status").textContent).toContain("오늘 쓸 수 있는 AI 사용량을 다 썼어요.");
  });

  it("고증 버튼도 AI 결과를 받지 못하면 내장 문장을 대본에 넣지 않는다", async () => {
    const onAppend = vi.fn();
    render(<StudioOneClickDirectionBar group={HERITAGE_DIRECTION_GROUP} assistInput={INPUT} onAppendLine={onAppend} />);
    await act(async () => { fireEvent.click(screen.getByTestId("period-court-music-btn")); });
    expect(onAppend).not.toHaveBeenCalled();
    expect(screen.getByRole("status").textContent).toContain("대본은 그대로예요");
  });

  it("AI가 쓴 한 줄을 받으면 대본에 넣고 알린다", async () => {
    parseMock.mockResolvedValue(liveReply(COLLAR_REPLY));
    const onAppend = vi.fn();
    render(<StudioOneClickDirectionBar group={SCENE_DIRECTION_GROUP} assistInput={INPUT} onAppendLine={onAppend} />);
    await act(async () => { fireEvent.click(screen.getByTestId("wave15-collar-tie-lock-btn")); });
    expect(onAppend).toHaveBeenCalledExactlyOnceWith(COLLAR_REPLY.readyNecklineGuardLine);
    expect(screen.getByRole("status").textContent).toContain("대본 끝에 메모로 넣었어요");
  });
});

describe("AI를 기다리는 동안 고친 대본", () => {
  const courtMusicReply = {
    pyeonjongPyeongyeongChukEoRitualKo: "편종은 열여섯 개를 두 단으로 걸어요.",
    gayageum12AnjokAndGeomungoSuldaeKo: "가야금은 줄 열두 가닥에 안족을 세워요.",
    daegeumCheonggongAndJangguLeftRightKo: "장구는 왼쪽이 궁편이에요.",
    koreanCourtMusicAccuracyScore: 90,
    overallPromptKo: "국악기 고증",
  };

  it.each([
    ["제작 보조의 연출 버튼", "wave15-collar-tie-lock-btn", COLLAR_REPLY, COLLAR_REPLY.readyNecklineGuardLine],
    ["고증 버튼", "period-court-music-btn", courtMusicReply, "[국악고증] 가야금은 줄 열두 가닥에 안족을 세워요."],
  ])("%s: 기다리는 동안 쓴 글이 사라지지 않는다", async (_label, buttonId, reply, addedLine) => {
    let settle: (value: ReturnType<typeof liveReply>) => void = () => {};
    parseMock.mockReturnValue(new Promise((resolve) => { settle = resolve as typeof settle; }) as never);
    const onApply = vi.fn();
    const { rerender } = render(card(SCRIPT, onApply));
    fireEvent.click(screen.getByTestId(buttonId));
    const edited = `${SCRIPT}\n민지: 기다리는 동안 쓴 대사.`;
    rerender(card(edited, onApply));
    await act(async () => { settle(liveReply(reply)); });
    expect(onApply).toHaveBeenCalledExactlyOnceWith(`${edited}\n※ ${addedLine}`);
  });

  it("화면을 닫은 뒤에 온 답은 그사이 고친 대본을 덮어쓰지 않는다", async () => {
    let settle: (value: ReturnType<typeof liveReply>) => void = () => {};
    parseMock.mockReturnValue(new Promise((resolve) => { settle = resolve as typeof settle; }) as never);
    const onApply = vi.fn();
    const { unmount } = render(card(SCRIPT, onApply));
    fireEvent.click(screen.getByTestId("wave15-collar-tie-lock-btn"));
    unmount();
    await act(async () => { settle(liveReply(COLLAR_REPLY)); });
    expect(onApply).not.toHaveBeenCalled();
  });
});

describe("연출 코칭 실행", () => {
  const runCoaching = () => act(async () => { fireEvent.click(screen.getByTestId("run-claude-storyboard-assist-btn")); });

  it("보내는 요청마다 작가의 대본을 싣고, 고르지 않은 관계·포즈나 예시 소품은 싣지 않는다", async () => {
    render(card(SCRIPT, () => {}, { ...INPUT, genre: "", coreConflict: "" }));
    await runCoaching();
    expect(sentTexts()).toHaveLength(3);
    for (const text of sentTexts()) {
      expect(text).toContain("민지가 떡볶이를 먹는다");
      expect(text).not.toMatch(/판타지|봉인|결투|서진|청류검|fated-rivals|dynamic-slash|abyss/u);
    }

    parseMock.mockClear();
    fireEvent.click(screen.getByRole("button", { name: "비밀 계약 동맹" }));
    await runCoaching();
    expect(sentText()).toContain("(관계성: contract-allies)");
  });

  it("컷 테두리와 소품 제안은 AI가 답했을 때만, 답한 컷 번호 그대로 보여 준다", async () => {
    const strip = () => screen.queryByTestId("storyboard-border-grip-consistency-strip")?.textContent ?? "";
    render(card(scriptOf(80), () => {}));
    expect(strip()).toBe("");
    await runCoaching();
    expect(strip()).toBe("");

    parseMock.mockImplementation((_route, _request, schema) => {
      if (schema === (AssistPanelBorderGutterLockSchema as unknown)) {
        const spec = { borderThicknessPx: 3, diagonalTiltDeg: -8, gutterHeightPx: 220, popOutBreakthroughElementKo: "국물 방울" };
        const gutter = { gutterGradientFromHex: "#FFFFFF", gutterGradientToHex: "#FFF1E0" };
        return Promise.resolve(liveReply({ panelBorderSpecs: [{ cutNumber: 72, frameStyle: "diagonal-slash-cut", ...spec, ...gutter }] }));
      }
      if (schema === (AssistHandPropGripLockSchema as unknown)) {
        const directive = { cutNumber: 74, activeHand: "right-hand", thumbAndIndexArticulationKo: "엄지와 검지로 포크를 가볍게 집어요." };
        return Promise.resolve(liveReply({ characterName: "민지", propNameKo: "포크", cutGripDirectives: [directive] }));
      }
      return Promise.reject(new Error("이 요청은 답하지 못했어요."));
    });
    await runCoaching();
    expect(strip()).toContain("컷 72 · 비스듬한 컷 · 기울기 -8° · 테두리 3px · 아래 여백 220px · #FFFFFF → #FFF1E0 · 컷 밖으로 국물 방울");
    expect(strip()).toContain("민지 · 포크");
    expect(strip()).toContain("컷 74 · 오른손 · 엄지와 검지로 포크를 가볍게 집어요.");
    expect(strip()).not.toMatch(/점수|\d+점|slash|hand/u);
  });
});

it("추천용 견본 장르와 갈등은 작가가 고르거나 적기 전에는 AI에 보내지 않는다", async () => {
  render(
    <MemoryRouter>
      <StudioAiStoryboardDirectorSection
        idPrefix="claims"
        scriptInput={SCRIPT}
        onScriptInputChange={() => {}}
        onApplyScript={() => {}}
        statusForCopy={() => null}
        onCopy={() => {}}
      />
    </MemoryRouter>,
  );
  const conflict = screen.getByLabelText<HTMLInputElement>("현재 화 핵심 갈등 키워드");
  const runAi = () => act(async () => { fireEvent.click(screen.getByTestId("phase6-ecosystem-run-claude-btn")); });
  expect(conflict.value).toBe("");
  await runAi();
  expect(sentText()).toContain("장르: 작가가 적지 않았어요");
  expect(sentText()).not.toMatch(/판타지|봉인/u);

  parseMock.mockClear();
  fireEvent.click(within(screen.getByRole("group", { name: "스토리라인 추천 장르" })).getByRole("button", { name: "로맨스" }));
  fireEvent.change(conflict, { target: { value: "떡볶이 값을 누가 낼지 다툰다" } });
  await runAi();
  expect(sentText()).toContain("장르: 로맨스\n핵심 갈등: 떡볶이 값을 누가 낼지 다툰다");
});

it("실행 함수가 오류를 던져도 기본 템플릿을 두고 이유를 남긴다", async () => {
  const { result } = renderHook(() =>
    useAssistTemplateRun(INPUT, () => ({ note: "기본" }), () => Promise.reject(new Error("연결이 끊겼어요."))));
  await act(() => result.current.run());
  expect(result.current).toMatchObject({ report: { note: "기본" }, live: null, failure: { reason: "연결이 끊겼어요." } });
});
