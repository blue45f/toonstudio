// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { useLayoutEffect, useState, type PropsWithChildren, type ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { El } from "../studio-element-model";
import { planStudioAutoColorHints } from "../studio-auto-color-hints";
import { createStudioAutoColorHintsDemoRequest } from "../studio-auto-color-hints-summary";
import { createStudioAutoColorStrokeHintsState, type StudioAutoColorStrokeHintsState } from "./studio-auto-color-stroke-hints";
import { createStudioAutoColorWorkflowSelection } from "./studio-auto-color-workflow-selection";
import type { StudioAutoColorWorkflowBasis, StudioAutoColorWorkflowPort, StudioAutoColorWorkflowPrepared } from "./studio-auto-color-workflow-contract";
import { useStudioAutoColorWorkflow } from "./useStudioAutoColorWorkflow";

// PNG 인코더 경계만 대체한다. 영역 계획은 실제 알고리즘으로 만들고 실행 권위 호출을 확인한다.
vi.mock("../studio-auto-color-hints-image-source", () => ({
  encodeStudioAutoColorHintImageToPngDataUrl: () => "data:image/png;base64,fixture",
}));
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

function deferred<T>() {
  let finish: ((value: T) => void) | undefined;
  const promise = new Promise<T>(resolve => { finish = resolve; });
  return { promise, resolve(value: T) {
    if (!finish) throw new Error("대기 작업이 준비되지 않았어요.");
    finish(value);
  } };
}

function fixture() {
  const request = createStudioAutoColorHintsDemoRequest();
  const seed = request.seeds[0];
  if (!seed) throw new Error("실제 채색 seed fixture가 필요해요.");
  type Image = Extract<El, { type: "image" }>;
  const source: Image = { id: "line", type: "image", name: "선화", src: "line.png", x: 0, y: 0,
    width: request.image.width, height: request.image.height, rotation: 0 };
  let images: Image[] = [source, { ...source, id: "character", name: "캐릭터 힌트", src: "character.png" },
    { ...source, id: "background", name: "배경 힌트", src: "background.png" }];
  let selectedLayerId = "line", scopeKey = "document:page", toolKey = "select", valid = true;
  let hints: StudioAutoColorStrokeHintsState = createStudioAutoColorStrokeHintsState();
  const prepared = (basis: StudioAutoColorWorkflowBasis): StudioAutoColorWorkflowPrepared => ({
    sourceImage: request.image,
    plan: planStudioAutoColorHints({ ...request, seeds: basis.recipe.character.kind === "strokes" ? basis.recipe.character.seeds : request.seeds }),
    backgroundSeeds: [], backgroundStatus: basis.recipe.splitBackground ? "missing" : "disabled",
  });
  const begin = vi.fn<StudioAutoColorWorkflowPort["begin"]>((recipe) => {
    if (!valid) return null;
    const character = recipe.character;
    return { recipe, source, scopeKey, toolKey, selectedLayerId, sourceWorkId: null, groupKey: "groups",
      characterImage: character.kind === "image" ? images.find(image => image.id === character.layerId) ?? null : null,
      backgroundImage: recipe.backgroundLayerId ? images.find(image => image.id === recipe.backgroundLayerId) ?? null : null };
  });
  const prepare = vi.fn<StudioAutoColorWorkflowPort["prepare"]>(async basis => prepared(basis));
  const apply = vi.fn<StudioAutoColorWorkflowPort["apply"]>((_output, basis) => ({
    ok: true, owned: {
      scopeKey, toolKey, groupKey: "groups", sourceGroupKey: "source-group", inputKey: "opaque-host-input",
      sourceAfter: { ...source, hidden: true },
      hintsAfter: [basis.characterImage, basis.backgroundImage].filter((image): image is Image => image !== null).map(image => ({ ...image, hidden: true })),
      outputs: [{ ...source, id: "base", src: "base.png" }, { ...source, id: "line-result", src: "transparent-line.png" }],
    },
  }));
  const cancel = vi.fn(), onPrepared = vi.fn(), onDisarm = vi.fn();
  const port: StudioAutoColorWorkflowPort = {
    get scopeKey() { return scopeKey; }, get toolKey() { return toolKey; },
    get selectedLayerId() { return selectedLayerId; },
    get sourceOptions() {
      return images.map(image => ({ id: image.id, name: image.name ?? image.id, contentKey: image.src,
        geometryKey: "same-geometry", hidden: image.hidden === true, unavailableReason: null }));
    },
    begin, prepare, apply, cancel,
    selectSource(id) { selectedLayerId = id; return true; },
  };
  return {
    port, begin, prepare, apply, cancel, onPrepared, onDisarm, prepared,
    getHints: () => hints,
    preview() { hints = { ...hints, seeds: [seed], revision: hints.revision + 1,
      pending: { id: seed.id, nonce: 1, color: seed.color } }; },
    complete() { hints = { ...hints, seeds: [{ ...seed }], revision: hints.revision + 1,
      completedRevision: hints.completedRevision + 1, pending: null }; },
    changeImage(id: string, src: string) { images = images.map(image => image.id === id ? { ...image, src } : image); },
    addResult() { images = [...images, { ...source, id: "generated", src: "generated.png" }]; },
    changeScope() { scopeKey = "other-document:page"; },
    changeTool() { toolKey = "eraser"; },
    invalidateOwned() { valid = false; },
  };
}

