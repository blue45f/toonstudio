// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { EPISODE_CHECK_REPLIES, EPISODE_SCRIPT } from "./assist/__fixtures__/episode-check-replies";
import { EPISODE_CHECK_GROUPS, type EpisodeCheckId } from "./assist/assist-webtoon-episodic-doctor";
import { toScriptNote } from "./assist/script-cut-lines";
import { StudioAiStoryboardDirector } from "./studio-ai-storyboard-director";
import { StudioDocumentRuntimeContext } from "../studio-router/studio-document-runtime-context";
import { StudioWebtoonEpisodicDoctorPanel } from "./StudioWebtoonEpisodicDoctorPanel";

import { assistParse } from "@/shared/ai/assist/assist-transport";
import { UserAiTransportError } from "@/shared/ai/user-ai-transport-error";
import { useI18n } from "@/shared/lib/i18n";

vi.mock("@/shared/ai/assist/assist-transport", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/ai/assist/assist-transport")>()),
  assistParse: vi.fn(),
}));

const parseMock = vi.mocked(assistParse);
const received = (reply: unknown) =>
  ({ message: { model: "claude-haiku-5-5", usage: { input_tokens: 900, output_tokens: 300 } }, parsed: reply }) as never;

beforeEach(() => {
  parseMock.mockReset();
  useI18n.setState({ lang: "ko" });
});
afterEach(cleanup);

/** 패널이 대본에 하는 일까지 확인하도록 실제 창처럼 대본을 가진 화면. */
function Workspace({ script: initial = EPISODE_SCRIPT }: { readonly script?: string }) {
  const [script, setScript] = useState(initial);
  return (
    <>
      <textarea data-testid="script" value={script} onChange={(event) => setScript(event.target.value)} />
      <StudioWebtoonEpisodicDoctorPanel
        assistInput={{ scriptText: script }}
        onAppendDirectionLine={(line) => setScript((current) => `${current}\n${toScriptNote(line)}`)}
        onChangeScript={setScript}
      />
    </>
  );
}

const script = () => screen.getByTestId<HTMLTextAreaElement>("script").value;
const editScript = (value: string) => fireEvent.change(screen.getByTestId("script"), { target: { value } });
const tabOf = (id: EpisodeCheckId) => screen.getByTestId(`episode-check-tab-${id}`);
const openCheck = (id: EpisodeCheckId) => fireEvent.click(tabOf(id));
const runButton = () => screen.getByRole<HTMLButtonElement>("button", { name: /점검하기$/u });
const body = () => within(screen.getByRole("tabpanel"));
const source = () => screen.getByTestId("episode-check-source").textContent;

async function runCheck(id: EpisodeCheckId, reply: unknown = EPISODE_CHECK_REPLIES[id]) {
  openCheck(id);
  parseMock.mockResolvedValueOnce(received(reply));
  await act(async () => { fireEvent.click(runButton()); });
}

/** 답이 올 때를 시험이 정하는 요청. */
function holdReply() {
  let reply: (value: unknown) => void = () => {};
  parseMock.mockReturnValueOnce(new Promise((resolve) => { reply = (value) => resolve(received(value)); }));
  return {
    reply: (value: unknown) => act(async () => { reply(value); }),
    signal: () => parseMock.mock.calls.at(-1)![3]!.signal!,
  };
}

const ALL_CHECKS = EPISODE_CHECK_GROUPS.flatMap(({ tasks }) => tasks.map((check) => [check.label[0], check] as const));

