import type { PageState } from "../../project/page-state";
import type { El } from "../../studio-element-model";
import type { TemplateSpec } from "../../assets/studio-page-templates";
import type { StudioWebtoonTheme } from "../../cuttoon-edit/studio-host-element-layout-helpers";
import type { StudioMenu, Tool, DrawMode } from "../../workspace/editor-tool-model";
import type { StudioInspectorRoute } from "../../studio-inspector-layout";
import type { StudioMobileSheet } from "../../StudioMobileEditingDock";
import type { EditorTestTap } from "../runtime/testTap";
import type { ToolStateStore } from "../state/toolStateTypes";
import type { PanelDockStore } from "../panels/panelDockStore";
import type { StudioAiAssistToolId } from "../../ai/studio-ai-assist-ux";

export interface DocumentMutationPorts {
  readonly getPages: () => readonly PageState[];
  readonly getActivePage: () => PageState;
  readonly getCanvasH: () => number;
  readonly isMasterEditMode: () => boolean;
  readonly isPageEditLocked: () => boolean;
  readonly isCollaborationLocked: () => boolean;
  readonly getCollaborationLockMessage: () => string;
  readonly canMutate: () => boolean;
  readonly allocateId: () => string;
  readonly commit: (
    elements: El[],
    meta?: { canvasH?: number; bg?: string; bgGrad?: PageState["bgGrad"] },
    targetPageId?: string,
  ) => boolean;
  readonly commitPages: (pages: PageState[]) => boolean;
  readonly setCurrentPageId: (pageId: string) => boolean;
  readonly setCanvasH: (height: number) => void;
  readonly setBg: (bg: string) => void;
  readonly setBgGrad: (grad: PageState["bgGrad"]) => void;
  readonly setCurrentTemplate: (tpl: TemplateSpec | null) => void;
  readonly setWebtoonTheme: (theme: StudioWebtoonTheme) => void;
  readonly setSelectedId: (id: string | null) => void;
  readonly setMarqueeIds: (ids: string[]) => void;
  readonly undo: () => void;
  readonly redo: () => void;
  readonly jumpToHistory?: (index: number) => void;
}

export interface EditorFeedbackPorts {
  readonly setError: (message: string | null) => void;
  readonly announce: (message: string) => void;
}

export interface EditorUiPorts {
  readonly setTool: (tool: Tool, drawMode?: DrawMode) => void;
  readonly setMenu: (menu: StudioMenu | null) => void;
  readonly setInspectorRoute?: (route: StudioInspectorRoute) => void;
  readonly setMobileSheet?: (sheet: StudioMobileSheet | null) => void;
  readonly togglePanel?: (side: "left" | "right", route?: StudioInspectorRoute) => void;
  readonly toggleQuickAccessPalette?: () => void;
  readonly openShortcuts?: () => void;
  readonly dismissQuickStart?: () => void;
  readonly setQuickComicOpen?: (open: boolean) => void;
  readonly setSceneSnapshotOpen?: (open: boolean) => void;
  readonly clearScenarioDraft?: () => void;
  readonly setScenarioError?: (message: string | null) => void;
  readonly applyScenarioHandoffPreview?: (handoff: import("../../ai/studio-ai-comic-composer-handoff").StudioAiComicComposerHandoff) => void;
}

export interface EditorViewPorts {
  readonly fitViewport: () => void;
  readonly fitWidth: () => void;
  readonly resetView: () => void;
  readonly setZoom: (zoom: number) => void;
  readonly stepZoom: (direction: "in" | "out") => void;
  readonly toggleHorizontalFlip: () => void;
  readonly toggleRulers: () => void;
  readonly toggleGrid: () => void;
  readonly toggleGrayscale: () => void;
  readonly togglePerspectiveGuide: () => void;
  readonly toggleFullscreen: () => void;
  readonly toggleCanvasOnly: () => void;
  readonly toggleMaximize: () => void;
}

export interface EditorSelectionPorts {
  readonly selectAll: () => void;
  readonly deselect: () => void;
  readonly invertSelection: () => void;
  readonly deleteSelected: () => void;
  readonly duplicateSelected: () => void;
  readonly copySelected: () => void;
  readonly cutSelected: () => void;
  readonly paste: () => void;
  readonly groupSelected: () => void;
  readonly ungroupSelected: () => void;
  readonly nudge: (dx: number, dy: number) => void;
  readonly align: (alignment: "left" | "center" | "right" | "top" | "middle" | "bottom") => void;
  readonly flip: (axis: "horizontal" | "vertical") => void;
  readonly reorder: (direction: "front" | "back" | "forward" | "backward") => void;
  readonly toggleMarquee: () => void;
  readonly deselectPixels: () => void;
  readonly toggleQuickMask: () => void;
  readonly toggleFilterDialog: () => void;
}

export interface EditorDocumentSavePorts {
  readonly save: (status: "draft" | "published", options?: { preserveEditor?: boolean }) => Promise<void> | void;
  readonly openExport: (format?: string) => void;
}

export interface EditorLazyFeaturePorts {
  readonly openAiAssistant: (tab?: StudioAiAssistToolId) => void;
  readonly openAiSuperSuite: () => void;
  readonly openBg3dEditor: (openTarget?: "bg3d-editor" | "bg3d-templates") => void;
  readonly openVrmPoser: () => void;
  readonly exportCurrentPageToPsd: () => Promise<void>;
}

export interface EditorCommandContext {
  readonly toolState: ToolStateStore;
  readonly panelDock?: PanelDockStore;
  readonly document: DocumentMutationPorts;
  readonly feedback: EditorFeedbackPorts;
  readonly ui: EditorUiPorts;
  readonly view: EditorViewPorts;
  readonly selection: EditorSelectionPorts;
  readonly documentSave: EditorDocumentSavePorts;
  readonly lazyFeatures: EditorLazyFeaturePorts;
  readonly testTap?: EditorTestTap;
}

export function guardDocumentWrite(
  ctx: EditorCommandContext,
  options: { readonly allowNewPageOverride?: boolean } = {},
): string | null {
  if (ctx.document.isCollaborationLocked()) {
    return ctx.document.getCollaborationLockMessage();
  }
  if (!options.allowNewPageOverride && ctx.document.isPageEditLocked()) {
    return "이 페이지는 검토 잠금 상태예요. 새 페이지에 적용하거나 잠금을 해제해 주세요.";
  }
  if (ctx.document.isMasterEditMode() || !ctx.document.canMutate()) {
    return "현재 편집 상태에서는 문서를 변경할 수 없어요.";
  }
  return null;
}
