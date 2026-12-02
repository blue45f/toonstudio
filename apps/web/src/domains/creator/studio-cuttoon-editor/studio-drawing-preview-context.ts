import { createContext, useContext } from "react";

import type { LightingDnaPresetId } from "../toolchain/studio-lighting-dna-lookbook";
import type { StudioCuttoonEditorViewSession } from "./StudioCuttoonEditorViewSession";

export type StudioCanvasPreviewOverlaySession = Partial<
  Pick<
    StudioCuttoonEditorViewSession,
    | "title"
    | "activePageIndex"
    | "pages"
    | "elements"
    | "effScale"
    | "zoom"
    | "setZoom"
    | "canvasFlipH"
    | "toggleCanvasFlipX"
    | "tool"
    | "drawMode"
    | "bg3dOpen"
    | "menu"
  >
> & {
  readonly studioMenubarContentHandlers?: Partial<
    Pick<
      StudioCuttoonEditorViewSession["studioMenubarContentHandlers"],
      | "openScrollPreview"
      | "openReaderPreview"
      | "openStoryboardGrid"
      | "openContinuityCheck"
      | "openTimelapse"
      | "toggleAnimationTimeline"
      | "zoomToFit"
    >
  >;
  readonly studioOptionsBarsHandlers?: {
    readonly flipCanvasHorizontal?: () => void;
  };
  readonly studioToolBeltContentHandlers?: {
    readonly setActualPixelView?: () => void;
    readonly fitCanvasToWidth?: () => void;
  };
};

export interface StudioDrawingPreviewContextValue {
  readonly session: StudioCanvasPreviewOverlaySession;
  readonly previewOverlayOpen: boolean;
  readonly togglePreviewOverlay: (trigger?: HTMLElement | null) => void;
  readonly closePreviewOverlay: () => void;
  readonly activeLightingPresetId: LightingDnaPresetId | null;
  readonly setActiveLightingPresetId: (next: LightingDnaPresetId | null) => void;
}

export const StudioDrawingPreviewContext =
  createContext<StudioDrawingPreviewContextValue | null>(null);

export function useStudioDrawingPreviewContext(): StudioDrawingPreviewContextValue | null {
  return useContext(StudioDrawingPreviewContext);
}
