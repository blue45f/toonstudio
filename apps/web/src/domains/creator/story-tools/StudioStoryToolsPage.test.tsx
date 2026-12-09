// @vitest-environment jsdom
import { StrictMode } from "react";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { StudioStoryToolsWorkspace } from "./StudioStoryToolsPage";
import { StudioStoryToolsHubLinks } from "./StudioStoryToolsHubLinks";
import { createStoryToolRunner, type StoryToolRunnerDependencies } from "./story-tool-runner";
import { StoryToolHistoryError } from "./story-tool-history";

const completion = { ok: true as const, data: { content: "생성 원문\n민수: 반가워.", provider: "user" as const, model: "verified-test-provider", requestId: "test-request" } };
function fixture(overrides: Partial<StoryToolRunnerDependencies> = {}) {
  const complete = vi.fn<StoryToolRunnerDependencies["complete"]>().mockResolvedValue(completion);
  const deps: StoryToolRunnerDependencies = {
    isCurrent: () => true, complete, readHistory: async () => [], appendHistory: async (entry) => [entry],
    createComposeHandoff: () => async () => "/studio/compose/saved-id", createId: () => "ui-result", now: () => "2026-12-09T11:00:00.000Z", ...overrides,
  };
  return { runner: createStoryToolRunner(deps), complete };
}
function show(runner: ReturnType<typeof createStoryToolRunner>, href = "/studio/story-tools") {
  return render(<StrictMode><MemoryRouter initialEntries={[href]}><Routes>
    <Route path="/studio/story-tools" element={<StudioStoryToolsWorkspace runner={runner} signedIn />} />
    <Route path="/studio/compose/:id" element={<h1>저장된 코믹 세션</h1>} />
  </Routes></MemoryRouter></StrictMode>);
}

describe("집필 도구 실제 화면", () => {
  it("65개 도구·8분류·17출력 언어와 실제 이동 링크를 표시한다", async () => {
    const { runner } = fixture();
    show(runner);
    await screen.findByText("저장된 생성 기록이 아직 없어요.");
    expect(within(screen.getByLabelText(/집필 프리셋/)).getAllByRole("option")).toHaveLength(66);
    expect(within(screen.getByLabelText("작업 분류")).getAllByRole("option")).toHaveLength(9);
    expect(within(screen.getByLabelText("출력 언어")).getAllByRole("option")).toHaveLength(17);
    expect(screen.getByRole("link", { name: "코믹 제작 열기" }).getAttribute("href")).toBe("/studio/compose/new");
    fireEvent.change(screen.getByLabelText("도구 검색"), { target: { value: "로맨스" } });
    expect(within(screen.getByLabelText(/집필 프리셋/)).getAllByRole("option").length).toBeLessThan(10);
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

  it("AI 허브에 집필 도구와 기존 compose의 실제 링크를 노출한다", () => {
    render(<MemoryRouter><StudioStoryToolsHubLinks /></MemoryRouter>);
    expect(screen.getByRole("link", { name: "집필 도구 65개 열기" }).getAttribute("href")).toBe("/studio/story-tools");
    expect(screen.getByRole("link", { name: "코믹 제작 시작" }).getAttribute("href")).toBe("/studio/compose/new");
  });
});
