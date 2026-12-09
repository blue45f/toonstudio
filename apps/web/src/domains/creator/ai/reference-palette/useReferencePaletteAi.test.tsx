// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useReferencePaletteAi, type ReferencePaletteAiOptions } from "./useReferencePaletteAi";
import { runReferencePaletteAi, type ReferencePaletteAiResult } from "./studio-reference-palette-ai-client";
import { ReferencePaletteAiError } from "./studio-reference-palette-ai";

vi.mock("./studio-reference-palette-ai-client", () => ({ runReferencePaletteAi: vi.fn() }));

const result = { regions: [{ region: "hair", color: "#112233" }], model: "actual-test-model" };
function options(): ReferencePaletteAiOptions {
  return {
    file: new File(["reference"], "reference.png", { type: "image/png" }),
    regions: [{ region: "hair", color: null }], targetKey: "document:page:image", disabled: false, onResult: vi.fn(),
  };
}
function deferred() {
  let resolve: ((value: ReferencePaletteAiResult) => void) | undefined;
  const promise = new Promise<ReferencePaletteAiResult>((complete) => { resolve = complete; });
  return { promise, resolve: (value: ReferencePaletteAiResult) => resolve?.(value) };
}
afterEach(() => { cleanup(); vi.resetAllMocks(); });

describe("AI 부위색 수명과 선택 보호", () => {
  it("연결을 명시적으로 고르지 않으면 호출하지 않고 설정을 안내한다", async () => {
    const view = renderHook(useReferencePaletteAi, { initialProps: options() });
    act(() => view.result.current.chooseRoute(""));
    await act(async () => { await view.result.current.read(); });
    expect(view.result.current.state).toMatchObject({ phase: "error", code: "aiConnectionRequired" });
    expect(runReferencePaletteAi).not.toHaveBeenCalled();
  });
  it.each(["file", "target", "regions", "disabled"] as const)("%s가 바뀌면 취소하고 늦은 응답을 적용하지 않는다", async (change) => {
    const source = options();
    const pending = deferred();
    vi.mocked(runReferencePaletteAi).mockReturnValueOnce(pending.promise);
    const view = renderHook(useReferencePaletteAi, { initialProps: source });
    act(() => view.result.current.chooseRoute("toonstudio:managed"));
    let running: Promise<void> | undefined;
    act(() => { running = view.result.current.read(); });
    await waitFor(() => expect(runReferencePaletteAi).toHaveBeenCalledTimes(1));
    const signal = vi.mocked(runReferencePaletteAi).mock.calls[0]?.[0].signal;
    const next = {
      ...source,
      ...(change === "file" ? { file: new File(["second"], "second.png", { type: "image/png" }) } : {}),
      ...(change === "target" ? { targetKey: "other-document:page:image" } : {}),
      ...(change === "regions" ? { regions: [{ region: "skin", color: null }] } : {}),
      ...(change === "disabled" ? { disabled: true } : {}),
    };
    view.rerender(next);
    expect(signal?.aborted).toBe(true);
    await act(async () => { pending.resolve(result); await running; });
    expect(source.onResult).not.toHaveBeenCalled();
    expect(view.result.current.state.phase).not.toBe("done");
  });
  it("명시 취소와 언마운트도 요청을 중단한다", async () => {
    const source = options();
    const pending = deferred();
    vi.mocked(runReferencePaletteAi).mockReturnValue(pending.promise);
    const view = renderHook(useReferencePaletteAi, { initialProps: source });
    act(() => view.result.current.chooseRoute("toonstudio:managed"));
    act(() => { void view.result.current.read(); });
    await waitFor(() => expect(runReferencePaletteAi).toHaveBeenCalledTimes(1));
    const signal = vi.mocked(runReferencePaletteAi).mock.calls[0]?.[0].signal;
    act(() => view.result.current.cancel());
    expect(signal?.aborted).toBe(true);
    act(() => { void view.result.current.read(); });
    await waitFor(() => expect(runReferencePaletteAi).toHaveBeenCalledTimes(2));
    const secondSignal = vi.mocked(runReferencePaletteAi).mock.calls[1]?.[0].signal;
    view.unmount();
    expect(secondSignal?.aborted).toBe(true);
    await act(async () => { pending.resolve(result); });
    expect(source.onResult).not.toHaveBeenCalled();
  });
  it("새 파일 결과만 적용하고 먼저 요청한 파일의 늦은 결과는 버린다", async () => {
    const source = options();
    const first = deferred();
    const second = deferred();
    vi.mocked(runReferencePaletteAi).mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    const view = renderHook(useReferencePaletteAi, { initialProps: source });
    act(() => view.result.current.chooseRoute("toonstudio:managed"));
    act(() => { void view.result.current.read(); });
    await waitFor(() => expect(runReferencePaletteAi).toHaveBeenCalledTimes(1));
    view.rerender({ ...source, file: new File(["second"], "second.png", { type: "image/png" }) });
    act(() => { void view.result.current.read(); });
    await waitFor(() => expect(runReferencePaletteAi).toHaveBeenCalledTimes(2));
    await act(async () => { second.resolve(result); });
    await waitFor(() => expect(source.onResult).toHaveBeenCalledWith(result.regions));
    await act(async () => { first.resolve({ regions: [{ region: "hair", color: "#ff0000" }], model: "old-model" }); });
    expect(source.onResult).toHaveBeenCalledTimes(1);
    expect(view.result.current.state).toMatchObject({ phase: "done", model: "actual-test-model" });
  });
  it("잘못된 JSON 응답은 실패로 남기고 초안이나 완료 상태를 만들지 않는다", async () => {
    const source = options();
    vi.mocked(runReferencePaletteAi).mockRejectedValueOnce(new ReferencePaletteAiError("aiInvalidResult"));
    const view = renderHook(useReferencePaletteAi, { initialProps: source });
    act(() => view.result.current.chooseRoute("toonstudio:managed"));
    await act(async () => { await view.result.current.read(); });
    expect(view.result.current.state).toMatchObject({ phase: "error", code: "aiInvalidResult" });
    expect(source.onResult).not.toHaveBeenCalled();
  });
});
