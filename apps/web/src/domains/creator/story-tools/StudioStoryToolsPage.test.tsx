// @vitest-environment jsdom
import { StrictMode } from "react";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { useApp } from "@/shared/lib/store";
import { deviceKey, records, writeDevice } from "../planning/__tests__/planning-device-database";
import { StudioStoryToolsPage, StudioStoryToolsWorkspace, type StudioStoryToolsWorkspaceProps } from "./StudioStoryToolsPage";
import { StudioStoryToolsHubLinks } from "./StudioStoryToolsHubLinks";
import { createStoryToolRunner, type StoryToolRunnerDependencies } from "./story-tool-runner";
import { storyToolHistoryKey, StoryToolHistoryError, type StoryToolResult } from "./story-tool-history";

const completion = { ok: true as const, data: { content: "생성 원문\n민수: 반가워.", provider: "user" as const, model: "verified-test-provider", requestId: "test-request" } };
function fixture(overrides: Partial<StoryToolRunnerDependencies> = {}) {
  const complete = vi.fn<StoryToolRunnerDependencies["complete"]>().mockResolvedValue(completion);
  const deps: StoryToolRunnerDependencies = {
    isCurrent: () => true, complete, readHistory: async () => [], readLegacyHistory: async () => [], appendHistory: async (entry) => [entry],
    createComposeHandoff: () => async () => "/studio/compose/saved-id", createId: () => "ui-result", now: () => "2026-12-09T11:00:00.000Z", ...overrides,
  };
  return { runner: createStoryToolRunner(deps), complete };
}
function RouteLocation() {
  const location = useLocation();
  return <output data-testid="story-tools-route">{location.pathname + location.search}</output>;
}
function show(runner: ReturnType<typeof createStoryToolRunner>, href = "/studio/story-tools", options: Pick<StudioStoryToolsWorkspaceProps, "embedded" | "disabled" | "currentDraftAction"> = {}) {
  return render(<StrictMode><MemoryRouter initialEntries={[href]}><RouteLocation /><Routes>
    <Route path="/studio/story-tools" element={<StudioStoryToolsWorkspace runner={runner} signedIn {...options} />} />
    <Route path="/studio/compose/:id" element={<h1>저장된 코믹 세션</h1>} />
  </Routes></MemoryRouter></StrictMode>);
}

const savedScript: StoryToolResult = {
  id: "saved-script", createdAt: "2026-12-08T10:00:00.000Z",
  input: { presetId: "comic-script", values: { premise: "별빛 역에서 재회한 친구", genre: "fantasy", beatCount: "4" }, language: "ja" },
  content: "Page 1\nPanel 1\nDialogue:\nハリン: 待っていたよ。", provider: "user", model: "saved-script-model",
};

