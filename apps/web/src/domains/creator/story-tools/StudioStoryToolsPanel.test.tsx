// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useApp } from "@/shared/lib/store";
import { createStudioAiComicDirectorSession } from "../ai/studio-ai-comic-director-session";
import { StudioStoryToolsDraftPanel } from "./StudioStoryToolsPanel";
import { createStoryToolRunner, type StoryToolRunnerDependencies } from "./story-tool-runner";
import { StoryToolHistoryError, type StoryToolResult } from "./story-tool-history";

const response = { ok: true as const, data: { content: " 새 대사\r\n민수: 기다렸어.  ", provider: "user" as const, model: "fixture-provider" } };
const seed = () => createStudioAiComicDirectorSession({ id: "current-script", title: "기존 제목", storyText: " 기존 원고\r\n " });
function fixture(overrides: Partial<StoryToolRunnerDependencies> = {}) {
  const complete = vi.fn<StoryToolRunnerDependencies["complete"]>().mockResolvedValue(response);
  const deps: StoryToolRunnerDependencies = { isCurrent: () => true, complete,
    readHistory: async () => [], readLegacyHistory: async () => [], appendHistory: async entry => [entry], createComposeHandoff: () => async () => "/studio/compose/new-fixture",
    createId: () => "writing-result", now: () => "2026-12-09T10:00:00.000Z", ...overrides };
  return { runner: createStoryToolRunner(deps), complete };
}
const show = (session = seed(), setup = fixture(), onApply = vi.fn().mockReturnValue(true)) => {
  const element = (current: typeof session) => <MemoryRouter initialEntries={["/studio/compose/current-script"]}>
    <StudioStoryToolsDraftPanel session={current} runner={setup.runner} signedIn onApply={onApply} />
  </MemoryRouter>;
  const view = render(element(session));
  return { ...setup, onApply, session, rerender: (current: typeof session) => view.rerender(element(current)) };
};
async function generateAndPreview() {
  fireEvent.click(screen.getByRole("button", { name: "초안 생성" }));
  const preview = await screen.findByRole("button", { name: "현재 대본에 사용" });
  await waitFor(() => expect(preview.hasAttribute("disabled")).toBe(false));
  fireEvent.click(preview);
  return screen.findByRole("region", { name: "대본 반영 미리보기" });
}
beforeEach(() => useApp.setState({ userId: "writer-a", authGeneration: 1, sessionToken: "fixture-session" }));
afterEach(() => { cleanup(); useApp.setState({ userId: null, sessionToken: null }); vi.restoreAllMocks(); });

it("만화 도구의 입력을 해당 프리셋에서만 열고, 수정한 내용을 재렌더링과 도구 이동 뒤에도 유지한다", async () => {
  const { runner, complete } = fixture();
  const session = seed();
  const onApply = vi.fn();
  const panel = (premise: string) => <MemoryRouter initialEntries={["/studio/compose/current-script?tools=images"]}>
    <StudioStoryToolsDraftPanel session={session} runner={runner} signedIn onApply={onApply}
      initialPresetId="comic-cast-extraction" initialValues={{ premise, ignored: "다른 도구의 값" }} />
  </MemoryRouter>;
  const view = render(panel("마지막 역에 도착한 은하"));
  const select = screen.getByLabelText(/집필 프리셋/);
  expect(screen.getByDisplayValue("등장인물 추출")).toBe(select);
  fireEvent.change(screen.getByDisplayValue("마지막 역에 도착한 은하"), { target: { value: "다음 역에 도착한 별이" } });
  view.rerender(panel("새로 받은 값"));
  fireEvent.change(select, { target: { value: "comic-story-bible" } });
  expect(screen.queryByDisplayValue("다음 역에 도착한 별이")).toBeNull();
  fireEvent.change(select, { target: { value: "comic-cast-extraction" } });
  expect(screen.getByDisplayValue("다음 역에 도착한 별이")).toBeTruthy();
  expect(complete).not.toHaveBeenCalled();
  await generateAndPreview();
  expect(runner.getSnapshot().result?.input).toEqual({ presetId: "comic-cast-extraction", language: "ko", values: { premise: "다음 역에 도착한 별이" } });
  expect(onApply).not.toHaveBeenCalled();
});

