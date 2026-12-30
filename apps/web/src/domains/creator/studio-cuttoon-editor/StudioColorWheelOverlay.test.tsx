// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioColorWheelOverlay } from "../color/StudioColorWheelOverlay";
import { StudioColorWorkspaceProvider } from "../color/StudioColorWorkspaceContext";
import { useI18n } from "@/shared/lib/i18n-core";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  useI18n.getState().setLang("ko");
});

describe("StudioColorWheelOverlay 좌측 레일 팝오버 & 롱프레스 원형 휠 회귀 검증", () => {
  it("화면에서 고른 색은 한 번만 반영하고 나중에 직접 쓴 색을 덮지 않는다", async () => {
    const first = Promise.withResolvers<{ sRGBHex: string }>();
    const second = Promise.withResolvers<{ sRGBHex: string }>();
    const open = vi.fn<(options: { signal: AbortSignal }) => Promise<{ sRGBHex: string }>>()
      .mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    vi.stubGlobal("isSecureContext", true);
    vi.stubGlobal("EyeDropper", class { open = open; });
    const onSelect = vi.fn();
    render(<StudioColorWheelOverlay open center={null} colors={[]} onSelect={onSelect} onClose={vi.fn()} />);
    const pick = screen.getByRole("button", { name: "화면에서 색 가져오기" });
    const hex = screen.getByRole("textbox", { name: "16진수 색상 코드" });
    expect(hex).toBeInstanceOf(HTMLInputElement);
    expect(open).not.toHaveBeenCalled();
    fireEvent.click(pick);
    await act(async () => first.resolve({ sRGBHex: "#49A8B7" }));
    expect(hex instanceof HTMLInputElement && hex.value).toBe("#49a8b7");
    expect(onSelect).toHaveBeenCalledExactlyOnceWith("#49a8b7");
    fireEvent.click(pick);
    fireEvent.change(hex, { target: { value: "#ad4234" } });
    expect(open.mock.calls[1][0].signal.aborted).toBe(true);
    await act(async () => second.resolve({ sRGBHex: "#eeeedd" }));
    expect(hex instanceof HTMLInputElement && hex.value).toBe("#ad4234");
    expect(onSelect).toHaveBeenCalledTimes(2);
    expect(onSelect).toHaveBeenLastCalledWith("#ad4234");
  });

  it("center가 null일 때(좌측 레일 색상 버튼 클릭) null 반환으로 캔버스를 먹통으로 만들지 않고 색상 선택 다이얼로그를 표시한다", () => {
    const onSelect = vi.fn();
    const onClose = vi.fn();
    render(
      <div>
        <button type="button" data-studio-rail-tool-id="color">
          <span className="studio-drawing-clarity-swatch" style={{ backgroundColor: "#7c3aed" }} />
        </button>
        <StudioColorWheelOverlay
          open
          center={null}
          colors={[]}
          onSelect={onSelect}
          onClose={onClose}
        />
      </div>,
    );

    const dialog = screen.getByRole("dialog", { name: "색상 선택" });
    expect(dialog).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "색상 #e11d48 선택" }));
    expect(onSelect).toHaveBeenCalledWith("#e11d48");

    const hexInput = dialog.querySelector<HTMLInputElement>('[data-studio-color-hex="true"]');
    expect(hexInput).not.toBeNull();
    fireEvent.change(hexInput!, { target: { value: "#2563eb" } });
    expect(onSelect).toHaveBeenCalledWith("#2563eb");

    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("채도와 명도를 각각 네이티브 키보드 범위 입력으로 변경하고 현재 색을 동기화한다", () => {
    const onSelect = vi.fn();
    render(<StudioColorWheelOverlay open center={null} colors={["#ff0000"]} onSelect={onSelect} onClose={vi.fn()} />);
    const saturation = screen.getByRole("slider", { name: "채도" });
    const brightness = screen.getByRole("slider", { name: "명도" });
    expect(saturation.getAttribute("type")).toBe("range");
    expect(brightness.getAttribute("type")).toBe("range");
    fireEvent.change(saturation, { target: { value: "50" } });
    expect(onSelect).toHaveBeenLastCalledWith("#ff8080");
    fireEvent.change(brightness, { target: { value: "50" } });
    expect(onSelect).toHaveBeenLastCalledWith("#804040");
    const hex = screen.getByRole("textbox", { name: "16진수 색상 코드" });
    expect(hex instanceof HTMLInputElement && hex.value).toBe("#804040");
  });

  it("색상 면의 모서리에서 표시를 밀어내지 않고 드래그를 시작한 손가락만 따라간다", () => {
    const onSelect = vi.fn();
    render(<StudioColorWheelOverlay open center={null} colors={["#ff0000"]} onSelect={onSelect} onClose={vi.fn()} />);
    const box = screen.getByRole("dialog").querySelector<HTMLElement>("[data-sv-box]");
    if (!box) throw new Error("채도와 명도 조절 영역이 없습니다.");
    const marker = box.querySelector<HTMLElement>(".studio-color-marker");
    vi.spyOn(box, "getBoundingClientRect").mockReturnValue(new DOMRect(12, 74, 260, 144));
    expect([marker?.style.left, marker?.style.top]).toEqual(["100%", "0%"]);
    expect(box.classList.contains("overflow-hidden")).toBe(false);
    fireEvent.pointerDown(box, { pointerId: 1, button: 0, clientX: 12, clientY: 74 });
    fireEvent.pointerMove(box, { pointerId: 2, buttons: 1, clientX: 55, clientY: 99 });
    expect(onSelect).toHaveBeenCalledExactlyOnceWith("#ffffff");
    expect([marker?.style.left, marker?.style.top]).toEqual(["0%", "0%"]);
    expect(screen.getByRole("button", { name: "색상 #ffffff 선택" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.pointerMove(box, { pointerId: 1, buttons: 1, clientX: 315, clientY: 255 });
    expect([marker?.style.left, marker?.style.top]).toEqual(["100%", "100%"]);
    expect(onSelect).toHaveBeenLastCalledWith("#000000");
    fireEvent.pointerUp(box, { pointerId: 1 });
    fireEvent.pointerMove(box, { pointerId: 1, clientX: 12, clientY: 74 });
    expect(onSelect).toHaveBeenCalledTimes(2);
  });

  it("최근 색 갱신 중 무채색을 지나도 색조를 유지하고 새로 열면 현재 색을 읽는다", () => {
    const onSelect = vi.fn();
    const picker = (open: boolean, color: string) => (
      <StudioColorWheelOverlay open={open} center={null} colors={[color]} onSelect={onSelect} onClose={vi.fn()} />
    );
    const { rerender } = render(picker(true, "#0000ff"));
    const saturation = screen.getByRole("slider", { name: "채도" });
    fireEvent.change(saturation, { target: { value: "0" } });
    rerender(picker(true, "#ffffff"));
    fireEvent.change(saturation, { target: { value: "100" } });
    expect(onSelect).toHaveBeenLastCalledWith("#0000ff");
    const brightness = screen.getByRole("slider", { name: "명도" });
    fireEvent.change(brightness, { target: { value: "0" } });
    rerender(picker(true, "#000000"));
    fireEvent.change(brightness, { target: { value: "100" } });
    expect(onSelect.mock.calls.flat()).toEqual(["#ffffff", "#0000ff", "#000000", "#0000ff"]);
    rerender(picker(false, "#0000ff"));
    rerender(picker(true, "#00ff00"));
    expect(screen.getByRole<HTMLInputElement>("textbox").value).toBe("#00ff00");
  });

  it("한글 조합 중 Escape는 남겨 두고 닫으면 열었던 단추로 돌아간다", () => {
    const onClose = vi.fn();
    const content = (open: boolean) => <>
      <button type="button">색 열기</button>
      <StudioColorWheelOverlay open={open} center={null} colors={[]} onSelect={vi.fn()} onClose={onClose} />
    </>;
    const { rerender } = render(content(false));
    const trigger = screen.getByRole("button", { name: "색 열기" });
    trigger.focus();
    rerender(content(true));
    expect(document.activeElement).toBe(screen.getByRole("dialog"));
    fireEvent.keyDown(document, { key: "Escape", isComposing: true });
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalledOnce();
    rerender(content(false));
    expect(document.activeElement).toBe(trigger);
  });

  it("영어 선택 시 제목, 접근성 이름, 추천 팔레트와 버튼을 번역한다", () => {
    useI18n.getState().setLang("en");
    render(<StudioColorWheelOverlay open center={null} colors={["#ff0000"]} onSelect={vi.fn()} onClose={vi.fn()} />);
    expect(screen.getByRole("dialog", { name: "Choose color" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Brush and fill color" })).toBeTruthy();
    expect(screen.getByRole("slider", { name: "Saturation" })).toBeTruthy();
    expect(screen.getByRole("slider", { name: "Brightness" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Apply recent color #ff0000" })).toBeTruthy();
    expect(screen.getByText("Skin tones")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Done" })).toBeTruthy();
  });

  it("바깥 영역 pointerdown 시 팝오버를 즉시 닫아 colorWheelOpen 고착을 방지한다", () => {
    const onClose = vi.fn();
    render(
      <div>
        <div data-testid="canvas-outside">캔버스</div>
        <StudioColorWheelOverlay
          open
          center={null}
          colors={["#111111"]}
          onSelect={vi.fn()}
          onClose={onClose}
        />
      </div>,
    );

    fireEvent.pointerDown(screen.getByTestId("canvas-outside"));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("원고에서 쓴 색을 보러 가면 자신은 닫히고, 도구줄의 색상 단추로 돌아올 수 있게 넘긴다", () => {
    const onClose = vi.fn();
    const setOpen = vi.fn();
    const overlay = <StudioColorWheelOverlay open center={null} colors={["#111111"]} onSelect={vi.fn()} onClose={onClose} />;
    const { rerender } = render(overlay);
    expect(screen.queryByRole("button", { name: "원고에서 쓴 색 보기" })).toBeNull();

    rerender(
      <StudioColorWorkspaceProvider value={{
        ownerKey: "page-1", selectionKey: "", primary: "#111111", secondary: "#ffffff", elements: [], pinned: false, isMobile: false,
        onPrimaryChange: vi.fn(), onSecondaryChange: vi.fn(), onPinnedChange: vi.fn(), onRevealDock: vi.fn(), onBeforePopupOpen: vi.fn(),
        manuscriptColorCheck: { open: false, setOpen, triggerRef: { current: null } },
      }}>
        <button type="button" data-studio-rail-tool-id="color">색상</button>
        {overlay}
      </StudioColorWorkspaceProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "원고에서 쓴 색 보기" }));
    expect(onClose).toHaveBeenCalledOnce();
    expect(setOpen).toHaveBeenCalledExactlyOnceWith(true, screen.getByRole("button", { name: "색상" }));
  });

  it("캔버스 롱프레스 모드(center != null)에서 recentColors가 비어 있어도 기본 8색 스와치 휠을 렌더링한다", () => {
    const onSelect = vi.fn();
    const onClose = vi.fn();
    render(
      <StudioColorWheelOverlay
        open
        center={{ x: 320, y: 280 }}
        colors={[]}
        onSelect={onSelect}
        onClose={onClose}
      />,
    );

    const menu = screen.getByRole("menu", { name: "최근 사용 색 빠른 선택" });
    expect(menu).toBeTruthy();
    expect(screen.getAllByRole("menuitem").length).toBeGreaterThanOrEqual(8);
  });
});
