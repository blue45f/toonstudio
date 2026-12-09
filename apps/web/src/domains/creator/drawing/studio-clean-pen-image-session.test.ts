import { describe, expect, it, vi } from "vitest";
import type { El } from "../studio-element-model";
import { studioCleanPenImageAdmission, type StudioCleanPenImageContext, type StudioCleanPenImageTarget } from "./studio-clean-pen-image-plan";
import { StudioCleanPenImageSession, type StudioCleanPenImageEditState } from "./studio-clean-pen-image-session";
import { StudioCleanPenImageRenderError } from "./studio-clean-pen-image-render";
import type { StudioCleanPenImageSource, StudioCleanPenImageStroke } from "./studio-clean-pen-image-strokes";
import { cleanPenImageContext, CLEAN_PEN_TEST_PNG, CLEAN_PEN_TEST_RESULT, CLEAN_PEN_TEST_STROKE } from "./studio-clean-pen-image-test-fixture";

function deferred<T>() {
  let resolve = (_value: T): void => { throw new Error("Deferred resolver unavailable."); };
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve: (value: T) => resolve(value) };
}

function harness() {
  const fixture = cleanPenImageContext(); let context = fixture.context;
  const admission = studioCleanPenImageAdmission(context);
  if (admission.status !== "ready") throw new Error("Invalid test basis.");
  const prepared: StudioCleanPenImageSource = { src: CLEAN_PEN_TEST_PNG, width: 721, height: 83 };
  const prepare = vi.fn(async (_layer: StudioCleanPenImageTarget, _workId: string | null | undefined, _signal: AbortSignal) => prepared);
  const render = vi.fn(async (_source: StudioCleanPenImageSource, _strokes: readonly StudioCleanPenImageStroke[], _signal: AbortSignal) => CLEAN_PEN_TEST_RESULT);
  const publish = vi.fn((_state: StudioCleanPenImageEditState) => {});
  const commit = vi.fn((_elements: El[]) => true); const applied = vi.fn((_id: string) => {});
  const session = new StudioCleanPenImageSession(admission.basis, {
    context: () => context, prepare, render, publish, commit, applied, createId: () => "cleaned",
  });
  return { session, prepare, render, publish, commit, applied, prepared, source: fixture.source,
    context: () => context, setContext: (next: StudioCleanPenImageContext) => { context = next; } };
}