it("75개 도구를 기존 원고 안에서 열고 명시 미리보기 뒤 추가·교체를 선택한다", async () => {
  const { onApply, session, complete, rerender } = show();
  expect(within(screen.getByLabelText(/집필 프리셋/)).getAllByRole("option")).toHaveLength(76);
  const preview = await generateAndPreview();
  expect(onApply).not.toHaveBeenCalled(); expect(preview.textContent).toContain("새 대사");
  fireEvent.click(within(preview).getByRole("button", { name: "뒤에 추가" }));
  expect(onApply).toHaveBeenCalledWith(session, `${session.storyText}\n\n${response.data.content}`);
  expect(complete).toHaveBeenCalledOnce();
  rerender({ ...session, storyText: `${session.storyText}\n\n${response.data.content}` });
  expect(screen.getByText("검토한 내용을 대본에 반영했어요. 위쪽 저장 상태를 확인해 주세요.")).toBeTruthy();
  expect(screen.queryByText(/생성하는 동안 대본이나 컷이 바뀌었어요/)).toBeNull();
});

it("취소는 원고를 건드리지 않고 같은 결과의 명시 교체에는 AI를 다시 호출하지 않는다", async () => {
  const { onApply, session, complete } = show(); const preview = await generateAndPreview();
  fireEvent.click(within(preview).getByRole("button", { name: "취소" }));
  expect(onApply).not.toHaveBeenCalled(); expect(screen.queryByRole("region", { name: "대본 반영 미리보기" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "현재 대본에 사용" }));
  fireEvent.click(screen.getByRole("button", { name: "대본 교체" }));
  expect(onApply).toHaveBeenCalledWith(session, response.data.content);
  expect(complete).toHaveBeenCalledOnce();
});

it("실행기가 기록 재선택을 거절하면 이미 선택한 결과를 바뀐 대본에 연결하지 않는다", async () => {
  let current = true;
  const entry: StoryToolResult = {
    id: "recorded", createdAt: "2026-12-09T10:00:00.000Z",
    input: { presetId: "story-idea", values: { seed: "역", genre: "" }, language: "ko" },
    content: "기록 원문", provider: "user", model: "recorded-model",
  };
  const { session, rerender, onApply, complete } = show(seed(), fixture({ isCurrent: () => current, readHistory: async () => [entry] }));
  const select = await screen.findByRole("button", { name: /recorded-model/u });
  fireEvent.click(select);
  expect(screen.getByRole("button", { name: "현재 대본에 사용" }).hasAttribute("disabled")).toBe(false);
  rerender({ ...session, storyText: "다른 시점의 대본" });
  current = false;
  fireEvent.click(select);
  const preview = screen.getByRole("button", { name: "현재 대본에 사용" });
  expect(preview.hasAttribute("disabled")).toBe(true);
  fireEvent.click(preview);
  expect(screen.queryByRole("region", { name: "대본 반영 미리보기" })).toBeNull();
  expect(onApply).not.toHaveBeenCalled();
  expect(complete).not.toHaveBeenCalled();
});

it.each(["script", "scene", "document"])("생성 중 %s 변경에는 늦은 결과를 적용하지 않고 기록에서 다시 검토한다", async field => {
  let finish: ((value: typeof response) => void) | undefined;
  const complete = vi.fn<StoryToolRunnerDependencies["complete"]>(() => new Promise(resolve => { finish = resolve; }));
  const { session, onApply, rerender } = show(seed(), fixture({ complete }));
  fireEvent.click(screen.getByRole("button", { name: "초안 생성" }));
  const changed = field === "script" ? { ...session, storyText: "새로 고친 대본" } : field === "scene" ? { ...session, scenes: [] } : { ...session, id: "other-script" };
  rerender(changed);
  await act(async () => finish?.(response));
  expect((await screen.findByRole("button", { name: "현재 대본에 사용" })).hasAttribute("disabled")).toBe(true);
  expect(onApply).not.toHaveBeenCalled();
  const history = screen.getByRole("region", { name: "최근 생성 기록 10개" });
  fireEvent.click(within(history).getAllByRole("button")[0] ?? history);
  fireEvent.click(screen.getByRole("button", { name: "현재 대본에 사용" }));
  fireEvent.click(screen.getByRole("button", { name: "뒤에 추가" }));
  expect(onApply).toHaveBeenCalledWith(changed, `${changed.storyText}\n\n${response.data.content}`);
  expect(complete).toHaveBeenCalledOnce();
});

