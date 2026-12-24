import {
  isStudioCanvasHeight,
  isStudioCanvasWidth,
  STUDIO_CANVAS_MAX_HEIGHT,
  STUDIO_CANVAS_MAX_WIDTH,
  STUDIO_CANVAS_MIN_HEIGHT,
  STUDIO_CANVAS_MIN_WIDTH,
  STUDIO_DEFAULT_CANVAS_WIDTH,
} from "@toonstudio/contracts/studio-authoring-geometry";

import { keepStudioSharedPlaces, type StudioPlacesMove } from "../studio-history-journal";

import type { PageState } from "../project/page-state";
import type { El } from "../studio-element-model";

export interface StudioPageCanvasSize {
  readonly width: number;
  readonly height: number;
}

type StudioPageMoveRecords = Partial<Pick<PageState, "drawingAssist" | "drawingPractice" | "printFrames" | "groups" | "animTimeline" | "layerComps">>;

/** 페이지의 내용을 옮긴 결과. 계산은 화면이 하고, 커밋은 `applyStudioPageMove`가 한 번에 한다. */
export interface StudioPageMove {
  readonly size: StudioPageCanvasSize;
  readonly elements: El[];
  /** 페이지에 적힌 자와 재단선, 따라 그리기 그림, 레이어 폴더, 요소마다의 움직임과 저장한 보기. 달라진 것만 든다. */
  readonly records: StudioPageMoveRecords;
  readonly places: StudioPlacesMove;
}

export type StudioPageMovePlanner = (page: PageState) => StudioPageMove | null;

/** 폭이 없던 원고는 기존 720px 좌표계를 그대로 사용한다. */
export function studioPageCanvasWidth(page: { readonly canvasW?: unknown } | null | undefined): number {
  return isStudioCanvasWidth(page?.canvasW) ? page.canvasW : STUDIO_DEFAULT_CANVAS_WIDTH;
}

/** 새 페이지에 적을 너비. 기본 너비는 적지 않아 예전 원고와 같은 모양으로 둔다. */
export function studioNewPageWidth(width: number): { readonly canvasW?: number } {
  return width === STUDIO_DEFAULT_CANVAS_WIDTH ? {} : { canvasW: width };
}

/** 저장된 높이는 과거 문서의 허용 범위를 보존하고 신규 편집 경계와 구별한다. */
export function studioPageCanvasSize(page: { readonly canvasW?: unknown; readonly canvasH: number }): StudioPageCanvasSize {
  return { width: studioPageCanvasWidth(page), height: page.canvasH };
}

export function studioPageCanvasSizeError(size: StudioPageCanvasSize): string | null {
  if (!isStudioCanvasWidth(size.width)) {
    return `대지 폭은 ${STUDIO_CANVAS_MIN_WIDTH}~${STUDIO_CANVAS_MAX_WIDTH}px 사이 정수로 입력해 주세요.`;
  }
  if (!isStudioCanvasHeight(size.height)) {
    return `대지 높이는 ${STUDIO_CANVAS_MIN_HEIGHT}~${STUDIO_CANVAS_MAX_HEIGHT}px 사이 정수로 입력해 주세요.`;
  }
  return null;
}

/** 예전 원고에는 지금의 한도를 넘거나 높이가 소수인 페이지가 있다. 크기를 바꾸지 않는 일은 막지 않는다. */
const keepsPageSize = (page: { readonly canvasW?: unknown; readonly canvasH: number }, { width, height }: StudioPageCanvasSize): boolean =>
  studioPageCanvasWidth(page) === width && page.canvasH === height;

/** 현재 페이지의 기존 명령 경계가 수락했을 때만 성공을 반환한다. 요소 좌표는 변경하지 않는다. */
export function applyStudioPageCanvasSize(input: {
  readonly page: { readonly canvasW?: unknown; readonly canvasH: number };
  readonly size: StudioPageCanvasSize;
  readonly disabled: boolean;
  readonly commit: (patch: { canvasW: number; canvasH: number }) => boolean;
  readonly reportError: (message: string) => void;
}): boolean {
  const keepsSize = keepsPageSize(input.page, input.size);
  const error = keepsSize ? null : studioPageCanvasSizeError(input.size);
  if (error) { input.reportError(error); return false; }
  if (input.disabled) return false;
  if (keepsSize) return true;
  return input.commit({ canvasW: input.size.width, canvasH: input.size.height });
}

/**
 * 페이지의 내용을 옮기면서 크기를 바꾼다. 막 그은 획까지 든 최신 원고로 계산하고 한 번에 커밋하므로, 되돌리기 한 번으로 돌아온다.
 * 안내선과 댓글 핀처럼 페이지 밖에 적힌 자리는 그 단계에 함께 적어 둔다. 안내선은 모든 페이지가 함께 쓰므로, 다른 페이지가 있으면 옮기지 않는다.
 */
export function applyStudioPageMove(input: {
  readonly plan: StudioPageMovePlanner;
  readonly disabled: boolean;
  readonly latestPage: () => PageState | null;
  readonly hasOtherPages: () => boolean;
  readonly commit: (elements: El[], patch: Partial<Pick<PageState, "canvasW" | "canvasH">> & StudioPageMoveRecords) => boolean;
  readonly notePlaces: (places: StudioPlacesMove) => void;
  readonly reportError: (message: string) => void;
}): boolean {
  if (input.disabled) return false;
  const page = input.latestPage();
  const move = page && input.plan(page);
  if (!move) return false;
  const keepsSize = keepsPageSize(page, move.size);
  const error = keepsSize ? null : studioPageCanvasSizeError(move.size);
  if (error) { input.reportError(error); return false; }
  const canvasW = move.size.width === studioPageCanvasWidth(page) ? {} : { canvasW: move.size.width };
  // 크기도 자리도 그대로면 빈 단계를 만들지 않는다.
  if (keepsSize && move.elements.every((element, index) => element === page.elements[index])) return true;
  if (!input.commit(move.elements, { ...canvasW, canvasH: move.size.height, ...move.records })) return false;
  input.notePlaces(input.hasOtherPages() ? keepStudioSharedPlaces(move.places) : move.places);
  return true;
}