describe("AI를 실행하기 전", () => {
  it.each(ALL_CHECKS)("%s: 무엇을 찾는지만 알리고 예시나 점수, 대본에 넣을 글을 보여 주지 않는다", (_label, check) => {
    render(<Workspace />);
    openCheck(check.id);
    expect(tabOf(check.id).getAttribute("aria-selected")).toBe("true");
    expect(body().getByText(check.about[0])).toBeTruthy();
    expect(source()).toContain("아직 AI 결과가 없어요");
    expect(body().getAllByRole("button")).toEqual([runButton()]);
    expect(body().queryByText(/\d+\s*(?:점|\/100)|서진|하윤|EP\.\d/u)).toBeNull();
    expect(parseMock).not.toHaveBeenCalled();
  });

  it("대본이 비었거나 메모뿐이면 실행할 수 없고 이유를 알린다", () => {
    render(<Workspace script="※ 비가 오는 장면으로 시작하기" />);
    expect(runButton().disabled).toBe(true);
    expect(source()).toContain("대본이 비어 있어요");
    fireEvent.click(runButton());
    expect(parseMock).not.toHaveBeenCalled();
  });
});

/** 할 일 메모 대신 대사, 컷, 연출을 대본에 바로 쓰는 항목. */
const WRITES_SCRIPT = ["character-voice", "ending", "shots", "sfx-lettering"] as const;

describe("AI가 답한 뒤", () => {
  it.each(ALL_CHECKS.filter(([, check]) => !WRITES_SCRIPT.some((id) => id === check.id)))("%s: 찾은 컷을 보여 주고 할 일을 그 컷의 메모로 한 번만 넣는다", async (_label, check) => {
    render(<Workspace />);
    await runCheck(check.id);
    const reply: { summaryKo: string; items: readonly { cutNumber: number; previousCutNumber?: number; stageLineKo: string }[] } =
      EPISODE_CHECK_REPLIES[check.id as Exclude<EpisodeCheckId, typeof WRITES_SCRIPT[number]>];
    const [item] = reply.items;
    expect(body().getByText(reply.summaryKo)).toBeTruthy();
    expect(source()).toContain("AI 결과 ·");
    const cut = item!.previousCutNumber ? `컷 ${item!.previousCutNumber} → 컷 ${item!.cutNumber}` : `컷 ${item!.cutNumber}`;
    fireEvent.click(body().getByRole("button", { name: "대본에 메모로 넣기" }));
    expect(script()).toBe(`${EPISODE_SCRIPT}\n※ [${cut}] ${item!.stageLineKo}`);
    // 지시만 더한 대본은 AI가 읽은 장면 그대로다.
    expect(source()).not.toContain("바뀌기 전에 받은 결과");
    fireEvent.click(body().getByRole("button", { name: "대본에 메모로 넣었어요" }));
    expect(script().split("※")).toHaveLength(2);
  });

  it("고증은 AI도 틀릴 수 있으니 실제 자료로 확인하라고 실행 전후에 모두 알린다", async () => {
    render(<Workspace />);
    openCheck("real-details");
    expect(body().getByText(/AI도 틀릴 수 있으니.*실제 자료로 확인/u)).toBeTruthy();
    await runCheck("real-details");
    expect(body().getByText(/AI도 틀릴 수 있으니.*실제 자료로 확인/u)).toBeTruthy();
    expect(body().getByText("고등학교 교실 미닫이문")).toBeTruthy();
  });

  it("고칠 컷이 없다는 답은 이유와 함께 그대로 알린다", async () => {
    render(<Workspace />);
    await runCheck("reading-flow", { summaryKo: "장소와 시간이 모두 분명해요.", items: [], readerQuestionsKo: [] });
    expect(body().getByText("장소와 시간이 모두 분명해요.")).toBeTruthy();
    expect(body().getByText("AI 답에 손볼 컷이 없어요.")).toBeTruthy();
  });

  it("결과를 받은 뒤 대본을 고치면 지우지 않고 바뀌기 전 결과라고 알린다", async () => {
    render(<Workspace />);
    await runCheck("reading-flow");
    editScript(`${EPISODE_SCRIPT}\n문이 닫힌다.`);
    expect(body().getByText(EPISODE_CHECK_REPLIES["reading-flow"].summaryKo)).toBeTruthy();
    expect(source()).toContain("바뀌기 전에 받은 결과");
  });
});

