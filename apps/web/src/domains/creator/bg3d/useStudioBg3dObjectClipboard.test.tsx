// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useLayoutEffect } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useStudioBg3dObjectClipboard } from "./useStudioBg3dObjectClipboard";
import { StudioBg3dObjectClipboardPanel } from "./StudioBg3dObjectClipboardPanel";
import { createDefaultStudioBg3dSceneDocument } from "./studio-bg3d-scene-document";
import { resolveStudioBg3dDeviceQuality } from "./studio-bg3d-device-quality";
import { createStudioBg3dViewportHostRef } from "./useStudioBg3dViewportHost";
import type { StudioBg3dObjectClipboardHost, StudioBg3dObjectClipboardState } from "./studio-bg3d-object-clipboard-ports";

const controller = vi.hoisted(() => ({ copy: vi.fn(), paste: vi.fn(), duplicate: vi.fn(), writeEvent: vi.fn(), cancel: vi.fn(), dispose: vi.fn() }));
let publish: ((state: StudioBg3dObjectClipboardState) => void) | null = null;
vi.mock("./studio-bg3d-object-clipboard-controller", () => ({
  createStudioBg3dObjectClipboardController: (_read: () => StudioBg3dObjectClipboardHost, update: (state: StudioBg3dObjectClipboardState) => void) => { publish = update; return controller; },
}));
vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({ useBilingual: () => (ko: string) => ko }));
beforeEach(() => { vi.clearAllMocks(); publish = null; });
afterEach(cleanup);

function fixture() {
  const document = createDefaultStudioBg3dSceneDocument();
  const host: StudioBg3dObjectClipboardHost = { open: true, session: { current: { epoch: 1 } },
    live: { current: { document, primitives: [], customModels: [], revision: 0 } }, selectedIds: new Set(["box"]),
    attachments: { current: new Map() }, storageIds: { current: new Map() }, cache: new Map(), pending: new Map(),
    renderer: null, materialBackend: "webgl", quality: resolveStudioBg3dDeviceQuality({ document, mode: "edit", signals: {} }),
    viewport: createStudioBg3dViewportHostRef(), scope: { current: null }, smartPlacement: undefined,
    isAvailable: () => true, isSessionCurrent: () => true, replace: () => host.live.current, commitHistory: vi.fn(), select: vi.fn(), notify: vi.fn() };
  let currentClipboard: ReturnType<typeof useStudioBg3dObjectClipboard> | null = null;
  function Fixture({ second = false }: { readonly second?: boolean }) {
    const clipboard = useStudioBg3dObjectClipboard(host);
    useLayoutEffect(() => { currentClipboard = clipboard; }, [clipboard]);
    return <section ref={host.scope}><section key={second ? "second" : "first"} ref={host.viewport} data-testid="viewport"><canvas /><input aria-label="오브젝트 이름" /></section>
      <textarea aria-label="장면 메모" /><StudioBg3dObjectClipboardPanel clipboard={clipboard} /></section>;
  }
  const mounted = render(<Fixture />);
  fireEvent.click(screen.getByText("오브젝트 복사·붙여넣기"));
  return { ...mounted, host, async ready() { await waitFor(() => expect(screen.getByRole("button", { name: "복사" }).hasAttribute("disabled")).toBe(false)); },
    viewport: screen.getByTestId("viewport"), remount: () => mounted.rerender(<Fixture second />), get clipboard() { return currentClipboard; } };
}
function clipboardEvent(type: "copy" | "cut" | "paste", text = "") {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(event, "clipboardData", { value: { getData: () => text, setData: vi.fn() } }); return event;
}

