import type { EditorCommandContext } from "../commandContext";
import type { EditorCommandMap, EditorCommandResult } from "../commandPayloads";

export type ViewCommandId =
  | "view.fitViewport"
  | "view.fitWidth"
  | "view.reset"
  | "view.zoomSet"
  | "view.zoomStep"
  | "view.flipHorizontal"
  | "view.toggleRulers"
  | "view.toggleGrid"
  | "view.toggleGrayscale"
  | "view.togglePerspectiveGuide"
  | "view.toggleFullscreen"
  | "view.toggleCanvasOnly"
  | "view.toggleMaximize";

export function executeViewCommand<K extends ViewCommandId>(
  ctx: EditorCommandContext,
  id: K,
  payload: EditorCommandMap[K],
): EditorCommandResult {
  switch (id) {
    case "view.fitViewport":
      ctx.view.fitViewport();
      return { ok: true };
    case "view.fitWidth":
      ctx.view.fitWidth();
      return { ok: true };
    case "view.reset":
      ctx.view.resetView();
      return { ok: true };
    case "view.zoomSet":
      ctx.view.setZoom((payload as EditorCommandMap["view.zoomSet"]).zoom);
      return { ok: true };
    case "view.zoomStep":
      ctx.view.stepZoom((payload as EditorCommandMap["view.zoomStep"]).direction);
      return { ok: true };
    case "view.flipHorizontal":
      ctx.view.toggleHorizontalFlip();
      return { ok: true };
    case "view.toggleRulers":
      ctx.view.toggleRulers();
      return { ok: true };
    case "view.toggleGrid":
      ctx.view.toggleGrid();
      return { ok: true };
    case "view.toggleGrayscale":
      ctx.view.toggleGrayscale();
      return { ok: true };
    case "view.togglePerspectiveGuide":
      ctx.view.togglePerspectiveGuide();
      return { ok: true };
    case "view.toggleFullscreen":
      ctx.view.toggleFullscreen();
      return { ok: true };
    case "view.toggleCanvasOnly":
      ctx.view.toggleCanvasOnly();
      return { ok: true };
    case "view.toggleMaximize":
      ctx.view.toggleMaximize();
      return { ok: true };
  }
}
