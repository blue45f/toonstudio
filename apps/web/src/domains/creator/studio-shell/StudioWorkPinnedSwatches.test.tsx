// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, renderHook, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { hangulOnScreen, showStudioIn } from "../__fixtures__/studio-english-screen.test-support";
import {
  StudioSelectionContextBar,
  type StudioSelectionContextBarHandlers,
} from "../selection/StudioSelectionContextBar";
import { StudioColorWorkspaceProvider } from "../color/StudioColorWorkspaceContext";
import { StudioColorPalettePanel } from "../StudioColorPalettePanel";
import { StudioColorPopover } from "../StudioColorPopover";
import { StudioPaletteLibraryPanel, type StudioPaletteLibraryRepository } from "../StudioPaletteLibraryPanel";
import { MAX_WORK_PINNED_SWATCHES, useWorkPinnedSwatches } from "./studio-work-palette-pins";
import { StudioWorkPinnedSwatches } from "./StudioWorkPinnedSwatches";

vi.mock("../color/color-palette", () => ({
  extractPalette: vi.fn(async () => ["#cc3322", "#225588", "#e0a526"]),
}));

vi.mock("../color/palette-sqlite-repository", () => ({
  StudioPaletteSqliteRepositoryError: class extends Error { code = "unavailable"; },
  getProductStudioPaletteSqliteRepository: () => ({
    authority: "injected",
    list: async () => [],
    save: async (palette: unknown) => [palette],
    rename: async () => [],
    delete: async () => [],
  }),
}));

const EMPTY_REPO: StudioPaletteLibraryRepository = {
  authority: "injected",
  list: async () => [],
  save: async (palette) => [palette],
  rename: async () => [],
  delete: async () => [],
};

beforeEach(() => {
  window.localStorage.clear();
  showStudioIn("ko");
});

afterEach(() => {
  cleanup();
  document.body.replaceChildren();
  showStudioIn("ko");
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("useWorkPinnedSwatches", () => {
  it("isolates up to 6 normalized inks per work id and avoids silent eviction", () => {
    const { result: blankWork } = renderHook(() => useWorkPinnedSwatches(""));
    expect(blankWork.current.workId).toBe("default-work");

    const { result: workA } = renderHook(() => useWorkPinnedSwatches("work-a"));
    const { result: workB } = renderHook(() => useWorkPinnedSwatches("work-b"));
    const inputs = ["#AAA", "#112233", "#223344", "#334455", "#445566", "#556677"];

    act(() => {
      for (const hex of inputs) {
        expect(workA.current.pin(hex).status).toBe("added");
      }
    });

    expect(workA.current.pin("#aaaaaa").status).toBe("exists");
    expect(workA.current.pin("#778899")).toEqual({
      colors: ["#aaaaaa", "#112233", "#223344", "#334455", "#445566", "#556677"],
      status: "full",
    });
    expect(workA.current.pin("not-a-color").status).toBe("invalid");
    expect(workA.current.colors).toHaveLength(MAX_WORK_PINNED_SWATCHES);
    expect(workB.current.colors).toEqual([]);

    act(() => {
      workA.current.unpin("#AAA");
    });
    expect(workA.current.colors).toHaveLength(5);
  });

  it("falls back safely when localStorage throws", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("quota");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("quota");
    });

    const { result } = renderHook(() => useWorkPinnedSwatches("work-err"));
    act(() => {
      expect(result.current.pin("#123456").status).toBe("added");
    });
    expect(result.current.colors).toEqual(["#123456"]);

    act(() => {
      result.current.unpin("#123456");
    });
    expect(result.current.colors).toEqual([]);
  });

  it("prefers memoryFallback over stale stored entries when setItem throws after prior persistence", () => {
    const initial = renderHook(() => useWorkPinnedSwatches("work-partial"));
    act(() => {
      expect(initial.result.current.pin("#112233").status).toBe("added");
    });
    initial.unmount();

    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("quota");
    });

    const { result, unmount } = renderHook(() => useWorkPinnedSwatches("work-partial"));
    expect(result.current.colors).toEqual(["#112233"]);
    act(() => {
      expect(result.current.pin("#445566").status).toBe("added");
    });
    expect(result.current.colors).toEqual(["#112233", "#445566"]);

    unmount();
    const reread = renderHook(() => useWorkPinnedSwatches("work-partial"));
    expect(reread.result.current.colors).toEqual(["#112233", "#445566"]);

    act(() => {
      reread.result.current.unpin("#112233");
      reread.result.current.unpin("#445566");
    });
    expect(reread.result.current.colors).toEqual([]);

    // 다른 탭 storage 이벤트가 오면 memoryFallback을 지우고 새 저장 값을 반영한다.
    act(() => {
      expect(reread.result.current.pin("#778899").status).toBe("added");
    });
    expect(reread.result.current.colors).toEqual(["#778899"]);
    vi.restoreAllMocks();
    window.localStorage.setItem("toonstudio:work-palette-pins", JSON.stringify({ "work-partial": ["#abcdef"] }));
    act(() => {
      window.dispatchEvent(new StorageEvent("storage", { key: "toonstudio:work-palette-pins" }));
    });
    expect(reread.result.current.colors).toEqual(["#abcdef"]);
  });

  it("getItem 예외 중 모두 해제해도 이후 getItem 복구 시 이전 저장 색이 되살아나지 않는다", () => {
    const setup = renderHook(() => useWorkPinnedSwatches("work-get-fail"));
    act(() => {
      expect(setup.result.current.pin("#112233").status).toBe("added");
    });
    setup.unmount();

    const getSpy = vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("read-error");
    });
    const setSpy = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("quota");
    });
    const { result } = renderHook(() => useWorkPinnedSwatches("work-get-fail"));
    act(() => {
      expect(result.current.pin("#445566").status).toBe("added");
    });
    expect(result.current.colors).toEqual(["#445566"]);

    act(() => {
      result.current.unpin("#445566");
    });
    expect(result.current.colors).toEqual([]);

    getSpy.mockRestore();
    setSpy.mockRestore();
    const recovered = renderHook(() => useWorkPinnedSwatches("work-get-fail"));
    expect(recovered.result.current.colors).toEqual([]);
  });
});

