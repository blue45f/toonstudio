import { createAutosaveController, type AutosaveController, type AutosaveControllerPorts } from "./autosave/autosaveController";
import type { CommandBus } from "./commands/commandBus";
import type { EditorCommandContext } from "./commands/commandContext";
import type { PanelDockState, PanelDockStore } from "./panels/panelDockStore";
import { createEditorRuntime } from "./runtime/editorRuntime";
import type { EditorTestTap } from "./runtime/testTap";
import type { ToolStateSnapshot, ToolStateStore } from "./state/toolStateTypes";

export interface CreateEditorOptions {
  readonly initialToolState?: Partial<ToolStateSnapshot>;
  readonly initialPanelDock?: Partial<PanelDockState>;
  readonly enableTestTap?: boolean;
  readonly commandPorts: Omit<EditorCommandContext, "toolState" | "panelDock" | "testTap">;
  readonly autosavePorts?: AutosaveControllerPorts;
}

export interface EditorInstance {
  readonly toolState: ToolStateStore;
  readonly panelDock: PanelDockStore;
  readonly commands: CommandBus;
  readonly autosave: AutosaveController | null;
  readonly testTap: EditorTestTap | undefined;
  readonly dispose: () => void;
}

export function createEditor(options: CreateEditorOptions): EditorInstance {
  const runtime = createEditorRuntime({
    initialToolState: options.initialToolState,
    initialPanelDock: options.initialPanelDock,
    enableTestTap: options.enableTestTap,
    getCommandContext: () => ({
      ...options.commandPorts,
      toolState: runtime.toolState,
      panelDock: runtime.panelDock,
      testTap: runtime.testTap,
    }),
  });

  const autosave = options.autosavePorts
    ? createAutosaveController(options.autosavePorts, runtime.testTap)
    : null;

  function dispose(): void {
    autosave?.dispose();
    runtime.dispose();
  }

  return {
    toolState: runtime.toolState,
    panelDock: runtime.panelDock,
    commands: runtime.commands,
    autosave,
    testTap: runtime.testTap,
    dispose,
  };
}
