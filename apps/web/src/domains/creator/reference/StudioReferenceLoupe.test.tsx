// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { StrictMode } from "react";
import { useI18n, resolveTranslationForDisplay } from "@/shared/lib/i18n";
import { StudioReferenceLoupeControls } from "./StudioReferenceLoupeControls";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StudioReferenceLoupe } from "./StudioReferenceLoupe";
import { useStudioReferenceLoupe } from "./useStudioReferenceLoupe";
import type { StudioAsset } from "../assets/asset-library";
import { DEFAULT_STUDIO_REFERENCE_BOARD_ITEM_VIEW, type StudioReferenceBoardDocument, type StudioReferenceBoardItem } from "../studio-reference-board";
import { defaultReferencePanelSettings } from "../workspace/reference-panel";

const initialLanguage = useI18n.getState().lang;
const SOURCE = "data:image/png;base64,AAAA";
const item: StudioReferenceBoardItem = { id: "reference", asset: { sha256: "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", width: 2, height: 2 }, view: { ...DEFAULT_STUDIO_REFERENCE_BOARD_ITEM_VIEW } };
const scope: StudioReferenceBoardDocument = { version: 1, items: [item] };
const asset: StudioAsset = { id: "asset", name: "참고 원본", dataUrl: SOURCE, width: 2, height: 2, createdAt: 1 };
const cache = { itemId: item.id, source: SOURCE, raster: { width: 2, height: 2, data: new Uint8ClampedArray([11, 22, 33, 255, 40, 50, 60, 255, 70, 80, 90, 255, 4, 5, 6, 255]) } };
const layout = defaultReferencePanelSettings(375, 812);
const renders = vi.fn();
const commit = vi.fn();
const frames = new Map<number, FrameRequestCallback>();
let nextFrame = 0;

function Harness({ enabled = true, source = SOURCE, sourceCache = cache }: { enabled?: boolean; source?: string; sourceCache?: typeof cache }) {
  renders();
  const loupe = useStudioReferenceLoupe({ enabled, selectedId: item.id, asset: source === SOURCE ? asset : { ...asset, dataUrl: source }, cache: sourceCache, scope, layout });
  return <div data-reference-board-canvas>
    <button type="button" onPointerDown={(event) => loupe.preview(item, item.view, event)}
      onPointerMove={(event) => loupe.preview(item, item.view, event)}
      onPointerUp={(event) => loupe.finish(item, item.view, event, commit)}
      onPointerCancel={loupe.hide} onPointerLeave={loupe.hide}>참고 원본</button>
    <StudioReferenceLoupe store={loupe.store} />
  </div>;
}

function flushFrames() {
  act(() => { const scheduled = [...frames.values()]; frames.clear(); scheduled.forEach(callback => callback(16)); });
}
function loupe() { return document.querySelector('[data-studio-eyedropper-loupe="true"]'); }

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
  frames.clear(); nextFrame = 0; commit.mockClear(); renders.mockClear();
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => { const id = ++nextFrame; frames.set(id, callback); return id; });
  vi.stubGlobal("cancelAnimationFrame", (id: number) => { frames.delete(id); });
  vi.stubGlobal("PointerEvent", class extends MouseEvent {
    readonly pointerType: string;
    constructor(type: string, init: PointerEventInit = {}) { super(type, init); this.pointerType = init.pointerType ?? "mouse"; }
  });
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 100, 100));
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
});
afterEach(() => { cleanup(); useI18n.setState({ lang: initialLanguage }); vi.restoreAllMocks(); vi.unstubAllGlobals(); frames.clear(); });

