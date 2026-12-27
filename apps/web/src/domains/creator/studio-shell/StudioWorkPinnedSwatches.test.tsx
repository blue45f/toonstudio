// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { hangulOnScreen, showStudioIn } from "../__fixtures__/studio-english-screen.test-support";
import {
  StudioSelectionContextBar,
  type StudioBubbleInlineState,
  type StudioSelectionContextBarHandlers,
} from "../selection/StudioSelectionContextBar";
import { StudioColorPalettePanel } from "../StudioColorPalettePanel";
import { StudioColorPopover } from "../StudioColorPopover";
import { StudioPaletteLibraryPanel, type StudioPaletteLibraryRepository } from "../StudioPaletteLibraryPanel";
import {
  MAX_WORK_PINNED_SWATCHES,
  normalizeWorkPaletteWorkId,
  pinWorkSwatch,
  readWorkPinnedSwatches,
  unpinWorkSwatch,
} from "./studio-work-palette-pins";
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

describe("studio-work-palette-pins", () => {
  it("isolates up to 6 normalized inks per work id and avoids silent eviction", () => {
    expect(normalizeWorkPaletteWorkId("")).toBe("default-work");
    const inputs = ["#AAA", "#112233", "#223344", "#334455", "#445566", "#556677"];
    for (const hex of inputs) {
      expect(pinWorkSwatch("work-a", hex).status).toBe("added");
    }
    expect(pinWorkSwatch("work-a", "#aaaaaa").status).toBe("exists");
    expect(pinWorkSwatch("work-a", "#778899")).toEqual({
      colors: ["#aaaaaa", "#112233", "#223344", "#334455", "#445566", "#556677"],
      status: "full",
    });
    expect(pinWorkSwatch("work-a", "not-a-color").status).toBe("invalid");
    expect(readWorkPinnedSwatches("work-a")).toHaveLength(MAX_WORK_PINNED_SWATCHES);
    expect(readWorkPinnedSwatches("work-b")).toEqual([]);
    expect(unpinWorkSwatch("work-a", "#AAA")).toHaveLength(5);
  });

  it("falls back safely when localStorage throws", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("quota");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("quota");
    });
    const res = pinWorkSwatch("work-err", "#123456");
    expect(res.status).toBe("added");
    expect(readWorkPinnedSwatches("work-err")).toEqual(["#123456"]);
    unpinWorkSwatch("work-err", "#123456");
    expect(readWorkPinnedSwatches("work-err")).toEqual([]);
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
    expect(readWorkPinnedSwatches("work-ui")).toEqual([]);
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
    pinWorkSwatch("work-en", "#cc3322");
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
      const bubbleInlineState: StudioBubbleInlineState = { text: "안녕", fontSize: 24, textAlign: "center" };
      const onChangeBubbleInline = vi.fn();
      const bag: StudioSelectionContextBarHandlers = {
        onQuickAction: vi.fn(),
        onReorder: vi.fn(),
        onAlign: vi.fn(),
        bubbleInlineState,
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
