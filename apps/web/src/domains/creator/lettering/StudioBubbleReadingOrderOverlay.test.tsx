// @vitest-environment jsdom

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { StrictMode, useState } from "react";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  StudioSelectionContextBar,
  type StudioBubbleInlinePatch,
  type StudioBubbleInlineState,
  type StudioSelectionContextBarHandlers,
} from "../selection/StudioSelectionContextBar";
import type { BubbleEl, El, FrameEl } from "../studio-element-model";
import { registerStudioFocusQuickControlsOwner } from "../studio-shell/studio-focus-quick-controls-bridge";
import { StudioBubbleReadingOrderOverlay } from "./StudioBubbleReadingOrderOverlay";

function makeBubble(
  id: string,
  x: number,
  y: number,
  overrides: Partial<BubbleEl & { hidden?: boolean; groupId?: string }> = {},
): El {
  return {
    id,
    type: "bubble",
    variant: "speech",
    text: `대사 ${id}`,
    x,
    y,
    width: 180,
    height: 90,
    fill: "#ffffff",
    textFill: "#16100c",
    rotation: 0,
    tail: "left",
    tailDirection: "bottom",
    tailXRatio: 0.35,
    ...overrides,
  };
}

function makeFrame(id: string, x: number, y: number, width: number, height: number): El {
  const frame: FrameEl = { id, type: "frame", x, y, width, height };
  return frame;
}

function stubSelectionBarBox() {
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
    get() { return this.dataset?.studioSelectionContextBar === "true" ? 320 : 0; },
  });
  Object.defineProperty(HTMLElement.prototype, "offsetHeight", {
    configurable: true,
    get() { return this.dataset?.studioSelectionContextBar === "true" ? 160 : 0; },
  });
  return {
    flush: () => { for (const cb of rafQueue.splice(0)) cb(0); },
    restore: () => {
      vi.unstubAllGlobals();
      if (prevWidth) Object.defineProperty(HTMLElement.prototype, "offsetWidth", prevWidth);
      if (prevHeight) Object.defineProperty(HTMLElement.prototype, "offsetHeight", prevHeight);
    },
  };
}