describe("받은 결과를 기억하는 범위", () => {
  const openIn = (openDocument: { documentKey: string; instanceId: string }) =>
    render(<StudioDocumentRuntimeContext value={openDocument}><Workspace /></StudioDocumentRuntimeContext>);

  it("원고를 열어 둔 동안에는 창을 닫았다 열어도 남고, 다른 원고에는 보이지 않는다", async () => {
    const drawing = { documentKey: "new", instanceId: "first" };
    const view = openIn(drawing);
    await runCheck("reading-flow");
    view.unmount();
    openIn(drawing);
    expect(body().getByText(EPISODE_CHECK_REPLIES["reading-flow"].summaryKo)).toBeTruthy();
    cleanup();
    openIn({ documentKey: "new", instanceId: "second" });
    expect(source()).toContain("아직 AI 결과가 없어요");
  });
});

describe("고쳐 쓴 대사", () => {
  const rewriteButton = (label: string, action = "이 대사로 바꾸기") => body().getAllByRole("button", { name: `${label}: ${action}` });

  it("누른 대사만 바꾸고 나머지 제안은 남긴다. 다른 표현으로 다시 바꿀 수도 있다", async () => {
    render(<Workspace />);
    await runCheck("character-voice");
    fireEvent.click(rewriteButton("말투에 맞게")[0]!);
    expect(script().split("\n")).toEqual([EPISODE_SCRIPT.split("\n")[0], "민지: 약속은 꼭 지켜.", "준호: \"알았어. 지킬게.\"", EPISODE_SCRIPT.split("\n")[3]]);
    expect(rewriteButton("말투에 맞게", "대본에 넣었어요")).toHaveLength(1);
    expect(rewriteButton("말투에 맞게")).toHaveLength(1);
    expect(source()).not.toContain("바뀌기 전에 받은 결과");
    fireEvent.click(rewriteButton("속마음이 비치게")[0]!);
    expect(script()).toContain("준호: \"비 그치기 전에 가자.\"");
    expect(script()).not.toContain("지킬게");
  });

  it("AI가 컷 번호를 틀려도 그 대사가 있는 컷을 바꾼다", async () => {
    const reply = EPISODE_CHECK_REPLIES["character-voice"];
    render(<Workspace />);
    await runCheck("character-voice", { ...reply, items: [{ ...reply.items[0]!, cutNumber: 1 }] });
    expect(body().getByText("컷 3 · 준호")).toBeTruthy();
    fireEvent.click(rewriteButton("짧게")[0]!);
    expect(script().split("\n")[2]).toBe("준호: \"응.\"");
  });

  it("대본에서 그 대사가 사라지면 다른 대사를 덮어쓰지 않도록 바꾸기 단추를 숨긴다", async () => {
    render(<Workspace />);
    await runCheck("character-voice");
    editScript(EPISODE_SCRIPT.replace("준호: 알겠습니다, 선배님.", "준호: 먼저 갈게."));
    expect(rewriteButton("말투에 맞게")).toHaveLength(1);
    expect(body().getByText(/지금 대본에서 이 대사를 찾지 못했어요/u)).toBeTruthy();
    expect(body().getByText(/알았어\. 지킬게\./u)).toBeTruthy();
  });
});

