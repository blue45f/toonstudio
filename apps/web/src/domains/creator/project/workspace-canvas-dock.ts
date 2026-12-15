import type { StudioToolbarView } from "../studio-app-settings";
import { toolbarViewWidth } from "../inspector/toolbar-configuration";
import { studioUiDensityAllows, type StudioUiDensityMode } from "../studio-ui-density";
import {
  STUDIO_CANVAS_DOCK_GAP_OPEN,
  STUDIO_CANVAS_DRAW_TOOL_RAIL_WIDTH,
} from "./workspace-layout-metrics";

export interface StudioWorkspaceCanvasDockInsets {
  readonly left: number;
  readonly right: number;
}

export interface StudioWorkspaceCanvasDockInsetsInput {
  readonly leftPanelWidth: number;
  readonly rightPanelWidth: number;
  readonly visibleLeftPanelOpen: boolean;
  readonly visibleRightPanelOpen: boolean;
  readonly uiDensityMode: StudioUiDensityMode;
  readonly toolbarView?: StudioToolbarView;
}

export function resolveStudioWorkspaceCanvasDockInsets(
  input: StudioWorkspaceCanvasDockInsetsInput,
): StudioWorkspaceCanvasDockInsets {
  const toolRailInset = studioUiDensityAllows(input.uiDensityMode, "tool-rail")
    ? input.toolbarView ? toolbarViewWidth(input.toolbarView) : STUDIO_CANVAS_DRAW_TOOL_RAIL_WIDTH
    : 0;

  return {
    left:
      (input.visibleLeftPanelOpen
        ? input.leftPanelWidth + STUDIO_CANVAS_DOCK_GAP_OPEN
        : 0) + toolRailInset,
    right: input.visibleRightPanelOpen
      ? input.rightPanelWidth + STUDIO_CANVAS_DOCK_GAP_OPEN
      : 0,
  };
}