afterEach(() => {
  cleanup();
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

describe("StudioBubbleReadingOrderOverlay", () => {
  it("orders visible bubbles top-to-bottom then left-to-right, skips hidden items, and projects 1->2->3 badges + dashed arrows", () => {
    const elements: El[] = [
      makeBubble("third", 100, 400),
      makeBubble("second", 440, 100),
      makeBubble("hidden-direct", 40, 20, { hidden: true }),
      makeBubble("hidden-group", 40, 30, { groupId: "grp-hidden" }),
      makeBubble("hidden-local", 40, 40),
      makeBubble("first", 80, 100),
    ];
    const hostRect = { left: 100, top: 60, width: 360, height: 600 }; // 0.5x scale of 720x1200
    const viewportRect = { left: 80, top: 44, width: 500, height: 700 };

    render(
      <StrictMode>
        <StudioBubbleReadingOrderOverlay
          elements={elements}
          groups={[{ id: "grp-hidden", name: "숨김 폴더", hidden: true }]}
          localHiddenElementIds={new Set(["hidden-local"])}
          documentWidth={720}
          documentHeight={1200}
          getHostRect={() => hostRect}
          getViewportRect={() => viewportRect}
        />
      </StrictMode>,
    );

    const overlay = document.body.querySelector<HTMLElement>('[data-studio-bubble-reading-order-overlay="true"]');
    expect(overlay).not.toBeNull();
    expect(overlay?.className).toContain("pointer-events-none");
    expect(overlay?.className).not.toContain("backdrop-blur");

    const badges = Array.from(overlay!.querySelectorAll<HTMLElement>("[data-studio-bubble-reading-order-badge]"));
    expect(badges).toHaveLength(3);
    expect(badges.map((badge) => [badge.dataset.studioBubbleReadingOrderBadge, badge.dataset.studioBubbleId])).toEqual([
      ["1", "first"],
      ["2", "second"],
      ["3", "third"],
    ]);

    for (const badge of badges) {
      expect(badge.className).toContain("pointer-events-none");
      expect(badge.className).toContain("tabular-nums");
      expect(badge.className).toContain("bg-accent");
      expect(badge.className).toContain("text-on-accent");
    }

    // first bubble anchor = (80 + 14, 100 + 14) = (94, 114) at 0.5x -> client (147, 117) -> viewport local (67, 73)
    expect(badges[0]?.style.left).toBe("67px");
    expect(badges[0]?.style.top).toBe("73px");

    const arrows = overlay!.querySelectorAll("[data-studio-bubble-reading-order-arrow]");
    expect(arrows).toHaveLength(2);
    expect(overlay!.querySelector('line[stroke-dasharray="5 4"]')).not.toBeNull();
  });

  it("orders bubbles by containing frame reading order before raw vertical coordinates", () => {
    const elements: El[] = [
      makeFrame("cut-2", 380, 20, 320, 420),
      makeFrame("cut-1", 20, 20, 320, 420),
      makeBubble("b-cut2-high", 420, 60),
      makeBubble("b-cut1-low", 60, 280),
    ];

    render(
      <StudioBubbleReadingOrderOverlay
        elements={elements}
        documentWidth={720}
        documentHeight={1200}
        getHostRect={() => ({ left: 0, top: 0, width: 720, height: 1200 })}
      />,
    );

    const badges = Array.from(document.body.querySelectorAll<HTMLElement>("[data-studio-bubble-reading-order-badge]"));
    expect(badges.map((badge) => [badge.dataset.studioBubbleReadingOrderBadge, badge.dataset.studioBubbleId])).toEqual([
      ["1", "b-cut1-low"],
      ["2", "b-cut2-high"],
    ]);
  });

  it("renders nothing when the page has no visible bubbles", () => {
    render(
      <StudioBubbleReadingOrderOverlay
        elements={[makeBubble("hidden", 80, 100, { hidden: true })]}
        documentWidth={720}
        documentHeight={1200}
        getHostRect={() => ({ left: 0, top: 0, width: 720, height: 1200 })}
      />,
    );
    expect(document.body.querySelector('[data-studio-bubble-reading-order-overlay="true"]')).toBeNull();
  });

  it("respects canvasFlipH when projecting badge coordinates", () => {
    render(
      <StudioBubbleReadingOrderOverlay
        elements={[makeBubble("b1", 86, 86)]}
        documentWidth={720}
        documentHeight={1200}
        canvasFlipH
        getHostRect={() => ({ left: 0, top: 0, width: 720, height: 1200 })}
      />,
    );
    const badge = document.body.querySelector<HTMLElement>('[data-studio-bubble-reading-order-badge="1"]');
    expect(badge).not.toBeNull();
    // anchor x = 86 + 14 = 100 -> flipped on 720px canvas -> 620px
    expect(badge?.style.left).toBe("620px");
    expect(badge?.style.top).toBe("100px");
  });
});

describe("StudioSelectionContextBar 4-way tail & reading order wiring", () => {
  it("switches all 4 tail corners + hide on a real undoable bubble model and toggles the 1->2->3 overlay", () => {
    const env = stubSelectionBarBox();

    function Harness() {
      const [history, setHistory] = useState<BubbleEl[]>([
        makeBubble("b1", 80, 100, { tail: "left", tailDirection: "bottom", tailXRatio: 0.35 }) as BubbleEl,
      ]);
      const [readingOrderOpen, setReadingOrderOpen] = useState(false);
      const currentBubble = history[history.length - 1]!;
      const pageElements: El[] = [currentBubble, makeBubble("b2", 380, 260)];

      const applyPatch = (patch: StudioBubbleInlinePatch) => {
        setHistory((prev) => {
          const latest = prev[prev.length - 1]!;
          return [
            ...prev,
            {
              ...latest,
              ...(patch.text !== undefined ? { text: patch.text } : {}),
              ...(patch.fontSize !== undefined ? { fontSize: patch.fontSize } : {}),
              ...(patch.textAlign !== undefined ? { align: patch.textAlign } : {}),
              ...(patch.tail !== undefined ? { tail: patch.tail } : {}),
              ...(patch.tailDirection !== undefined ? { tailDirection: patch.tailDirection } : {}),
              ...(patch.tailXRatio !== undefined ? { tailXRatio: patch.tailXRatio } : {}),
            },
          ];
        });
      };

      const bag: StudioSelectionContextBarHandlers = {
        onQuickAction: vi.fn(),
        onReorder: vi.fn(),
        onAlign: vi.fn(),
        bubbleInlineState: {
          text: currentBubble.text,
          fontSize: currentBubble.fontSize ?? 24,
          textAlign: currentBubble.align ?? "center",
          tail: currentBubble.tail,
          tailDirection: currentBubble.tailDirection,
          tailXRatio: currentBubble.tailXRatio,
          tailSupported: true,
        },
        onChangeBubbleInline: applyPatch,
        bubbleReadingOrderOpen: readingOrderOpen,
        onToggleBubbleReadingOrder: () => setReadingOrderOpen((prev) => !prev),
        getSelectionRect: () => ({ left: 420, top: 320, width: 180, height: 90 }),
        getCanvasRect: () => ({ left: 0, top: 44, width: 1280, height: 800 }),
      };

      return (
        <>
          <button
            type="button"
            data-testid="undo-bubble"
            onClick={() => setHistory((prev) => (prev.length > 1 ? prev.slice(0, -1) : prev))}
          >
            undo
          </button>
          <StudioSelectionContextBar
            visible
            selectionCount={1}
            selectionKind="bubble"
            compactCoreOnly
            readOnly={false}
            canDelete
            stableHandlers={bag}
          />
          {readingOrderOpen ? (
            <StudioBubbleReadingOrderOverlay
              elements={pageElements}
              documentWidth={720}
              documentHeight={1200}
              getHostRect={() => ({ left: 100, top: 44, width: 720, height: 1200 })}
              getViewportRect={() => ({ left: 0, top: 44, width: 1280, height: 800 })}
            />
          ) : null}
        </>
      );
    }

    try {
      render(<Harness />);
      env.flush();

      expect(document.body.querySelector('[data-studio-bubble-reading-order-overlay="true"]')).toBeNull();

      fireEvent.click(screen.getByRole("button", { name: "대사 편집" }));
      env.flush();

      const inlineBar = document.body.querySelector<HTMLElement>('[data-studio-selection-inline-bubble="true"]')!;
      expect(inlineBar).not.toBeNull();

      const tailGroup = within(inlineBar).getByRole("group", { name: "꼬리 방향" });
      const tailButtons = within(tailGroup).getAllByRole("button");
      expect(tailButtons).toHaveLength(5);
      for (const btn of tailButtons) expect(btn.className).toContain("min-h-11");

      const topLeft = within(tailGroup).getByRole("button", { name: "좌상" });
      const topRight = within(tailGroup).getByRole("button", { name: "우상" });
      const bottomLeft = within(tailGroup).getByRole("button", { name: "좌하" });
      const bottomRight = within(tailGroup).getByRole("button", { name: "우하" });
      const hideTail = within(tailGroup).getByRole("button", { name: "꼬리 숨김" });

      expect(bottomLeft.getAttribute("aria-pressed")).toBe("true");

      fireEvent.click(topRight);
      expect(topRight.getAttribute("aria-pressed")).toBe("true");
      expect(bottomLeft.getAttribute("aria-pressed")).toBe("false");

      fireEvent.click(topLeft);
      expect(topLeft.getAttribute("aria-pressed")).toBe("true");

      fireEvent.click(bottomRight);
      expect(bottomRight.getAttribute("aria-pressed")).toBe("true");

      fireEvent.click(hideTail);
      expect(hideTail.getAttribute("aria-pressed")).toBe("true");

      fireEvent.click(screen.getByTestId("undo-bubble"));
      expect(bottomRight.getAttribute("aria-pressed")).toBe("true");
      expect(hideTail.getAttribute("aria-pressed")).toBe("false");

      const gazeToggle = within(inlineBar).getByRole("button", { name: "시선 순서 1→2→3" });
      expect(gazeToggle.className).toContain("min-h-11");
      expect(gazeToggle.getAttribute("aria-pressed")).toBe("false");

      fireEvent.click(gazeToggle);
      expect(gazeToggle.getAttribute("aria-pressed")).toBe("true");
      expect(document.body.querySelectorAll("[data-studio-bubble-reading-order-badge]")).toHaveLength(2);

      fireEvent.click(gazeToggle);
      expect(gazeToggle.getAttribute("aria-pressed")).toBe("false");
      expect(document.body.querySelector('[data-studio-bubble-reading-order-overlay="true"]')).toBeNull();
    } finally {
      env.restore();
    }
  });

  it("maps side-edge and dragged tail ratios to the matching visual quadrant aria-pressed state", () => {
    const env = stubSelectionBarBox();
    const cases: readonly [Partial<StudioBubbleInlineState>, string][] = [
      [{ tail: "left", tailDirection: "bottom", tailXRatio: 0.8 }, "우하"],
      [{ tail: "left", tailDirection: "left", tailXRatio: 0.25 }, "좌상"],
      [{ tail: "right", tailDirection: "right", tailXRatio: 0.75 }, "우하"],
    ];

    try {
      for (const [override, expectedLabel] of cases) {
        const view = render(
          <StudioSelectionContextBar
            visible
            selectionCount={1}
            selectionKind="bubble"
            compactCoreOnly
            readOnly={false}
            canDelete
            stableHandlers={{
              onQuickAction: vi.fn(),
              onReorder: vi.fn(),
              onAlign: vi.fn(),
              bubbleInlineState: { text: "대사", fontSize: 24, textAlign: "center", ...override },
              onChangeBubbleInline: vi.fn(),
              getSelectionRect: () => ({ left: 420, top: 320, width: 180, height: 90 }),
              getCanvasRect: () => ({ left: 0, top: 44, width: 1280, height: 800 }),
            }}
          />,
        );
        env.flush();
        fireEvent.click(screen.getByRole("button", { name: "대사 편집" }));
        env.flush();
        const inlineBar = document.body.querySelector<HTMLElement>('[data-studio-selection-inline-bubble="true"]')!;
        const tailGroup = within(inlineBar).getByRole("group", { name: "꼬리 방향" });
        expect(within(tailGroup).getByRole("button", { name: expectedLabel }).getAttribute("aria-pressed")).toBe("true");
        view.unmount();
      }
    } finally {
      env.restore();
    }
  });

  it("bridges reading-order toggle through studio-focus-quick-controls-bridge and disables tail buttons when unsupported", () => {
    const env = stubSelectionBarBox();
    const onToggleBubbleReadingOrder = vi.fn();
    const onChangeBubbleInline = vi.fn();
    const disposeOwner = registerStudioFocusQuickControlsOwner({
      color: "#16100c",
      strokeWidth: 4,
      setColor: vi.fn(),
      setStrokeWidth: vi.fn(),
      addBubble: vi.fn(),
      bubbleReadingOrderOpen: false,
      onToggleBubbleReadingOrder,
    });

    try {
      const bag: StudioSelectionContextBarHandlers = {
        onQuickAction: vi.fn(),
        onReorder: vi.fn(),
        onAlign: vi.fn(),
        bubbleInlineState: { text: "외침", fontSize: 32, textAlign: "center", tailSupported: false },
        onChangeBubbleInline,
        getSelectionRect: () => ({ left: 420, top: 320, width: 180, height: 90 }),
        getCanvasRect: () => ({ left: 0, top: 44, width: 1280, height: 800 }),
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
      env.flush();

      fireEvent.click(screen.getByRole("button", { name: "대사 편집" }));
      env.flush();

      const inlineBar = document.body.querySelector<HTMLElement>('[data-studio-selection-inline-bubble="true"]')!;
      const tailGroup = within(inlineBar).getByRole("group", { name: "꼬리 방향" });
      for (const btn of within(tailGroup).getAllByRole("button")) {
        expect(btn).toHaveProperty("disabled", true);
      }

      const gazeToggle = within(inlineBar).getByRole("button", { name: "시선 순서 1→2→3" });
      fireEvent.click(gazeToggle);
      expect(onToggleBubbleReadingOrder).toHaveBeenCalledOnce();
    } finally {
      disposeOwner();
      env.restore();
    }
  });

  it("wires tail patching (including anchor detach) and lazy reading-order overlay in StudioCuttoonEditorView", () => {
    const viewSource = readFileSync(
      resolve(process.cwd(), "apps/web/src/domains/creator/studio-cuttoon-editor/StudioCuttoonEditorView.tsx"),
      "utf8",
    );
    expect(viewSource).toContain("useState(false)");
    expect(viewSource).toContain('import("../lettering/StudioBubbleReadingOrderOverlay")');
    expect(viewSource).toContain("tailDirection: patch.tailDirection");
    expect(viewSource).toContain("tailXRatio: patch.tailXRatio");
    expect(viewSource).toContain("tailAnchorId: undefined");
    expect(viewSource).toContain("onToggleBubbleReadingOrder: toggleBubbleReadingOrder");
    expect(viewSource).not.toContain("backdrop-blur");
  });
});
