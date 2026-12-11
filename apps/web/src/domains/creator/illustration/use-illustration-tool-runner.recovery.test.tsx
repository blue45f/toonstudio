// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createInitialWorkbenchState } from "../generative/layered-stage-canvas-engine";
import type { IllustrationFalQueryResult, IllustrationFalReceiptRow, IllustrationFalRecoveryScope } from "./illustration-fal-recovery";
import { DEFAULT_ILLUSTRATION_OPTIONS } from "./illustration-tool-catalog";
import { connectTrainedModelAccount, TRAINED_PNG_DATA_URL } from "./illustration-trained-models.test-fixtures";
import { useIllustrationToolRunner, type IllustrationRunnerProps } from "./use-illustration-tool-runner";

const calls = vi.hoisted(() => ({
  query: vi.fn<typeof import("./illustration-fal-recovery").queryIllustrationFalReceipt>(),
  cancel: vi.fn<typeof import("./illustration-fal-recovery").cancelIllustrationFalReceipt>(),
  generation: vi.fn<typeof import("./illustration-generation").runIllustrationGeneration>(),
  trained: vi.fn<typeof import("./illustration-trained-generation").runIllustrationTrainedGeneration>(),
  prepare: vi.fn<typeof import("./illustration-workbench-bridge").prepareIllustrationLayers>(),
  colors: vi.fn<typeof import("./illustration-color-layers").separateIllustrationColorResult>(),
}));
vi.mock("./illustration-fal-recovery", () => ({ queryIllustrationFalReceipt: calls.query, cancelIllustrationFalReceipt: calls.cancel }));
vi.mock("./illustration-generation", () => ({ runIllustrationGeneration: calls.generation }));
vi.mock("./illustration-trained-generation", () => ({ runIllustrationTrainedGeneration: calls.trained }));
vi.mock("./illustration-color-layers", () => ({ separateIllustrationColorResult: calls.colors }));
vi.mock("./illustration-workbench-bridge", async (importOriginal) => ({
  ...await importOriginal<typeof import("./illustration-workbench-bridge")>(), prepareIllustrationLayers: calls.prepare,
}));

