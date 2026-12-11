// @vitest-environment jsdom

import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createInitialWorkbenchState } from "../generative/layered-stage-canvas-engine";

import { DEFAULT_ILLUSTRATION_OPTIONS } from "./illustration-tool-catalog";
import type { IllustrationGenerationInput, IllustrationGenerationResult } from "./illustration-generation";
import type { IllustrationRenderedResult } from "./illustration-workbench-bridge";
import { useIllustrationToolRunner, type IllustrationRunnerProps } from "./use-illustration-tool-runner";

const mocked = vi.hoisted(() => ({
  generation: vi.fn<(input: IllustrationGenerationInput) => Promise<IllustrationGenerationResult>>(),
  local: vi.fn<typeof import("./illustration-local-operations").runLocalIllustrationOperation>(),
  colors: vi.fn<typeof import("./illustration-color-layers").separateIllustrationColorResult>(),
  prepare: vi.fn<typeof import("./illustration-workbench-bridge").prepareIllustrationLayers>(),
  close: vi.fn<() => void>(),
}));
vi.mock("./illustration-generation", () => ({ runIllustrationGeneration: mocked.generation }));
vi.mock("./illustration-local-operations", () => ({ runLocalIllustrationOperation: mocked.local }));
vi.mock("./illustration-color-layers", () => ({ separateIllustrationColorResult: mocked.colors }));
vi.mock("./illustration-workbench-bridge", () => ({
  prepareIllustrationLayers: mocked.prepare,
  inspectIllustrationResultImage: () => ({ bytes: new Uint8Array([1]), contentType: "image/png", width: 2, height: 2 }),
}));

const generated: IllustrationGenerationResult = { dataUrl: "data:image/png;base64,AAAA", width: 2, height: 2, model: "fixture-generator" };
const rendered: IllustrationRenderedResult = { model: "fixture-local", previewDataUrl: generated.dataUrl,
  layers: [{ ...generated, name: "밑색", blendMode: "normal" }] };

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  let reject: (error: Error) => void = () => undefined;
  const promise = new Promise<T>((accept, refuse) => { resolve = accept; reject = refuse; });
  return { promise, resolve, reject };
}
function properties(): IllustrationRunnerProps {
  return { document: createInitialWorkbenchState(2, 2), documentIdentity: "document-a", revision: 0,
    region: { kind: "rect", x: 0, y: 0, width: 2, height: 2 }, onApply: vi.fn() };
}
const request = { tool: "text-image" as const, options: { ...DEFAULT_ILLUSTRATION_OPTIONS, prompt: "기차역" } };

