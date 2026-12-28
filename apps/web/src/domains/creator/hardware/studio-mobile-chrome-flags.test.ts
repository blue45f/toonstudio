// @vitest-environment jsdom

import { renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { createRef } from "react";

import { useStudioBodyFlag, useStudioMobileDockChromeFlags } from "./studio-mobile-chrome-flags";

afterEach(() => {
  document.body.innerHTML = "";
  for (const attr of [...document.documentElement.getAttributeNames()]) {
    if (attr.startsWith("data-studio-")) document.documentElement.removeAttribute(attr);
  }
  for (const attr of [...document.body.getAttributeNames()]) {
    if (attr.startsWith("data-studio-")) document.body.removeAttribute(attr);
  }
});

describe("studio-mobile-chrome-flags", () => {
  it("ref-counts concurrent body flags so closing one sheet preserves another", () => {
    const first = renderHook(({ active }) => useStudioBodyFlag("data-studio-mobile-sheet-active", active), {
      initialProps: { active: true },
    });
    const second = renderHook(({ active }) => useStudioBodyFlag("data-studio-mobile-sheet-active", active), {
      initialProps: { active: true },
    });

    expect(document.body.getAttribute("data-studio-mobile-sheet-active")).toBe("true");
    first.rerender({ active: false });
    expect(document.body.getAttribute("data-studio-mobile-sheet-active")).toBe("true");
    second.unmount();
    expect(document.body.hasAttribute("data-studio-mobile-sheet-active")).toBe(false);
    first.unmount();
    expect(document.body.hasAttribute("data-studio-mobile-sheet-active")).toBe(false);
  });

  it("hoists compact dock state to :root and owning editor, and body flags independently", () => {
    const editor = document.createElement("div");
    editor.setAttribute("data-studio-editor", "true");
    const dock = document.createElement("nav");
    editor.appendChild(dock);
    document.body.appendChild(editor);
    const dockRef = createRef<HTMLElement>();
    dockRef.current = dock;

    const { rerender, unmount } = renderHook(
      (flags) => useStudioMobileDockChromeFlags(dockRef, flags),
      {
        initialProps: {
          dockPresent: true,
          dockCompact: true,
          selectionActionsOpen: false,
          drawSheetActive: false,
          sheetActive: false,
          coachActive: true,
        },
      },
    );

    expect(document.documentElement.getAttribute("data-studio-mobile-dock-compact")).toBe("true");
    expect(editor.getAttribute("data-studio-mobile-dock-compact")).toBe("true");
    expect(document.body.getAttribute("data-studio-mobile-dock-present")).toBe("true");
    expect(document.body.getAttribute("data-studio-mobile-coach-active")).toBe("true");
    expect(document.body.hasAttribute("data-studio-mobile-selection-actions-open")).toBe(false);

    rerender({
      dockPresent: true,
      dockCompact: false,
      selectionActionsOpen: true,
      drawSheetActive: true,
      sheetActive: true,
      coachActive: false,
    });

    expect(document.documentElement.hasAttribute("data-studio-mobile-dock-compact")).toBe(false);
    expect(editor.hasAttribute("data-studio-mobile-dock-compact")).toBe(false);
    expect(document.body.getAttribute("data-studio-mobile-dock-present")).toBe("true");
    expect(document.body.getAttribute("data-studio-mobile-selection-actions-open")).toBe("true");
    expect(document.body.getAttribute("data-studio-mobile-draw-sheet-active")).toBe("true");
    expect(document.body.getAttribute("data-studio-mobile-sheet-active")).toBe("true");
    expect(document.body.hasAttribute("data-studio-mobile-coach-active")).toBe(false);

    unmount();
    expect(document.body.hasAttribute("data-studio-mobile-dock-present")).toBe(false);
    expect(document.body.hasAttribute("data-studio-mobile-selection-actions-open")).toBe(false);
    expect(document.body.hasAttribute("data-studio-mobile-draw-sheet-active")).toBe(false);
    expect(document.body.hasAttribute("data-studio-mobile-sheet-active")).toBe(false);
  });
});