describe("집필 도구에서 이전 기기 기록 읽기", () => {
  const createdAt = "2026-12-03T03:04:05+09:00";
  const archive = (toolId: string, content: string, inputs: Record<string, string>) =>
    JSON.stringify({ schema: 1, entries: [{ id: "same-id", toolId, content, inputs, language: "ko", createdAt }] });

  it("구 원문과 날짜를 읽기 전용으로 보여 주고 A·B·게스트의 기록을 바꿔 보여 준다", async () => {
    const namespace = "studio-story-tool-history";
    const guestKey = "toonstudio:story-tools:history";
    const bKey = guestKey + ":actor:B";
    const aKey = deviceKey(namespace, guestKey + ":actor:A");
    const aText = "  친구에게 보내는 카드\r\n<em>첫 줄 원문</em>  ";
    const aRaw = archive("scripts-seasonal-card", aText, { recipient: "친구" });
    const bRaw = archive("places-setting", "B가 쓴 장소", { world: "산골", setting: "역" });
    const guestRaw = archive("dialogues-comic", "게스트의 대사", { scene: "인사" });
    records.set(aKey, aRaw);
    records.set(deviceKey(namespace, storyToolHistoryKey("A")), JSON.stringify({ version: 1, entries: [savedScript] }));
    localStorage.setItem(bKey, bRaw);
    localStorage.setItem(guestKey, guestRaw);

    const { userId, authGeneration, sessionToken } = useApp.getState();
    const setActor = (actor: string | null, generation: number) => {
      act(() => useApp.setState({ userId: actor, authGeneration: authGeneration + generation, sessionToken: actor ? `ui-fixture-${generation}` : null }));
    };
    setActor("A", 1);
    const view = render(<StrictMode><MemoryRouter initialEntries={["/studio/story-tools"]}><StudioStoryToolsPage /></MemoryRouter></StrictMode>);
    try {
      const title = await screen.findByText("네 컷 선물 카드");
      const summary = title.closest("summary");
      if (!summary) throw Error("이전 기록을 여는 요약이 없습니다.");
      fireEvent.click(summary);
      const details = summary.closest("details");
      expect(details?.hasAttribute("open")).toBe(true);
      expect(details?.querySelector("time")?.dateTime).toBe(createdAt);
      expect(details?.querySelector("pre")?.textContent).toBe(aText);
      expect(details?.querySelector("em")).toBeNull();
      expect(screen.queryByLabelText("생성 원문 · 편집 가능")).toBeNull();
      expect(await screen.findByRole("button", { name: /saved-script-model/u })).toBeTruthy();

      setActor("B", 2);
      expect(screen.queryByText("네 컷 선물 카드")).toBeNull();
      expect(screen.queryByRole("button", { name: /saved-script-model/u })).toBeNull();
      expect(await screen.findByText("장소 일관성 카드")).toBeTruthy();
      expect(screen.queryByText("말풍선 대사")).toBeNull();

      setActor(null, 3);
      expect(screen.queryByText("장소 일관성 카드")).toBeNull();
      expect(await screen.findByText("말풍선 대사")).toBeTruthy();

      setActor("A", 4);
      expect(screen.queryByText("말풍선 대사")).toBeNull();
      expect(await screen.findByText("네 컷 선물 카드")).toBeTruthy();
      expect(writeDevice).not.toHaveBeenCalled();
      expect(records.get(aKey)).toBe(aRaw);
      expect(localStorage.getItem(bKey)).toBe(bRaw);
      expect(localStorage.getItem(guestKey)).toBe(guestRaw);
    } finally {
      view.unmount();
      useApp.setState({ userId, authGeneration, sessionToken });
      localStorage.removeItem(bKey);
      localStorage.removeItem(guestKey);
    }
  });

  it("이전 기록 읽기에 실패해도 새 기록을 유지하고 이전 읽기만 다시 시도한다", async () => {
    const readHistory = vi.fn(async () => [savedScript]);
    const readLegacyHistory = vi.fn<StoryToolRunnerDependencies["readLegacyHistory"]>()
      .mockRejectedValueOnce(new StoryToolHistoryError("unavailable"))
      .mockResolvedValueOnce([{ id: "older", title: ["자유로운 이야기", "Story premise"], createdAt, content: "원래 이야기" }]);
    const { runner, complete } = fixture({ readHistory, readLegacyHistory });
    render(<MemoryRouter initialEntries={["/studio/story-tools"]}><StudioStoryToolsWorkspace runner={runner} signedIn /></MemoryRouter>);
    const retry = await screen.findByRole("button", { name: "이전 기록 읽기 다시 시도" });
    expect(screen.getByRole("button", { name: /saved-script-model/u })).toBeTruthy();
    fireEvent.click(retry);
    expect(await screen.findByText("자유로운 이야기")).toBeTruthy();
    expect(readHistory).toHaveBeenCalledOnce();
    expect(readLegacyHistory).toHaveBeenCalledTimes(2);
    expect(complete).not.toHaveBeenCalled();
  });
});

