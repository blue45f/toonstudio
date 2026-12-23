import {
  isStudioCanvasHeight,
  isStudioCanvasWidth,
  STUDIO_CANVAS_MAX_HEIGHT,
  STUDIO_CANVAS_MAX_WIDTH,
  STUDIO_CANVAS_MIN_HEIGHT,
  STUDIO_CANVAS_MIN_WIDTH,
  STUDIO_DEFAULT_CANVAS_WIDTH,
} from "@toonstudio/contracts/studio-authoring-geometry";

export interface StudioPageCanvasSize {
  readonly width: number;
  readonly height: number;
}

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

/** 현재 페이지의 기존 명령 경계가 수락했을 때만 성공을 반환한다. 요소 좌표는 변경하지 않는다. */
export function applyStudioPageCanvasSize(input: {
  readonly page: { readonly canvasW?: unknown; readonly canvasH: number };
  readonly size: StudioPageCanvasSize;
  readonly disabled: boolean;
  readonly commit: (patch: { canvasW: number; canvasH: number }) => boolean;
  readonly reportError: (message: string) => void;
}): boolean {
  const error = studioPageCanvasSizeError(input.size);
  if (error) { input.reportError(error); return false; }
  if (input.disabled) return false;
  if (studioPageCanvasWidth(input.page) === input.size.width && input.page.canvasH === input.size.height) return true;
  return input.commit({ canvasW: input.size.width, canvasH: input.size.height });
}