beforeEach(() => {
  vi.resetAllMocks();
  mocked.generation.mockResolvedValue(generated);
  mocked.local.mockResolvedValue(rendered);
  mocked.colors.mockResolvedValue(rendered);
  mocked.prepare.mockResolvedValue(createInitialWorkbenchState(2, 2).layers);
  vi.stubGlobal("createImageBitmap", vi.fn(async () => ({ width: 2, height: 2, close: mocked.close })));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("작화 요청의 원고 수명과 명시적 적용", () => {
  it("밑색은 생성 한 번의 결과를 색상 레이어로 나누고 명시적 적용까지 원고를 보존한다", async () => {
    const initial = properties();
    const separated: IllustrationRenderedResult = { ...rendered, model: generated.model, resampling: "nearest", layers: [
      { ...rendered.layers[0], name: "밑색 1 · #FF0000" },
      { ...rendered.layers[0], name: "밑색 2 · #0000FF" },
    ] };
    mocked.colors.mockResolvedValue(separated);
    const hook = renderHook(() => useIllustrationToolRunner(initial));
    await act(async () => hook.result.current.run({ tool: "flat-color", options: DEFAULT_ILLUSTRATION_OPTIONS,
      sourceDataUrl: generated.dataUrl, secondaryDataUrl: generated.dataUrl }));
    expect(mocked.generation).toHaveBeenCalledOnce();
    expect(mocked.colors).toHaveBeenCalledWith(generated, expect.any(AbortSignal));
    expect(hook.result.current.preview?.result).toEqual(separated);
    expect(hook.result.current.history[0]?.result.resampling).toBe("nearest");
    expect(initial.onApply).not.toHaveBeenCalled();
    await act(async () => hook.result.current.apply());
    expect(mocked.prepare).toHaveBeenCalledWith(initial.document, separated, initial.region, "밑색 칠하기", expect.any(AbortSignal));
    expect(initial.onApply).toHaveBeenCalledOnce();
    expect(mocked.generation).toHaveBeenCalledOnce();
  });

  it("생성 결과를 미리보기로만 전달하고 적용 명령에서만 원고를 변경한다", async () => {
    const initial = properties();
    const hook = renderHook((props) => useIllustrationToolRunner(props), { initialProps: initial });
    await act(async () => hook.result.current.run(request));
    expect(hook.result.current.preview?.result.previewDataUrl).toBe(generated.dataUrl);
    expect(initial.onApply).not.toHaveBeenCalled();
    expect(mocked.prepare).not.toHaveBeenCalled();
    expect(mocked.close).toHaveBeenCalledOnce();
    await act(async () => hook.result.current.apply());
    expect(initial.onApply).toHaveBeenCalledWith(initial.document, expect.any(Array));
    expect(mocked.generation).toHaveBeenCalledOnce();
    const updated = { ...initial.document, title: "적용한 원고" };
    hook.rerender({ ...initial, document: updated, revision: 1 });
    expect(hook.result.current.applied).toBe(true);
    hook.rerender({ ...initial, revision: 2 });
    expect(hook.result.current.applied).toBe(false);
    expect(hook.result.current.stale).toBe(true);
    await act(async () => hook.result.current.apply());
    expect(initial.onApply).toHaveBeenCalledOnce();
  });

  it("로컬 분리도 같은 미리보기·폴더 적용 경로를 사용하며 원본은 바꾸지 않는다", async () => {
    const initial = properties();
    const original = JSON.stringify(initial.document);
    const separated: IllustrationRenderedResult = { ...rendered, resampling: "nearest" };
    mocked.local.mockResolvedValue(separated);
    const hook = renderHook(() => useIllustrationToolRunner(initial));
    await act(async () => hook.result.current.run({ tool: "separate-layers", options: DEFAULT_ILLUSTRATION_OPTIONS, sourceDataUrl: generated.dataUrl }));
    expect(mocked.generation).not.toHaveBeenCalled();
    expect(mocked.local).toHaveBeenCalledWith(expect.objectContaining({ tool: "separate-layers", sourceDataUrl: generated.dataUrl }));
    expect(hook.result.current.preview?.result.resampling).toBe("nearest");
    expect(JSON.stringify(initial.document)).toBe(original);
    await act(async () => hook.result.current.apply());
    expect(mocked.prepare).toHaveBeenCalledWith(initial.document, separated, initial.region, "레이어 나누기", expect.any(AbortSignal));
  });

  it.each(["identity", "revision"] as const)("요청 후 %s가 달라지면 늦게 도착한 결과를 버린다", async (change) => {
    const pending = deferred<IllustrationGenerationResult>();
    mocked.generation.mockReturnValue(pending.promise);
    const initial = properties();
    const hook = renderHook((props) => useIllustrationToolRunner(props), { initialProps: initial });
    let work = Promise.resolve();
    act(() => { work = hook.result.current.run(request); });
    await waitFor(() => expect(mocked.generation).toHaveBeenCalledOnce());
    hook.rerender({ ...initial, ...(change === "identity" ? { documentIdentity: "document-b" } : { revision: 1 }) });
    await act(async () => { pending.resolve(generated); await work; });
    expect(hook.result.current.preview).toBeNull();
    expect(hook.result.current.busy).toBe(false);
    expect(hook.result.current.canRetry).toBe(false);
    expect(initial.onApply).not.toHaveBeenCalled();
  });

  it("적용을 위한 디코딩 도중 원고가 바뀌어도 부분 레이어를 반영하지 않는다", async () => {
    const initial = properties();
    const decoded = deferred<ReturnType<typeof createInitialWorkbenchState>["layers"]>();
    mocked.prepare.mockReturnValue(decoded.promise);
    const hook = renderHook((props) => useIllustrationToolRunner(props), { initialProps: initial });
    await act(async () => hook.result.current.run(request));
    let work = Promise.resolve();
    act(() => { work = hook.result.current.apply(); });
    hook.rerender({ ...initial, revision: 1, document: { ...initial.document, title: "새 편집" } });
    await act(async () => { decoded.resolve(initial.document.layers); await work; });
    expect(initial.onApply).not.toHaveBeenCalled();
    expect(hook.result.current.stale).toBe(true);
    expect(hook.result.current.busy).toBe(false);
  });

  it("실패 후 재시도는 원래 입력·시드 0·요청 식별자를 그대로 사용한다", async () => {
    mocked.generation.mockRejectedValueOnce(new Error("일시 중단"));
    const initial = properties();
    const hook = renderHook(() => useIllustrationToolRunner(initial));
    const options = { ...DEFAULT_ILLUSTRATION_OPTIONS, prompt: "첫 설명", seed: 0 };
    await act(async () => hook.result.current.run({ ...request, options }));
    options.prompt = "나중에 바뀐 설명";
    expect(hook.result.current.error).toBe("일시 중단");
    await act(async () => hook.result.current.retry());
    const first = mocked.generation.mock.calls[0]?.[0];
    const second = mocked.generation.mock.calls[1]?.[0];
    if (!first || !second) throw new Error("재시도 요청이 없어요.");
    expect(first.operationId).toBe(second.operationId);
    expect(second.options).toMatchObject({ prompt: "첫 설명", seed: 0 });
    expect(second.signal).not.toBe(first.signal);
    expect(hook.result.current.preview).not.toBeNull();
  });

  it("사용자 취소 뒤 새 작업을 시작해도 이전 작업이 새 결과를 덮어쓰지 않는다", async () => {
    const pending = deferred<IllustrationGenerationResult>();
    mocked.generation.mockReturnValueOnce(pending.promise);
    const initial = properties();
    const hook = renderHook(() => useIllustrationToolRunner(initial));
    let old = Promise.resolve();
    act(() => { old = hook.result.current.run(request); });
    await waitFor(() => expect(mocked.generation).toHaveBeenCalledOnce());
    act(() => hook.result.current.reset());
    await act(async () => hook.result.current.run(request));
    const currentId = hook.result.current.preview?.id;
    await act(async () => { pending.resolve({ ...generated, model: "late-model" }); await old; });
    expect(hook.result.current.preview?.id).toBe(currentId);
    expect(hook.result.current.preview?.result.model).toBe("fixture-generator");
  });

  it("미리보기 이미지의 디코딩 크기가 다르면 표시나 적용을 허용하지 않는다", async () => {
    vi.stubGlobal("createImageBitmap", vi.fn(async () => ({ width: 9, height: 2, close: mocked.close })));
    const initial = properties();
    const hook = renderHook(() => useIllustrationToolRunner(initial));
    await act(async () => hook.result.current.run(request));
    expect(hook.result.current.preview).toBeNull();
    expect(hook.result.current.error).toContain("이미지");
    expect(mocked.close).toHaveBeenCalledOnce();
    expect(initial.onApply).not.toHaveBeenCalled();
  });

  it("언마운트는 실행 중 요청에 취소 신호를 전달한다", async () => {
    const pending = deferred<IllustrationGenerationResult>();
    mocked.generation.mockReturnValue(pending.promise);
    const initial = properties();
    const hook = renderHook(() => useIllustrationToolRunner(initial));
    let work = Promise.resolve();
    act(() => { work = hook.result.current.run(request); });
    await waitFor(() => expect(mocked.generation).toHaveBeenCalledOnce());
    const signal = mocked.generation.mock.calls[0]?.[0].signal;
    hook.unmount();
    expect(signal?.aborted).toBe(true);
    pending.resolve(generated); await work;
  });
});