describe("레퍼런스 확대경 포인터 연결", () => {
  it("열린 확대경과 종료 안내가 언어 변경에 반응하고 미번역 언어에는 영어로 표시한다", async () => {
    const onExit = vi.fn();
    const ui = render(<><Harness /><StudioReferenceLoupeControls status={null} onExit={onExit} /></>);
    fireEvent.pointerMove(ui.getByRole("button", { name: "참고 원본" }), { clientX: 50, clientY: 50 }); flushFrames();
    await waitFor(() => expect(loupe()?.textContent).toContain("원본 픽셀"));
    act(() => { useI18n.setState({ lang: "en" }); });
    await waitFor(() => expect(loupe()?.textContent).toContain("Source pixels"));
    expect(loupe()?.textContent).not.toContain("원본 픽셀");
    expect(ui.getByText("Press a source pixel to pick its color.")).toBeTruthy();
    const exitButton = ui.getByRole("button", { name: "Turn off reference image eyedropper" });
    expect(exitButton.textContent).toBe("Exit eyedropper");
    fireEvent.keyDown(exitButton, { key: "Escape" }); expect(onExit).toHaveBeenCalledOnce();
    const data = cache.raster.data.slice(); data[15] = 0;
    ui.rerender(<><Harness sourceCache={{ ...cache, raster: { ...cache.raster, data } }} /><StudioReferenceLoupeControls status={null} onExit={onExit} /></>);
    fireEvent.pointerMove(ui.getByRole("button", { name: "참고 원본" }), { clientX: 50, clientY: 50 }); flushFrames();
    await waitFor(() => expect(loupe()?.textContent).toContain("Transparent"));
    expect(resolveTranslationForDisplay("fr", "studio.referenceLoupe.sample")).toBe("Source pixels");
  });
  it("StrictMode에서도 원본 색·좌표를 표시하며 hover는 패널 재렌더나 색 적용을 만들지 않는다", async () => {
    const ui = render(<StrictMode><Harness /></StrictMode>); const initialRenders = renders.mock.calls.length;
    fireEvent.pointerMove(ui.getByRole("button"), { clientX: 50, clientY: 50, pointerType: "mouse" });
    flushFrames();
    await waitFor(() => expect(loupe()?.textContent).toContain("#040506"));
    await waitFor(() => expect(loupe()?.textContent).toContain("원본 픽셀"));
    await waitFor(() => expect(loupe()?.textContent).toContain("X 1 · Y 1"));
    expect(loupe()?.textContent).not.toContain("주 색");
    expect(renders).toHaveBeenCalledTimes(initialRenders);
    expect(commit).not.toHaveBeenCalled();
  });
  it("포인터 이탈·취소가 예약된 프레임도 제거한다", async () => {
    const ui = render(<Harness />); const button = ui.getByRole("button");
    fireEvent.pointerMove(button, { clientX: 50, clientY: 50 }); fireEvent.pointerLeave(button);
    expect(frames.size).toBe(0); flushFrames(); expect(loupe()).toBeNull();
    fireEvent.pointerMove(button, { clientX: 50, clientY: 50 }); flushFrames(); await waitFor(() => expect(loupe()).not.toBeNull());
    fireEvent.pointerCancel(button); expect(loupe()).toBeNull(); expect(commit).not.toHaveBeenCalled();
  });
  it("선택 원본 변경·모드 종료·unmount 후에는 이전 캐시와 미리보기를 남기지 않는다", () => {
    const ui = render(<Harness />); fireEvent.pointerMove(ui.getByRole("button"), { clientX: 50, clientY: 50 }); flushFrames();
    ui.rerender(<Harness source="data:image/png;base64,BBBB" />); expect(loupe()).toBeNull();
    fireEvent.pointerMove(ui.getByRole("button"), { clientX: 50, clientY: 50 }); flushFrames(); expect(loupe()).toBeNull();
    ui.rerender(<Harness />); fireEvent.pointerMove(ui.getByRole("button"), { clientX: 50, clientY: 50 }); flushFrames();
    ui.rerender(<Harness enabled={false} />); expect(loupe()).toBeNull();
    ui.rerender(<Harness />); fireEvent.pointerMove(ui.getByRole("button"), { clientX: 50, clientY: 50 }); ui.unmount();
    expect(frames.size).toBe(0); flushFrames(); expect(loupe()).toBeNull();
  });
  it("투명한 원본은 이전 색 대신 투명으로 표시하고 이미지 밖에서는 숨긴다", async () => {
    const ui = render(<Harness />); fireEvent.pointerMove(ui.getByRole("button"), { clientX: 50, clientY: 50 }); flushFrames();
    await waitFor(() => expect(loupe()?.textContent).toContain("#040506"));
    const data = cache.raster.data.slice(); data[15] = 0;
    ui.rerender(<Harness sourceCache={{ ...cache, raster: { ...cache.raster, data } }} />);
    fireEvent.pointerMove(ui.getByRole("button"), { clientX: 50, clientY: 50 }); flushFrames();
    await waitFor(() => expect(loupe()?.textContent).toContain("투명")); expect(loupe()?.textContent).not.toContain("#040506");
    fireEvent.pointerMove(ui.getByRole("button"), { clientX: 1, clientY: 1 }); flushFrames();
    expect(loupe()).toBeNull(); expect(commit).not.toHaveBeenCalled();
  });
  it("터치 이동 중 확대하고 놓은 마지막 좌표를 기존 색 선택 콜백으로 전달한다", async () => {
    const ui = render(<Harness />); const button = ui.getByRole("button");
    fireEvent.pointerDown(button, { clientX: 50, clientY: 50, pointerType: "touch" }); flushFrames();
    await waitFor(() => expect(loupe()?.textContent).toContain("#040506"));
    fireEvent.pointerMove(button, { clientX: 40, clientY: 40, pointerType: "touch" }); flushFrames();
    await waitFor(() => expect(loupe()?.textContent).toContain("#0b1621"));
    expect(commit).not.toHaveBeenCalled();
    fireEvent.pointerUp(button, { clientX: 40, clientY: 40, pointerType: "touch" });
    expect(commit).toHaveBeenCalledExactlyOnceWith(item, item.view, expect.objectContaining({ clientX: 40, clientY: 40 }));
    expect(loupe()).toBeNull();
  });
});
