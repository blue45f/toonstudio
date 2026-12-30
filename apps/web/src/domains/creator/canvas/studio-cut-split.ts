/** 컷을 둘로 나누는 명령. 단추, 캔버스에 그은 선, 설정 패널의 나이프가 함께 쓴다. 자주 쓰지 않으므로 처음 나눌 때 불러온다. */
import { unnamedFrameLabel } from "../comic/studio-frame-folder-name";
import { isEffectivelyLocked } from "../layer/layers";
import { copyStudioLayerColors } from "../layer/studio-layer-view-color";
import { createFrameFolderGroupForNewFrame } from "../studio-frame-folder";
import { uid } from "../workspace/studio-id";
import { PANEL_SPLIT_MIN_SIDE_PX, planPanelSplit } from "./panel-split";
import { replaceStudioSplitPanel, studioSplitPanelHalf, type StudioCutShape } from "./panel-split-links";
import { inStudioReadingOrder } from "./studio-cut-reading-order";
import { studioPageCanvasSize, type StudioPageMove, type StudioPageMovePlanner } from "./studio-page-canvas-size";

import type { PageState } from "../project/page-state";
import type { El, FrameEl } from "../studio-element-model";

import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";

export type StudioCutSplitWay =
  | { readonly kind: "ratio"; readonly orientation: "horizontal" | "vertical"; readonly percent: number; readonly gutter: number }
  /** 그은 선으로 이미 나눈 두 모양. */
  | { readonly kind: "shapes"; readonly shapes: readonly [StudioCutShape, StudioCutShape] };

export interface StudioCutSplitRequest {
  readonly cutId: string;
  readonly way: StudioCutSplitWay;
  /** The preview was drawn on this immutable frame. A split can retain the old id. */
  readonly fromSelection?: { readonly pageId: string; readonly frame: FrameEl };
}

export type StudioCutSplitBlock = "missing" | "changed" | "locked" | "too-small";

export interface StudioCutSplit {
  readonly move: StudioPageMove;
  /** 두 컷에 걸쳐 한 장 더 생긴 그림. 원래 번호마다 사본의 번호다. */
  readonly copies: ReadonlyMap<string, string>;
}

/** 비율대로 나눈 두 모양. 간격을 빼면 한쪽이 너무 작아질 때는 null이다. */
function shapesByRatio(frame: FrameEl, { orientation, percent, gutter }: Extract<StudioCutSplitWay, { kind: "ratio" }>): readonly [StudioCutShape, StudioCutShape] | null {
  const { x, y, width, height } = frame;
  const stacked = orientation === "horizontal";
  const first = Math.round((((stacked ? height : width) - gutter) * percent) / 100);
  const second = (stacked ? height : width) - gutter - first;
  if (Math.min(first, second, stacked ? width : height) < PANEL_SPLIT_MIN_SIDE_PX) return null;
  if (!frame.points || frame.points.length < 6) {
    const box = { x, y, width, height };
    return stacked
      ? [{ ...box, height: first }, { ...box, y: y + first + gutter, height: second }]
      : [{ ...box, width: first }, { ...box, x: x + first + gutter, width: second }];
  }
  // 기운 컷은 선을 그어 나눌 때와 같은 계산으로 기운 변을 지킨다.
  const at = first + gutter / 2;
  const line = stacked
    ? { a: { x: x - 1, y: y + at }, b: { x: x + width + 1, y: y + at } }
    : { a: { x: x + at, y: y - 1 }, b: { x: x + at, y: y + height + 1 } };
  const plan = planPanelSplit({ frame, line, gutterPx: gutter });
  if (!plan) return null;
  const { shapeA, shapeB } = plan;
  return (stacked ? shapeA.y <= shapeB.y : shapeA.x <= shapeB.x) ? [shapeA, shapeB] : [shapeB, shapeA];
}