describe("마지막 컷", () => {
  it("고른 끝맺음을 대본 끝에 새 컷으로 한 번만 넣고, 나머지 제안은 그대로 남긴다", async () => {
    render(<Workspace />);
    await runCheck("ending");
    const addButtons = () => body().getAllByRole("button", { name: /대본 끝에 넣기$/u });
    expect(addButtons().map((button) => button.getAttribute("aria-label"))).toEqual(["민지 · 질문을 남겨요: 대본 끝에 넣기", "말없이 끝나요: 대본 끝에 넣기"]);
    fireEvent.click(addButtons()[0]!);
    expect(script()).toBe(`${EPISODE_SCRIPT}\n민지: (민지가 계단 난간에 걸린 우산을 내려다본다.) "우산은 왜 두고 갔지?"`);
    expect(source()).not.toContain("바뀌기 전에 받은 결과");
    fireEvent.click(body().getByRole("button", { name: /대본에 넣었어요$/u }));
    expect(script().split("\n")).toHaveLength(5);
    expect(addButtons()).toHaveLength(1);
    fireEvent.click(addButtons()[0]!);
    expect(script().split("\n").at(-1)).toBe("빈 계단에 젖은 발자국만 남아 있다.");
    expect(source()).not.toContain("바뀌기 전에 받은 결과");
  });
});

describe("컷에 바로 넣는 연출", () => {
  const cuts = EPISODE_SCRIPT.split("\n");

  it("샷과 앵글을 이름으로 보여 주고, 누르면 그 컷에 적는다. 다시 눌러도 늘어나지 않는다", async () => {
    render(<Workspace />);
    await runCheck("shots");
    expect(body().getByText("클로즈업 · 로우 앵글")).toBeTruthy();
    fireEvent.click(body().getByRole("button", { name: "컷 2 · 클로즈업 · 로우 앵글: 이 컷에 넣기" }));
    expect(script().split("\n")).toEqual([cuts[0], `${cuts[1]} [클로즈업, 로우 앵글]`, cuts[2], cuts[3]]);
    fireEvent.click(body().getByRole("button", { name: /이 컷에 넣었어요$/u }));
    expect(script().match(/클로즈업/gu)).toHaveLength(1);
    expect(source()).not.toContain("바뀌기 전에 받은 결과");
  });

  it("효과음을 넣어도 나머지 제안은 낡은 결과가 되지 않는다", async () => {
    render(<Workspace />);
    await runCheck("sfx-lettering");
    fireEvent.click(body().getByRole("button", { name: "컷 4 · 타다닥: 이 컷에 넣기" }));
    expect(script().split("\n")[3]).toBe(`${cuts[3]} [효과음: 타다닥]`);
    expect(source()).not.toContain("바뀌기 전에 받은 결과");
  });

  it("그사이 앞에 컷이 늘었으면 밀린 컷에 넣고, 그 컷이 사라졌으면 넣지 못한다고 알린다", async () => {
    render(<Workspace />);
    await runCheck("shots");
    editScript(`새 첫 컷.\n${EPISODE_SCRIPT}`);
    fireEvent.click(body().getByRole("button", { name: /^컷 3 .*이 컷에 넣기$/u }));
    expect(script().split("\n")[2]).toBe(`${cuts[1]} [클로즈업, 로우 앵글]`);
    editScript("비 오는 학교 복도.");
    expect(body().queryByRole("button", { name: /이 컷에 넣/u })).toBeNull();
    expect(body().getByText(/지금 대본에서 이 컷을 찾지 못했어요/u)).toBeTruthy();
  });

  it("영어 화면에서는 영어로 적고, 콘티가 그대로 읽는다", async () => {
    useI18n.setState({ lang: "en" });
    render(<Workspace script={"Rain falls.\nMia: Keep your promise."} />);
    openCheck("shots");
    parseMock.mockResolvedValueOnce(received(EPISODE_CHECK_REPLIES.shots));
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Check this with AI" })); });
    fireEvent.click(body().getByRole("button", { name: "Cut 2 · Close-up · Low angle: Use in this cut" }));
    expect(script()).toBe("Rain falls.\nMia: Keep your promise. [Close-up, Low angle]");
    expect(new StudioAiStoryboardDirector().direct(script()).cuts[1]).toMatchObject({ shotScale: "close-up", cameraAngle: "low-angle" });
  });

  it("색은 견본과 코드로 보여 주고 누르면 코드를 복사한다", async () => {
    const writeText = vi.fn(async () => {});
    vi.stubGlobal("navigator", Object.assign(Object.create(navigator), { clipboard: { writeText } }));
    render(<Workspace />);
    await runCheck("color-light");
    const swatch = body().getByRole("button", { name: "컷 1: 바탕색 #8A97A8 복사하기" });
    expect(swatch.querySelector<HTMLElement>("[aria-hidden]")!.style.backgroundColor).toBe("rgb(138, 151, 168)");
    await act(async () => { fireEvent.click(swatch); });
    expect(writeText).toHaveBeenCalledWith("#8A97A8");
    expect(body().getByText("복사했어요")).toBeTruthy();
    vi.unstubAllGlobals();
  });
});

