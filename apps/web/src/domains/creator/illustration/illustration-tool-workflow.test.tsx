// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import type { ComponentProps } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createInitialWorkbenchState } from "../generative/layered-stage-canvas-engine";

import { IllustrationToolsPanel } from "./IllustrationToolsPanel";
import { retainIllustrationHistory } from "./illustration-result-assets";
import { DEFAULT_ILLUSTRATION_OPTIONS, getIllustrationTool, type IllustrationToolId } from "./illustration-tool-catalog";
import type { IllustrationGenerationInput, IllustrationGenerationResult } from "./illustration-generation";
import type { IllustrationRenderedResult } from "./illustration-workbench-bridge";
import {
  useIllustrationToolRunner, type IllustrationExecutionInput,
  type IllustrationPreview, type IllustrationRunnerProps,
} from "./use-illustration-tool-runner";

const calls = vi.hoisted(() => ({
  generation: vi.fn<typeof import("./illustration-generation").runIllustrationGeneration>(),
  local: vi.fn<typeof import("./illustration-local-operations").runLocalIllustrationOperation>(),
  read: vi.fn<typeof import("./illustration-result-assets").readIllustrationFile>(),
  capture: vi.fn<typeof import("./illustration-workbench-bridge").captureIllustrationSource>(),
  prepare: vi.fn<typeof import("./illustration-workbench-bridge").prepareIllustrationLayers>(),
  caption: vi.fn<typeof import("./illustration-caption").captionIllustration>(),
}));
vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({ useBilingual: () => (ko: string) => ko }));
vi.mock("./illustration-generation", () => ({ runIllustrationGeneration: calls.generation }));
vi.mock("./illustration-local-operations", () => ({ runLocalIllustrationOperation: calls.local }));
vi.mock("./illustration-caption", () => ({ captionIllustration: calls.caption }));
vi.mock("./illustration-workbench-bridge", () => ({
  captureIllustrationSource: calls.capture,
  prepareIllustrationLayers: calls.prepare,
  inspectIllustrationResultImage: () => ({ bytes: new Uint8Array([1]), contentType: "image/png", width: 2, height: 2 }),
}));
vi.mock("./illustration-result-assets", async (importOriginal) => ({
  ...await importOriginal<typeof import("./illustration-result-assets")>(),
  readIllustrationFile: calls.read,
}));

const source = { dataUrl: "data:image/png;base64,c291cmNl", width: 2, height: 2 };
const delivered: IllustrationGenerationResult = { dataUrl: "data:image/png;base64,cmVzdWx0", width: 2, height: 2, model: "tested-provider" };
const localResult: IllustrationRenderedResult = {
  layers: [{ name: "밑색", ...source, blendMode: "normal" }], previewDataUrl: source.dataUrl, model: "local",
};
const context = { documentIdentity: "artwork-a", revision: 0, region: { kind: "rect", x: 0, y: 0, width: 2, height: 2 } } as const;
const input: IllustrationExecutionInput = {
  tool: "pose-transfer", options: { ...DEFAULT_ILLUSTRATION_OPTIONS, seed: 0 },
  sourceDataUrl: source.dataUrl, secondaryDataUrl: "data:image/png;base64,cG9zZQ==", additionalDataUrls: [],
};
const preparedLayers = createInitialWorkbenchState(2, 2).layers;
type PanelProps = ComponentProps<typeof IllustrationToolsPanel>;

function properties(): IllustrationRunnerProps {
  return { ...context, actorId: "workflow-artist", document: createInitialWorkbenchState(2, 2), onApply: vi.fn() };
}
function panelProps(): PanelProps {
  return { ...properties(), actorId: "workflow-artist", locked: false,
    generationDisabledReason: null, referenceDisabledReason: null, onBusyChange: vi.fn() };
}
function renderPanel(values: PanelProps) {
  return render(<MemoryRouter><IllustrationToolsPanel {...values} /></MemoryRouter>);
}
function selectTool(tool: IllustrationToolId) {
  fireEvent.change(screen.getByRole("combobox", { name: "사용할 작화 도구" }), { target: { value: tool } });
}
function generationRequest(index = 0): IllustrationGenerationInput {
  const request = calls.generation.mock.calls[index]?.[0];
  if (!request) throw new Error("generation request missing");
  return request;
}
function deferred<T>() {
  let resolve: ((value: T) => void) | undefined;
  const promise = new Promise<T>((finish) => { resolve = finish; });
  return { promise, finish: (value: T) => { if (!resolve) throw new Error("fixture not initialized"); resolve(value); } };
}
beforeEach(() => {
  vi.resetAllMocks();
  localStorage.clear();
  calls.generation.mockResolvedValue(delivered);
  calls.read.mockResolvedValue(source.dataUrl);
  calls.capture.mockReturnValue(source);
  calls.prepare.mockResolvedValue(preparedLayers);
  calls.local.mockResolvedValue(localResult);
  vi.stubGlobal("createImageBitmap", vi.fn(async () => ({ width: 2, height: 2, close: vi.fn() })));
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });

