// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useApp } from "@/shared/lib/store";
import "../planning/__tests__/planning-device-database";
import { StudioComicDerivedSessionPanel } from "./StudioComicDerivedSessionPanel";
import { persistStudioComicDerivedDraft } from "./studio-comic-derived-draft";
import { StudioDirectorDraftSync } from "./studio-director-draft-sync";
import { createStudioAiComicDirectorSession } from "./studio-ai-comic-director-session";
import { readDirectorDeviceDraft } from "./studio-director-device-draft";
import { layoutScenarioPanels } from "../workspace/scenario-layout";

const source = createStudioAiComicDirectorSession({ id: "source", title: "첫 회차", storyText: "원문" });
beforeEach(() => useApp.setState({ userId: null, sessionToken: null, authGeneration: 0 }));
afterEach(() => { cleanup(); vi.restoreAllMocks(); localStorage.clear(); });

function setup(write = vi.fn(async () => {})) {
  const draft = new StudioDirectorDraftSync(source, null, write);
  const opened = vi.fn();
  const onCreate = vi.fn(async (derive: Parameters<typeof persistStudioComicDerivedDraft>[0]["derive"]) => {
    const next = await persistStudioComicDerivedDraft({ draft, actorId: null, isMounted: () => true, derive });
    opened(next);
  });
  render(<StudioComicDerivedSessionPanel session={source} onCreate={onCreate} />);
  fireEvent.click(screen.getByRole("button", { name: "다음 회차 시작" }));
  fireEvent.change(screen.getByLabelText("새 회차 제목"), { target: { value: "다음 회차" } });
  fireEvent.change(screen.getByLabelText("이전 회차 요약"), { target: { value: "문을 열었다" } });
  fireEvent.change(screen.getByLabelText("새 회차 원고"), { target: { value: "문 너머의 사람을 만난다" } });
  return { draft, opened, onCreate };
}

it("중복 클릭을 막고 원고와 새 세션의 저장이 끝난 뒤에만 연다", async () => {
  let release = () => {};
  const gate = new Promise<void>(resolve => { release = resolve; });
  const state = setup(vi.fn(() => gate));
  const submit = screen.getByRole("button", { name: "새 초안 저장하고 열기" });
  fireEvent.click(submit); fireEvent.click(submit);
  expect(state.onCreate).toHaveBeenCalledTimes(1);
  expect(state.opened).not.toHaveBeenCalled();
  await act(async () => { release(); });
  await waitFor(() => expect(state.opened).toHaveBeenCalledTimes(1));
  const saved = state.opened.mock.calls[0]?.[0];
  expect(saved.id).not.toBe(source.id);
  expect((await readDirectorDeviceDraft(saved.id)).session).toMatchObject({ storyText: "문 너머의 사람을 만난다", previousEpisodeContext: { recap: "문을 열었다" }, scenes: [], approval: null });
  expect(state.draft.current).toBe(source);
});

it("12,000자가 넘는 새 원고를 보존하고 저장과 이동을 하지 않는다", async () => {
  const state = setup();
  const value = "가".repeat(12_001);
  fireEvent.change(screen.getByLabelText("새 회차 원고"), { target: { value } });
  fireEvent.click(screen.getByRole("button", { name: "새 초안 저장하고 열기" }));
  await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("12,000"));
  expect((screen.getByLabelText("새 회차 원고") as HTMLTextAreaElement).value).toBe(value);
  expect(state.opened).not.toHaveBeenCalled();
});

it("원본 저장 실패 뒤 입력을 유지하고 같은 입력으로 재시도할 수 있다", async () => {
  const write = vi.fn(async () => {}).mockRejectedValueOnce(new Error("quota"));
  const state = setup(write);
  fireEvent.click(screen.getByRole("button", { name: "새 초안 저장하고 열기" }));
  await screen.findByRole("alert");
  expect(state.opened).not.toHaveBeenCalled();
  expect((screen.getByLabelText("새 회차 원고") as HTMLTextAreaElement).value).toBe("문 너머의 사람을 만난다");
  fireEvent.click(screen.getByRole("button", { name: "새 초안 저장하고 열기" }));
  await waitFor(() => expect(state.opened).toHaveBeenCalledOnce());
});

it("저장 대기 중 계정 변경 또는 원본 수정이 생기면 새 화면으로 이동하지 않는다", async () => {
  let release = () => {};
  const gate = new Promise<void>(resolve => { release = resolve; });
  const state = setup(vi.fn(() => gate));
  fireEvent.click(screen.getByRole("button", { name: "새 초안 저장하고 열기" }));
  await act(async () => { useApp.setState({ userId: "other" }); release(); });
  await screen.findByRole("alert");
  expect(state.opened).not.toHaveBeenCalled();
  expect(state.draft.current.storyText).toBe("원문");
});

it.each(["로그아웃 뒤 같은 계정", "토큰 갱신"])("%s도 이전 요청으로 새 초안을 만들지 않는다", async mode => {
  let release = () => {};
  const gate = new Promise<void>(resolve => { release = resolve; });
  const state = setup(vi.fn(() => gate));
  fireEvent.click(screen.getByRole("button", { name: "새 초안 저장하고 열기" }));
  await act(async () => {
    if (mode === "토큰 갱신") useApp.setState({ sessionToken: "test-session-replaced" });
    else { useApp.setState({ userId: "other", authGeneration: 1 }); useApp.setState({ userId: null, authGeneration: 2 }); }
    release();
  });
  await screen.findByRole("alert");
  expect(state.opened).not.toHaveBeenCalled();
});

it("마지막 컷으로 다음 회차 요약·상태·오프닝을 자동 채운다", () => {
  const withScenes = createStudioAiComicDirectorSession({
    id: "with-scenes",
    title: "첫 회차",
    storyText: "원문",
    scenes: layoutScenarioPanels([], 800, 1_280, [
      { summary: "문을 열자 바람이 불었다", imagePrompt: "어두운 문", dialogue: "민준: 누구세요?", continuity: { location: "구관 복도", time: "밤" } },
    ]).panels,
  });
  render(<StudioComicDerivedSessionPanel session={withScenes} onCreate={vi.fn(async () => {})} />);
  fireEvent.click(screen.getByRole("button", { name: "다음 회차 시작" }));
  fireEvent.click(screen.getByRole("button", { name: "마지막 컷으로 요약 자동 채우기" }));
  expect((screen.getByLabelText("이전 회차 요약") as HTMLTextAreaElement).value).toContain("문을 열자 바람이 불었다");
  expect((screen.getByLabelText("마지막 장면의 상태") as HTMLTextAreaElement).value).toContain("구관 복도");
  expect((screen.getByLabelText("다음 오프닝 제안") as HTMLTextAreaElement).value).toContain("구관 복도");
});
