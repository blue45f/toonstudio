// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { saveStudioLoraJobs } from "../ai/studio-lora-training";
import type { WorkbenchDocumentState } from "../generative/layered-stage-canvas-engine";
import type { IllustrationGenerationInput, IllustrationGenerationResult } from "./illustration-generation";
import type { IllustrationTrainedGenerationInput } from "./illustration-trained-generation";
import { DEFAULT_ILLUSTRATION_OPTIONS } from "./illustration-tool-catalog";
import { completedTrainingJob, connectTrainedModelAccount, registerTrainedModel, TRAINED_PNG_DATA_URL } from "./illustration-trained-models.test-fixtures";
import { useIllustrationToolRunner, type IllustrationRunnerProps } from "./use-illustration-tool-runner";

const calls = vi.hoisted(() => ({
  managed: vi.fn<(input: IllustrationGenerationInput) => Promise<IllustrationGenerationResult>>(),
  trained: vi.fn<(input: IllustrationTrainedGenerationInput) => Promise<IllustrationGenerationResult>>(),
  prepare: vi.fn<typeof import("./illustration-workbench-bridge").prepareIllustrationLayers>(),
}));
vi.mock("./illustration-generation", () => ({ runIllustrationGeneration: calls.managed }));
vi.mock("./illustration-trained-generation", () => ({ runIllustrationTrainedGeneration: calls.trained }));
vi.mock("./illustration-workbench-bridge", async (importOriginal) => ({
  ...await importOriginal<typeof import("./illustration-workbench-bridge")>(),
  prepareIllustrationLayers: calls.prepare,
}));

const document: WorkbenchDocumentState = { documentId: "document-one", title: "내 원고", canvasWidth: 1, canvasHeight: 1,
  activeStage: "sketch", activeLayerId: "layer-one", layers: [], characters: [], selectedCharacterId: null, storedQuality: "high", lastSavedAtIso: null };
const generated: IllustrationGenerationResult = { dataUrl: TRAINED_PNG_DATA_URL, width: 1, height: 1, model: "fal-ai/flux-lora" };
const options = { ...DEFAULT_ILLUSTRATION_OPTIONS, prompt: "인물" };