describe("작화 요청 수명과 원본 보존", () => {
  it("서로 다른 원본·포즈 참조와 seed 0을 보존해 이미지 실행기에 전달한다", async () => {
    const values = properties();
    const { result } = renderHook(() => useIllustrationToolRunner(values));
    let work = Promise.resolve();
    act(() => { work = result.current.run(input); });
    expect(result.current.busy).toBe(true);
    await act(async () => { await work; });
    expect(calls.generation).toHaveBeenCalledWith(expect.objectContaining({
      sourceDataUrl: source.dataUrl, secondaryDataUrl: input.secondaryDataUrl,
      options: expect.objectContaining({ seed: 0 }),
    }));
    expect(result.current.preview?.result.previewDataUrl).toBe(delivered.dataUrl);
    expect(result.current.preview?.sourceDataUrl).toBe(source.dataUrl);
    expect(result.current.preview?.target.document).toBe(values.document);
    expect(result.current.busy).toBe(false);
  });

  it("취소 뒤 늦게 도착한 이미지를 결과나 기록에 넣지 않고 입력을 유지한다", async () => {
    const pending = deferred<IllustrationGenerationResult>();
    calls.generation.mockReturnValueOnce(pending.promise);
    const values = properties();
    const { result } = renderHook(() => useIllustrationToolRunner(values));
    let work = Promise.resolve();
    act(() => { work = result.current.run(input); });
    await waitFor(() => expect(calls.generation).toHaveBeenCalledTimes(1));
    const first = generationRequest();
    act(() => result.current.cancel());
    await act(async () => { pending.finish(delivered); await work; });
    expect(first.signal?.aborted).toBe(true);
    expect(result.current.preview).toBeNull();
    expect(result.current.history).toEqual([]);
    expect(result.current.busy).toBe(false);
    expect(result.current.canRetry).toBe(true);
    await act(async () => { await result.current.retry(); });
    expect(generationRequest(1)).toEqual(expect.objectContaining({
      operationId: first.operationId, sourceDataUrl: input.sourceDataUrl,
      secondaryDataUrl: input.secondaryDataUrl, options: input.options,
    }));
  });

  it("앞선 요청이 새 결과를 뒤늦게 덮지 못한다", async () => {
    const old = deferred<IllustrationGenerationResult>();
    calls.generation.mockReturnValueOnce(old.promise);
    const values = properties();
    const { result } = renderHook(() => useIllustrationToolRunner(values));
    let firstWork = Promise.resolve();
    act(() => { firstWork = result.current.run(input); });
    await waitFor(() => expect(calls.generation).toHaveBeenCalledTimes(1));
    // 현재 UI는 실행 중 중복 제출을 막으므로 취소한 뒤 새 입력을 실행한다.
    act(() => result.current.cancel());
    await act(async () => { await result.current.run({ ...input, options: { ...input.options, seed: 9 } }); });
    const currentId = result.current.preview?.id;
    expect(currentId).toBeTruthy();
    await act(async () => { old.finish({ ...delivered, model: "late-provider" }); await firstWork; });
    expect(result.current.preview?.id).toBe(currentId);
    expect(result.current.preview?.result.model).toBe(delivered.model);
    expect(generationRequest(1).options.seed).toBe(9);
    expect(result.current.history).toHaveLength(1);
  });

  it("문서 패널이 해제되면 진행 중 요청을 취소하고 처리 중 상태를 해제한다", async () => {
    const pending = deferred<IllustrationGenerationResult>();
    calls.generation.mockReturnValueOnce(pending.promise);
    const values = panelProps();
    const view = renderPanel(values);
    selectTool("lineart");
    fireEvent.click(screen.getByRole("button", { name: "작화 실행" }));
    await waitFor(() => expect(calls.generation).toHaveBeenCalledTimes(1));
    const signal = generationRequest().signal;
    expect(values.onBusyChange).toHaveBeenCalledWith(true);
    view.unmount();
    expect(signal?.aborted).toBe(true);
    await act(async () => pending.finish(delivered));
    expect(values.onBusyChange).toHaveBeenLastCalledWith(false);
    expect(values.onApply).not.toHaveBeenCalled();
  });

  it("로컬 처리는 서버 이미지 API를 호출하지 않는다", async () => {
    const values = properties();
    const { result } = renderHook(() => useIllustrationToolRunner(values));
    await act(async () => { await result.current.run({ ...input, tool: "separate-layers" }); });
    expect(calls.local).toHaveBeenCalledTimes(1);
    expect(calls.generation).not.toHaveBeenCalled();
    expect(result.current.preview?.result.model).toBe("local");
  });

  it("실패하면 같은 원본·옵션과 요청 식별자로 다시 실행할 수 있다", async () => {
    calls.generation.mockRejectedValueOnce(new Error("일일 한도"));
    const values = properties();
    const { result } = renderHook(() => useIllustrationToolRunner(values));
    await act(async () => { await result.current.run(input); });
    expect(result.current.error).toBe("일일 한도");
    expect(result.current.canRetry).toBe(true);
    const first = generationRequest();
    await act(async () => { await result.current.retry(); });
    expect(generationRequest(1)).toEqual(expect.objectContaining({
      operationId: first.operationId, sourceDataUrl: input.sourceDataUrl,
      secondaryDataUrl: input.secondaryDataUrl, additionalDataUrls: [], options: input.options,
    }));
    expect(generationRequest(1).options.seed).toBe(0);
    expect(result.current.error).toBeNull();
  });

  it("이력 수와 이미지 메모리를 제한한다", () => {
    const values = properties();
    const record: IllustrationPreview = {
      id: "result", label: "포즈 옮기기", sourceDataUrl: source.dataUrl,
      target: { actorId: values.actorId, document: values.document, identity: values.documentIdentity,
        revision: values.revision, region: values.region },
      result: { layers: [{ ...delivered, name: "결과", blendMode: "normal" }], previewDataUrl: delivered.dataUrl, model: "test" },
    };
    expect(retainIllustrationHistory(Array.from({ length: 8 }, (_, index) => ({ ...record, id: String(index) })))).toHaveLength(4);
    expect(retainIllustrationHistory([{ ...record, result: { ...record.result, previewDataUrl: "x".repeat(17 * 1024 * 1024) } }])).toEqual([]);
  });
});