export function planStudioCutSplit(page: PageState, { cutId, way, fromSelection }: StudioCutSplitRequest, makeId: () => string = uid): StudioCutSplit | StudioCutSplitBlock {
  const groups = page.groups ?? [];
  const cut = page.elements.find((element): element is FrameEl & El => element.id === cutId && element.type === "frame");
  if (!cut) return "missing";
  if (isEffectivelyLocked(cut, groups)) return "locked";
  if (fromSelection && (fromSelection.pageId !== page.id || fromSelection.frame !== cut)) return "changed";
  const shapes = way.kind === "ratio" ? shapesByRatio(cut, way) : inStudioReadingOrder(way.shapes);
  if (!shapes) return "too-small";
  const first = studioSplitPanelHalf(cut, shapes[0], cut.id), second = studioSplitPanelHalf(cut, shapes[1], makeId());
  const label = cut.name?.trim() ? cut.name : unnamedFrameLabel();
  // 비율로 나눌 때는 컷을 새로 넣을 때처럼 빈 컷 폴더도 만든다.
  const folders = way.kind === "ratio" ? [makeId(), makeId()].flatMap((groupId) => createFrameFolderGroupForNewFrame({ frameLabel: label, groupId }) ?? []) : [];
  const { elements, records, copies } = replaceStudioSplitPanel({ page, first, second, makeId });
  return {
    copies,
    move: {
      elements,
      size: studioPageCanvasSize(page),
      records: { ...records, ...(folders.length > 0 ? { groups: [...groups, ...folders] } : {}) },
      places: (places) => ({ next: places, back: (later) => later }),
    },
  };
}

export interface StudioCutSplitHost {
  /** 불러오는 동안 원고가 바뀌지 않았는지. 바뀌었으면 스스로 알린다. */
  readonly isCurrent: () => boolean;
  /** 최신 원고로 계산해 한 번에 커밋한다. 커밋하지 못했으면 null이다. */
  readonly applyPageMove: (plan: StudioPageMovePlanner) => object | null;
  readonly select: (cutId: string) => void;
  readonly reportError: (message: string | null) => void;
}

const say = (ko: string, en: string): string => translateBilingualPair("studio.cutTool", ko, en);

function blockCopy(reason: StudioCutSplitBlock | null): string {
  switch (reason) {
    case "changed": return say("컷이 바뀌었어요. 나눌 위치를 다시 확인해 주세요.", "The cut changed. Check the split position again.");
    case "missing": return say("나눌 컷을 찾지 못했어요. 컷을 다시 골라 주세요.", "Couldn't find the cut to split. Select it again.");
    case "locked": return say("잠긴 컷은 나눌 수 없어요. 잠금을 풀고 다시 눌러 주세요.", "A locked cut can't be split. Unlock it and try again.");
    case "too-small": return say("간격을 빼면 한쪽 컷이 너무 작아져요. 비율이나 간격을 바꿔 보세요.", "With this gap, one side would be too small. Change the ratio or the gap.");
    case null: return say("지금은 컷을 나눌 수 없어요. 편집 잠금을 풀거나 하던 그리기를 마친 뒤 다시 눌러 주세요.", "Cuts can't be split right now. Unlock editing or finish the current stroke, then try again.");
  }
}

/** 나누었으면 true다. 나누지 못했으면 까닭을 알린다. */
export function runStudioCutSplit(request: StudioCutSplitRequest, { isCurrent, applyPageMove, select, reportError }: StudioCutSplitHost): boolean {
  if (!isCurrent()) return false;
  const planned: { result: StudioCutSplit | StudioCutSplitBlock | null } = { result: null };
  const applied = applyPageMove((page) => {
    planned.result = planStudioCutSplit(page, request);
    return typeof planned.result === "string" ? null : planned.result.move;
  });
  const { result } = planned;
  if (result === null || typeof result === "string") { reportError(blockCopy(result)); return false; }
  // 계산은 됐는데 커밋하지 못했으면, 커밋이 이미 까닭을 알렸다.
  if (!applied) return false;
  copyStudioLayerColors(result.copies);
  select(request.cutId);
  reportError(null);
  return true;
}