function mount(f: ReturnType<typeof fixture>, wrapper?: (props: PropsWithChildren) => ReactNode) {
  return renderHook(() => {
    const [selection, onSelection] = useState(() => createStudioAutoColorWorkflowSelection(f.port));
    const flow = useStudioAutoColorWorkflow({
      port: f.port, selection, onSelection, getHints: f.getHints,
      onPrepared: f.onPrepared, onDisarm: f.onDisarm,
    });
    return { flow, selection };
  }, { wrapper });
}

describe("명시한 자동 밑색 세션", () => {
  it("자체 커밋 전 문서 투영으로 성공 상태를 덮지 않고 실제 후속 변경은 중단한다", async () => {
    const f = fixture();
    let publishing = false;
    const apply = f.apply.getMockImplementation();
    if (!apply) throw new Error("채색 적용 fixture가 없습니다.");
    f.apply.mockImplementation((...args) => {
      const result = apply(...args);
      if (result.ok) {
        publishing = true;
        f.invalidateOwned();
      }
      return result;
    });
    const port = Object.assign(f.port, { isOwnCommitProjectionPending: () => publishing });
    const view = renderHook(() => {
      const [selection, onSelection] = useState(() => createStudioAutoColorWorkflowSelection(port));
      return useStudioAutoColorWorkflow({
        port, selection, onSelection, getHints: f.getHints, onPrepared: f.onPrepared, onDisarm: f.onDisarm,
      });
    });
    await act(async () => view.result.current.setAutomatic(true));
    await act(async () => { f.complete(); view.rerender(); });
    await act(() => vi.dynamicImportSettled());
    expect(f.apply).toHaveBeenCalledOnce();
    expect(view.result.current.automatic).toBe(true);
    expect(view.result.current.status).toContain("밑색 결과를 한 번에 적용했어요.");

    act(() => { publishing = false; view.rerender(); });
    expect(view.result.current.automatic).toBe(false);
    expect(view.result.current.status).toContain("자동 적용을 멈췄어요.");
    expect(f.apply).toHaveBeenCalledOnce();
  });

  it("부모가 문서 연결을 갱신하는 중에도 완료한 힌트를 한 번만 적용한다", async () => {
    const f = fixture();
    let ready = false;
    function Panel({ port }: { port: StudioAutoColorWorkflowPort }) {
      const [selection, onSelection] = useState(() => createStudioAutoColorWorkflowSelection(port));
      const flow = useStudioAutoColorWorkflow({
        port, selection, onSelection, getHints: f.getHints, onPrepared: f.onPrepared, onDisarm: f.onDisarm,
      });
      return <button type="button" data-automatic={flow.automatic} onClick={() => flow.setAutomatic(true)}>자동 적용</button>;
    }
    function Host({ revision }: { revision: number }) {
      useLayoutEffect(() => { ready = true; return () => { ready = false; }; }, [revision]);
      return <Panel port={{ ...f.port, begin: (...args) => ready ? f.begin(...args) : null }} />;
    }
    const view = render(<Host revision={0} />);
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "자동 적용" })); });
    expect(f.prepare).toHaveBeenCalledOnce();
    expect(f.apply).not.toHaveBeenCalled();
    f.complete();
    view.rerender(<Host revision={1} />);
    await waitFor(() => expect(f.apply).toHaveBeenCalledOnce());
    expect(screen.getByRole("button", { name: "자동 적용" }).getAttribute("data-automatic")).toBe("true");
  });

  it("자동은 기본 꺼짐이며 켠 뒤에도 pointerdown은 적용하지 않고 완료 획 한 번만 적용한다", async () => {
    const f = fixture(), view = mount(f);
    act(() => { f.complete(); view.rerender(); });
    expect(view.result.current.flow.automatic).toBe(false);
    expect(f.prepare).not.toHaveBeenCalled();
    expect(f.apply).not.toHaveBeenCalled();
    await act(async () => { view.result.current.flow.setAutomatic(true); });
    await waitFor(() => expect(view.result.current.flow.running).toBe(false));
    expect(f.prepare).toHaveBeenCalledOnce();
    expect(f.apply).not.toHaveBeenCalled();
    act(() => { f.preview(); view.rerender(); });
    expect(f.apply).not.toHaveBeenCalled();
    await act(async () => { f.complete(); view.rerender(); });
    expect(f.prepare).toHaveBeenCalledTimes(2);
    // 입력 계획이 끝난 뒤 실제 밑색·선화 합성 모듈을 읽어야 원고에 적용한다.
    await act(() => vi.dynamicImportSettled());
    expect(view.result.current.flow.running).toBe(false);
    expect(f.apply).toHaveBeenCalledOnce();
    expect(f.apply.mock.calls[0]?.[3]).toEqual({ automatic: true });
    act(() => { f.addResult(); view.rerender(); });
    expect(f.apply).toHaveBeenCalledOnce();
    expect(view.result.current.flow.automatic).toBe(true);
  });

  it("이미지 힌트를 선택하면 직접 그린 표본은 섞지 않고 해당 이미지 내용 변경만 실행한다", async () => {
    const f = fixture(), view = mount(f);
    act(() => { view.result.current.flow.configure({ ...view.result.current.selection,
      characterKind: "image", characterLayerId: "character" }); });
    await act(async () => { view.result.current.flow.setAutomatic(true); });
    expect(f.prepare.mock.calls[0]?.[0].recipe.character).toEqual({ kind: "image", layerId: "character" });
    act(() => { f.complete(); view.rerender(); });
    expect(f.apply).not.toHaveBeenCalled();
    await act(async () => { f.changeImage("character", "character-updated.png"); view.rerender(); });
    await act(() => vi.dynamicImportSettled());
    expect(f.apply).toHaveBeenCalledOnce();
    act(() => { f.addResult(); view.rerender(); });
    expect(f.apply).toHaveBeenCalledOnce();
  });

  it.each(["toggle", "document", "tool", "unmount"] as const)("계산 중 %s 변경은 신호와 늦은 적용을 취소한다", async cause => {
    const f = fixture(), view = mount(f);
    await act(async () => { view.result.current.flow.setAutomatic(true); });
    const hold = deferred<StudioAutoColorWorkflowPrepared>();
    let signal: AbortSignal | undefined, basis: StudioAutoColorWorkflowBasis | undefined;
    f.prepare.mockImplementation((nextBasis, nextSignal) => { basis = nextBasis; signal = nextSignal; return hold.promise; });
    act(() => { f.complete(); view.rerender(); });
    await waitFor(() => expect(f.prepare).toHaveBeenCalledTimes(2));
    act(() => {
      if (cause === "toggle") view.result.current.flow.setAutomatic(false);
      if (cause === "document") { f.changeScope(); view.rerender(); }
      if (cause === "tool") { f.changeTool(); view.rerender(); }
      if (cause === "unmount") view.unmount();
    });
    expect(signal?.aborted).toBe(true);
    const completedBasis = basis;
    if (!completedBasis) throw new Error("실제 계산 basis가 필요해요.");
    await act(async () => { hold.resolve(f.prepared(completedBasis)); });
    expect(f.apply).not.toHaveBeenCalled();
    if (cause !== "unmount") expect(view.result.current.flow.automatic).toBe(false);
  });

  it("같은 선화의 역할 변경은 owned를 보존하고 수동 적용 뒤에만 자동을 다시 허용한다", async () => {
    const f = fixture(), view = mount(f);
    await act(async () => { view.result.current.flow.setAutomatic(true); });
    await act(async () => { f.complete(); view.rerender(); });
    await act(() => vi.dynamicImportSettled());
    expect(f.apply).toHaveBeenCalledOnce();
    const prior = f.apply.mock.results[0]?.value;
    if (!prior?.ok) throw new Error("첫 결과의 소유권이 필요해요.");
    act(() => { view.result.current.flow.configure({ ...view.result.current.selection, characterKind: "image", characterLayerId: "character" }); });
    expect(view.result.current.flow.automatic).toBe(false);
    expect(view.result.current.flow.automaticUnavailableReason).toContain("수동");
    act(() => view.result.current.flow.setAutomatic(true));
    expect(view.result.current.flow.automatic).toBe(false);
    await act(async () => { view.result.current.flow.plan(); });
    expect(f.begin).toHaveBeenLastCalledWith(expect.objectContaining({ character: { kind: "image", layerId: "character" } }), prior.owned);
    await act(async () => { view.result.current.flow.apply(); });
    await act(() => vi.dynamicImportSettled());
    expect(f.apply).toHaveBeenCalledTimes(2);
    expect(f.apply.mock.calls[1]?.[2]).toBe(prior.owned);
    expect(f.apply.mock.calls[1]?.[3]).toEqual({ automatic: false });
    await act(async () => { view.result.current.flow.setAutomatic(true); });
    expect(view.result.current.flow.automatic).toBe(true);
  });

  it("사용자가 소유 결과를 바꾸면 후속 힌트가 와도 덮어쓰지 않는다", async () => {
    const f = fixture(), view = mount(f);
    await act(async () => { view.result.current.flow.setAutomatic(true); });
    await act(async () => { f.complete(); view.rerender(); });
    await act(() => vi.dynamicImportSettled());
    expect(f.apply).toHaveBeenCalledOnce();
    act(() => { f.invalidateOwned(); view.rerender(); });
    expect(view.result.current.flow.automatic).toBe(false);
    act(() => { f.complete(); view.rerender(); });
    expect(f.apply).toHaveBeenCalledOnce();
  });
});
