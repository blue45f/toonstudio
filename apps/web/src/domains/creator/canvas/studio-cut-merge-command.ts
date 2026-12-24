/** 고른 컷 둘을 합치는 명령. 계산이 크지 않아도 자주 쓰지 않으므로 처음 누를 때 불러온다. */
import { getStudioActiveDrawingGroupId, setStudioActiveDrawingGroupId } from "../layer/studio-active-layer-target-store";
import { loadPolygonClipping } from "../vector/studio-polygon-union";
import { planStudioCutMerge, type StudioCutMergeInput, type StudioCutMergeResult } from "./studio-cut-merge";
import { studioCutMergeBlockCopy, studioCutMergeDoneCopy, studioCutMergeRefusedCopy } from "./studio-cut-merge-copy";

import type { StudioPageMovePlanner } from "./studio-page-canvas-size";

export interface StudioCutMergeHost extends Omit<StudioCutMergeInput, "clipping"> {
  /** 불러오는 동안 원고가 바뀌지 않았는지. 바뀌었으면 스스로 알린다. */
  readonly isCurrent: () => boolean;
  /** 최신 원고로 계산해 한 번에 커밋한다. 커밋하지 못했으면 null이다. */
  readonly applyPageMove: (plan: StudioPageMovePlanner) => object | null;
  readonly select: (cutId: string) => void;
  readonly announce: (message: string) => void;
  readonly reportError: (message: string | null) => void;
}

export async function runStudioCutMerge({ selectedIds, teamThreads, isCurrent, applyPageMove, select, announce, reportError }: StudioCutMergeHost): Promise<void> {
  const clipping = await loadPolygonClipping();
  if (!isCurrent()) return;
  const planned: { result: StudioCutMergeResult | null } = { result: null };
  const applied = applyPageMove((page) => {
    planned.result = planStudioCutMerge(page, { selectedIds, teamThreads, clipping });
    return planned.result.ok ? planned.result.merge.move : null;
  });
  const { result } = planned;
  if (!result) { reportError(studioCutMergeRefusedCopy()); return; }
  if (!result.ok) { reportError(studioCutMergeBlockCopy(result.reason)); return; }
  // 계산은 됐는데 커밋하지 못했으면, 커밋이 이미 까닭을 알렸다.
  if (!applied) return;
  const { cutId, folders, notes } = result.merge;
  const drawingInto = getStudioActiveDrawingGroupId();
  if (drawingInto !== null && folders.removedIds.includes(drawingInto)) setStudioActiveDrawingGroupId(folders.keptId);
  select(cutId);
  reportError(null);
  announce(studioCutMergeDoneCopy(notes));
}
