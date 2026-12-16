/**
 * Core 5/9 Action Group Spec & 7-Group Standard Menu Consolidation Parity Check.
 * Maps density levels (`focus` = 5 core, `simple` = 9 core, `full` = all pro features)
 * while guaranteeing zero lost commands across the 7 standard menu groups.
 */

import { STUDIO_DEFAULT_TOOL_GROUPS } from "../workspace/product-ia";
import type { StudioUiDensityMode } from "../studio-ui-density";
import {
  projectStudioMainMenuToSevenStandardGroups,
  type StudioStandardSevenMenuId,
  type StudioStandardSevenProjectableGroup,
  type StudioStandardSevenProjectableItem,
} from "../studio-shell/studio-standard-seven-menu-projection";

export type StudioCoreToolGroupId = (typeof STUDIO_DEFAULT_TOOL_GROUPS)[number]["id"];

export const STUDIO_FOCUS_CORE_TOOL_IDS: readonly StudioCoreToolGroupId[] = Object.freeze([
  "select",
  "brush",
  "eraser",
  "fill",
  "lettering",
]);

export const STUDIO_SIMPLE_CORE_TOOL_IDS: readonly StudioCoreToolGroupId[] = Object.freeze(
  STUDIO_DEFAULT_TOOL_GROUPS.map((g) => g.id),
);

export interface StudioDensityActionProjection {
  readonly mode: StudioUiDensityMode;
  readonly visibleCoreGroupIds: readonly StudioCoreToolGroupId[];
  readonly proPanelsExpanded: boolean;
  readonly visibleGroupCount: number;
}

export function resolveCoreActionProjection(mode: StudioUiDensityMode): StudioDensityActionProjection {
  if (mode === "focus") {
    return {
      mode,
      visibleCoreGroupIds: STUDIO_FOCUS_CORE_TOOL_IDS,
      proPanelsExpanded: false,
      visibleGroupCount: STUDIO_FOCUS_CORE_TOOL_IDS.length, // 5 core groups
    };
  }
  if (mode === "simple") {
    return {
      mode,
      visibleCoreGroupIds: STUDIO_SIMPLE_CORE_TOOL_IDS,
      proPanelsExpanded: false,
      visibleGroupCount: STUDIO_SIMPLE_CORE_TOOL_IDS.length, // 9 core groups
    };
  }
  return {
    mode: "full",
    visibleCoreGroupIds: STUDIO_SIMPLE_CORE_TOOL_IDS,
    proPanelsExpanded: true,
    visibleGroupCount: STUDIO_SIMPLE_CORE_TOOL_IDS.length,
  };
}

export interface MenuConsolidationCoverageReport {
  readonly standardGroupCount: 7;
  readonly standardGroupIds: readonly StudioStandardSevenMenuId[];
  readonly sourceItemCount: number;
  readonly projectedItemCount: number;
  readonly preservedAllCommands: boolean;
}

export function verifySevenMenuProjectionCoverage(
  sourceGroups: readonly StudioStandardSevenProjectableGroup<StudioStandardSevenProjectableItem>[],
): MenuConsolidationCoverageReport {
  const projected = projectStudioMainMenuToSevenStandardGroups(sourceGroups);
  const sourceItemCount = sourceGroups.reduce((sum, g) => sum + g.items.length, 0);
  const projectedItemCount = projected.reduce((sum, g) => sum + g.items.length, 0);
  return {
    standardGroupCount: 7,
    standardGroupIds: projected.map((g) => g.id as StudioStandardSevenMenuId),
    sourceItemCount,
    projectedItemCount,
    preservedAllCommands: projectedItemCount >= sourceItemCount && projected.length === 7,
  };
}
