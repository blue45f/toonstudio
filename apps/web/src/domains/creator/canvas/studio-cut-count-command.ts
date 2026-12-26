import { getStudioActiveDrawingGroupId, setStudioActiveDrawingGroupId } from "../layer/studio-active-layer-target-store";
import { loadPolygonClipping } from "../vector/studio-polygon-union";
import { planStudioCutMerge, type StudioCutMergeInput } from "./studio-cut-merge";
import { studioCutMergeBlockCopy, studioCutMergeRefusedCopy } from "./studio-cut-merge-copy";
import { appendStudioCutRows, cutMergeRanges, cutRowIds, studioCutRows, type StudioCutCountRequest } from "./studio-cut-rows";
import { keepStudioClips } from "./studio-keep-clips";
import { studioPageCanvasSize, type StudioPageMove } from "./studio-page-canvas-size";

import type { PageState } from "../project/page-state";
import type { StudioPlacesMove } from "../studio-history-journal";
import type { StudioCutMergeHost } from "./studio-cut-merge-command";

import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";

type Plan = {
  readonly move: StudioPageMove;
  readonly selectedId: string;
  readonly folders: ReadonlyMap<string, string | null>;
};

const say = (ko: string, en: string) => translateBilingualPair("studio.cutCount", ko, en);

/** 댓글 핀은 합친 순서로 옮기고, 실행 취소 때는 역순으로 제자리로 보낸다. */
function combinePlaces(moves: StudioPlacesMove[]): StudioPlacesMove {
  return before => {
    let next = before;
    const steps = moves.map(move => {
      const step = move(next);
      next = step.next;
      return step;
    });
    return { next, back: later => steps.reduceRight((places, step) => step.back(places), later) };
  };
}

export function planStudioCutCount(
  page: PageState, { target, pageId, frameIds }: StudioCutCountRequest,
  teamThreads: StudioCutMergeInput["teamThreads"], clipping: StudioCutMergeInput["clipping"] | null,
): Plan | string {
  const { frames, available } = studioCutRows(page.elements);
  const current = frames.length;
  if (page.id !== pageId || frameIds.length !== current || cutRowIds(frames).some((id, i) => frameIds[i] !== id)) {
    return say("다른 페이지로 옮겼거나 컷이 바뀌었어요. 컷 수를 다시 확인해 주세요.", "The page or its cuts have changed. Check the count again.");
  }
  if (!Number.isSafeInteger(target) || target < 1 || target === current || target > current + available) {
    return say("이 페이지에 넣을 수 있는 컷 수를 확인해 주세요.", "Check the panel count for this page.");
  }
  const size = studioPageCanvasSize(page);
  const folders = new Map<string, string | null>();
  if (target > current) {
    const { patch, added } = appendStudioCutRows(page.elements, page.groups ?? [], size.width, size.height, target - current);
    return {
      selectedId: added[0]!.id, folders,
      move: {
        size: { ...size, height: patch.canvasH }, elements: keepStudioClips(page.elements, patch.elements),
        records: { groups: patch.groups }, places: next => ({ next, back: later => later }),
      },
    };
  }
  if (!clipping) return studioCutMergeRefusedCopy();
  const moves: StudioPlacesMove[] = [];
  let working = page;
  let records: StudioPageMove["records"] = {};
  let selectedId = "";
  for (const { start, end } of cutMergeRanges(current, target)) {
    let kept = frameIds[start]!;
    for (let i = start + 1; i <= end; i++) {
      const pair = [kept, frameIds[i]!];
      const result = planStudioCutMerge(working, { selectedIds: pair, teamThreads, clipping });
      if (!result.ok) return studioCutMergeBlockCopy(result.reason);
      const { move, cutId, notes, folders: joined } = result.merge;
      if (notes.leftTeamPins) return say("팀 댓글 위치를 잃는 컷이 있어요. 해당 컷을 따로 확인해 주세요.", "Some team comments would lose their anchors. Check those panels separately.");
      const cuts = working.elements.filter(e => e.type === "frame" && pair.includes(e.id));
      const [a, b] = cuts;
      if (a?.type !== "frame" || b?.type !== "frame") return studioCutMergeRefusedCopy();
      if (a.editableFrame || b.editableFrame || notes.hasOtherLook
        || (a.storyBeat && b.storyBeat && JSON.stringify(a.storyBeat) !== JSON.stringify(b.storyBeat))
        || (a.name && b.name && a.name !== b.name)
        || (a.bg && b.bg && (JSON.stringify(a.bundleSourceCredit) !== JSON.stringify(b.bundleSourceCredit)
          || JSON.stringify(a.aiProvenance) !== JSON.stringify(b.aiProvenance)))) {
        return say("모양이나 장면 정보가 달라요. 해당 컷은 직접 골라 합쳐 주세요.", "The panels have different styles or scene details. Merge those panels individually.");
      }
      kept = cutId;
      for (const id of joined.removedIds) folders.set(id, joined.keptId);
      moves.push(move.places);
      records = { ...records, ...move.records };
      working = { ...working, ...move.records, elements: move.elements };
    }
    if (!selectedId) selectedId = kept;
  }
  return { move: { size, records, elements: working.elements, places: combinePlaces(moves) }, folders, selectedId };
}

export async function runStudioCutCount(
  request: StudioCutCountRequest, host: Omit<StudioCutMergeHost, "selectedIds" | "reportError">,
): Promise<string | null> {
  const clipping = request.target < request.frameIds.length ? await loadPolygonClipping() : null;
  if (!host.isCurrent()) return studioCutMergeRefusedCopy();
  const planned: { result?: Plan | string } = {};
  const applied = host.applyPageMove(page => {
    planned.result = planStudioCutCount(page, request, host.teamThreads, clipping);
    return typeof planned.result === "string" ? null : planned.result.move;
  });
  const { result } = planned;
  if (typeof result === "string") return result;
  if (!applied || !result) return studioCutMergeRefusedCopy();
  const drawingInto = getStudioActiveDrawingGroupId();
  let group = drawingInto;
  for (const [removed, kept] of result.folders) if (group === removed) group = kept;
  if (group !== drawingInto) setStudioActiveDrawingGroupId(group);
  host.select(result.selectedId);
  host.announce(say(`이 페이지를 ${request.target}컷으로 바꿨어요.`, `This page now has ${request.target} panels.`));
  return null;
}