describe("실제 클립보드 패널과 뷰포트 입력 경계", () => {
  it("간편·정밀 모드가 뷰포트를 다시 마운트해도 새 요소에 포커스와 복사 동작을 연결한다", async () => {
    const f = fixture(); await f.ready(); const old = f.viewport; f.remount();
    const next = screen.getByTestId("viewport"); expect(next).not.toBe(old);
    await waitFor(() => expect(next.getAttribute("tabindex")).toBe("0")); expect(old.hasAttribute("tabindex")).toBe(false);
    next.focus(); const event = clipboardEvent("copy"); next.dispatchEvent(event);
    expect(controller.writeEvent).toHaveBeenCalledOnce(); expect(controller.writeEvent).toHaveBeenCalledWith(event, false);
  });
  it("패널 버튼은 복사·잘라내기·붙여넣기·복제 동작에 연결된다", async () => {
    const f = fixture(); await f.ready();
    fireEvent.click(screen.getByRole("button", { name: "복사" }));
    fireEvent.click(screen.getByRole("button", { name: "잘라내기" }));
    fireEvent.click(screen.getByRole("button", { name: "붙여넣기" }));
    fireEvent.click(screen.getByRole("button", { name: "복제 배치" }));
    expect(controller.copy.mock.calls).toEqual([[], [true]]); expect(controller.paste).toHaveBeenCalledOnce(); expect(controller.duplicate).toHaveBeenCalledOnce();
  });
  it("뷰포트를 포커스한 기본 clipboard 이벤트만 가로채고 Ctrl+C의 브라우저 기본 동작은 유지한다", async () => {
    const f = fixture(); await f.ready(); f.viewport.focus();
    expect(f.viewport.tabIndex).toBe(0);
    const outer = vi.fn(); window.addEventListener("keydown", outer);
    try {
      const key = new KeyboardEvent("keydown", { key: "c", ctrlKey: true, bubbles: true, cancelable: true }); f.viewport.dispatchEvent(key);
      expect(key.defaultPrevented).toBe(false); expect(outer).not.toHaveBeenCalled();
      const event = clipboardEvent("copy"); f.viewport.dispatchEvent(event); expect(controller.writeEvent).toHaveBeenCalledWith(event, false);
      const cut = clipboardEvent("cut"); f.viewport.dispatchEvent(cut); expect(controller.writeEvent).toHaveBeenLastCalledWith(cut, true);
    } finally { window.removeEventListener("keydown", outer); }
  });
  it("뷰포트 안의 텍스트 입력과 장면 메모에서는 일반 텍스트 클립보드를 보존한다", async () => {
    const f = fixture(); await f.ready();
    for (const target of [screen.getByLabelText("오브젝트 이름"), screen.getByLabelText("장면 메모")]) {
      target.focus(); const copy = clipboardEvent("copy"), paste = clipboardEvent("paste", "TOONSTUDIO_BG3D_OBJECTS_V1\n{}");
      target.dispatchEvent(copy); target.dispatchEvent(paste); fireEvent.keyDown(target, { key: "d", ctrlKey: true });
      expect(copy.defaultPrevented).toBe(false); expect(paste.defaultPrevented).toBe(false);
    }
    expect(controller.writeEvent).not.toHaveBeenCalled(); expect(controller.paste).not.toHaveBeenCalled(); expect(controller.duplicate).not.toHaveBeenCalled();
  });
  it("식별자가 있는 오브젝트 붙여넣기만 처리하고 중복 단축키의 repeat을 무시한다", async () => {
    const f = fixture(); await f.ready(); f.viewport.focus();
    const plain = clipboardEvent("paste", "일반 텍스트"); f.viewport.dispatchEvent(plain); expect(plain.defaultPrevented).toBe(false);
    const text = "TOONSTUDIO_BG3D_OBJECTS_V1\n{}", object = clipboardEvent("paste", text); f.viewport.dispatchEvent(object);
    expect(object.defaultPrevented).toBe(true); expect(controller.paste).toHaveBeenCalledWith(text);
    fireEvent.keyDown(f.viewport, { key: "d", ctrlKey: true }); fireEvent.keyDown(f.viewport, { key: "d", ctrlKey: true, repeat: true });
    expect(controller.duplicate).toHaveBeenCalledOnce();
  });
  it("원본 준비 중 Esc는 모달을 닫지 않고 작업을 취소하고 unmount는 listener와 소유권을 해제한다", async () => {
    const f = fixture(); await f.ready(); f.viewport.focus();
    act(() => { publish?.({ busy: true, preview: null, error: null, message: null }); expect(f.clipboard?.isBusy()).toBe(true); });
    expect(screen.getByRole("button", { name: "배치 취소" }).hasAttribute("disabled")).toBe(false);
    const escape = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }); f.viewport.dispatchEvent(escape);
    expect(escape.defaultPrevented).toBe(true); expect(controller.cancel).toHaveBeenCalledOnce();
    f.unmount(); expect(controller.dispose).toHaveBeenCalledOnce();
    window.dispatchEvent(clipboardEvent("copy")); expect(controller.writeEvent).not.toHaveBeenCalled();
  });
});
