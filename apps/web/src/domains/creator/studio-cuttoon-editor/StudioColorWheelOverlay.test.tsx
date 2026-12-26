// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioColorWheelOverlay } from "../color/StudioColorWheelOverlay";
import { StudioColorWorkspaceProvider } from "../color/StudioColorWorkspaceContext";
import { useI18n } from "@/shared/lib/i18n-core";

afterEach(() => {
  cleanup();
  useI18n.getState().setLang("ko");
});

describe("StudioColorWheelOverlay 좌측 레일 팝오버 & 롱프레스 원형 휠 회귀 검증", () => {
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