describe("집필 도구 실제 화면", () => {
  it("부모 원고 작업이 진행 중이면 새 생성과 기록 복원을 함께 막는다", async () => {
    const { runner, complete } = fixture({ readHistory: async () => [savedScript] });
    show(runner, "/studio/story-tools", { embedded: true, disabled: true });
    const history = await screen.findByRole("button", { name: /saved-script-model/ });
    expect(history.hasAttribute("disabled")).toBe(true);
    const generate = screen.getByRole("button", { name: "초안 생성" });
    expect(generate.hasAttribute("disabled")).toBe(true);
    fireEvent.click(history);
    const form = generate.closest("form");
    if (!form) throw Error("집필 양식 누락");
    fireEvent.submit(form);
    expect(complete).not.toHaveBeenCalled();
    expect(runner.getSnapshot().result).toBeNull();
  });

  it("75개 도구·9분류·17출력 언어와 실제 이동 링크를 표시한다", async () => {
    const { runner } = fixture();
    show(runner);
    await screen.findByText("아직 쓴 글이 없어요.");
    expect(within(screen.getByLabelText("집필 프리셋")).getAllByRole("option")).toHaveLength(76);
    expect(within(screen.getByLabelText("작업 분류")).getAllByRole("option")).toHaveLength(10);
    expect(within(screen.getByLabelText("출력 언어")).getAllByRole("option")).toHaveLength(17);
    fireEvent.keyDown(screen.getByRole("button", { name: "글 쓰기, 이야기 만들기" }), { key: "Enter" });
    expect(screen.getByRole("menuitem", { name: "코믹 제작 열기" }).getAttribute("href")).toBe("/studio/compose/new");
    expect(screen.getByRole("menuitem", { name: "이미지·페이지 도구" }).getAttribute("href")).toBe("/studio/compose/new?tools=images");
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
    fireEvent.change(screen.getByLabelText("도구 검색"), { target: { value: "로맨스" } });
    expect(within(screen.getByLabelText("집필 프리셋")).getAllByRole("option").length).toBeLessThan(10);
  });

  it("필수 줄거리와 긴 원문 오류를 표시하며 입력을 자동 절삭하지 않는다", async () => {
    const { runner, complete } = fixture();
    show(runner, "/studio/story-tools?tool=comic-script");
    fireEvent.click(screen.getByRole("button", { name: "초안 생성" }));
    expect(await screen.findByText("이야기 줄거리 항목을 입력해 주세요.")).toBeTruthy();
    const long = "가".repeat(4_001);
    fireEvent.change(screen.getByLabelText(/이야기 줄거리/), { target: { value: long } });
    fireEvent.click(screen.getByRole("button", { name: "초안 생성" }));
    expect((screen.getByLabelText(/이야기 줄거리/) as HTMLTextAreaElement).value).toBe(long);
    expect(complete).not.toHaveBeenCalled();
  });

  it("실제 응답·모델을 표시하고 저장만 재시도할 때 완료 API를 다시 호출하지 않는다", async () => {
    const appendHistory = vi.fn<StoryToolRunnerDependencies["appendHistory"]>()
      .mockRejectedValueOnce(new StoryToolHistoryError("unavailable"))
      .mockImplementation(async (entry) => [entry]);
    const { runner, complete } = fixture({ appendHistory });
    show(runner);
    fireEvent.click(screen.getByRole("button", { name: "초안 생성" }));
    expect(await screen.findByText(/verified-test-provider/)).toBeTruthy();
    expect((screen.getByLabelText("생성 원문 · 편집 가능") as HTMLTextAreaElement).value).toBe(completion.data.content);
    fireEvent.click(await screen.findByRole("button", { name: "기록 저장만 다시 시도" }));
    await screen.findByText("생성 원문을 이 계정의 기기 기록에 저장했어요.");
    expect(complete).toHaveBeenCalledOnce();
  });

  it("원고를 편집한 후 새 기기 세션 저장이 끝나야 이동한다", async () => {
    let finish!: (href: string) => void;
    const saved = new Promise<string>((resolve) => { finish = resolve; });
    const createComposeHandoff = vi.fn<StoryToolRunnerDependencies["createComposeHandoff"]>(() => () => saved);
    const { runner } = fixture({ createComposeHandoff });
    show(runner);
    fireEvent.click(screen.getByRole("button", { name: "초안 생성" }));
    await screen.findByLabelText("생성 원문 · 편집 가능");
    fireEvent.change(screen.getByLabelText("생성 원문 · 편집 가능"), { target: { value: "작가가 다듬은 대사" } });
    fireEvent.click(screen.getByRole("button", { name: "새 코믹으로 열기" }));
    expect(screen.queryByText("저장된 코믹 세션")).toBeNull();
    expect(createComposeHandoff.mock.calls[0]?.[0].content).toBe("작가가 다듬은 대사");
    await act(async () => { finish("/studio/compose/saved-id"); await saved; });
    expect(await screen.findByRole("heading", { name: "저장된 코믹 세션" })).toBeTruthy();
  });

  it("취소한 완료 응답은 화면이나 기록에 적용하지 않는다", async () => {
    let finish!: (response: typeof completion) => void;
    const complete = vi.fn<StoryToolRunnerDependencies["complete"]>(() => new Promise((resolve) => { finish = resolve; }));
    const { runner } = fixture({ complete });
    show(runner);
    fireEvent.click(screen.getByRole("button", { name: "초안 생성" }));
    fireEvent.click(screen.getByRole("button", { name: "생성 취소" }));
    await act(async () => { finish(completion); });
    expect(complete.mock.calls[0]?.[2].aborted).toBe(true);
    expect(screen.queryByLabelText("생성 원문 · 편집 가능")).toBeNull();
    await waitFor(() => expect(runner.getSnapshot().history).toHaveLength(0));
  });

  it("기록의 도구·입력·언어·결과를 함께 복원하고 재생성하면서 다른 도구의 수동 입력을 보존한다", async () => {
    const { runner, complete } = fixture({ readHistory: async () => [savedScript] });
    show(runner, "/studio/story-tools?view=automation");
    const history = await screen.findByRole("button", { name: /saved-script-model/ });
    fireEvent.change(screen.getByLabelText(/주제나 시작점/), { target: { value: "아직 쓰는 다른 도구의 원고" } });
    fireEvent.change(screen.getByLabelText("출력 언어"), { target: { value: "de" } });
    fireEvent.change(screen.getByLabelText("도구 검색"), { target: { value: "로맨스" } });
    fireEvent.change(screen.getByLabelText("작업 분류"), { target: { value: "titles" } });
    fireEvent.click(history);
    expect((screen.getByLabelText("집필 프리셋") as HTMLSelectElement).value).toBe("comic-script");
    expect((screen.getByLabelText(/이야기 줄거리/) as HTMLTextAreaElement).value).toBe(savedScript.input.values.premise);
    expect((screen.getByLabelText(/^장르/) as HTMLInputElement).value).toBe("fantasy");
    expect((screen.getByLabelText(/컷 수/) as HTMLSelectElement).value).toBe("4");
    expect((screen.getByLabelText("출력 언어") as HTMLSelectElement).value).toBe("ja");
    expect((screen.getByLabelText("생성 원문 · 편집 가능") as HTMLTextAreaElement).value).toBe(savedScript.content);
    expect((screen.getByLabelText("도구 검색") as HTMLInputElement).value).toBe("");
    expect((screen.getByLabelText("작업 분류") as HTMLSelectElement).value).toBe("all");
    expect(screen.getByTestId("story-tools-route").textContent).toContain("view=automation");
    expect(complete).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "초안 생성" }));
    await waitFor(() => expect(runner.getSnapshot().result?.id).toBe("ui-result"));
    expect(complete).toHaveBeenCalledOnce();
    expect(complete.mock.calls[0]?.[0]).toContain("Japanese (日本語)");
    expect(JSON.parse(complete.mock.calls[0]?.[1] ?? "{}")).toMatchObject({ source: savedScript.input.values });
    expect(runner.getSnapshot().result?.input).toEqual(savedScript.input);
    fireEvent.change(screen.getByLabelText("집필 프리셋"), { target: { value: "story-idea" } });
    expect((screen.getByLabelText(/주제나 시작점/) as HTMLTextAreaElement).value).toBe("아직 쓰는 다른 도구의 원고");
  });

  it("계정 경계가 거절한 기록 복원은 현재 양식과 결과를 바꾸지 않는다", async () => {
    let current = true;
    const { runner, complete } = fixture({ isCurrent: () => current, readHistory: async () => [savedScript] });
    show(runner);
    const history = await screen.findByRole("button", { name: /saved-script-model/ });
    fireEvent.change(screen.getByLabelText(/주제나 시작점/), { target: { value: "현재 입력 보존" } });
    current = false;
    fireEvent.click(history);
    expect((screen.getByLabelText("집필 프리셋") as HTMLSelectElement).value).toBe("story-idea");
    expect((screen.getByLabelText(/주제나 시작점/) as HTMLTextAreaElement).value).toBe("현재 입력 보존");
    expect((screen.getByLabelText("출력 언어") as HTMLSelectElement).value).toBe("ko");
    expect(screen.queryByLabelText("생성 원문 · 편집 가능")).toBeNull();
    expect(complete).not.toHaveBeenCalled();
  });

  it("알 수 없는 도구와 생성 중인 기록 복원을 막고 진행 중 요청의 입력을 유지한다", async () => {
    let finish: (value: typeof completion) => void = () => { throw Error("아직 요청하지 않았습니다."); };
    const complete = vi.fn<StoryToolRunnerDependencies["complete"]>(() => new Promise(resolve => { finish = resolve; }));
    const unknown = { ...savedScript, id: "unknown-script", input: { ...savedScript.input, presetId: "removed-tool" }, model: "unknown-tool-model" };
    const { runner } = fixture({ complete, readHistory: async () => [savedScript, unknown] });
    show(runner);
    const unknownButton = await screen.findByRole("button", { name: /unknown-tool-model/ });
    expect((unknownButton as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(unknownButton);
    expect(runner.getSnapshot().result).toBeNull();
    fireEvent.change(screen.getByLabelText(/주제나 시작점/), { target: { value: "실행할 원래 입력" } });
    fireEvent.click(screen.getByRole("button", { name: "초안 생성" }));
    const history = screen.getByRole("button", { name: /saved-script-model/ });
    expect((history as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(history);
    expect((screen.getByLabelText("집필 프리셋") as HTMLSelectElement).value).toBe("story-idea");
    expect((screen.getByLabelText(/주제나 시작점/) as HTMLTextAreaElement).value).toBe("실행할 원래 입력");
    await act(async () => { finish(completion); });
    expect(runner.getSnapshot().result?.input.presetId).toBe("story-idea");
    expect(runner.getSnapshot().result?.input.values.seed).toBe("실행할 원래 입력");
  });

  it("compose 안에서는 문서 제목·경로를 유지하고 현재 대본 결과 검토 동작을 연결한다", async () => {
    const previousTitle = document.title;
    document.title = "편집 중인 작품";
    try {
      const onPreview = vi.fn();
      const { runner } = fixture();
      show(runner, "/studio/story-tools?view=automation", { embedded: true, currentDraftAction: { disabled: false, onPreview } });
      await screen.findByText("아직 쓴 글이 없어요.");
      expect(screen.queryByRole("main")).toBeNull();
      expect(screen.getByRole("heading", { level: 3, name: "집필 도구" })).toBeTruthy();
      expect(screen.queryByRole("navigation", { name: "이야기 만들기" })).toBeNull();
      expect(document.title).toBe("편집 중인 작품");
      fireEvent.change(screen.getByLabelText("집필 프리셋"), { target: { value: "comic-script" } });
      fireEvent.change(screen.getByLabelText(/이야기 줄거리/), { target: { value: "연구소를 탈출한 두 친구" } });
      expect(screen.getByTestId("story-tools-route").textContent).toBe("/studio/story-tools?view=automation");
      fireEvent.click(screen.getByRole("button", { name: "초안 생성" }));
      fireEvent.click(await screen.findByRole("button", { name: "현재 대본에 사용" }));
      expect(onPreview).toHaveBeenCalledOnce();
      expect(document.title).toBe("편집 중인 작품");
    } finally { document.title = previousTitle; }
  });

  it("AI 허브에 집필 도구와 기존 compose의 실제 링크를 노출한다", () => {
    render(<MemoryRouter><StudioStoryToolsHubLinks /></MemoryRouter>);
    expect(screen.getByRole("link", { name: /집필 도구 75개 열기/u }).getAttribute("href")).toBe("/studio/story-tools");
    expect(screen.getByRole("link", { name: /이미지·페이지 도구/u }).getAttribute("href")).toBe("/studio/compose/new?tools=images");
    expect(screen.getByRole("link", { name: /코믹 제작 시작/u }).getAttribute("href")).toBe("/studio/compose/new");
  });
});
