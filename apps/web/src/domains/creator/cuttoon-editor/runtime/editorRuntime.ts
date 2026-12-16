import { createCommandBus, type CommandBus } from "../commands/commandBus";
import type { EditorCommandContext } from "../commands/commandContext";
import { createPanelDockStore, type PanelDockState, type PanelDockStore } from "../panels/panelDockStore";
import { createToolStateStore } from "../state/toolStateStore";
import type { ToolStateSnapshot, ToolStateStore } from "../state/toolStateTypes";
import { createTestTap, type EditorTestTap } from "./testTap";

export interface EditorRuntimeOptions {
  readonly initialToolState?: Partial<ToolStateSnapshot>;
  readonly initialPanelDock?: Partial<PanelDockState>;
  readonly enableTestTap?: boolean;
  readonly getCommandContext: () => EditorCommandContext;
}

export interface EditorRuntime {
  readonly toolState: ToolStateStore;
  readonly panelDock: PanelDockStore;
  readonly commands: CommandBus;
  readonly testTap: EditorTestTap | undefined;
  readonly dispose: () => void;
}

export function createEditorRuntime(options: EditorRuntimeOptions): EditorRuntime {
  const testTap = options.enableTestTap ? createTestTap() : undefined;
  const toolState = createToolStateStore(options.initialToolState, testTap);
  const panelDock = createPanelDockStore(options.initialPanelDock, testTap);
  const commands = createCommandBus(() => ({
    ...options.getCommandContext(),
    toolState,
    panelDock,
    testTap,
  }));

  function dispose(): void {
    testTap?.clear();
  }

  return {
    toolState,
    panelDock,
    commands,
    testTap,
    dispose,
  };
}