describe("작화 도구 화면의 적용 경계", () => {
  it("포즈 전이는 두 번째 이미지가 없으면 실행되지 않는다", () => {
    renderPanel(panelProps());
    selectTool("pose-transfer");
    const generate = screen.getByRole("button", { name: "작화 실행" });
    expect(generate.hasAttribute("disabled")).toBe(true);
    fireEvent.click(generate);
    expect(calls.generation).not.toHaveBeenCalled();
    expect(calls.capture).not.toHaveBeenCalled();
  });

  it("미리보기는 자동으로 원고를 바꾸지 않으며 명시 적용 때만 결과를 넘긴다", async () => {
    const values = panelProps();
    renderPanel(values);
    selectTool("lineart");
    fireEvent.click(screen.getByRole("button", { name: "작화 실행" }));
    await screen.findByAltText("처리된 작화 결과");
    expect(calls.capture).toHaveBeenCalledTimes(1);
    expect(values.onApply).not.toHaveBeenCalled();
    expect(calls.prepare).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "원고에 레이어로 적용" }));
    await waitFor(() => expect(values.onApply).toHaveBeenCalledTimes(1));
    expect(calls.prepare).toHaveBeenCalledWith(values.document, expect.objectContaining({ model: delivered.model }),
      values.region, getIllustrationTool("lineart").label.ko, expect.any(AbortSignal));
    expect(values.onApply).toHaveBeenCalledWith(values.document, preparedLayers);
    expect(values.onBusyChange).toHaveBeenCalledWith(true);
    expect(values.onBusyChange).toHaveBeenLastCalledWith(false);
  });

  it("생성 이후 원고 revision이 바뀌면 이전 결과 적용을 막는다", async () => {
    const values = panelProps();
    const view = renderPanel(values);
    selectTool("lineart");
    fireEvent.click(screen.getByRole("button", { name: "작화 실행" }));
    await screen.findByAltText("처리된 작화 결과");
    view.rerender(<MemoryRouter><IllustrationToolsPanel {...values} revision={1} /></MemoryRouter>);
    const apply = screen.getByRole("button", { name: "원고에 레이어로 적용" });
    expect(apply.hasAttribute("disabled")).toBe(true);
    fireEvent.click(apply);
    expect(values.onApply).not.toHaveBeenCalled();
    expect(calls.prepare).not.toHaveBeenCalled();
  });

  it("서버 미설정이어도 로컬 레이어 분리를 실행할 수 있다", async () => {
    renderPanel({ ...panelProps(), generationDisabledReason: "생성 서버 준비 필요" });
    selectTool("separate-layers");
    fireEvent.click(screen.getByRole("button", { name: "작화 실행" }));
    await screen.findByAltText("처리된 작화 결과");
    expect(calls.local).toHaveBeenCalledTimes(1);
    expect(calls.generation).not.toHaveBeenCalled();
  });

  it("로그인 전에는 설명 추출과 생성을 차단하고 이유를 표시한다", () => {
    renderPanel({ ...panelProps(), actorId: null, generationDisabledReason: "로그인이 필요해요." });
    const caption = screen.getByRole("button", { name: "이미지를 설명으로" });
    const generate = screen.getByRole("button", { name: "작화 실행" });
    expect(caption.hasAttribute("disabled")).toBe(true);
    expect(generate.hasAttribute("disabled")).toBe(true);
    fireEvent.click(caption);
    fireEvent.click(generate);
    expect(calls.caption).not.toHaveBeenCalled();
    expect(calls.capture).not.toHaveBeenCalled();
    expect(calls.generation).not.toHaveBeenCalled();
    expect(screen.getByText("로그인이 필요해요.")).toBeTruthy();
  });
});

