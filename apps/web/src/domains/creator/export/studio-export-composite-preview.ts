import { isEffectivelyHidden, type LayerGroup } from "../layer/layers";

import type { ThumbElement } from "../studio-page-thumbs";
import type { ExportFormat } from "./studio-export";

/** 내보내기 창이 보여 주고 세는 페이지. */
export interface StudioExportPreviewPageLike {
  readonly id: string;
  readonly elements: readonly ThumbElement[];
  readonly bg?: string;
  readonly bgGrad?: string[] | null;
  readonly canvasH?: number;
  readonly grade?: unknown;
  readonly groups?: LayerGroup[];
  readonly hideMaster?: boolean;
}

export interface StudioExportLayerVisibilitySummary {
  readonly visibleElementCount: number;
  readonly hiddenLayerCount: number;
  readonly hiddenGroupMemberCount: number;
  readonly excludedHiddenTotal: number;
  readonly masterHidden: boolean;
  readonly effectiveTransparent: boolean;
}

export function summarizeStudioExportLayerVisibility(
  page: StudioExportPreviewPageLike,
  exportFormat: ExportFormat,
  exportTransparent: boolean,
): StudioExportLayerVisibilitySummary {
  const groups: LayerGroup[] = page.groups ?? [];
  let visibleElementCount = 0;
  let hiddenLayerCount = 0;
  let hiddenGroupMemberCount = 0;

  for (const el of page.elements) {
    if (el.hidden) {
      hiddenLayerCount += 1;
      continue;
    }
    if (isEffectivelyHidden(el, groups)) {
      hiddenGroupMemberCount += 1;
      continue;
    }
    visibleElementCount += 1;
  }

  return {
    visibleElementCount,
    hiddenLayerCount,
    hiddenGroupMemberCount,
    excludedHiddenTotal: hiddenLayerCount + hiddenGroupMemberCount,
    masterHidden: page.hideMaster === true,
    effectiveTransparent: exportTransparent && exportFormat !== "jpg",
  };
}
