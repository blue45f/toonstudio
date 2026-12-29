// @vitest-environment jsdom

import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  type StudioFloatingSurfaceLayout,
} from "../inspector/floating-surface";
import { resetStudioFloatingSurfaceStackForTest } from "../inspector/floating-surface-stack";
import { StudioFloatingSurface } from "../inspector/StudioFloatingSurface";

class StudioFloatingSurfaceTestPointerEvent extends MouseEvent {
  readonly pointerId: number;
  readonly pointerType: string;
  readonly isPrimary: boolean;

  constructor(type: string, init: PointerEventInit = {}) {
    super(type, init);
    this.pointerId = init.pointerId ?? 0;
    this.pointerType = init.pointerType ?? "mouse";
    this.isPrimary = init.isPrimary ?? true;
  }
}

Object.defineProperty(globalThis, "PointerEvent", {
  configurable: true,
  value: StudioFloatingSurfaceTestPointerEvent,
});

const DEFAULT_LAYOUT: StudioFloatingSurfaceLayout = Object.freeze({
  version: 2,
  xRatio: 1,
  yRatio: 0,
  width: 300,
  height: 400,
  dock: "free",
  positionLocked: false,
  sizeLocked: false,
});

function Harness({
  onLayoutChange = () => undefined,
  onClose = () => undefined,
  surfaceId = "test-surface",
  label = "테스트 팔레트",
}: {
  onLayoutChange?: (layout: StudioFloatingSurfaceLayout) => void;
  onClose?: () => void;
  surfaceId?: string;
  label?: string;
}) {
  const [layout, setLayout] = useState(DEFAULT_LAYOUT);
  return (
    <StudioFloatingSurface
      surfaceId={surfaceId}
      label={label}
      layout={layout}
      defaultLayout={DEFAULT_LAYOUT}
      minWidth={240}
      minHeight={200}
      maxWidth={600}
      maxHeight={700}
      insetTop={60}
      insetRight={10}
      insetBottom={10}
      insetLeft={10}
      onLayoutChange={(next) => {
        setLayout(next);
        onLayoutChange(next);
      }}
      onClose={onClose}
    >
      <button type="button">내용 버튼</button>
    </StudioFloatingSurface>
  );
}

beforeEach(() => {
  Object.defineProperty(globalThis, "innerWidth", {
    configurable: true,
    value: 1_000,
  });
  Object.defineProperty(globalThis, "innerHeight", {
    configurable: true,
    value: 800,
  });
});

afterEach(() => {
  cleanup();
  resetStudioFloatingSurfaceStackForTest();
  document.body.style.cursor = "";
  document.body.style.userSelect = "";
});

// `PointerEventInit.isPrimary` defaults to **false** (UI Events spec), so a synthetic pointerdown
// looks like a secondary pointer of a multi-touch gesture unless the test says otherwise. A real
// mouse press always reports `isPrimary: true`, and StudioFloatingSurface.beginPointerSession
// rightly refuses non-primary pointers — so omitting the flag here silently started no drag session
// at all and every assertion below read the untouched layout.

