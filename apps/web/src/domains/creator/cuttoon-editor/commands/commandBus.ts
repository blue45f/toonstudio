import type { EditorCommandContext } from "./commandContext";
import type { EditorCommandId, EditorCommandMap, EditorCommandResult } from "./commandPayloads";
import { executeLazyFeatureCommand, type LazyFeatureCommandId } from "./handlers/lazyFeatureCommands";
import { proposePageLayout } from "./handlers/pageLayout";
import { executeSelectionCommand, type SelectionCommandId } from "./handlers/selectionCommands";
import { executeViewCommand, type ViewCommandId } from "./handlers/viewCommands";

export type CommandHandler<K extends EditorCommandId> = (
  ctx: EditorCommandContext,
  payload: EditorCommandMap[K],
) => EditorCommandResult | Promise<EditorCommandResult>;

export interface CommandBus {
  readonly register: <K extends EditorCommandId>(id: K, handler: CommandHandler<K>) => () => void;
  readonly dispatch: <K extends EditorCommandId>(
    id: K,
    ...args: EditorCommandMap[K] extends undefined ? [] : [EditorCommandMap[K]]
  ) => EditorCommandResult | Promise<EditorCommandResult>;
  readonly has: (id: EditorCommandId) => boolean;
  readonly registeredIds: () => readonly EditorCommandId[];
}

export function createCommandBus(getContext: () => EditorCommandContext): CommandBus {
  const customHandlers = new Map<EditorCommandId, CommandHandler<EditorCommandId>>();

  function registerBuiltIns(): void {
    const viewIds: readonly ViewCommandId[] = [
      "view.fitViewport", "view.fitWidth", "view.reset", "view.zoomSet", "view.zoomStep",
      "view.flipHorizontal", "view.toggleRulers", "view.toggleGrid", "view.toggleGrayscale",
      "view.togglePerspectiveGuide", "view.toggleFullscreen", "view.toggleCanvasOnly", "view.toggleMaximize",
    ];
    for (const id of viewIds) {
      customHandlers.set(id, (ctx, payload) => executeViewCommand(ctx, id, payload as never));
    }
    const selectionIds: readonly SelectionCommandId[] = [
      "selection.selectAll", "selection.deselect", "selection.invert", "selection.delete",
      "selection.duplicate", "selection.copy", "selection.cut", "selection.paste",
      "selection.group", "selection.ungroup", "selection.nudge", "selection.align",
      "selection.flip", "selection.reorder", "pixel.toggleMarquee", "pixel.deselect",
      "pixel.toggleQuickMask", "pixel.toggleFilterDialog",
    ];
    for (const id of selectionIds) {
      customHandlers.set(id, (ctx, payload) => executeSelectionCommand(ctx, id, payload as never));
    }
    const lazyIds: readonly LazyFeatureCommandId[] = [
      "ai.openAssistant", "ai.openSuperSuite", "bg3d.openEditor", "vrm.openPoser", "export.psd",
    ];
    for (const id of lazyIds) {
      customHandlers.set(id, (ctx, payload) => executeLazyFeatureCommand(ctx, id, payload as never));
    }

    customHandlers.set("history.undo", (ctx) => {
      ctx.document.undo();
      return { ok: true };
    });
    customHandlers.set("history.redo", (ctx) => {
      ctx.document.redo();
      return { ok: true };
    });
    customHandlers.set("history.jump", (ctx, payload) => {
      const p = payload as EditorCommandMap["history.jump"];
      if (!ctx.document.jumpToHistory) {
        return { ok: false, reason: "history-jump-unsupported" };
      }
      ctx.document.jumpToHistory(p.index);
      return { ok: true };
    });
    customHandlers.set("tool.select", (ctx, payload) => {
      const p = payload as EditorCommandMap["tool.select"];
      ctx.ui.setTool(p.tool, p.drawMode);
      ctx.toolState.setTool(p.tool);
      if (p.drawMode) ctx.toolState.setDrawMode(p.drawMode);
      return { ok: true };
    });
    customHandlers.set("page.layout.propose", (ctx, payload) =>
      proposePageLayout(ctx, payload as EditorCommandMap["page.layout.propose"]),
    );
    customHandlers.set("document.save", (ctx, payload) => {
      const p = payload as EditorCommandMap["document.save"];
      void ctx.documentSave.save(p.status, { preserveEditor: p.preserveEditor });
      return { ok: true };
    });
    customHandlers.set("document.exportOpen", (ctx, payload) => {
      const p = payload as EditorCommandMap["document.exportOpen"];
      ctx.documentSave.openExport(p.format);
      return { ok: true };
    });
    customHandlers.set("panel.toggle", (ctx, payload) => {
      const p = payload as EditorCommandMap["panel.toggle"];
      if (ctx.panelDock) ctx.panelDock.togglePanel(p.side, p.route);
      ctx.ui.togglePanel?.(p.side, p.route);
      return { ok: true };
    });
    customHandlers.set("panel.openMenu", (ctx, payload) => {
      const p = payload as EditorCommandMap["panel.openMenu"];
      ctx.ui.setMenu(p.menu);
      return { ok: true };
    });
    customHandlers.set("panel.openMobileSheet", (ctx, payload) => {
      const p = payload as EditorCommandMap["panel.openMobileSheet"];
      ctx.ui.setMobileSheet?.(p.sheet);
      return { ok: true };
    });
    customHandlers.set("palette.toggleQuickAccess", (ctx) => {
      ctx.ui.toggleQuickAccessPalette?.();
      return { ok: true };
    });
    customHandlers.set("help.openShortcuts", (ctx) => {
      ctx.ui.openShortcuts?.();
      return { ok: true };
    });
  }

  registerBuiltIns();

  function register<K extends EditorCommandId>(id: K, handler: CommandHandler<K>): () => void {
    customHandlers.set(id, handler as CommandHandler<EditorCommandId>);
    return () => {
      customHandlers.delete(id);
    };
  }

  function dispatch<K extends EditorCommandId>(
    id: K,
    ...args: EditorCommandMap[K] extends undefined ? [] : [EditorCommandMap[K]]
  ): EditorCommandResult | Promise<EditorCommandResult> {
    const ctx = getContext();
    const payload = args[0] as EditorCommandMap[K];
    const handler = customHandlers.get(id);
    if (!handler) {
      ctx.testTap?.emit("command", "command.missing", { id });
      return { ok: false, reason: `unknown-command:${id}` };
    }
    ctx.testTap?.emit("command", "command.dispatch", { id });
    return handler(ctx, payload);
  }

  return {
    register,
    dispatch,
    has: (id) => customHandlers.has(id),
    registeredIds: () => [...customHandlers.keys()],
  };
}