let accountScope = "";
function properties(): IllustrationRunnerProps {
  return { actorId: "actor-a", document: createInitialWorkbenchState(2, 2), documentIdentity: "document-a", revision: 0,
    region: { kind: "rect", x: 0, y: 0, width: 2, height: 2 }, onApply: vi.fn() };
}
function scope(): IllustrationFalRecoveryScope { return { actorId: "actor-a", accountScope }; }
function receipt(operationId = "operation-one"): IllustrationFalReceiptRow {
  return { ...scope(), operationId, requestId: "request-" + operationId, modelId: "fal-ai/flux-lora", state: "submitted", access: "current" };
}
function completed(operationId = "operation-one"): IllustrationFalQueryResult {
  return { state: "completed", assertReceiptCurrent: vi.fn(), receipt: receipt(operationId), result: { dataUrl: TRAINED_PNG_DATA_URL, width: 1, height: 1, model: "fal-ai/flux-lora" } };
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
  calls.query.mockImplementation(async (_scope, operationId) => completed(operationId));
  calls.prepare.mockResolvedValue(createInitialWorkbenchState(2, 2).layers);
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("fal 영수증 복구 결과의 현재 원고와 계정 경계", () => {
  it("GET 클릭 시 현재 원고를 캡처하고 원 도구·모델 정보를 발명하지 않은 한 장 PNG를 명시적 적용한다", async () => {
    const initial = properties();
    const hook = renderHook((input) => useIllustrationToolRunner(input), { initialProps: initial });
    const current = { ...initial, document: { ...initial.document, documentId: "document-b" }, documentIdentity: "document-b", revision: 4,
      region: { ...initial.region, x: 1, width: 1 } };
    hook.rerender(current);
    await act(async () => { await hook.result.current.recover(scope(), "operation-one"); });
    expect(calls.query).toHaveBeenCalledWith({ actorId: "actor-a", accountScope, signal: expect.any(AbortSignal) }, "operation-one");
    const preview = hook.result.current.preview;
    expect(preview?.label).toBe("복구한 fal 생성 결과");
    expect(preview?.target).toMatchObject({ actorId: "actor-a", accountScope, document: current.document,
      identity: "document-b", revision: 4, region: current.region, recoveredReceipt: true });
    expect(preview?.target.document).toBe(current.document);
    expect(preview?.target.region).not.toBe(current.region);
    expect(preview?.target.trainedModel).toBeUndefined();
    expect(preview?.sourceDataUrl).toBeUndefined();
    expect(preview?.result).toEqual({ model: "fal-ai/flux-lora", note: "복구한 fal 생성 결과", previewDataUrl: TRAINED_PNG_DATA_URL,
      layers: [{ name: "복구한 fal 생성 결과", dataUrl: TRAINED_PNG_DATA_URL, width: 1, height: 1, blendMode: "normal" }] });
    expect(current.onApply).not.toHaveBeenCalled(); expect(calls.prepare).not.toHaveBeenCalled();
    expect(calls.generation).not.toHaveBeenCalled(); expect(calls.trained).not.toHaveBeenCalled(); expect(calls.colors).not.toHaveBeenCalled();
    expect(hook.result.current.canRetry).toBe(false); expect(hook.result.current.stale).toBe(false);
    await act(async () => { await hook.result.current.apply(); });
    expect(calls.prepare).toHaveBeenCalledWith(current.document, preview?.result, current.region, "복구한 fal 생성 결과", expect.any(AbortSignal));
    expect(current.onApply).toHaveBeenCalledOnce(); expect(calls.query).toHaveBeenCalledOnce();
  });

  it.each(["queued", "running", "failed", "cancelled", "not-found"] as const)("%s 조회는 원고나 미리보기 이미지를 만들지 않는다", async (state) => {
    calls.query.mockResolvedValueOnce({ state, receipt: receipt() });
    const initial = properties(); const hook = renderHook(() => useIllustrationToolRunner(initial));
    await act(async () => { const result = await hook.result.current.recover(scope(), "operation-one"); expect(result?.state).toBe(state); });
    expect(hook.result.current.preview).toBeNull(); expect(hook.result.current.history).toEqual([]);
    expect(initial.onApply).not.toHaveBeenCalled(); expect(calls.prepare).not.toHaveBeenCalled();
  });

  it.each(["actor", "key", "document", "identity", "revision", "region"] as const)("조회 중 %s A→B→A도 늦은 완료를 복구하지 않는다", async (change) => {
    const pending = deferred<IllustrationFalQueryResult>(); calls.query.mockReturnValueOnce(pending.promise);
    const initial = properties(); const hook = renderHook((input) => useIllustrationToolRunner(input), { initialProps: initial });
    let work: Promise<IllustrationFalQueryResult | undefined> = Promise.resolve(undefined);
    act(() => { work = hook.result.current.recover(scope(), "operation-one"); });
    await waitFor(() => expect(calls.query).toHaveBeenCalledOnce());
    const signal = calls.query.mock.calls[0]?.[0].signal;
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
    await act(async () => { pending.resolve(completed()); expect(await work).toBeUndefined(); });
    expect(hook.result.current.preview).toBeNull(); expect(hook.result.current.history).toEqual([]);
    expect(hook.result.current.busy).toBe(false); expect(initial.onApply).not.toHaveBeenCalled();
  });

  it("완료 미리보기도 키 변경 후 제거하며 원래 키로 돌아와도 자동 복원·적용하지 않는다", async () => {
    const initial = properties(); const hook = renderHook(() => useIllustrationToolRunner(initial));
    await act(async () => { await hook.result.current.recover(scope(), "operation-one"); });
    expect(hook.result.current.preview).not.toBeNull();
    act(() => { connectTrainedModelAccount("actor-a", "test-only-second-key"); });
    act(() => { connectTrainedModelAccount(); });
    expect(hook.result.current.preview).toBeNull(); expect(hook.result.current.history).toEqual([]);
    await act(async () => { await hook.result.current.apply(); });
    expect(initial.onApply).not.toHaveBeenCalled(); expect(calls.query).toHaveBeenCalledOnce();
  });

  it.each(["key", "region", "document"] as const)("명시적 적용의 decode 중 %s 변경은 적용을 막는다", async (change) => {
    const initial = properties(); const wait = deferred<IllustrationRunnerProps["document"]["layers"]>(); calls.prepare.mockReturnValueOnce(wait.promise);
    const hook = renderHook((input) => useIllustrationToolRunner(input), { initialProps: initial });
    await act(async () => { await hook.result.current.recover(scope(), "operation-one"); });
    let applying = Promise.resolve(); act(() => { applying = hook.result.current.apply(); });
    if (change === "key") act(() => { connectTrainedModelAccount("actor-a", "test-only-second-key"); });
    else hook.rerender({ ...initial, ...(change === "region" ? { region: { ...initial.region, x: 1 } } : { document: { ...initial.document, documentId: "other-document" } }) });
    await act(async () => { wait.resolve(initial.document.layers); await applying; });
    expect(initial.onApply).not.toHaveBeenCalled(); expect(hook.result.current.busy).toBe(false);
  });

  it.each(["before-apply", "during-decode"] as const)("복구 영수증의 원문이 %s에 바뀌면 레이어를 적용하지 않는다", async (when) => {
    const input = properties(); const image = completed();
    if (image.state !== "completed") throw new Error("완료된 영수증을 준비하지 못했어요.");
    let changed = false;
    const assertReceiptCurrent = vi.fn(() => { if (changed) throw new Error("접수 기록이 바뀌었어요."); });
    calls.query.mockResolvedValueOnce({ ...image, assertReceiptCurrent });
    const hook = renderHook(() => useIllustrationToolRunner(input));
    await act(async () => { await hook.result.current.recover(scope(), "operation-one"); });
    expect(hook.result.current.preview?.target.assertReceiptCurrent).toBe(assertReceiptCurrent);
    const wait = deferred<IllustrationRunnerProps["document"]["layers"]>();
    calls.prepare.mockReturnValueOnce(wait.promise);
    changed = when === "before-apply";
    let applying = Promise.resolve(); act(() => { applying = hook.result.current.apply(); });
    if (when === "before-apply") expect(calls.prepare).not.toHaveBeenCalled();
    else expect(calls.prepare).toHaveBeenCalledOnce();
    changed = true;
    await act(async () => { wait.resolve(input.document.layers); await applying; });
    expect(input.onApply).not.toHaveBeenCalled(); expect(hook.result.current.error).toContain("접수 기록이 바뀌었어요");
  });

  it("조회 중 두 번째 조회·새 생성·적용은 호출되지 않으며 로컬 대기 중단은 원격 PUT를 보내지 않는다", async () => {
    const pending = deferred<IllustrationFalQueryResult>(); calls.query.mockReturnValueOnce(pending.promise);
    const initial = properties(); const hook = renderHook(() => useIllustrationToolRunner(initial));
    let work: Promise<IllustrationFalQueryResult | undefined> = Promise.resolve(undefined);
    act(() => { work = hook.result.current.recover(scope(), "operation-one"); });
    await waitFor(() => expect(calls.query).toHaveBeenCalledOnce());
    await act(async () => {
      await hook.result.current.recover(scope(), "operation-two");
      await hook.result.current.run({ tool: "text-image", options: DEFAULT_ILLUSTRATION_OPTIONS });
      await hook.result.current.apply();
    });
    expect(calls.query).toHaveBeenCalledOnce(); expect(calls.generation).not.toHaveBeenCalled(); expect(calls.prepare).not.toHaveBeenCalled();
    act(() => { hook.result.current.cancel(); });
    expect(calls.query.mock.calls[0]?.[0].signal?.aborted).toBe(true);
    expect(calls.cancel).not.toHaveBeenCalled(); expect(hook.result.current.error).toContain("과금은 취소되지 않아요");
    await act(async () => { pending.resolve(completed()); await work; });
    expect(hook.result.current.preview).toBeNull();
  });

  it("이전 중단된 응답은 이후의 복구 결과를 덮지 않는다", async () => {
    const pending = deferred<IllustrationFalQueryResult>(); calls.query.mockReturnValueOnce(pending.promise);
    const initial = properties(); const hook = renderHook(() => useIllustrationToolRunner(initial));
    let first: Promise<IllustrationFalQueryResult | undefined> = Promise.resolve(undefined);
    act(() => { first = hook.result.current.recover(scope(), "operation-one"); });
    await waitFor(() => expect(calls.query).toHaveBeenCalledOnce());
    act(() => { hook.result.current.reset(); });
    await act(async () => { await hook.result.current.recover(scope(), "operation-two"); });
    await act(async () => { pending.resolve(completed("operation-one")); await first; });
    expect(hook.result.current.preview?.id).toBe("operation-two"); expect(hook.result.current.history).toHaveLength(1);
    expect(hook.result.current.busy).toBe(false);
  });

  it("actor 또는 키 범위가 현재 연결과 다르면 조회하기 전에 거절한다", async () => {
    const initial = properties(); const hook = renderHook(() => useIllustrationToolRunner(initial));
    await act(async () => { await expect(hook.result.current.recover({ ...scope(), actorId: "actor-b" }, "operation-one")).rejects.toThrow("현재 계정"); });
    await act(async () => { await expect(hook.result.current.recover({ ...scope(), accountScope: "fal:" + "b".repeat(64) }, "operation-one")).rejects.toThrow("fal 키"); });
    expect(calls.query).not.toHaveBeenCalled(); expect(hook.result.current.busy).toBe(false);
    expect(hook.result.current.preview).toBeNull();
  });

  it("외부 대기 신호와 언마운트는 진행 중 GET를 중단하고 늦은 실패를 노출하지 않는다", async () => {
    const pending = deferred<IllustrationFalQueryResult>(); calls.query.mockReturnValueOnce(pending.promise);
    const input = properties(); const hook = renderHook(() => useIllustrationToolRunner(input)); const controller = new AbortController();
    let work: Promise<IllustrationFalQueryResult | undefined> = Promise.resolve(undefined);
    act(() => { work = hook.result.current.recover({ ...scope(), signal: controller.signal }, "operation-one"); });
    await waitFor(() => expect(calls.query).toHaveBeenCalledOnce());
    act(() => { controller.abort(); });
    expect(calls.query.mock.calls[0]?.[0].signal?.aborted).toBe(true); expect(hook.result.current.busy).toBe(false);
    hook.unmount(); pending.reject(new Error("늦은 제공자 오류")); expect(await work).toBeUndefined();
    expect(input.onApply).not.toHaveBeenCalled();
  });
});