describe("StudioFloatingSurface", () => {
  it("창 가장자리만 공통 버튼 최소 크기에서 분리하고 닫기와 본문은 유지한다", () => {
    const onClose = vi.fn();
    render(<main id="main-content"><Harness onClose={onClose} /></main>);
    const handles = screen.getAllByRole("button", { name: /크기 조절$/u });
    expect(handles).toHaveLength(8);
    // sitewide-visual-ux.css의 최소 높이가 위쪽 손잡이에 적용되면 닫기 버튼까지 덮는다.
    const sharedButton = "#main-content button:not([data-own-control-size] *)";
    for (const handle of handles) expect(handle.matches(sharedButton)).toBe(false);
    const close = screen.getByRole("button", { name: "테스트 팔레트 닫기" });
    expect(close.matches(sharedButton)).toBe(true);
    expect(screen.getByRole("button", { name: "내용 버튼" }).matches(sharedButton)).toBe(true);
    fireEvent.click(close);
    expect(onClose).toHaveBeenCalledOnce();
  });

  it.each([
    ["위쪽", 0, 300],
    ["오른쪽 위 모서리", -40, 260],
  ] as const)("%s 손잡이를 끌어 높이를 줄인 다음 창을 닫는다", (name, dx, width) => {
    const onClose = vi.fn();
    const onLayoutChange = vi.fn();
    render(<Harness onClose={onClose} onLayoutChange={onLayoutChange} />);
    const handle = screen.getByRole("button", { name: `테스트 팔레트 ${name} 크기 조절` });
    const start = { pointerId: 32, pointerType: "mouse", isPrimary: true, button: 0, clientX: dx ? 982 : 840, clientY: 63 };
    const end = { ...start, clientX: start.clientX + dx, clientY: start.clientY + 40 };
    fireEvent.pointerDown(handle, start);
    fireEvent.pointerMove(window, { ...end, buttons: 1 });
    fireEvent.pointerUp(window, end);
    expect(onLayoutChange).toHaveBeenCalledOnce();
    expect(onLayoutChange.mock.calls[0]?.[0]).toMatchObject({ width, height: 360 });
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "테스트 팔레트 닫기" }));
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("renders viewport-safe desktop window chrome", () => {
    render(<Harness />);
    const surface = screen.getByRole("dialog", { name: "테스트 팔레트" });

    expect(surface.style.left).toBe("690px");
    expect(surface.style.top).toBe("60px");
    expect(surface.style.width).toBe("300px");
    expect(surface.style.height).toBe("400px");
    expect(surface.dataset.dock).toBe("free");
    expect(screen.getByRole("button", { name: "테스트 팔레트 이동" }))
      .toBeTruthy();
    expect(screen.getByRole("button", { name: "테스트 팔레트 크기 조절" }))
      .toBeTruthy();
    expect(screen.getByRole("button", { name: "테스트 팔레트 왼쪽 크기 조절" }))
      .toBeTruthy();
  });

  it("keeps the full active desktop error band above floating windows without saving a new position", async () => {
    Object.defineProperty(globalThis, "innerWidth", { configurable: true, value: 1440 });
    const onLayoutChange = vi.fn();
    const original = HTMLElement.prototype.getBoundingClientRect;
    const bounds = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      return this.getAttribute("role") === "alert" ? new DOMRect(8, 90, 1424, 58) : original.call(this);
    });
    const view = (notice: boolean, hidden = false) => <div id="studio-app-shell">
      <div data-studio-global-status-rail>{notice ? <div role="alert" aria-hidden={hidden || undefined}>잠긴 레이어예요.</div> : null}</div>
      <Harness onLayoutChange={onLayoutChange} />
    </div>;
    try {
      const { rerender } = render(view(false));
      const surface = screen.getByRole("dialog", { name: "테스트 팔레트" });
      expect(surface.style.top).toBe("60px");
      rerender(view(true));
      await waitFor(() => expect(surface.style.top).toBe("156px"));
      expect(surface.style.height).toBe("400px");
      rerender(view(true, true));
      await waitFor(() => expect(surface.style.top).toBe("60px"));
      rerender(view(true));
      await waitFor(() => expect(surface.style.top).toBe("156px"));
      rerender(view(false));
      await waitFor(() => expect(surface.style.top).toBe("60px"));
      expect(onLayoutChange).not.toHaveBeenCalled();
    } finally { bounds.mockRestore(); }
  });

  it("uses an 8px activation threshold and commits a snapped pointer move once", () => {
    const onLayoutChange = vi.fn();
    render(<Harness onLayoutChange={onLayoutChange} />);
    const handle = screen.getByRole("button", { name: "테스트 팔레트 이동" });

    fireEvent.pointerDown(handle, {
      pointerId: 11,
      pointerType: "mouse",
      isPrimary: true,
      button: 0,
      clientX: 800,
      clientY: 80,
    });
    fireEvent.pointerMove(window, {
      pointerId: 11,
      pointerType: "mouse",
      buttons: 1,
      clientX: 795,
      clientY: 83,
    });
    fireEvent.pointerUp(window, {
      pointerId: 11,
      pointerType: "mouse",
      button: 0,
      clientX: 795,
      clientY: 83,
    });
    expect(onLayoutChange).not.toHaveBeenCalled();

    fireEvent.pointerDown(handle, {
      pointerId: 12,
      pointerType: "mouse",
      isPrimary: true,
      button: 0,
      clientX: 800,
      clientY: 80,
    });
    fireEvent.pointerMove(window, {
      pointerId: 12,
      pointerType: "mouse",
      buttons: 1,
      clientX: 760,
      clientY: 110,
    });
    fireEvent.pointerUp(window, {
      pointerId: 12,
      pointerType: "mouse",
      button: 0,
      clientX: 760,
      clientY: 110,
    });

    expect(onLayoutChange).toHaveBeenCalledTimes(1);
    expect(onLayoutChange.mock.calls[0]?.[0]).toMatchObject({
      version: 2,
      width: 300,
      height: 400,
      dock: "free",
    });
    expect(onLayoutChange.mock.calls[0]?.[0].xRatio).toBeLessThan(1);
    expect(onLayoutChange.mock.calls[0]?.[0].yRatio).toBeGreaterThan(0);
  });

  it("cancels an active move with Escape and restores body interaction state", () => {
    const onLayoutChange = vi.fn();
    document.body.style.cursor = "crosshair";
    document.body.style.userSelect = "text";
    render(<Harness onLayoutChange={onLayoutChange} />);
    const handle = screen.getByRole("button", { name: "테스트 팔레트 이동" });

    fireEvent.pointerDown(handle, {
      pointerId: 21,
      pointerType: "mouse",
      isPrimary: true,
      button: 0,
      clientX: 800,
      clientY: 80,
    });
    fireEvent.pointerMove(window, {
      pointerId: 21,
      pointerType: "mouse",
      buttons: 1,
      clientX: 760,
      clientY: 110,
    });
    expect(document.body.style.cursor).toBe("grabbing");
    expect(document.body.style.userSelect).toBe("none");

    fireEvent.keyDown(document, { key: "Escape" });

    expect(onLayoutChange).not.toHaveBeenCalled();
    expect(document.body.style.cursor).toBe("crosshair");
    expect(document.body.style.userSelect).toBe("text");
    expect(screen.getByRole("dialog", { name: "테스트 팔레트" }).style.transform)
      .toBe("translate3d(0px, 0px, 0px)");
  });

  it("resizes with pointer input and supports keyboard movement/reset", () => {
    const onLayoutChange = vi.fn();
    render(<Harness onLayoutChange={onLayoutChange} />);
    const resize = screen.getByRole("button", {
      name: "테스트 팔레트 크기 조절",
    });

    fireEvent.pointerDown(resize, {
      pointerId: 31,
      pointerType: "mouse",
      isPrimary: true,
      button: 0,
      clientX: 990,
      clientY: 460,
    });
    fireEvent.pointerMove(window, {
      pointerId: 31,
      pointerType: "mouse",
      buttons: 1,
      clientX: 950,
      clientY: 500,
    });
    fireEvent.pointerUp(window, {
      pointerId: 31,
      pointerType: "mouse",
      button: 0,
      clientX: 950,
      clientY: 500,
    });

    expect(onLayoutChange).toHaveBeenCalledTimes(1);
    expect(onLayoutChange.mock.calls[0]?.[0]).toMatchObject({
      width: 260,
      height: 440,
    });

    const move = screen.getByRole("button", { name: "테스트 팔레트 이동" });
    fireEvent.keyDown(move, { key: "ArrowLeft", altKey: true });
    expect(onLayoutChange).toHaveBeenCalledTimes(2);

    fireEvent.keyDown(move, { key: "Home", altKey: true });
    expect(onLayoutChange).toHaveBeenCalledTimes(3);
    expect(onLayoutChange.mock.calls.at(-1)?.[0]).toEqual(DEFAULT_LAYOUT);
  });

  it("expands a right-docked surface from its left edge", () => {
    const onLayoutChange = vi.fn();
    render(<Harness onLayoutChange={onLayoutChange} />);
    fireEvent.click(screen.getByRole("button", {
      name: "테스트 팔레트 창 배치 메뉴",
    }));
    fireEvent.click(screen.getByRole("menuitemradio", {
      name: "오른쪽 가장자리에 도킹",
    }));

    const west = screen.getByRole("button", {
      name: "테스트 팔레트 왼쪽 크기 조절",
    });
    fireEvent.pointerDown(west, {
      pointerId: 41,
      pointerType: "mouse",
      isPrimary: true,
      button: 0,
      clientX: 690,
      clientY: 260,
    });
    fireEvent.pointerMove(window, {
      pointerId: 41,
      pointerType: "mouse",
      buttons: 1,
      clientX: 650,
      clientY: 260,
    });
    fireEvent.pointerUp(window, {
      pointerId: 41,
      pointerType: "mouse",
      button: 0,
      clientX: 650,
      clientY: 260,
    });

    expect(onLayoutChange.mock.calls.at(-1)?.[0]).toMatchObject({
      dock: "right",
      width: 340,
    });
    expect(screen.getByRole("dialog", { name: "테스트 팔레트" }).style.left)
      .toBe("650px");
  });

  it("persists dock and lock controls through the window layout menu", () => {
    const onLayoutChange = vi.fn();
    render(<Harness onLayoutChange={onLayoutChange} />);
    const surface = screen.getByRole("dialog", { name: "테스트 팔레트" });
    const menuButton = screen.getByRole("button", {
      name: "테스트 팔레트 창 배치 메뉴",
    });

    fireEvent.click(menuButton);
    fireEvent.click(screen.getByRole("menuitemradio", {
      name: "왼쪽 가장자리에 도킹",
    }));
    expect(surface.dataset.dock).toBe("left");

    fireEvent.click(menuButton);
    const menu = screen.getByRole("menu", { name: "테스트 팔레트 창 배치" });
    fireEvent.click(within(menu).getByRole("menuitemcheckbox", {
      name: /위치 잠금/,
    }));
    fireEvent.click(within(menu).getByRole("menuitemcheckbox", {
      name: /크기 잠금/,
    }));

    expect(surface.dataset.positionLocked).toBe("true");
    expect(surface.dataset.sizeLocked).toBe("true");
    expect(screen.getByRole<HTMLButtonElement>("button", {
      name: "테스트 팔레트 이동",
    }).disabled).toBe(true);
    expect(screen.getByRole<HTMLButtonElement>("button", {
      name: "테스트 팔레트 크기 조절",
    }).disabled).toBe(true);
    expect(onLayoutChange.mock.calls.at(-1)?.[0]).toMatchObject({
      dock: "left",
      positionLocked: true,
      sizeLocked: true,
    });
  });

  it("offers safe minimum, recommended, and maximum window sizes", () => {
    render(<Harness />);
    const surface = screen.getByRole("dialog", { name: "테스트 팔레트" });
    const menuButton = screen.getByRole("button", {
      name: "테스트 팔레트 창 배치 메뉴",
    });

    expect(surface.querySelector('[data-studio-floating-content="true"]')).toBeTruthy();

    fireEvent.click(menuButton);
    fireEvent.click(within(screen.getByRole("menu", { name: "테스트 팔레트 창 배치" }))
      .getByRole("menuitem", { name: "테스트 팔레트 최소 크기" }));
    expect(surface.style.width).toBe("240px");
    expect(surface.style.height).toBe("200px");
    expect(surface.dataset.studioFloatingSize).toBe("compact");

    fireEvent.click(menuButton);
    fireEvent.click(within(screen.getByRole("menu", { name: "테스트 팔레트 창 배치" }))
      .getByRole("menuitem", { name: "테스트 팔레트 권장 크기" }));
    expect(surface.style.width).toBe("300px");
    expect(surface.style.height).toBe("400px");

    fireEvent.click(screen.getByRole("button", { name: "테스트 팔레트 최대 크기" }));
    expect(surface.style.width).toBe("600px");
    expect(surface.style.height).toBe("700px");
    expect(surface.dataset.studioFloatingSize).toBe("comfortable");
  });

  it("brings the most recently interacted window above its peers below modal z-index", () => {
    render(
      <>
        <Harness surfaceId="surface-a" label="팔레트 A" />
        <Harness surfaceId="surface-b" label="팔레트 B" />
      </>,
    );
    const first = screen.getByRole("dialog", { name: "팔레트 A" });
    const second = screen.getByRole("dialog", { name: "팔레트 B" });
    expect(Number(second.style.zIndex)).toBeGreaterThan(Number(first.style.zIndex));

    fireEvent.pointerDown(first);
    expect(Number(first.style.zIndex)).toBeGreaterThan(Number(second.style.zIndex));
    expect(Number(first.style.zIndex)).toBeLessThan(80);
  });

  describe("창을 닫은 뒤의 초점", () => {
    function OpenerHarness({ keepOpener = true }: { readonly keepOpener?: boolean }) {
      const [open, setOpen] = useState(false);
      return (
        <>
          {keepOpener || !open ? <button type="button" onClick={() => setOpen(true)}>창 열기</button> : null}
          <button type="button" onClick={() => setOpen(false)}>밖에서 닫기</button>
          {open ? <Harness label="초점 창" onClose={() => setOpen(false)} /> : null}
        </>
      );
    }

    function openFromKeyboard(): HTMLElement {
      const opener = screen.getByRole("button", { name: "창 열기" });
      opener.focus();
      fireEvent.click(opener);
      return within(screen.getByRole("dialog", { name: "초점 창" })).getByRole("button", { name: /닫기/u });
    }

    it("창 안에서 닫으면 연 단추로 돌아간다", () => {
      render(<OpenerHarness />);
      const close = openFromKeyboard();
      close.focus();
      fireEvent.click(close);
      expect(screen.queryByRole("dialog", { name: "초점 창" })).toBeNull();
      expect(document.activeElement).toBe(screen.getByRole("button", { name: "창 열기" }));
    });

    it("초점이 이미 창 밖에 있으면 옮기지 않는다", () => {
      render(<OpenerHarness />);
      openFromKeyboard();
      const outside = screen.getByRole("button", { name: "밖에서 닫기" });
      outside.focus();
      fireEvent.click(outside);
      expect(screen.queryByRole("dialog", { name: "초점 창" })).toBeNull();
      expect(document.activeElement).toBe(outside);
    });

    it("메뉴 항목으로 연 창은 항목이 사라진 뒤 초점을 받은 메뉴 단추로 돌아간다", () => {
      render(<OpenerHarness keepOpener={false} />);
      const close = openFromKeyboard();
      const menuButton = screen.getByRole("button", { name: "밖에서 닫기" });
      menuButton.focus();
      close.focus();
      fireEvent.click(close);
      expect(screen.queryByRole("dialog", { name: "초점 창" })).toBeNull();
      expect(document.activeElement).toBe(menuButton);
    });

    it("연 단추가 사라졌으면 조용히 넘어간다", () => {
      render(<OpenerHarness keepOpener={false} />);
      const close = openFromKeyboard();
      close.focus();
      fireEvent.click(close);
      expect(screen.queryByRole("dialog", { name: "초점 창" })).toBeNull();
      expect(document.activeElement).toBe(document.body);
    });
  });

  it("exposes explicit reset and close actions", () => {
    const onLayoutChange = vi.fn();
    const onClose = vi.fn();
    render(<Harness onLayoutChange={onLayoutChange} onClose={onClose} />);

    fireEvent.click(screen.getByRole("button", {
      name: "테스트 팔레트 창 배치 메뉴",
    }));
    fireEvent.click(screen.getByRole("menuitem", {
      name: "위치·크기·잠금 초기화",
    }));
    expect(onLayoutChange).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "테스트 팔레트 닫기" }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