it.each(["account", "generation", "token"])("미리보기 뒤 인증 %s 변경은 교체·추가를 막는다", async field => {
  const { onApply } = show(); await generateAndPreview();
  act(() => useApp.setState(field === "account" ? { userId: "writer-b" } : field === "generation" ? { authGeneration: 2 } : { sessionToken: "fixture-renewed" }));
  fireEvent.click(screen.getByRole("button", { name: "대본 교체" }));
  fireEvent.click(screen.getByRole("button", { name: "뒤에 추가" }));
  expect(onApply).not.toHaveBeenCalled();
});

it("합친 원고 12,000자 초과와 정본 변경 거절은 미리보기·생성 원문을 보존한다", async () => {
  const session = { ...seed(), storyText: "가".repeat(11_999) }; const onApply = vi.fn().mockReturnValue(false);
  const { runner } = show(session, fixture(), onApply); await generateAndPreview();
  fireEvent.click(screen.getByRole("button", { name: "뒤에 추가" }));
  expect(screen.getByRole("alert").textContent).toContain("12,000"); expect(onApply).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "대본 교체" }));
  expect(screen.getByRole("alert").textContent).toContain("대본이 바뀌었어요");
  expect(screen.getByRole("region", { name: "대본 반영 미리보기" })).toBeTruthy();
  expect(runner.getSnapshot().result?.content).toBe(response.data.content);
  expect(runner.getSnapshot().draftText).toBe(response.data.content);
  expect((screen.getByLabelText("생성 원문 · 편집 가능") as HTMLTextAreaElement).value).toBe(response.data.content.replaceAll("\r\n", "\n"));
});

it("기록 저장 실패의 저장만 재시도는 모델을 다시 실행하지 않는다", async () => {
  const appendHistory = vi.fn<StoryToolRunnerDependencies["appendHistory"]>().mockRejectedValueOnce(new StoryToolHistoryError("unavailable")).mockImplementation(async entry => [entry]);
  const { complete, onApply } = show(seed(), fixture({ appendHistory })); await generateAndPreview();
  fireEvent.click(screen.getByRole("button", { name: "기록 저장만 다시 시도" }));
  await waitFor(() => expect(appendHistory).toHaveBeenCalledTimes(2));
  expect(complete).toHaveBeenCalledOnce(); expect(onApply).not.toHaveBeenCalled();
});

it("취소한 생성의 늦은 성공을 미리보기나 현재 대본에 반영하지 않는다", async () => {
  let finish: ((value: typeof response) => void) | undefined;
  const complete = vi.fn<StoryToolRunnerDependencies["complete"]>(() => new Promise(resolve => { finish = resolve; }));
  const { onApply, runner } = show(seed(), fixture({ complete }));
  fireEvent.click(screen.getByRole("button", { name: "초안 생성" }));
  fireEvent.click(screen.getByRole("button", { name: "생성 취소" }));
  await act(async () => finish?.(response));
  expect(complete.mock.calls[0]?.[2].aborted).toBe(true);
  expect(screen.queryByRole("button", { name: "현재 대본에 사용" })).toBeNull();
  expect(runner.getSnapshot().history).toHaveLength(0); expect(onApply).not.toHaveBeenCalled();
});

it("미리보기 뒤 생성 원문을 편집하면 이전 텍스트를 적용하지 않는다", async () => {
  const { onApply } = show(); await generateAndPreview();
  fireEvent.change(screen.getByLabelText("생성 원문 · 편집 가능"), { target: { value: "고친 결과" } });
  expect(screen.getByRole("button", { name: "뒤에 추가" }).hasAttribute("disabled")).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "뒤에 추가" })); expect(onApply).not.toHaveBeenCalled();
});