describe("기다리는 동안", () => {
  it("다른 항목으로 옮겨도 요청을 끊지 않고, 답은 요청한 항목에 보여 준다", async () => {
    render(<Workspace />);
    const pending = holdReply();
    fireEvent.click(runButton());
    openCheck("music-sound");
    expect(pending.signal().aborted).toBe(false);
    expect(runButton().disabled).toBe(true);
    expect(body().getAllByRole("status").some((node) => node.textContent?.includes("‘읽는 흐름’ 점검 중이에요"))).toBe(true);
    await pending.reply(EPISODE_CHECK_REPLIES["reading-flow"]);
    expect(source()).toContain("아직 AI 결과가 없어요");
    expect(body().getByText("‘읽는 흐름’ 점검을 마쳤어요.")).toBeTruthy();
    expect(tabOf("reading-flow").textContent).toContain("결과 있음");
    openCheck("reading-flow");
    expect(body().getByText(EPISODE_CHECK_REPLIES["reading-flow"].summaryKo)).toBeTruthy();
  });

  it("대본을 고쳐도 요청을 끊지 않고, 받은 답은 바뀌기 전 결과라고 알린다", async () => {
    render(<Workspace />);
    const pending = holdReply();
    fireEvent.click(runButton());
    editScript(`${EPISODE_SCRIPT}\n문이 닫힌다.`);
    expect(pending.signal().aborted).toBe(false);
    await pending.reply(EPISODE_CHECK_REPLIES["reading-flow"]);
    expect(body().getByText(EPISODE_CHECK_REPLIES["reading-flow"].summaryKo)).toBeTruthy();
    expect(source()).toContain("바뀌기 전에 받은 결과");
  });

  it("멈추면 요청을 취소하고 늦게 온 답을 버린다", async () => {
    render(<Workspace />);
    const pending = holdReply();
    fireEvent.click(runButton());
    fireEvent.click(runButton());
    expect(parseMock).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "점검 멈추기" }));
    expect(pending.signal().aborted).toBe(true);
    await pending.reply(EPISODE_CHECK_REPLIES["reading-flow"]);
    expect(body().getByText("‘읽는 흐름’ 점검을 멈췄어요.")).toBeTruthy();
    expect(source()).toContain("아직 AI 결과가 없어요");
    expect(runButton().disabled).toBe(false);
  });

  it("창을 닫으면 요청을 취소한다", () => {
    const view = render(<Workspace />);
    const pending = holdReply();
    fireEvent.click(runButton());
    view.unmount();
    expect(pending.signal().aborted).toBe(true);
  });
});

