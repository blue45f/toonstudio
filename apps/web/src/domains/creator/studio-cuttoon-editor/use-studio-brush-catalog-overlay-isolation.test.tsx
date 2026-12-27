// @vitest-environment jsdom

import { createPortal } from "react-dom";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DEFAULT_STUDIO_DRAWING_PALETTE_LAYOUT } from "../brush/studio-drawing-palettes";
import { StudioDrawingPaletteStack } from "../brush/StudioDrawingPaletteStack";
import { runStudioCloseBuiltInBrushCatalog } from "../cuttoon-edit/studio-host-workspace-layout-and-modal-helpers";
import { useStudioBrushCatalogOverlayIsolation } from "./use-studio-brush-catalog-overlay-isolation";

describe("useStudioBrushCatalogOverlayIsolation", () => {
  beforeEach(() => {
    vi.spyOn(globalThis, "requestAnimationFrame").mockImplementation((cb) => {
      cb(0);
      return 1;
    });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("keeps icon-popup palette open on catalog portal clicks and closes catalog first on Escape", () => {
    const onCatalogClose = vi.fn();
    function Harness({ catalogOpen }: { readonly catalogOpen: boolean }) {
      useStudioBrushCatalogOverlayIsolation(catalogOpen, onCatalogClose);
      return (
        <div>
          <StudioDrawingPaletteStack
            layout={DEFAULT_STUDIO_DRAWING_PALETTE_LAYOUT}
            presentation="icon-popup"
            onLayoutChange={vi.fn()}
            onPresentationChange={vi.fn()}
            onDraggingChange={vi.fn()}
            subTools={<button type="button">전체 브러시</button>}
            toolProperties={<div>속성</div>}
          />
          {catalogOpen
            ? createPortal(
                <div data-studio-brush-catalog-session="true">
                  <button type="button">브러시 1</button>
                </div>,
                document.body,
              )
            : null}
        </div>
      );
    }

    const view = render(<Harness catalogOpen={false} />);
    const iconTrigger = document.querySelector<HTMLButtonElement>(
      '[data-studio-drawing-palette-icon-trigger="sub-tools"]',
    )!;
    fireEvent.click(iconTrigger);
    expect(document.querySelector('[data-studio-drawing-palette-overlay="palette"]')).not.toBeNull();

    view.rerender(<Harness catalogOpen={true} />);
    const catalogBtn = screen.getByRole("button", { name: "브러시 1" });
    fireEvent.pointerDown(catalogBtn);
    expect(document.querySelector('[data-studio-drawing-palette-overlay="palette"]')).not.toBeNull();

    fireEvent.keyDown(catalogBtn, { key: "Escape" });
    expect(onCatalogClose).toHaveBeenCalledWith("escape");
    expect(document.querySelector('[data-studio-drawing-palette-overlay="palette"]')).not.toBeNull();
  });

  it("restores focus to fallback icon trigger if original trigger inside popup detached before close", () => {
    const doc = document;
    const iconTrigger = doc.createElement("button");
    iconTrigger.setAttribute("data-studio-drawing-palette-icon-trigger", "sub-tools");
    const detachedButton = doc.createElement("button");
    doc.body.append(iconTrigger);

    const clearSession = vi.fn();
    const suppressHint = vi.fn();
    runStudioCloseBuiltInBrushCatalog({
      reason: "escape",
      returnTarget: detachedButton,
      fallbackPaletteId: "sub-tools",
      clearBrushCatalogSession: clearSession,
      suppressNextToolHintFocus: suppressHint,
    });

    expect(clearSession).toHaveBeenCalledOnce();
    expect(doc.activeElement).toBe(iconTrigger);
  });
});