describe("선 정리 대화상자의 문서·비동기·undo 경계", () => {
  it("미리보기와 로컬 획 되돌리기는 문서를 바꾸지 않고, 확인한 최종 결과만 한 번 commit한다", async () => {
    const h = harness(); const before = JSON.stringify(h.context());
    await h.session.start();
    await h.session.addStroke(CLEAN_PEN_TEST_STROKE);
    await h.session.addStroke({ ...CLEAN_PEN_TEST_STROKE, points: [20, 30, 40, 30] });
    expect(h.render.mock.calls[1]?.[1]).toHaveLength(2);
    await h.session.undoStroke();
    expect(h.session.state.strokes).toHaveLength(1);
    expect(h.commit).not.toHaveBeenCalled(); expect(JSON.stringify(h.context())).toBe(before);
    expect(h.session.apply(CLEAN_PEN_TEST_PNG, "Cleaned")).toBe(false);
    expect(h.session.apply(CLEAN_PEN_TEST_RESULT, "Cleaned")).toBe(true);
    expect(h.commit).toHaveBeenCalledOnce(); expect(h.applied).toHaveBeenCalledExactlyOnceWith("cleaned");
    expect(h.commit.mock.calls[0]?.[0].map(element => element.id)).toEqual(["source", "cleaned", "other"]);
    expect(h.commit.mock.calls[0]?.[0][0]).toMatchObject({ id: "source", hidden: true, src: CLEAN_PEN_TEST_PNG });
    expect(h.session.apply(CLEAN_PEN_TEST_RESULT, "Again")).toBe(false);
    expect(h.commit).toHaveBeenCalledOnce();
  });
  it("원본 준비만 끝난 상태는 적용하지 않으며 reset도 문서를 건드리지 않는다", async () => {
    const h = harness(); await h.session.start();
    expect(h.session.apply(CLEAN_PEN_TEST_PNG, "Empty")).toBe(false);
    await h.session.addStroke(CLEAN_PEN_TEST_STROKE); await h.session.reset();
    expect(h.session.state).toMatchObject({ phase: "ready", preview: CLEAN_PEN_TEST_PNG, strokes: [] });
    expect(h.session.apply(CLEAN_PEN_TEST_PNG, "Reset")).toBe(false);
    expect(h.commit).not.toHaveBeenCalled();
  });
  it("닫힌 뒤 늦은 원본 준비 결과를 버리고 획/commit을 재개하지 않는다", async () => {
    const h = harness(); const delayed = deferred<StudioCleanPenImageSource>();
    h.prepare.mockImplementationOnce(() => delayed.promise);
    const pending = h.session.start(); h.session.close();
    const calls = h.publish.mock.calls.length;
    expect(h.prepare.mock.calls[0]?.[2].aborted).toBe(true);
    delayed.resolve(h.prepared); await pending;
    expect(h.publish).toHaveBeenCalledTimes(calls);
    await h.session.addStroke(CLEAN_PEN_TEST_STROKE);
    expect(h.render).not.toHaveBeenCalled(); expect(h.commit).not.toHaveBeenCalled();
  });
  const changes: ReadonlyArray<readonly [string, (context: StudioCleanPenImageContext) => StudioCleanPenImageContext]> = [
    ["문서/페이지", context => ({ ...context, key: "work/other-page/image" })],
    ["선택", context => ({ ...context, selectedId: "other" })],
    ["원고 revision", context => ({ ...context, elements: [...context.elements] })],
    ["그룹 revision", context => ({ ...context, groups: [...context.groups] })],
    ["asset 소유 작품", context => ({ ...context, sourceWorkId: "work-b" })],
    ["검토/협업 권한", context => ({ ...context, blocked: true })],
  ];
  it.each(changes)("%s 변경 시 진행 중 렌더를 취소하고 늦은 PNG를 적용하지 않는다", async (_name, change) => {
    const h = harness(); await h.session.start(); const delayed = deferred<string>();
    h.render.mockImplementationOnce(() => delayed.promise);
    const pending = h.session.addStroke(CLEAN_PEN_TEST_STROKE);
    h.setContext(change(h.context())); expect(h.session.revalidate()).toBe(false);
    expect(h.render.mock.calls[0]?.[2].aborted).toBe(true);
    delayed.resolve(CLEAN_PEN_TEST_RESULT); await pending;
    expect(h.session.state.phase).toBe("stale");
    expect(h.session.apply(CLEAN_PEN_TEST_RESULT, "Stale")).toBe(false);
    expect(h.commit).not.toHaveBeenCalled(); expect(h.applied).not.toHaveBeenCalled();
  });
  it("취소 검사를 무시한 renderer가 끝나도 원본 src 변경을 다시 검사한다", async () => {
    const h = harness(); await h.session.start(); const delayed = deferred<string>();
    h.render.mockImplementationOnce(() => delayed.promise);
    const pending = h.session.addStroke(CLEAN_PEN_TEST_STROKE);
    h.source.src = CLEAN_PEN_TEST_RESULT;
    delayed.resolve(CLEAN_PEN_TEST_RESULT); await pending;
    expect(h.session.state.phase).toBe("stale"); expect(h.commit).not.toHaveBeenCalled();
  });
  it("실패한 PNG 요청만 명시적으로 재시도하며 pointer 배열을 요청별로 고정한다", async () => {
    const h = harness(); await h.session.start(); h.render.mockRejectedValueOnce(new Error("failed"));
    const points = [1, 2, 3, 4]; const pending = h.session.addStroke({ ...CLEAN_PEN_TEST_STROKE, points });
    points[0] = 99; await pending;
    expect(h.session.state).toMatchObject({ phase: "error", strokes: [], issue: "unavailable" });
    expect(h.render.mock.calls[0]?.[1][0]?.points).toEqual([1, 2, 3, 4]);
    await h.session.retry();
    expect(h.render).toHaveBeenCalledTimes(2); expect(h.session.state.strokes).toHaveLength(1);
    expect(h.commit).not.toHaveBeenCalled();
  });
  it("native 크기 제한과 commit 거부를 구분하고 자동 재적용하지 않는다", async () => {
    const h = harness(); h.prepare.mockRejectedValueOnce(new StudioCleanPenImageRenderError("native-size-limit"));
    await h.session.start(); expect(h.session.state.issue).toBe("size");
    await h.session.retry(); await h.session.addStroke(CLEAN_PEN_TEST_STROKE);
    h.commit.mockReturnValueOnce(false);
    expect(h.session.apply(CLEAN_PEN_TEST_RESULT, "Refused")).toBe(false);
    expect(h.session.state).toMatchObject({ phase: "ready", issue: "commitRefused" });
    expect(h.commit).toHaveBeenCalledOnce(); expect(h.applied).not.toHaveBeenCalled();
  });
});