describe("답을 받지 못했을 때", () => {
  it("원문 오류를 보이지 않고, 다시 시도하면 결과를 보여 준다", async () => {
    render(<Workspace />);
    parseMock.mockRejectedValueOnce(new Error("PRIVATE_PROVIDER_DETAIL"));
    await act(async () => { fireEvent.click(runButton()); });
    expect(body().getByText("‘읽는 흐름’ 점검을 마치지 못했어요.")).toBeTruthy();
    expect(screen.queryByText(/PRIVATE_PROVIDER_DETAIL/u)).toBeNull();
    expect(parseMock).toHaveBeenCalledTimes(1);
    parseMock.mockResolvedValueOnce(received(EPISODE_CHECK_REPLIES["reading-flow"]));
    await act(async () => { fireEvent.click(body().getByRole("button", { name: "다시 시도" })); });
    expect(body().getByText(EPISODE_CHECK_REPLIES["reading-flow"].summaryKo)).toBeTruthy();
    expect(body().queryByRole("button", { name: "다시 시도" })).toBeNull();
  });

  it("로그인이 필요하면 로그인 단추와 대본이 사라질 수 있다는 안내를 보인다", async () => {
    render(<Workspace />);
    parseMock.mockRejectedValueOnce(new UserAiTransportError("authentication", "로그인해 주세요.", 401));
    await act(async () => { fireEvent.click(runButton()); });
    expect(body().getByRole("button", { name: "로그인하고 계속" })).toBeTruthy();
    expect(body().getByText(/대본을 먼저 복사해 두세요/u)).toBeTruthy();
  });

  it("다시 점검하다 실패해도 앞서 받은 결과를 남긴다", async () => {
    render(<Workspace />);
    await runCheck("reading-flow");
    parseMock.mockResolvedValueOnce(received({ summaryKo: "", items: [], readerQuestionsKo: [] }));
    await act(async () => { fireEvent.click(runButton()); });
    expect(body().getByText(/AI 답에 쓸 내용이 없어요/u)).toBeTruthy();
    expect(body().getByText(EPISODE_CHECK_REPLIES["reading-flow"].summaryKo)).toBeTruthy();
    openCheck("music-sound");
    expect(body().queryByText(/AI 답에 쓸 내용이 없어요/u)).toBeNull();
  });
});

describe("화면을 쓰는 방법", () => {
  it("점검을 이름 붙인 세 묶음으로 나누고, 방향키와 Home, End로 묶음 안에서 옮긴다", () => {
    render(<Workspace />);
    const press = (key: string) => fireEvent.keyDown(document.activeElement!, { key });
    tabOf("reading-flow").focus();
    press("ArrowLeft");
    expect(document.activeElement).toBe(tabOf("story-facts"));
    expect(tabOf("story-facts").getAttribute("aria-selected")).toBe("true");
    press("Home");
    press("ArrowRight");
    expect(document.activeElement).toBe(tabOf("character-voice"));
    const stops = ["이야기와 대사", "컷 연출", "이어 그리기와 자료"].map((name) =>
      within(screen.getByRole("tablist", { name })).getAllByRole("tab").filter((tab) => tab.tabIndex === 0));
    expect(stops).toEqual([[tabOf("character-voice")], [tabOf("shots")], [tabOf("cut-continuity")]]);
    expect(screen.getAllByRole("tab", { selected: true })).toEqual([tabOf("character-voice")]);
    expect(screen.getByRole("tabpanel").getAttribute("aria-labelledby")).toBe(tabOf("character-voice").id);
  });

  it.each(ALL_CHECKS)("%s: 영어 화면의 이름과 단추에 한국어가 남지 않는다", async (_label, check) => {
    useI18n.setState({ lang: "en" });
    // AI 답은 한국어로 오므로 글자를 영어로 바꾼 답을 써서 화면이 붙인 말만 살핀다.
    const english = JSON.parse(JSON.stringify(EPISODE_CHECK_REPLIES[check.id]).replace(/[가-힣]+/gu, "text")) as unknown;
    render(<Workspace script={EPISODE_SCRIPT.replace(/[가-힣]+/gu, "text")} />);
    openCheck(check.id);
    parseMock.mockResolvedValueOnce(received(english));
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Check this with AI" })); });
    const panel = screen.getByTestId("studio-webtoon-episodic-doctor-panel");
    expect(panel.textContent).toContain("AI result · ");
    expect(panel.textContent).not.toMatch(/[가-힣]/u);
    for (const node of panel.querySelectorAll("[aria-label]")) expect(node.getAttribute("aria-label")).not.toMatch(/[가-힣]/u);
  });
});
