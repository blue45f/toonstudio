// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { emitSession, getAuthSessionRevision } from "@/domains/auth/public/session/auth-session-state";
import { saveStudioFalApiKey } from "../ai/studio-lora-fal";
import { createInitialWorkbenchState } from "../generative/layered-stage-canvas-engine";
import { ILLUSTRATION_FAL_RECEIPTS_CHANGED_EVENT, illustrationFalReceiptKey } from "./illustration-fal-queue";
import type { IllustrationFalCancelResult, IllustrationFalQueryResult, IllustrationFalReceiptRow } from "./illustration-fal-recovery";
import { connectTrainedModelAccount, TRAINED_PNG_DATA_URL } from "./illustration-trained-models.test-fixtures";
import { useIllustrationFalRequests, type IllustrationFalRequestsProps } from "./use-illustration-fal-requests";

const calls = vi.hoisted(() => ({
  recover: vi.fn<IllustrationFalRequestsProps["onRecover"]>(),
  cancel: vi.fn<typeof import("./illustration-fal-recovery").cancelIllustrationFalReceipt>(),
}));
vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({ useBilingual: () => (ko: string) => ko }));
vi.mock("./illustration-fal-recovery", async (importOriginal) => ({
  ...await importOriginal<typeof import("./illustration-fal-recovery")>(), cancelIllustrationFalReceipt: calls.cancel,
}));

let accountScope = "";
function props(): IllustrationFalRequestsProps {
  return { actorId: "actor-a", document: createInitialWorkbenchState(2, 2), documentIdentity: "document-a", revision: 0,
    region: { kind: "rect", x: 0, y: 0, width: 2, height: 2 }, locked: false, onRecover: calls.recover };
}
function seed(operationId = "operation-one", changes: Partial<IllustrationFalReceiptRow> = {}): IllustrationFalReceiptRow {
  const row: IllustrationFalReceiptRow = { actorId: "actor-a", accountScope, operationId, modelId: "fal-ai/flux-lora",
    state: "submitted", requestId: "request-" + operationId, access: "current", ...changes };
  localStorage.setItem(illustrationFalReceiptKey(row), JSON.stringify({ ...row,
    version: row.accountScope === null ? 1 : 2, fingerprint: "a".repeat(64) }));
  return row;
}
function notify() { window.dispatchEvent(new CustomEvent(ILLUSTRATION_FAL_RECEIPTS_CHANGED_EVENT, { detail: { actorId: "actor-a" } })); }
function completed(receipt = seed()): IllustrationFalQueryResult {
  return { state: "completed", assertReceiptCurrent: vi.fn(), receipt, result: { dataUrl: TRAINED_PNG_DATA_URL, width: 1, height: 1, model: receipt.modelId } };
}
function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  let reject: (error: Error) => void = () => undefined;
  const promise = new Promise<T>((accept, refuse) => { resolve = accept; reject = refuse; });
  return { promise, resolve, reject };
}

