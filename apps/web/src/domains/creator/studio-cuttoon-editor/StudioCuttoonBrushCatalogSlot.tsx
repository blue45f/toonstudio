import { Suspense } from "react";

import { StudioBrushCatalogPortal } from "../studio-page-lazy-ui";
import type { StudioCuttoonEditorViewSession } from "./StudioCuttoonEditorViewSession";
import { useStudioBrushCatalogOverlayIsolation } from "./use-studio-brush-catalog-overlay-isolation";

interface StudioCuttoonBrushCatalogSlotProps {
  readonly brushCatalogSession: StudioCuttoonEditorViewSession["brushCatalogSession"];
  readonly activeBrushId: string;
  readonly drawMode: StudioCuttoonEditorViewSession["drawMode"];
  readonly proDrawPrefs: StudioCuttoonEditorViewSession["proDrawPrefs"];
  readonly mobileKeyboardInset: StudioCuttoonEditorViewSession["mobileKeyboardInset"];
  readonly handlers: StudioCuttoonEditorViewSession["studioBrushCatalogHandlers"];
  readonly onSelect: StudioCuttoonEditorViewSession["applyStudioBrushCatalogSelection"];
}

/**
 * Mounts the brush catalog portal together with its document-level overlay isolation listener.
 */
export function StudioCuttoonBrushCatalogSlot({
  brushCatalogSession,
  activeBrushId,
  drawMode,
  proDrawPrefs,
  mobileKeyboardInset,
  handlers,
  onSelect,
}: StudioCuttoonBrushCatalogSlotProps) {
  useStudioBrushCatalogOverlayIsolation(brushCatalogSession !== null, handlers.close);
  if (!brushCatalogSession) return null;
  const operation = drawMode === "eraser" ? "erase" : "paint";
  return (
    <Suspense fallback={null}>
      <StudioBrushCatalogPortal
        open
        placement={brushCatalogSession.placement}
        triggerElement={brushCatalogSession.trigger}
        activeBrushId={activeBrushId}
        operation={operation}
        favoriteIds={proDrawPrefs.favoriteBrushIds}
        recentIds={proDrawPrefs.recentBrushIds}
        restoredView={proDrawPrefs.brushLibraryView[operation]}
        onViewStateChange={handlers.rememberView}
        mobileKeyboardInset={mobileKeyboardInset}
        onClose={handlers.close}
        onSelect={onSelect}
        onSelectionLifecycle={handlers.selectionLifecycle}
        onToggleFavorite={handlers.toggleFavorite}
      />
    </Suspense>
  );
}