describe("작화 입력 변경 회귀", () => {
  it("이전에 선택한 원본 때문에 텍스트 전용 생성이 잠기지 않는다", async () => {
    const initial = panelProps();
    const view = renderPanel(initial);
    fireEvent.click(screen.getByRole("button", { name: "현재 선택 영역" }));
    view.rerender(<MemoryRouter><IllustrationToolsPanel {...initial} referenceDisabledReason="참고 이미지 제공자 미설정" /></MemoryRouter>);
    selectTool("text-image");
    fireEvent.change(screen.getByRole("textbox", { name: /그림 설명/u }), { target: { value: "노을 속 숲" } });
    const generate = screen.getByRole("button", { name: "작화 실행" });
    expect(generate.hasAttribute("disabled")).toBe(false);
    fireEvent.click(generate);
    await waitFor(() => expect(calls.generation).toHaveBeenCalledTimes(1));
    expect(generationRequest().sourceDataUrl).toBeUndefined();
    expect(generationRequest().additionalDataUrls).toEqual([]);
    expect(calls.capture).not.toHaveBeenCalled();
  });

  it("명암 미리보기를 예약한 뒤 원본을 해제하면 옛 원본이 다시 처리되지 않는다", async () => {
    renderPanel(panelProps());
    selectTool("shading");
    fireEvent.click(screen.getByRole("button", { name: "작화 실행" }));
    await screen.findByAltText("처리된 작화 결과");
    expect(calls.local).toHaveBeenCalledTimes(1);
    vi.useFakeTimers();
    fireEvent.click(screen.getByRole("checkbox", { name: "빛 설정을 바꾸면 미리보기 갱신" }));
    fireEvent.change(screen.getByRole("slider", { name: /빛의 방향/u }), { target: { value: "90" } });
    fireEvent.click(screen.getByRole("button", { name: "원본 이미지 해제" }));
    await act(async () => { await vi.advanceTimersByTimeAsync(200); });
    expect(calls.local).toHaveBeenCalledTimes(1);
    expect(screen.queryByAltText("처리된 작화 결과")).toBeNull();
    expect(screen.getByRole("button", { name: "작화 실행" }).hasAttribute("disabled")).toBe(true);
  });

  it("추가 참고 네 장이 있으면 다섯 번째 원본을 캡처하거나 전송하지 않는다", async () => {
    renderPanel(panelProps());
    fireEvent.click(screen.getByRole("button", { name: "원본 없이" }));
    fireEvent.change(screen.getByRole("textbox", { name: /그림 설명/u }), { target: { value: "참고 그림의 색과 구도" } });
    fireEvent.change(screen.getByLabelText("추가 참고 이미지 올리기"), { target: {
      files: Array.from({ length: 4 }, (_, index) => new File(["test"], "reference-" + index + ".png", { type: "image/png" })),
    } });
    await waitFor(() => expect(screen.getAllByRole("button", { name: /^제거 \d+$/u })).toHaveLength(4));
    fireEvent.click(screen.getByRole("button", { name: "현재 선택 영역" }));
    expect(calls.capture).not.toHaveBeenCalled();
    const generate = screen.getByRole("button", { name: "작화 실행" });
    expect(generate.hasAttribute("disabled")).toBe(true);
    fireEvent.click(generate);
    expect(calls.generation).not.toHaveBeenCalled();
    expect(calls.capture).not.toHaveBeenCalled();
    expect(screen.getByText("원본을 포함해 참고 이미지는 네 장까지 사용할 수 있어요.")).toBeTruthy();
  });
});