beforeEach(() => {
  localStorage.clear(); sessionStorage.clear(); vi.resetAllMocks();
  accountScope = connectTrainedModelAccount();
  vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("이 UI 검사에서 네트워크 호출 금지"); }));
  calls.recover.mockImplementation(async () => completed());
  calls.cancel.mockImplementation(async () => ({ state: "requested", receipt: seed() }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("접수된 fal 작업의 수동 조회와 화면 수명", () => {
  it("재마운트는 현재 계정 원장만 읽으며 자동 조회·취소·새 제출을 하지 않는다", () => {
    seed(); seed("other-actor", { actorId: "actor-b" });
    const initial = props();
    const first = renderHook(() => useIllustrationFalRequests(initial));
    expect(first.result.current.rows.map((row) => row.operationId)).toEqual(["operation-one"]);
    first.unmount();
    const second = renderHook(() => useIllustrationFalRequests(initial));
    expect(second.result.current.rows).toHaveLength(1);
    expect(calls.recover).not.toHaveBeenCalled();
    expect(calls.cancel).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });

  it("키가 없는 mount 이후 키 연결과 A→B→A 이벤트가 렌더 스냅샷을 갱신한다", () => {
    seed(); saveStudioFalApiKey(sessionStorage, "");
    const initial = props(); const hook = renderHook(() => useIllustrationFalRequests(initial));
    expect(hook.result.current.ready).toBe(false);
    act(() => { connectTrainedModelAccount(); });
    expect(hook.result.current.ready).toBe(true);
    expect(hook.result.current.rows[0]?.access).toBe("current");
    act(() => { connectTrainedModelAccount("actor-a", "test-only-second-key"); });
    expect(hook.result.current.rows[0]?.access).toBe("different-scope");
    act(() => { connectTrainedModelAccount(); });
    expect(hook.result.current.rows[0]?.access).toBe("current");
    expect(calls.recover).not.toHaveBeenCalled();
  });

  it("다른 키·소유권 없는 구형 기록·요청 ID 없는 기록은 네트워크 없이 거절한다", async () => {
    seed("other-key", { accountScope: "fal:" + "b".repeat(64) });
    seed("legacy", { accountScope: null });
    seed("unknown", { requestId: undefined, state: "submission-unknown" });
    const initial = props(); const hook = renderHook(() => useIllustrationFalRequests(initial));
    expect(hook.result.current.rows).toHaveLength(3);
    await act(async () => { for (const id of ["other-key", "legacy", "unknown"]) {
      await hook.result.current.query(id); await hook.result.current.cancelProvider(id);
    } });
    expect(calls.recover).not.toHaveBeenCalled(); expect(calls.cancel).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });

  it("수동 조회는 저장된 operation과 현재 scope를 한 번 전달하고 완료만 미리보기 안내로 표시한다", async () => {
    const row = seed();
    calls.recover.mockResolvedValueOnce({ state: "queued", receipt: row });
    const initial = props();
    const hook = renderHook(() => useIllustrationFalRequests(initial));
    await act(async () => { await hook.result.current.query(row.operationId); });
    expect(calls.recover).toHaveBeenCalledWith({ actorId: "actor-a", accountScope, signal: expect.any(AbortSignal) }, row.operationId, "복구한 fal 생성 결과");
    expect(hook.result.current.notice).toContain("대기열");
    expect(hook.result.current.notice ?? "").not.toContain("미리보기에 열었어요");
    await act(async () => { await hook.result.current.query(row.operationId); });
    expect(hook.result.current.notice).toContain("미리보기에 열었어요");
    expect(calls.cancel).not.toHaveBeenCalled(); expect(fetch).not.toHaveBeenCalled();
  });

  it("동일 tick의 이중 조회와 조회 중 원격 취소 클릭을 하나의 요청으로 직렬화한다", async () => {
    seed(); const wait = deferred<IllustrationFalQueryResult>(); calls.recover.mockReturnValueOnce(wait.promise);
    const initial = props(); const hook = renderHook(() => useIllustrationFalRequests(initial));
    let pending = Promise.resolve();
    act(() => { pending = hook.result.current.query("operation-one"); void hook.result.current.query("operation-one"); void hook.result.current.cancelProvider("operation-one"); });
    expect(calls.recover).toHaveBeenCalledOnce(); expect(calls.cancel).not.toHaveBeenCalled();
    expect(hook.result.current.busy).toBe(true);
    await act(async () => { wait.resolve(completed()); await pending; });
    expect(hook.result.current.busy).toBe(false);
  });

  it("자신의 busy로 부모가 잠겨도 이미 시작한 조회를 중단하지 않는다", async () => {
    seed(); const wait = deferred<IllustrationFalQueryResult>(); calls.recover.mockReturnValueOnce(wait.promise);
    const initial = props(); const hook = renderHook((input) => useIllustrationFalRequests(input), { initialProps: initial });
    let pending = Promise.resolve(); act(() => { pending = hook.result.current.query("operation-one"); });
    hook.rerender({ ...initial, locked: true });
    expect(calls.recover.mock.calls[0]?.[0].signal?.aborted).toBe(false);
    await act(async () => { wait.resolve(completed()); await pending; });
    expect(hook.result.current.notice).toContain("미리보기");
    expect(hook.result.current.busy).toBe(false);
  });

  it.each(["actor", "key", "document", "identity", "revision", "region"] as const)("%s 왕복 전환은 늦은 조회 완료를 영구 무효화한다", async (change) => {
    seed(); const wait = deferred<IllustrationFalQueryResult>(); calls.recover.mockReturnValueOnce(wait.promise);
    const initial = props(); const hook = renderHook((input) => useIllustrationFalRequests(input), { initialProps: initial });
    let pending = Promise.resolve(); act(() => { pending = hook.result.current.query("operation-one"); });
    const signal = calls.recover.mock.calls[0]?.[0].signal;
    if (change === "actor" || change === "key") {
      act(() => { connectTrainedModelAccount(change === "actor" ? "actor-b" : "actor-a", "test-only-second-key"); });
      act(() => { connectTrainedModelAccount(); });
    } else {
      hook.rerender({ ...initial, ...(change === "document" ? { document: { ...initial.document, documentId: "other-document" } }
        : change === "identity" ? { documentIdentity: "other-identity" } : change === "revision" ? { revision: 1 }
          : { region: { ...initial.region, x: 1 } }) });
      hook.rerender(initial);
    }
    expect(signal?.aborted).toBe(true);
    await act(async () => { wait.resolve(completed()); await pending; });
    expect(hook.result.current.notice ?? "").not.toContain("미리보기에 열었어요");
    expect(hook.result.current.busy).toBe(false);
    expect(hook.result.current.error).toBeNull();
  });

  it("대기 중단은 원격 취소가 아니며 늦은 실패가 다음 조회 결과를 덮지 않는다", async () => {
    seed(); const wait = deferred<IllustrationFalQueryResult>(); calls.recover.mockReturnValueOnce(wait.promise);
    const initial = props(); const hook = renderHook(() => useIllustrationFalRequests(initial));
    let pending = Promise.resolve(); act(() => { pending = hook.result.current.query("operation-one"); });
    act(() => { hook.result.current.stopWaiting(); });
    expect(hook.result.current.notice).toContain("과금은 취소되지 않아요");
    expect(calls.recover.mock.calls[0]?.[0].signal?.aborted).toBe(true);
    expect(calls.cancel).not.toHaveBeenCalled();
    await act(async () => { await hook.result.current.query("operation-one"); });
    const current = hook.result.current.notice;
    await act(async () => { wait.reject(new Error("이전 실패")); await pending; });
    expect(hook.result.current.notice).toBe(current); expect(hook.result.current.error).toBeNull();
  });

  it.each(["requested", "cancelled", "completed", "not-found"] as const)("명시적 제공자 취소의 %s 결과를 구별한다", async (state) => {
    const row = seed(); calls.cancel.mockResolvedValueOnce({ state, receipt: row });
    const initial = props(); const hook = renderHook(() => useIllustrationFalRequests(initial));
    await act(async () => { await hook.result.current.cancelProvider(row.operationId); });
    expect(calls.cancel).toHaveBeenCalledOnce(); expect(calls.recover).not.toHaveBeenCalled();
    expect(hook.result.current.notice).toContain(state === "requested" ? "취소 완료는 아직 확인되지 않았어요" : state === "cancelled" ? "취소가 확인됐어요"
      : state === "completed" ? "이미 완료된 작업" : "요청을 찾지 못했어요");
  });

  it.each(["requestId", "modelId"] as const)("화면을 그린 뒤 %s가 바뀌면 교체된 요청을 원격 취소하지 않는다", async (field) => {
    const row = seed(); const initial = props(); const hook = renderHook(() => useIllustrationFalRequests(initial));
    seed(row.operationId, field === "requestId" ? { requestId: "different-request" } : { modelId: "fal-ai/flux-lora/image-to-image" });
    await act(async () => { await hook.result.current.cancelProvider(row.operationId); });
    expect(calls.cancel).not.toHaveBeenCalled(); expect(fetch).not.toHaveBeenCalled();
    expect(hook.result.current.error).toContain("접수 기록이 바뀌었어요");
  });

  it("같은 계정으로 세션을 다시 열어도 이전 취소 응답은 새 화면에 반영하지 않는다", async () => {
    const row = seed(); const wait = deferred<IllustrationFalCancelResult>(); calls.cancel.mockReturnValueOnce(wait.promise);
    const initial = props(); const hook = renderHook(() => useIllustrationFalRequests(initial));
    const revision = getAuthSessionRevision();
    let pending = Promise.resolve(); act(() => { pending = hook.result.current.cancelProvider(row.operationId); });
    expect(calls.cancel).toHaveBeenCalledWith({ actorId: row.actorId, accountScope, sessionRevision: revision, signal: expect.any(AbortSignal) },
      expect.objectContaining({ operationId: row.operationId, requestId: row.requestId, modelId: row.modelId }));
    act(() => { emitSession({ user: { id: row.actorId }, token: null }); });
    expect(calls.cancel.mock.calls[0]?.[0].signal?.aborted).toBe(true);
    await act(async () => { wait.resolve({ state: "cancelled", receipt: row }); await pending; });
    expect(hook.result.current.busy).toBe(false);
    expect(hook.result.current.notice ?? "").not.toContain("취소가 확인됐어요");
  });

  it("취소 응답 대기 중단은 이미 전송한 원격 취소를 취소 완료로 표시하지 않는다", async () => {
    seed(); const wait = deferred<IllustrationFalCancelResult>(); calls.cancel.mockReturnValueOnce(wait.promise);
    const initial = props(); const hook = renderHook(() => useIllustrationFalRequests(initial));
    let pending = Promise.resolve(); act(() => { pending = hook.result.current.cancelProvider("operation-one"); });
    act(() => { hook.result.current.stopWaiting(); });
    expect(hook.result.current.notice).toContain("이미 보낸 취소 요청은 되돌리지 않아요");
    await act(async () => { wait.resolve({ state: "cancelled", receipt: seed() }); await pending; });
    expect(hook.result.current.notice).not.toContain("취소가 확인됐어요");
    expect(hook.result.current.busy).toBe(false);
  });

  it("원장 변경은 목록만 갱신하며 손상된 원문을 빈 목록이나 새 요청으로 대체하지 않는다", () => {
    const initial = props(); const hook = renderHook(() => useIllustrationFalRequests(initial));
    act(() => { seed(); notify(); });
    expect(hook.result.current.rows).toHaveLength(1);
    const key = illustrationFalReceiptKey({ actorId: "actor-a", operationId: "operation-one" });
    act(() => { localStorage.setItem(key, "broken receipt"); notify(); });
    expect(hook.result.current.error).toContain("기록");
    expect(localStorage.getItem(key)).toBe("broken receipt");
    expect(calls.recover).not.toHaveBeenCalled(); expect(calls.cancel).not.toHaveBeenCalled(); expect(fetch).not.toHaveBeenCalled();
  });

  it("언마운트는 조회 신호를 중단하고 늦은 완료를 화면에 전달하지 않는다", async () => {
    seed(); const wait = deferred<IllustrationFalQueryResult>(); calls.recover.mockReturnValueOnce(wait.promise);
    const initial = props(); const hook = renderHook(() => useIllustrationFalRequests(initial));
    let pending = Promise.resolve(); act(() => { pending = hook.result.current.query("operation-one"); });
    hook.unmount(); expect(calls.recover.mock.calls[0]?.[0].signal?.aborted).toBe(true);
    wait.resolve(completed()); await pending;
    expect(calls.cancel).not.toHaveBeenCalled();
  });
});
