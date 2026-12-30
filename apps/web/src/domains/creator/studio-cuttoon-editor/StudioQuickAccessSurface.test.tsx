// @vitest-environment jsdom

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { useState } from "react";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import {
  DEFAULT_STUDIO_QUICK_ACCESS_STATE,
  type StudioQuickAccessState,
} from "../studio-quick-access";
import {
  buildStudioQuickAccessCommandCatalog,
} from "../studio-quick-access-integration";
import {
  STUDIO_QUICK_ACCESS_FLOATING_LAYOUT_SESSION_KEY,
} from "../workspace/quick-access-surface-layout";
import { StudioQuickAccessSurface } from "../workspace/StudioQuickAccessSurface";

const CATALOG = buildStudioQuickAccessCommandCatalog({
  undo: true,
  redo: true,
  save: true,
  pen: true,
  eraser: true,
  fill: true,
  eyedropper: true,
  select: true,
  transform: false,
  "fit-canvas": true,
  properties: true,
  duplicate: false,
  delete: false,
  "bring-front": false,
  "add-bubble": true,
  "quick-mask": false,
  "wet-mix": false,
  "dodge-burn": false,
});

beforeEach(() => {
  // jsdom에는 배치 계산이 없으므로 기존 키보드 회귀와 같은 가시 영역만 대체한다.
  vi.spyOn(HTMLElement.prototype, "getClientRects").mockImplementation(function (this: HTMLElement): DOMRectList {
    if (this.closest("[hidden]")) return Object.assign([], { item: () => null });
    const rect = new DOMRect(0, 0, 100, 44);
    return Object.assign([rect], { item: (index: number) => index === 0 ? rect : null });
  });
  window.sessionStorage.clear();
  Object.defineProperty(globalThis, "innerWidth", {
    configurable: true,
    value: 1_024,
  });
  Object.defineProperty(globalThis, "innerHeight", {
    configurable: true,
    value: 768,
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function SurfaceHarness({
  isMobile,
  onExecute = () => undefined,
}: {
  isMobile: boolean;
  onExecute?: (commandId: string, setId: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<StudioQuickAccessState>(
    DEFAULT_STUDIO_QUICK_ACCESS_STATE,
  );
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        빠른 액세스 열기
      </button>
      {open ? (
        <StudioQuickAccessSurface
          state={state}
          catalog={CATALOG}
          isMobile={isMobile}
          onStateChange={setState}
          onExecute={onExecute}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </>
  );
}

describe("StudioQuickAccessSurface", () => {
  it.each([true, false])("검색으로 열면 지정한 명령으로 이동만 한다 (모바일 %s)", async (isMobile) => {
    const execute = vi.fn();
    const change = vi.fn();
    render(<StudioQuickAccessSurface
      state={DEFAULT_STUDIO_QUICK_ACCESS_STATE} catalog={CATALOG} isMobile={isMobile}
      commandFocusRequest={{ commandId: "eraser" }} onStateChange={change} onExecute={execute} onClose={() => undefined}
    />);
    const eraser = screen.getByRole("button", { name: "지우개 실행" });
    await waitFor(() => expect(document.activeElement).toBe(eraser));
    expect(eraser.querySelector("[data-icon-art='eraser']")).toBeTruthy();
    expect(screen.queryByRole("tablist", { name: "빠른 액세스 세트" })).toBeNull();
    expect(change).not.toHaveBeenCalled();
    expect(execute).not.toHaveBeenCalled();
  });

  it("이미 열린 빠른 액세스에서도 같은 명령을 다시 요청하면 초점과 탭 위치를 돌려준다", async () => {
    const execute = vi.fn();
    const change = vi.fn();
    const props = { state: DEFAULT_STUDIO_QUICK_ACCESS_STATE, catalog: CATALOG, isMobile: false,
      onStateChange: change, onExecute: execute, onClose: () => undefined };
    const view = render(<StudioQuickAccessSurface {...props} commandFocusRequest={{ commandId: "eraser" }} />);
    const eraser = screen.getByRole("button", { name: "지우개 실행" });
    const pen = screen.getByRole("button", { name: "펜 실행" });
    await waitFor(() => expect(document.activeElement).toBe(eraser));
    view.rerender(<StudioQuickAccessSurface {...props} commandFocusRequest={{ commandId: "pen" }} />);
    await waitFor(() => expect(document.activeElement).toBe(pen));
    expect(pen.tabIndex).toBe(0);
    expect(eraser.tabIndex).toBe(-1);
    fireEvent.keyDown(pen, { key: "ArrowRight" });
    expect(document.activeElement).not.toBe(pen);
    view.rerender(<StudioQuickAccessSurface {...props} commandFocusRequest={{ commandId: "pen" }} />);
    await waitFor(() => expect(document.activeElement).toBe(pen));
    expect(pen.tabIndex).toBe(0);
    expect(change).not.toHaveBeenCalled();
    expect(execute).not.toHaveBeenCalled();
  });

  it("keeps desktop non-modal, movable, resizable, and restores launcher focus", async () => {
    render(<SurfaceHarness isMobile={false} />);
    const launcher = screen.getByRole("button", {
      name: "빠른 액세스 열기",
    });
    launcher.focus();
    fireEvent.click(launcher);

    const surface = screen.getByRole("dialog", {
      name: "빠른 액세스 팔레트",
    });
    expect(surface.getAttribute("aria-modal")).toBeNull();
    expect(surface.getAttribute("data-mobile")).toBe("false");
    expect(surface.getAttribute("data-studio-floating-surface")).toBe("true");
    expect(surface.style.left).not.toBe("");
    expect(surface.style.top).not.toBe("");
    expect(screen.getByRole("button", {
      name: "빠른 액세스 팔레트 이동",
    })).toBeTruthy();
    expect(screen.getByRole("button", {
      name: "빠른 액세스 팔레트 크기 조절",
    })).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: "빠른 액세스 닫기" }),
    ).toBeNull();

    await waitFor(() => {
      expect(document.activeElement?.getAttribute("aria-label")).toBe(
        "되돌리기 실행",
      );
    });
    fireEvent.click(screen.getByRole("button", {
      name: "빠른 액세스 팔레트 닫기",
    }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(launcher);
  });

  it("restores the desktop floating position after close and reopen in the same tab", () => {
    render(<SurfaceHarness isMobile={false} />);
    const launcher = screen.getByRole("button", {
      name: "빠른 액세스 열기",
    });
    fireEvent.click(launcher);

    const moveHandle = screen.getByRole("button", {
      name: "빠른 액세스 팔레트 이동",
    });
    fireEvent.keyDown(moveHandle, {
      key: "ArrowLeft",
      altKey: true,
    });

    const encoded = window.sessionStorage.getItem(
      STUDIO_QUICK_ACCESS_FLOATING_LAYOUT_SESSION_KEY,
    );
    expect(encoded).not.toBeNull();
    const parsed = JSON.parse(encoded!) as { readonly xRatio: number };
    expect(parsed.xRatio).toBeLessThan(1);
    const movedLeft = screen.getByRole("dialog", {
      name: "빠른 액세스 팔레트",
    }).style.left;

    fireEvent.click(screen.getByRole("button", {
      name: "빠른 액세스 팔레트 닫기",
    }));
    fireEvent.click(launcher);

    expect(screen.getByRole("dialog", {
      name: "빠른 액세스 팔레트",
    }).style.left).toBe(movedLeft);
  });

  it("uses a bounded mobile sheet, backdrop dismissal, and one trusted executor", () => {
    const onExecute = vi.fn();
    render(<SurfaceHarness isMobile onExecute={onExecute} />);
    fireEvent.click(screen.getByRole("button", {
      name: "빠른 액세스 열기",
    }));

    const surface = screen.getByRole("dialog", {
      name: "빠른 액세스 팔레트",
    });
    expect(surface.getAttribute("aria-modal")).toBe("true");
    expect(surface.getAttribute("data-mobile")).toBe("true");
    expect(surface.getAttribute("data-studio-floating-surface")).toBeNull();
    expect(surface.className).toContain("h-[min(78dvh,44rem)]");
    expect(surface.className).toContain("max-h-[calc(100dvh-4rem)]");

    fireEvent.click(screen.getByRole("button", { name: "펜 실행" }));
    expect(onExecute).toHaveBeenCalledWith(
      "pen",
      DEFAULT_STUDIO_QUICK_ACCESS_STATE.activeSetId,
    );
    expect(onExecute).toHaveBeenCalledOnce();
    expect(screen.queryByRole("dialog")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "빠른 액세스 열기" }));
    fireEvent.pointerDown(screen.getByRole("button", {
      name: "빠른 액세스 닫기",
    }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(onExecute).toHaveBeenCalledOnce();
  });

  it("데스크톱은 도구를 연속으로 바꿀 수 있도록 팔레트를 유지한다", async () => {
    const onExecute = vi.fn();
    render(<SurfaceHarness isMobile={false} onExecute={onExecute} />);
    fireEvent.click(screen.getByRole("button", { name: "빠른 액세스 열기" }));
    for (const name of ["지우개 실행", "펜 실행"]) {
      await act(async () => { fireEvent.click(screen.getByRole("button", { name })); });
    }
    expect(onExecute.mock.calls.map(([id]) => id)).toEqual(["eraser", "pen"]);
    expect(screen.getByRole("dialog", { name: "빠른 액세스 팔레트" })).toBeTruthy();
  });

  it("lets inner customization consume Escape before closing the surface", () => {
    render(<SurfaceHarness isMobile={false} />);
    fireEvent.click(screen.getByRole("button", {
      name: "빠른 액세스 열기",
    }));
    fireEvent.click(screen.getByRole("button", {
      name: "빠른 액세스 편집",
    }));

    const search = screen.getByRole("searchbox", {
      name: "추가할 빠른 액세스 명령 검색",
    });
    fireEvent.keyDown(search, { key: "Escape" });
    expect(screen.queryByRole("searchbox")).toBeNull();
    expect(screen.getByRole("dialog", {
      name: "빠른 액세스 팔레트",
    })).toBeTruthy();

    fireEvent.keyDown(screen.getByRole("dialog", {
      name: "빠른 액세스 팔레트",
    }), { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("gives the desktop palette's own open tooltip first claim on Escape", () => {
    render(<SurfaceHarness isMobile={false} />);
    fireEvent.click(screen.getByRole("button", { name: "빠른 액세스 열기" }));
    const palette = screen.getByRole("dialog", { name: "빠른 액세스 팔레트" });
    const edit = screen.getByRole("button", { name: "빠른 액세스 편집" });
    const tooltip = document.createElement("div");
    tooltip.id = "quick-access-test-tooltip";
    tooltip.dataset.appTooltipLayer = "true";
    tooltip.dataset.state = "open";
    edit.setAttribute("aria-describedby", tooltip.id);
    document.body.append(tooltip);
    const dismiss = (event: KeyboardEvent) => {
      if (event.key === "Escape") tooltip.remove();
    };
    window.addEventListener("keydown", dismiss);
    try {
      fireEvent.keyDown(edit, { key: "Escape" });
      expect(tooltip.isConnected).toBe(false);
      expect(palette.isConnected).toBe(true);
      fireEvent.keyDown(edit, { key: "Escape" });
      expect(palette.isConnected).toBe(false);
    } finally {
      window.removeEventListener("keydown", dismiss);
      tooltip.remove();
    }
  });

  it("cancels a floating drag with Escape without closing the palette", () => {
    render(<SurfaceHarness isMobile={false} />);
    fireEvent.click(screen.getByRole("button", {
      name: "빠른 액세스 열기",
    }));
    const handle = screen.getByRole("button", {
      name: "빠른 액세스 팔레트 이동",
    });

    fireEvent.pointerDown(handle, {
      pointerId: 51,
      pointerType: "mouse",
      button: 0,
      clientX: 900,
      clientY: 90,
    });
    fireEvent.pointerMove(window, {
      pointerId: 51,
      pointerType: "mouse",
      buttons: 1,
      clientX: 860,
      clientY: 120,
    });
    fireEvent.keyDown(document, { key: "Escape" });

    expect(screen.getByRole("dialog", {
      name: "빠른 액세스 팔레트",
    })).toBeTruthy();
    expect(window.sessionStorage.getItem(
      STUDIO_QUICK_ACCESS_FLOATING_LAYOUT_SESSION_KEY,
    )).toBeNull();
  });

  it("closes with the same Shift+Q chord inside its shortcut boundary", () => {
    render(<SurfaceHarness isMobile={false} />);
    fireEvent.click(screen.getByRole("button", {
      name: "빠른 액세스 열기",
    }));

    fireEvent.keyDown(screen.getByRole("dialog", {
      name: "빠른 액세스 팔레트",
    }), {
      code: "KeyQ",
      key: "Q",
      shiftKey: true,
    });

    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("keeps Shift+Q available as text while the command search field is focused", () => {
    render(<SurfaceHarness isMobile={false} />);
    fireEvent.click(screen.getByRole("button", {
      name: "빠른 액세스 열기",
    }));
    fireEvent.click(screen.getByRole("button", {
      name: "빠른 액세스 편집",
    }));
    const search = screen.getByRole("searchbox", {
      name: "추가할 빠른 액세스 명령 검색",
    });

    fireEvent.keyDown(search, {
      code: "KeyQ",
      key: "Q",
      shiftKey: true,
    });

    expect(screen.getByRole("dialog", {
      name: "빠른 액세스 팔레트",
    })).toBeTruthy();
  });

  it("모바일 닫기 동작을 아이콘과 가시 텍스트로 함께 표시한다", () => {
    render(<SurfaceHarness isMobile onExecute={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "빠른 액세스 열기" }));
    const close = screen.getByRole("button", { name: "빠른 액세스 팔레트 닫기" });
    expect(close.textContent).toContain("닫기");
    expect(close.className).toContain("min-h-11");
    fireEvent.click(close);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("보조기술이 전달한 click만으로도 모바일 배경 닫기가 동작한다", () => {
    render(<SurfaceHarness isMobile onExecute={vi.fn()} />);
    const launcher = screen.getByRole("button", { name: "빠른 액세스 열기" });
    launcher.focus(); fireEvent.click(launcher);
    const backdrop = screen.getByRole("button", { name: "빠른 액세스 닫기" });
    expect(backdrop.tabIndex).toBe(-1);
    fireEvent.click(backdrop, { detail: 0 });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(launcher);
  });

});
