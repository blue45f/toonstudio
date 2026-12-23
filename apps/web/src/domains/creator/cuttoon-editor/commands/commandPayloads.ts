import type { TgToTdExportPackage } from "../../ai/story-cut-splitter-suite";
import type { StudioAiComicComposerHandoff } from "../../ai/studio-ai-comic-composer-handoff";
import type { StudioAiAssistToolId } from "../../ai/studio-ai-assist-ux";
import type { El } from "../../studio-element-model";
import type { TemplateSpec } from "../../assets/studio-page-templates";
import type { PanelLayoutPreset } from "../../canvas/panel-layouts";
import type { StudioInspectorRoute } from "../../studio-inspector-layout";
import type { ScenarioPreviewItem } from "../../workspace/scenario-layout";
import type { DrawMode, StudioMenu, Tool } from "../../workspace/editor-tool-model";
import type { StudioMobileSheet } from "../../StudioMobileEditingDock";
import type { StudioTextAiProvenance } from "../../ai/studio-ai-response-parsing";
import type { StudioWebtoonTheme } from "../../cuttoon-edit/studio-host-element-layout-helpers";

export type PageLayoutProposalSource =
  | "scenario-preview"
  | "scenario-handoff"
  | "storyboard-import"
  | "template-layout"
  | "panel-layout"
  | "quick-comic";

export type PageLayoutProposalTarget =
  | "current-page"
  | "new-page"
  | "append-pages"
  | "replace-current";

export type PageLayoutProposalPayload =
  | {
      readonly source: "scenario-preview";
      readonly target: "current-page" | "new-page";
      readonly items: readonly ScenarioPreviewItem[];
      readonly nextCanvasH: number;
      readonly textAiProvenance: StudioTextAiProvenance | null;
      readonly relayoutCurrentItems?: (items: readonly ScenarioPreviewItem[]) => {
        readonly items: ScenarioPreviewItem[];
        readonly nextCanvasH: number;
      };
    }
  | {
      readonly source: "scenario-handoff";
      readonly target?: "current-page" | "new-page";
      readonly handoff: StudioAiComicComposerHandoff;
      readonly commitImmediately?: boolean;
    }
  | {
      readonly source: "storyboard-import";
      readonly target?: "append-pages";
      readonly story: TgToTdExportPackage;
      readonly canvasWidth: number;
    }
  | {
      readonly source: "template-layout";
      readonly target?: "replace-current";
      readonly template: TemplateSpec;
      readonly elements: readonly El[];
      readonly canvasH: number;
    }
  | {
      readonly source: "panel-layout";
      readonly target?: "replace-current";
      readonly layout?: PanelLayoutPreset;
      readonly elements: readonly El[];
      readonly canvasH: number;
      readonly announcement?: string;
    }
  | {
      readonly source: "quick-comic";
      readonly target: "replace-current" | "current-page";
      readonly mode: "quick-comic" | "scene-snapshot" | "example";
      readonly elements?: readonly El[];
      readonly pagesOverride?: readonly import("../../project/page-state").PageState[];
      readonly canvasH?: number;
      readonly theme?: StudioWebtoonTheme;
      readonly announcement?: string;
      readonly closeDialog?: "quick-comic" | "scene-snapshot" | "quick-start";
    };

export interface EditorCommandMap {
  "history.undo": undefined;
  "history.redo": undefined;
  "history.jump": { readonly index: number };
  "tool.select": { readonly tool: Tool; readonly drawMode?: DrawMode };
  "view.fitViewport": undefined;
  "view.fitWidth": undefined;
  "view.reset": undefined;
  "view.zoomSet": { readonly zoom: number };
  "view.zoomStep": { readonly direction: "in" | "out" };
  "view.flipHorizontal": undefined;
  "view.toggleRulers": undefined;
  "view.toggleGrid": undefined;
  "view.toggleGrayscale": undefined;
  "view.togglePerspectiveGuide": undefined;
  "view.toggleFullscreen": undefined;
  "view.toggleCanvasOnly": undefined;
  "view.toggleMaximize": undefined;
  "selection.selectAll": undefined;
  "selection.deselect": undefined;
  "selection.invert": undefined;
  "selection.delete": undefined;
  "selection.duplicate": undefined;
  "selection.copy": undefined;
  "selection.cut": undefined;
  "selection.paste": undefined;
  "selection.group": undefined;
  "selection.ungroup": undefined;
  "selection.nudge": { readonly dx: number; readonly dy: number };
  "selection.align": { readonly alignment: "left" | "center" | "right" | "top" | "middle" | "bottom" };
  "selection.flip": { readonly axis: "horizontal" | "vertical" };
  "selection.reorder": { readonly direction: "front" | "back" | "forward" | "backward" };
  "pixel.toggleMarquee": undefined;
  "pixel.deselect": undefined;
  "pixel.toggleQuickMask": undefined;
  "pixel.toggleFilterDialog": undefined;
  "page.layout.propose": PageLayoutProposalPayload;
  "document.save": { readonly status: "draft" | "published"; readonly preserveEditor?: boolean };
  "document.exportOpen": { readonly format?: string };
  "panel.toggle": { readonly side: "left" | "right"; readonly route?: StudioInspectorRoute };
  "panel.openMenu": { readonly menu: StudioMenu | null };
  "panel.openMobileSheet": { readonly sheet: StudioMobileSheet | null };
  "palette.toggleQuickAccess": undefined;
  "help.openShortcuts": undefined;
  "ai.openAssistant": { readonly tab?: StudioAiAssistToolId };
  "ai.openSuperSuite": undefined;
  "bg3d.openEditor": { readonly openTarget?: "bg3d-editor" | "bg3d-templates" };
  "vrm.openPoser": undefined;
  "export.psd": undefined;
}

export type EditorCommandId = keyof EditorCommandMap;

export type EditorCommandResult<T = unknown> =
  | { readonly ok: true; readonly data?: T }
  | { readonly ok: false; readonly reason: string; readonly recoverable?: boolean };
