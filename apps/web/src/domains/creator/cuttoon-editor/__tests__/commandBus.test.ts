import { describe, expect, it, vi } from "vitest";

import { createEditor } from "../createEditor";
import type { EditorCommandContext } from "../commands/commandContext";
import type { PageState } from "../../project/page-state";

function makeBasePage(): PageState {
  return { id: "page-1", elements: [], bg: "#ffffff", bgGrad: null, canvasH: 1080 };
}

export function createTestCommandPorts(
  overrides: Partial<Omit<EditorCommandContext, "toolState" | "panelDock" | "testTap">> = {},
): Omit<EditorCommandContext, "toolState" | "panelDock" | "testTap"> {
  const activePage = makeBasePage();
  let seq = 1;
  return {
    document: {
      getPages: () => [activePage],
      getActivePage: () => activePage,
      getCanvasH: () => 1080,
      isMasterEditMode: () => false,
      isPageEditLocked: () => false,
      isCollaborationLocked: () => false,
      getCollaborationLockMessage: () => "locked",
      canMutate: () => true,
      allocateId: () => `id-${seq++}`,
      commit: vi.fn(() => true),
      commitPages: vi.fn(() => true),
      setCurrentPageId: vi.fn(() => true),
      setCanvasH: vi.fn(),
      setBg: vi.fn(),
      setBgGrad: vi.fn(),
      setCurrentTemplate: vi.fn(),
      setWebtoonTheme: vi.fn(),
      setSelectedId: vi.fn(),
      setMarqueeIds: vi.fn(),
      undo: vi.fn(),
      redo: vi.fn(),
      jumpToHistory: vi.fn(),
      ...overrides.document,
    },
    feedback: {
      setError: vi.fn(),
      announce: vi.fn(),
      ...overrides.feedback,
    },
    ui: {
      setTool: vi.fn(),
      setMenu: vi.fn(),
      setInspectorRoute: vi.fn(),
      setMobileSheet: vi.fn(),
      togglePanel: vi.fn(),
      toggleQuickAccessPalette: vi.fn(),
      openShortcuts: vi.fn(),
      dismissQuickStart: vi.fn(),
      setQuickComicOpen: vi.fn(),
      setSceneSnapshotOpen: vi.fn(),
      clearScenarioDraft: vi.fn(),
      setScenarioError: vi.fn(),
      applyScenarioHandoffPreview: vi.fn(),
      ...overrides.ui,
    },
    view: {
      fitViewport: vi.fn(),
      fitWidth: vi.fn(),
      resetView: vi.fn(),
      setZoom: vi.fn(),
      stepZoom: vi.fn(),
      toggleHorizontalFlip: vi.fn(),
      toggleRulers: vi.fn(),
      toggleGrid: vi.fn(),
      toggleGrayscale: vi.fn(),
      togglePerspectiveGuide: vi.fn(),
      toggleFullscreen: vi.fn(),
      toggleCanvasOnly: vi.fn(),
      toggleMaximize: vi.fn(),
      ...overrides.view,
    },
    selection: {
      selectAll: vi.fn(),
      deselect: vi.fn(),
      invertSelection: vi.fn(),
      deleteSelected: vi.fn(),
      duplicateSelected: vi.fn(),
      copySelected: vi.fn(),
      cutSelected: vi.fn(),
      paste: vi.fn(),
      groupSelected: vi.fn(),
      ungroupSelected: vi.fn(),
      nudge: vi.fn(),
      align: vi.fn(),
      flip: vi.fn(),
      reorder: vi.fn(),
      toggleMarquee: vi.fn(),
      deselectPixels: vi.fn(),
      toggleQuickMask: vi.fn(),
      toggleFilterDialog: vi.fn(),
      ...overrides.selection,
    },
    documentSave: {
      save: vi.fn(),
      openExport: vi.fn(),
      ...overrides.documentSave,
    },
    lazyFeatures: {
      openAiAssistant: vi.fn(),
      openAiSuperSuite: vi.fn(),
      openBg3dEditor: vi.fn(),
      openVrmPoser: vi.fn(),
      exportCurrentPageToPsd: vi.fn(async () => undefined),
      ...overrides.lazyFeatures,
    },
  };
}

describe("CommandBus (S2)", () => {
  it("dispatches tool.select, history, view, selection, and lazy commands with tap recording", async () => {
    const ports = createTestCommandPorts();
    const editor = createEditor({ commandPorts: ports, enableTestTap: true });

    expect(editor.commands.has("page.layout.propose")).toBe(true);

    editor.commands.dispatch("tool.select", { tool: "draw", drawMode: "eraser" });
    expect(editor.toolState.getState().tool).toBe("draw");
    expect(editor.toolState.getState().drawMode).toBe("eraser");
    expect(ports.ui.setTool).toHaveBeenCalledWith("draw", "eraser");

    editor.commands.dispatch("history.undo");
    expect(ports.document.undo).toHaveBeenCalledTimes(1);

    editor.commands.dispatch("view.zoomSet", { zoom: 1.5 });
    expect(ports.view.setZoom).toHaveBeenCalledWith(1.5);

    const psdResult = await editor.commands.dispatch("export.psd");
    expect(psdResult).toEqual({ ok: true });
    expect(ports.lazyFeatures.exportCurrentPageToPsd).toHaveBeenCalledTimes(1);

    expect(editor.testTap?.events("command").length).toBeGreaterThanOrEqual(4);
    editor.dispose();
  });

  it("handles failing lazy commands cleanly without throwing", async () => {
    const ports = createTestCommandPorts({
      lazyFeatures: {
        openAiAssistant: vi.fn(),
        openAiSuperSuite: vi.fn(),
        openBg3dEditor: vi.fn(),
        openVrmPoser: vi.fn(),
        exportCurrentPageToPsd: vi.fn(async () => {
          throw new Error("PSD worker unavailable");
        }),
      },
    });
    const editor = createEditor({ commandPorts: ports });
    const result = await editor.commands.dispatch("export.psd");
    expect(result).toEqual({ ok: false, reason: "PSD worker unavailable" });
    editor.dispose();
  });
});