function props(actorId = "actor-a"): IllustrationRunnerProps {
  return { actorId, document, documentIdentity: "document-one", revision: 1,
    region: { kind: "rect", x: 0, y: 0, width: 1, height: 1 }, onApply: vi.fn() };
}

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((accept) => { resolve = accept; });
  return { promise, resolve };
}

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  calls.managed.mockResolvedValue(generated);
  calls.trained.mockResolvedValue(generated);
  calls.prepare.mockResolvedValue(document.layers);
  vi.stubGlobal("createImageBitmap", vi.fn(async () => ({ width: 1, height: 1, close: vi.fn() })));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("실제 작화 runner의 학습 모델 연결", () => {
  it("선택한 모델을 전달하고 결과는 원고 적용 전 미리보기에만 둔다", async () => {
    const input = props();
    const model = registerTrainedModel(localStorage);
    const { result } = renderHook(() => useIllustrationToolRunner(input));
    await act(async () => { await result.current.run({ trainedModel: model, tool: "text-image", options }); });
    expect(calls.trained).toHaveBeenCalledOnce();
    expect(calls.trained.mock.calls[0]?.[0]).toMatchObject({ model, tool: "text-image", options });
    expect(calls.managed).not.toHaveBeenCalled();
    expect(result.current.preview?.result.model).toBe("fal-ai/flux-lora");
    expect(result.current.preview?.target.accountScope).toBe(model.accountScope);
    expect(result.current.preview?.target.trainedModel).toEqual(model);
    expect(Object.isFrozen(result.current.preview?.target.trainedModel)).toBe(true);
    expect(result.current.stale).toBe(false);
    expect(input.onApply).not.toHaveBeenCalled();
    await act(async () => { await result.current.apply(); });
    expect(input.onApply).toHaveBeenCalledOnce();
  });

  it("학습 생성 실패를 기본 모델로 바꾸지 않고 재시도에는 같은 operationId를 유지한다", async () => {
    const model = registerTrainedModel(localStorage);
    calls.trained.mockRejectedValueOnce(new Error("아직 처리 중"));
    const { result } = renderHook(() => useIllustrationToolRunner(props()));
    await act(async () => { await result.current.run({ trainedModel: model, tool: "text-image", options }); });
    expect(result.current.error).toBe("아직 처리 중");
    expect(result.current.canRetry).toBe(true);
    await act(async () => { await result.current.retry(); });
    expect(calls.trained).toHaveBeenCalledTimes(2);
    expect(calls.trained.mock.calls[1]?.[0].operationId).toBe(calls.trained.mock.calls[0]?.[0].operationId);
    expect(calls.managed).not.toHaveBeenCalled();
  });

  it("계정 변경 때 진행 중 요청을 중단하고 뒤늦은 결과와 이전 재시도를 제거한다", async () => {
    let finish: ((image: IllustrationGenerationResult) => void) | undefined;
    calls.trained.mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
    const initial = props();
    const { result, rerender } = renderHook((input: IllustrationRunnerProps) => useIllustrationToolRunner(input), { initialProps: initial });
    let pending: Promise<void> | undefined;
    act(() => { pending = result.current.run({ trainedModel: registerTrainedModel(localStorage), tool: "text-image", options }); });
    await waitFor(() => expect(calls.trained).toHaveBeenCalledOnce());
    rerender({ ...initial, actorId: "actor-b" });
    expect(calls.trained.mock.calls[0]?.[0].signal?.aborted).toBe(true);
    await act(async () => {
      if (!finish) throw new Error("테스트 결과 콜백 없음");
      finish(generated);
      await pending;
    });
    expect(result.current.preview).toBeNull();
    expect(result.current.history).toEqual([]);
    expect(result.current.canRetry).toBe(false);
    expect(initial.onApply).not.toHaveBeenCalled();
  });

  it("현재 계정과 다른 모델은 제공자 호출 전에 거절한다", async () => {
    const model = registerTrainedModel(localStorage, "actor-b");
    const { result } = renderHook(() => useIllustrationToolRunner(props()));
    await act(async () => { await result.current.run({ trainedModel: model, tool: "text-image", options }); });
    expect(result.current.error).toContain("현재 계정");
    expect(calls.trained).not.toHaveBeenCalled();
    expect(calls.managed).not.toHaveBeenCalled();
  });

  it("선택 후 키가 바뀌면 생성·관리형 대체 호출을 보내지 않는다", async () => {
    const model = registerTrainedModel(localStorage);
    connectTrainedModelAccount("actor-a", "test-only-other-key");
    const { result } = renderHook(() => useIllustrationToolRunner(props()));
    await act(async () => { await result.current.run({ trainedModel: model, tool: "text-image", options }); });
    expect(result.current.error).toContain("fal 키");
    expect(result.current.canRetry).toBe(false);
    expect(calls.trained).not.toHaveBeenCalled();
    expect(calls.managed).not.toHaveBeenCalled();
  });

  it.each(["actor", "key"] as const)("props가 같아도 %s 변경 이벤트는 진행 중 결과를 무효화하며 원래 연결의 재확인만 허용한다", async (change) => {
    const model = registerTrainedModel(localStorage);
    const pending = deferred<IllustrationGenerationResult>();
    calls.trained.mockReturnValueOnce(pending.promise);
    const initial = props();
    const { result } = renderHook(() => useIllustrationToolRunner(initial));
    let work = Promise.resolve();
    act(() => { work = result.current.run({ trainedModel: model, tool: "text-image", options }); });
    await waitFor(() => expect(calls.trained).toHaveBeenCalledOnce());
    const first = calls.trained.mock.calls[0]?.[0];
    act(() => { connectTrainedModelAccount(change === "actor" ? "actor-b" : "actor-a", "test-only-other-key"); });
    expect(first?.signal?.aborted).toBe(true);
    expect(result.current.canRetry).toBe(false);
    act(() => { connectTrainedModelAccount(); });
    await act(async () => { pending.resolve(generated); await work; });
    expect(result.current.preview).toBeNull();
    expect(result.current.history).toEqual([]);
    expect(result.current.canRetry).toBe(true);
    expect(initial.onApply).not.toHaveBeenCalled();
    await act(async () => { await result.current.retry(); });
    expect(calls.trained.mock.calls[1]?.[0].operationId).toBe(first?.operationId);
    expect(result.current.preview?.target.accountScope).toBe(model.accountScope);
    expect(calls.managed).not.toHaveBeenCalled();
  });

  it("완료된 미리보기도 키를 바꿨다 되돌리면 자동으로 되살리거나 원고에 적용하지 않는다", async () => {
    const model = registerTrainedModel(localStorage);
    const initial = props();
    const { result } = renderHook(() => useIllustrationToolRunner(initial));
    await act(async () => { await result.current.run({ trainedModel: model, tool: "text-image", options }); });
    expect(result.current.preview).not.toBeNull();
    act(() => {
      connectTrainedModelAccount("actor-a", "test-only-other-key");
      connectTrainedModelAccount();
    });
    expect(result.current.preview).toBeNull();
    expect(result.current.history).toEqual([]);
    expect(result.current.error).toContain("fal 키");
    await act(async () => { await result.current.apply(); });
    expect(calls.prepare).not.toHaveBeenCalled();
    expect(initial.onApply).not.toHaveBeenCalled();
  });

  it("적용용 레이어 준비 중 키가 바뀌었다 돌아와도 늦은 레이어를 원고에 삽입하지 않는다", async () => {
    const model = registerTrainedModel(localStorage);
    const initial = props();
    const pending = deferred<WorkbenchDocumentState["layers"]>();
    calls.prepare.mockReturnValueOnce(pending.promise);
    const { result } = renderHook(() => useIllustrationToolRunner(initial));
    await act(async () => { await result.current.run({ trainedModel: model, tool: "text-image", options }); });
    let work = Promise.resolve();
    act(() => { work = result.current.apply(); });
    await waitFor(() => expect(calls.prepare).toHaveBeenCalledOnce());
    act(() => {
      connectTrainedModelAccount("actor-a", "test-only-other-key");
      connectTrainedModelAccount();
    });
    expect(calls.prepare.mock.calls[0]?.[4]?.aborted).toBe(true);
    await act(async () => { pending.resolve(document.layers); await work; });
    expect(initial.onApply).not.toHaveBeenCalled();
    expect(result.current.preview).toBeNull();
    expect(result.current.busy).toBe(false);
    expect(calls.managed).not.toHaveBeenCalled();
  });

  it("키 이벤트 없이 저장 값이 달라져도 명시적 적용 직전에 현재 범위를 다시 확인한다", async () => {
    const model = registerTrainedModel(localStorage);
    const initial = props();
    const { result } = renderHook(() => useIllustrationToolRunner(initial));
    await act(async () => { await result.current.run({ trainedModel: model, tool: "text-image", options }); });
    const suppress = vi.spyOn(window, "dispatchEvent").mockReturnValue(true);
    connectTrainedModelAccount("actor-a", "test-only-other-key");
    suppress.mockRestore();
    await act(async () => { await result.current.apply(); });
    expect(calls.prepare).not.toHaveBeenCalled();
    expect(initial.onApply).not.toHaveBeenCalled();
    expect(result.current.error).toContain("fal 키");
    expect(calls.managed).not.toHaveBeenCalled();
  });

  it("미리보기 뒤 실제 원장에서 삭제된 모델은 레이어 준비·원고 적용 전에 거절한다", async () => {
    const model = registerTrainedModel(localStorage);
    const initial = props();
    const { result } = renderHook(() => useIllustrationToolRunner(initial));
    await act(async () => { await result.current.run({ trainedModel: model, tool: "text-image", options }); });
    expect(result.current.stale).toBe(false);
    act(() => { expect(saveStudioLoraJobs(localStorage, [], model.accountScope)).toBe(true); });
    expect(result.current.stale).toBe(true);
    expect(result.current.canRetry).toBe(false);
    await act(async () => { await result.current.apply(); });
    expect(calls.prepare).not.toHaveBeenCalled();
    expect(initial.onApply).not.toHaveBeenCalled();
    expect(result.current.error).toContain("다시 선택");
    expect(calls.managed).not.toHaveBeenCalled();
  });

  it.each(["deleted", "weights-changed"] as const)("레이어 준비 중 원장이 %s 상태가 되면 늦은 레이어를 삽입하지 않는다", async (change) => {
    const model = registerTrainedModel(localStorage);
    const initial = props();
    const pending = deferred<WorkbenchDocumentState["layers"]>();
    calls.prepare.mockReturnValueOnce(pending.promise);
    const { result } = renderHook(() => useIllustrationToolRunner(initial));
    await act(async () => { await result.current.run({ trainedModel: model, tool: "text-image", options }); });
    let work = Promise.resolve();
    act(() => { work = result.current.apply(); });
    await waitFor(() => expect(calls.prepare).toHaveBeenCalledOnce());
    act(() => {
      const jobs = change === "deleted" ? [] : [completedTrainingJob({ loraFileUrl: "https://v3.fal.media/files/replaced-model.safetensors" })];
      expect(saveStudioLoraJobs(localStorage, jobs, model.accountScope)).toBe(true);
    });
    expect(result.current.stale).toBe(true);
    await act(async () => { pending.resolve(document.layers); await work; });
    expect(initial.onApply).not.toHaveBeenCalled();
    expect(result.current.error).toContain("다시 선택");
    expect(result.current.busy).toBe(false);
    expect(calls.managed).not.toHaveBeenCalled();
  });
});
