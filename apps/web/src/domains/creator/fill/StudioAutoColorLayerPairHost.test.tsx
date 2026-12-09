// @vitest-environment jsdom
import { cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { StudioAutoColorHintsPanel } from "../StudioAutoColorHintsPanel";
import { createStudioAutoColorHintsDemoRequest } from "../studio-auto-color-hints-summary";
import { planStudioAutoColorHints } from "../studio-auto-color-hints";
import { useStudioAutoColorLayerPairHost, type StudioAutoColorLayerPairHostModel } from "./useStudioAutoColorLayerPairHost";
import type { El } from "../studio-element-model";
import { createStudioMutationAuthorityTestHarness } from "../studio-cuttoon-editor/runtime/studio-mutation-authority.test-helper";

const png = { baseDataUrl: "data:image/png;base64,YmFzZQ==", lineDataUrl: "data:image/png;base64,bGluZQ==", width: 8, height: 8 };
function model(): StudioAutoColorLayerPairHostModel {
  const selected: El = { id: "image", type: "image", src: "original.png", x: 0, y: 0, width: 80, height: 80, rotation: 0 };
  return { ...createStudioMutationAuthorityTestHarness().handlers, selected, elements: [selected], groups: [], currentPageId: "page-1", masterEditMode: false,
    studioRoute: undefined, selectedImageHasActiveFilters: false,
    inspectorInteractionPolicy: { global: { disabled: false }, page: { disabled: false }, selection: { disabled: false }, reasons: [] },
    commit: vi.fn(() => true), setSelectedId: vi.fn() };
}
afterEach(() => { cleanup(); vi.restoreAllMocks(); });
function mockEncoding() {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation((() => ({
    createImageData: (width: number, height: number) => ({ width, height, data: new Uint8ClampedArray(width * height * 4) }),
    putImageData: vi.fn(),
  })) as never);
  return vi.spyOn(HTMLCanvasElement.prototype, "toDataURL");
}

describe("색 힌트 UI에서 두 레이어를 문서에 적용", () => {
  it("UI→계획→두 PNG→호스트 한 commit, 한 undo 항목으로 원본 표시 상태를 복원한다", async () => {
    const state = model();
    const before = state.elements;
    const history: El[][] = [];
    let document = before;
    state.commit = vi.fn(next => { history.push(document); document = next; return true; });
    mockEncoding().mockReturnValueOnce(png.baseDataUrl).mockReturnValueOnce(png.lineDataUrl);
    const request = createStudioAutoColorHintsDemoRequest();
    function Host() {
      const bridge = useStudioAutoColorLayerPairHost(state);
      return <StudioAutoColorHintsPanel request={request} targetKey={bridge.targetKey} onApplyLayerPair={bridge.onApplyLayerPair}
        layerPairUnavailableReason={bridge.layerPairUnavailableReason} />;
    }
    render(<Host />);
    fireEvent.click(screen.getByRole("button", { name: "힌트 계획 실행" }));
    fireEvent.click(await screen.findByRole("radio", { name: /투명 선화·밑색 레이어/ }));
    fireEvent.click(screen.getByRole("button", { name: "투명 선화·밑색 레이어로 적용" }));
    await waitFor(() => expect(state.commit).toHaveBeenCalledTimes(1));
    expect(document).toHaveLength(3);
    expect(document[0]).toMatchObject({ id: "image", src: "original.png", hidden: true });
    expect(document[1]).toMatchObject({ src: png.baseDataUrl, layerRole: "color" });
    expect(document[2]).toMatchObject({ src: png.lineDataUrl, layerRole: "lineart" });
    expect(history).toHaveLength(1);
    document = history.pop()!;
    expect(document).toBe(before);
    expect(document[0]?.hidden).toBeUndefined();
  });
  it.each(["page", "id", "src", "master"] as const)("대상 변경 뒤 오래된 콜백을 거절한다: %s", change => {
    const first = model();
    const { result, rerender } = renderHook(props => useStudioAutoColorLayerPairHost(props), { initialProps: first });
    const old = result.current.onApplyLayerPair;
    const next = { ...first };
    if (change === "page") next.currentPageId = "page-2";
    if (change === "master") next.masterEditMode = true;
    if ((change === "id" || change === "src") && first.selected?.type === "image") {
      next.selected = { ...first.selected, [change]: "changed" }; next.elements = [next.selected];
    }
    rerender(next);
    expect(old(png)).toBe(false);
    expect(first.commit).not.toHaveBeenCalled();
  });
  it("읽기 전용 전환·언마운트·commit 거절은 성공으로 표시하지 않는다", () => {
    const first = model();
    const { result, rerender, unmount } = renderHook(props => useStudioAutoColorLayerPairHost(props), { initialProps: first });
    const old = result.current.onApplyLayerPair;
    rerender({ ...first, inspectorInteractionPolicy: { ...first.inspectorInteractionPolicy, page: { disabled: true, reason: "검토 잠금" } } });
    expect(old(png)).toBe(false);
    rerender({ ...first, commit: vi.fn(() => false) });
    expect(result.current.onApplyLayerPair(png)).toBe(false);
    expect(first.setSelectedId).not.toHaveBeenCalled();
    unmount();
    expect(old(png)).toBe(false);
  });
  it("계획 도중 문서 identity가 바뀌면 결과를 적용 가능 상태로 내보내지 않는다", async () => {
    const request = createStudioAutoColorHintsDemoRequest();
    let finish!: (plan: ReturnType<typeof planStudioAutoColorHints>) => void;
    const onRun = vi.fn(() => new Promise<ReturnType<typeof planStudioAutoColorHints>>(resolve => { finish = resolve; }));
    const apply = vi.fn();
    const { rerender } = render(<StudioAutoColorHintsPanel request={request} targetKey="doc-a" onRun={onRun} onApplyLayerPair={apply} />);
    fireEvent.click(screen.getByRole("button", { name: "힌트 계획 실행" }));
    await waitFor(() => expect(onRun).toHaveBeenCalledOnce());
    rerender(<StudioAutoColorHintsPanel request={request} targetKey="doc-b" onRun={onRun} onApplyLayerPair={apply} />);
    finish(planStudioAutoColorHints(request));
    await waitFor(() => expect(screen.getByRole("button", { name: "힌트 계획 실행" })).toBeTruthy());
    expect(screen.queryByRole("radio", { name: /투명 선화·밑색 레이어/ })).toBeNull();
    expect(apply).not.toHaveBeenCalled();
  });
  it("두 번째 PNG 인코딩 실패 시 밑색만 부분 적용하지 않는다", async () => {
    const apply = vi.fn();
    mockEncoding().mockReturnValueOnce(png.baseDataUrl).mockReturnValueOnce("data:,");
    render(<StudioAutoColorHintsPanel request={createStudioAutoColorHintsDemoRequest()} onApplyLayerPair={apply} />);
    fireEvent.click(screen.getByRole("button", { name: "힌트 계획 실행" }));
    fireEvent.click(await screen.findByRole("radio", { name: /투명 선화·밑색 레이어/ }));
    fireEvent.click(screen.getByRole("button", { name: "투명 선화·밑색 레이어로 적용" }));
    expect((await screen.findByRole("alert")).textContent).toContain("PNG");
    expect(apply).not.toHaveBeenCalled();
  });
});
