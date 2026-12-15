import { describe, expect, it, vi } from "vitest";
import type { StudioServerAiCompletion, StudioServerAiResult } from "../workspace/server-ai-client";
import { StoryToolHistoryError, type StoryToolResult } from "./story-tool-history";
import { createStoryToolRunner, type StoryToolRunnerDependencies } from "./story-tool-runner";

const brief = { values: { seed: "비 오는 도서관" }, language: "ko" };
const response: StudioServerAiResult<StudioServerAiCompletion> = { ok: true, data: { content: "  생성한 원문\n민수: 여길 봐!  ", provider: "user", model: "real-provider-fixture", requestId: "request-1" } };
function deferred<T>() { let resolve!: (value: T) => void; let reject!: (error: unknown) => void; const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; }
function fixture(overrides: Partial<StoryToolRunnerDependencies> = {}) {
  const complete = vi.fn<StoryToolRunnerDependencies["complete"]>(async () => response);
  const appendHistory = vi.fn(async (entry: StoryToolResult) => [entry]);
  const createComposeHandoff = vi.fn<StoryToolRunnerDependencies["createComposeHandoff"]>(() => async () => "/studio/compose/new-id");
  let id = 0;
  const deps: StoryToolRunnerDependencies = {
    isCurrent: () => true, complete, appendHistory, createComposeHandoff,
    readHistory: async () => [], readLegacyHistory: async () => [], createId: () => `result-${++id}`, now: () => "2026-12-09T10:00:00.000Z", ...overrides,
  };
  return { runner: createStoryToolRunner(deps), complete, appendHistory, createComposeHandoff };
}