describe("StudioWorkPinnedSwatches workspace workId across page switches", () => {
  it("keeps pinned swatches across ownerKey page switches when workspace workId matches", () => {
    const makeWorkspace = (ownerKey: string, workId: string) => ({
      ownerKey,
      workId,
      selectionKey: "sel",
      primary: "#111111",
      secondary: "#ffffff",
      elements: [],
      pinned: false,
      isMobile: false,
      onPrimaryChange: vi.fn(),
      onSecondaryChange: vi.fn(),
      onPinnedChange: vi.fn(),
      onRevealDock: vi.fn(),
      onBeforePopupOpen: vi.fn(),
    });

    const { rerender } = render(
      <StudioColorWorkspaceProvider value={makeWorkspace("user:work-1:local:page-1", "work-1")}>
        <StudioWorkPinnedSwatches activeColor="#225588" onPickColor={vi.fn()} />
      </StudioColorWorkspaceProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "#225588 현재 색 고정" }));
    expect(screen.getByRole("button", { name: "고정 색 #225588 선택" })).toBeTruthy();

    rerender(
      <StudioColorWorkspaceProvider value={makeWorkspace("user:work-1:local:page-2", "work-1")}>
        <StudioWorkPinnedSwatches activeColor="#336699" onPickColor={vi.fn()} />
      </StudioColorWorkspaceProvider>,
    );
    expect(screen.getByRole("button", { name: "고정 색 #225588 선택" })).toBeTruthy();

    rerender(
      <StudioColorWorkspaceProvider value={makeWorkspace("user:work-2:local:page-1", "work-2")}>
        <StudioWorkPinnedSwatches activeColor="#336699" onPickColor={vi.fn()} />
      </StudioColorWorkspaceProvider>,
    );
    expect(screen.queryByRole("button", { name: "고정 색 #225588 선택" })).toBeNull();
  });
});

