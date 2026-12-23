import { useMemo, useSyncExternalStore } from "react";

import { useStudioSurfaceDrawMode } from "../brush/studio-transparent-color-store";
import {
  getStudioActiveDrawingGroupId,
  resolveStudioDrawingTarget,
  subscribeStudioActiveDrawingGroupId,
} from "../layer/studio-active-layer-target-store";
import { studioEraseScope, type StudioEraseScope } from "../layer/studio-layer-erase-scope";

import type { StudioDrawingPracticeDocument } from "../drawing/drawing-practice-document";
import type { LayerGroup } from "../layer/layers";
import type { El } from "../studio-element-model";
import type { DrawMode } from "../workspace/editor-tool-model";

/**
 * 지우는 동안, 고른 레이어만 지워 보이게 할 범위.
 *
 * 획을 긋기 전에 미리 정해 둔다. 획마다 정하면 첫 점을 찍는 순간 레이어의 그림을 모두 다시 만든다.
 */
export function useStudioEraseScope({ tool, drawMode, canPatchLayers, groups, elements, practice }: {
  readonly tool: string;
  readonly drawMode: DrawMode;
  /** 지우면서 레이어 설정도 바꿀 수 있는지. 바꾸지 못하면 확정한 획이 아래까지 지우므로 긋는 동안에도 그렇게 보인다. */
  readonly canPatchLayers: boolean;
  readonly groups: readonly LayerGroup[];
  readonly elements: readonly El[];
  /** 따라 그리기를 하는 동안에는 고른 레이어가 아니라 연습 레이어에 긋는다. */
  readonly practice: StudioDrawingPracticeDocument | null | undefined;
}): StudioEraseScope | null {
  const erases = useStudioSurfaceDrawMode(tool, drawMode) === "eraser" && tool === "draw" && canPatchLayers;
  const chosenId = useSyncExternalStore(subscribeStudioActiveDrawingGroupId, getStudioActiveDrawingGroupId, () => null);
  const practiceId = practice?.status === "active" ? practice.targetGroupId : undefined;
  return useMemo(() => {
    if (!erases) return null;
    const practiceLayer = practiceId === undefined ? undefined : groups.find(({ id }) => id === practiceId);
    return studioEraseScope(groups, elements, practiceLayer ?? (chosenId === null ? null : resolveStudioDrawingTarget(groups)));
  }, [chosenId, elements, erases, groups, practiceId]);
}