describe("집필 실제 실행과 독립 저장", () => {
  it("선택한 프리셋 프롬프트를 실제 완료 함수에 보내고 원문·provider·model을 보관한다", async () => {
    const { runner, complete, appendHistory } = fixture();
    await runner.run("fantasy-story-idea", brief);
    expect(complete).toHaveBeenCalledOnce();
    expect(complete.mock.calls[0]?.[0]).toContain("supernatural rule");
    expect(runner.getSnapshot()).toMatchObject({ phase: "complete", historySaved: true, draftText: "  생성한 원문\n민수: 여길 봐!  ", result: {
      provider: "user", model: "real-provider-fixture", requestId: "request-1", input: { presetId: "fantasy-story-idea" },
    } });
    expect(appendHistory).toHaveBeenCalledOnce();
  });

  it("필수 입력 실패는 제공자 호출 전에 멈춘다", async () => {
    const { runner, complete } = fixture();
    await runner.run("comic-script", { values: {}, language: "ko" });
    expect(complete).not.toHaveBeenCalled();
    expect(runner.getSnapshot().issues).toMatchObject([{ code: "required", fieldId: "premise" }]);
  });

  it("필드 상한 안이어도 최종 요청이 너무 길면 원문을 유지하고 제공자를 호출하지 않는다", async () => {
    const { runner, complete } = fixture();
    const values = { premise: "\u0000".repeat(4_000) };
    await runner.run("comic-script", { values, language: "ko" });
    expect(complete).not.toHaveBeenCalled();
    expect(values.premise).toHaveLength(4_000);
    expect(runner.getSnapshot()).toMatchObject({ phase: "error", error: { ko: expect.stringContaining("원문은 변경하지 않았어요") } });
  });

  it("빠른 이중 클릭을 단일 실행으로 묶고 취소 뒤 늦은 응답은 버린다", async () => {
    const pending = deferred<StudioServerAiResult<StudioServerAiCompletion>>();
    const complete = vi.fn((_system: string, _user: string, _signal: AbortSignal) => pending.promise);
    const { runner, appendHistory } = fixture({ complete });
    const first = runner.run("story-idea", brief);
    await runner.run("story-idea", brief);
    expect(complete).toHaveBeenCalledOnce();
    runner.cancel();
    expect(complete.mock.calls[0]?.[2].aborted).toBe(true);
    pending.resolve(response);
    await first;
    expect(runner.getSnapshot().result).toBeNull();
    expect(appendHistory).not.toHaveBeenCalled();
  });

  it("A→B→A의 이전 인증 세대 응답을 표시하거나 저장하지 않는다", async () => {
    let scope = { actor: "A", generation: 1, token: "one" };
    const initial = { ...scope };
    const pending = deferred<StudioServerAiResult<StudioServerAiCompletion>>();
    const { runner, appendHistory } = fixture({ complete: () => pending.promise,
      isCurrent: () => scope.actor === initial.actor && scope.generation === initial.generation && scope.token === initial.token });
    const run = runner.run("story-idea", brief);
    scope = { actor: "B", generation: 2, token: "two" };
    scope = { actor: "A", generation: 3, token: "three" };
    pending.resolve(response);
    await run;
    expect(runner.getSnapshot().result).toBeNull();
    expect(appendHistory).not.toHaveBeenCalled();
  });

  it("기록 저장 실패에도 생성 성공과 원문을 유지하고 저장만 재시도한다", async () => {
    const appendHistory = vi.fn<(entry: StoryToolResult) => Promise<readonly StoryToolResult[]>>()
      .mockRejectedValueOnce(new StoryToolHistoryError("unavailable"))
      .mockImplementation(async (entry) => [entry]);
    const { runner, complete } = fixture({ appendHistory });
    await runner.run("story-idea", brief);
    expect(runner.getSnapshot()).toMatchObject({ phase: "complete", historySaved: false, result: { content: "  생성한 원문\n민수: 여길 봐!  " } });
    expect(runner.getSnapshot().historyError).not.toBeNull();
    await runner.retryHistorySave();
    expect(complete).toHaveBeenCalledOnce();
    expect(appendHistory).toHaveBeenCalledTimes(2);
    expect(runner.getSnapshot().historySaved).toBe(true);
  });

  it("편집한 문장은 코믹 인계에 쓰되 생성 원문과 최근 기록을 바꾸지 않는다", async () => {
    const { runner, createComposeHandoff } = fixture();
    await runner.run("story-idea", brief);
    runner.updateDraftText("작가가 고친 원고");
    expect(await runner.prepareCompose()).toBe("/studio/compose/new-id");
    expect(createComposeHandoff.mock.calls[0]?.[0]).toMatchObject({ content: "작가가 고친 원고" });
    expect(runner.getSnapshot().result?.content).toBe("  생성한 원문\n민수: 여길 봐!  ");
    expect(runner.getSnapshot().history[0]?.content).toBe("  생성한 원문\n민수: 여길 봐!  ");
  });

  it("코믹 저장 이중 클릭과 재시도는 같은 대본 저장 함수를 사용하고 모델을 다시 부르지 않는다", async () => {
    const pending = deferred<string>();
    const save = vi.fn<() => Promise<string>>().mockReturnValueOnce(pending.promise).mockResolvedValue("/studio/compose/same-id");
    const createComposeHandoff = vi.fn(() => save);
    const { runner, complete } = fixture({ createComposeHandoff });
    await runner.run("story-idea", brief);
    const first = runner.prepareCompose();
    expect(await runner.prepareCompose()).toBeNull();
    pending.reject(Error("기기 저장 실패"));
    expect(await first).toBeNull();
    expect(runner.getSnapshot().composeError?.ko).toBe("기기 저장 실패");
    expect(await runner.prepareCompose()).toBe("/studio/compose/same-id");
    expect(createComposeHandoff).toHaveBeenCalledOnce();
    expect(complete).toHaveBeenCalledOnce();
    expect(save).toHaveBeenCalledTimes(2);
  });

  it("코믹 저장 후 계정이 바뀌면 이전 계정의 이동 주소를 반환하지 않는다", async () => {
    let current = true;
    const pending = deferred<string>();
    const { runner } = fixture({ isCurrent: () => current, createComposeHandoff: () => () => pending.promise });
    await runner.run("story-idea", brief);
    const handoff = runner.prepareCompose();
    current = false;
    pending.resolve("/studio/compose/old-account");
    expect(await handoff).toBeNull();
  });

  it("늦은 초기 읽기가 새 생성 이후의 기록을 덮어쓰지 않는다", async () => {
    const pending = deferred<readonly StoryToolResult[]>();
    const { runner } = fixture({ readHistory: () => pending.promise });
    const reading = runner.loadHistory();
    await runner.run("story-idea", brief);
    pending.resolve([]);
    await reading;
    expect(runner.getSnapshot().history).toHaveLength(1);
    expect(runner.getSnapshot().historySaved).toBe(true);
  });

  it("다음 생성 실패 때 앞서 성공한 결과는 그대로 남긴다", async () => {
    const complete = vi.fn<StoryToolRunnerDependencies["complete"]>()
      .mockResolvedValueOnce(response).mockResolvedValueOnce({ ok: false, code: "login_required", error: "로그인이 필요해요." });
    const { runner } = fixture({ complete });
    await runner.run("story-idea", brief);
    await runner.run("story-idea", brief);
    expect(runner.getSnapshot()).toMatchObject({ phase: "error", error: { ko: "로그인이 필요해요." }, result: { id: "result-1" } });
  });

  it("StrictMode 재연결은 새 작업을 허용하되 정리 전 요청을 되살리지 않는다", async () => {
    const pending = deferred<StudioServerAiResult<StudioServerAiCompletion>>();
    const complete = vi.fn<StoryToolRunnerDependencies["complete"]>().mockReturnValueOnce(pending.promise).mockResolvedValueOnce(response);
    const { runner, appendHistory } = fixture({ complete });
    const old = runner.run("story-idea", brief);
    runner.dispose();
    runner.activate();
    await runner.run("story-idea", brief);
    pending.resolve(response);
    await old;
    expect(appendHistory).toHaveBeenCalledOnce();
    expect(runner.getSnapshot().result?.id).toBe("result-1");
  });
});