describe("StudioWorkPinnedSwatches shared reuse", () => {
  it("pins, selects, removes with >=44px targets and zero button title attributes", () => {
    const onPickColor = vi.fn();
    render(<StudioWorkPinnedSwatches workId="work-ui" activeColor="#225588" onPickColor={onPickColor} />);
    const pinButton = screen.getByRole("button", { name: "#225588 현재 색 고정" });
    expect(pinButton.className).toContain("min-h-11");
    fireEvent.click(pinButton);

    const swatch = screen.getByRole("button", { name: "고정 색 #225588 선택" });
    expect(swatch.className).toContain("size-11");
    expect(swatch.hasAttribute("title")).toBe(false);
    fireEvent.click(swatch);
    expect(onPickColor).toHaveBeenCalledWith("#225588");

    fireEvent.click(screen.getByRole("button", { name: "해제" }));
    fireEvent.click(screen.getByRole("button", { name: "고정 색 #225588 해제" }));
    expect(screen.queryByRole("button", { name: "고정 색 #225588 선택" })).toBeNull();
  });

  it("syncs pinned swatches across palette panel, color popover, and library panel", async () => {
    render(<StudioColorPalettePanel src="sample.png" workId="shared-work" onPickColor={vi.fn()} />);
    await screen.findByRole("button", { name: /#cc3322/ });
    fireEvent.click(screen.getByRole("button", { name: "#CC3322 현재 색 고정" }));
    cleanup();

    render(<StudioColorPopover value="#111111" workId="shared-work" onChange={vi.fn()} recentColors={[]} initialOpen />);
    expect(screen.getByRole("button", { name: "고정 색 #CC3322 선택" })).toBeTruthy();
    cleanup();

    render(<StudioPaletteLibraryPanel workId="shared-work" onPickColor={vi.fn()} repository={EMPTY_REPO} />);
    expect(await screen.findByRole("button", { name: "고정 색 #CC3322 선택" })).toBeTruthy();
  });

  it("renders zero Hangul when switched to English", () => {
    render(<StudioWorkPinnedSwatches workId="work-en" activeColor="#cc3322" onPickColor={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "#CC3322 현재 색 고정" }));
    cleanup();

    showStudioIn("en");
    render(<StudioWorkPinnedSwatches workId="work-en" activeColor="#225588" onPickColor={vi.fn()} />);
    expect(hangulOnScreen(document.body)).toEqual([]);
  });
});

describe("StudioPaletteLibraryPanel empty state illustration", () => {
  it("shows atelier-spot-empty-palette.webp with dimensions and falls back cleanly on error", async () => {
    render(<StudioPaletteLibraryPanel onPickColor={vi.fn()} repository={EMPTY_REPO} />);
    const empty = await screen.findByText("파일을 가져오거나 최근 색으로 팔레트를 시작해 보세요.");
    const card = empty.closest('[data-studio-palette-empty-state="true"]')!;
    const img = card.querySelector("img")!;
    expect(img.getAttribute("src")).toBe("/brand/atelier-editorial/atelier-spot-empty-palette.webp");
    expect(img.getAttribute("width")).toBe("1280");
    expect(img.getAttribute("height")).toBe("720");
    expect(img.className).toContain("object-cover");
    fireEvent.error(img);
    expect(card.querySelector("img")).toBeNull();
  });
});

describe("StudioSelectionContextBar inline bubble editing", () => {
  it("opens inline text, 4-option size chips, and 3-option alignment chips with >=44px targets", () => {
    const rafQueue: FrameRequestCallback[] = [];
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      rafQueue.push(cb);
      return rafQueue.length;
    });
    vi.stubGlobal("cancelAnimationFrame", () => undefined);
    const prevWidth = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "offsetWidth");
    const prevHeight = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "offsetHeight");
    Object.defineProperty(HTMLElement.prototype, "offsetWidth", {
      configurable: true,
      get() { return this.dataset?.studioSelectionContextBar === "true" ? 280 : 0; },
    });
    Object.defineProperty(HTMLElement.prototype, "offsetHeight", {
      configurable: true,
      get() { return this.dataset?.studioSelectionContextBar === "true" ? 120 : 0; },
    });

    try {
      const onChangeBubbleInline = vi.fn();
      const bag: StudioSelectionContextBarHandlers = {
        onQuickAction: vi.fn(),
        onReorder: vi.fn(),
        onAlign: vi.fn(),
        bubbleInlineState: { text: "안녕", fontSize: 24, textAlign: "center" },
        onChangeBubbleInline,
        getSelectionRect: () => ({ left: 500, top: 360, width: 160, height: 80 }),
        getCanvasRect: () => ({ left: 0, top: 44, width: 1440, height: 856 }),
      };

      render(
        <StudioSelectionContextBar
          visible
          selectionCount={1}
          selectionKind="bubble"
          compactCoreOnly
          readOnly={false}
          canDelete
          stableHandlers={bag}
        />,
      );
      for (const cb of rafQueue.splice(0)) cb(0);

      fireEvent.click(screen.getByRole("button", { name: "대사 편집" }));
      for (const cb of rafQueue.splice(0)) cb(0);
      const panel = document.body.querySelector('[data-studio-selection-inline-bubble="true"]')!;
      expect(panel).not.toBeNull();

      const input = within(panel as HTMLElement).getByRole("textbox", { name: "말풍선 대사" });
      fireEvent.change(input, { target: { value: "반가워요" } });
      expect(onChangeBubbleInline).toHaveBeenCalledWith({ text: "반가워요" });

      const sizeGroup = within(panel as HTMLElement).getByRole("group", { name: "글자 크기" });
      const sizeChips = within(sizeGroup).getAllByRole("button");
      expect(sizeChips).toHaveLength(4);
      for (const chip of sizeChips) expect(chip.className).toContain("min-h-11");
      fireEvent.click(within(sizeGroup).getByRole("button", { name: /크게/ }));
      expect(onChangeBubbleInline).toHaveBeenCalledWith({ fontSize: 32 });

      const alignGroup = within(panel as HTMLElement).getByRole("group", { name: "글자 정렬" });
      const alignChips = within(alignGroup).getAllByRole("button");
      expect(alignChips).toHaveLength(3);
      for (const chip of alignChips) expect(chip.className).toContain("min-h-11");
      fireEvent.click(within(alignGroup).getByRole("button", { name: "오른쪽" }));
      expect(onChangeBubbleInline).toHaveBeenCalledWith({ textAlign: "right" });

      fireEvent.keyDown(input, { key: "Enter", isComposing: true });
      expect(document.body.querySelector('[data-studio-selection-inline-bubble="true"]')).not.toBeNull();
      fireEvent.keyDown(input, { key: "Escape" });
      expect(document.body.querySelector('[data-studio-selection-inline-bubble="true"]')).toBeNull();
    } finally {
      if (prevWidth) Object.defineProperty(HTMLElement.prototype, "offsetWidth", prevWidth);
      if (prevHeight) Object.defineProperty(HTMLElement.prototype, "offsetHeight", prevHeight);
    }
  });
});
