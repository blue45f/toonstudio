import { useEffect } from "react";

const BRUSH_CATALOG_SURFACE_SELECTOR =
  '[data-studio-brush-catalog-session="true"], [data-studio-brush-floating], [data-studio-brush-reference-owner]';

/**
 * Prevents clicks and Escape inside the body-portaled brush catalog from bubbling up to
 * document-level palette popup listeners in `useStudioDrawingPaletteOverlay`.
 */
export function useStudioBrushCatalogOverlayIsolation(
  active: boolean,
  onCloseEscape: (reason: "escape") => void,
): void {
  useEffect(() => {
    if (!active || typeof document === "undefined") return;
    const docRoot = document.documentElement;
    const onPointerDown = (event: PointerEvent): void => {
      if (
        event.target instanceof Element
        && event.target.closest(BRUSH_CATALOG_SURFACE_SELECTOR)
      ) {
        event.stopPropagation();
      }
    };
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== "Escape" || event.isComposing || event.defaultPrevented) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      onCloseEscape("escape");
    };
    docRoot.addEventListener("pointerdown", onPointerDown);
    docRoot.addEventListener("keydown", onKeyDown);
    return () => {
      docRoot.removeEventListener("pointerdown", onPointerDown);
      docRoot.removeEventListener("keydown", onKeyDown);
    };
  }, [active, onCloseEscape]);
}
