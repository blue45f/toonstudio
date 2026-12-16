import type { EditorCommandContext } from "../commandContext";
import type { EditorCommandMap, EditorCommandResult } from "../commandPayloads";

export type SelectionCommandId =
  | "selection.selectAll"
  | "selection.deselect"
  | "selection.invert"
  | "selection.delete"
  | "selection.duplicate"
  | "selection.copy"
  | "selection.cut"
  | "selection.paste"
  | "selection.group"
  | "selection.ungroup"
  | "selection.nudge"
  | "selection.align"
  | "selection.flip"
  | "selection.reorder"
  | "pixel.toggleMarquee"
  | "pixel.deselect"
  | "pixel.toggleQuickMask"
  | "pixel.toggleFilterDialog";

export function executeSelectionCommand<K extends SelectionCommandId>(
  ctx: EditorCommandContext,
  id: K,
  payload: EditorCommandMap[K],
): EditorCommandResult {
  switch (id) {
    case "selection.selectAll":
      ctx.selection.selectAll();
      return { ok: true };
    case "selection.deselect":
      ctx.selection.deselect();
      return { ok: true };
    case "selection.invert":
      ctx.selection.invertSelection();
      return { ok: true };
    case "selection.delete":
      ctx.selection.deleteSelected();
      return { ok: true };
    case "selection.duplicate":
      ctx.selection.duplicateSelected();
      return { ok: true };
    case "selection.copy":
      ctx.selection.copySelected();
      return { ok: true };
    case "selection.cut":
      ctx.selection.cutSelected();
      return { ok: true };
    case "selection.paste":
      ctx.selection.paste();
      return { ok: true };
    case "selection.group":
      ctx.selection.groupSelected();
      return { ok: true };
    case "selection.ungroup":
      ctx.selection.ungroupSelected();
      return { ok: true };
    case "selection.nudge": {
      const p = payload as EditorCommandMap["selection.nudge"];
      ctx.selection.nudge(p.dx, p.dy);
      return { ok: true };
    }
    case "selection.align":
      ctx.selection.align((payload as EditorCommandMap["selection.align"]).alignment);
      return { ok: true };
    case "selection.flip":
      ctx.selection.flip((payload as EditorCommandMap["selection.flip"]).axis);
      return { ok: true };
    case "selection.reorder":
      ctx.selection.reorder((payload as EditorCommandMap["selection.reorder"]).direction);
      return { ok: true };
    case "pixel.toggleMarquee":
      ctx.selection.toggleMarquee();
      return { ok: true };
    case "pixel.deselect":
      ctx.selection.deselectPixels();
      return { ok: true };
    case "pixel.toggleQuickMask":
      ctx.selection.toggleQuickMask();
      return { ok: true };
    case "pixel.toggleFilterDialog":
      ctx.selection.toggleFilterDialog();
      return { ok: true };
  }
}
