import { studioOwnedPreviewSessionEndpoint } from "./studio-collaboration-preview-session";

/** 인스펙터에 표시된 높이와 한국어 레이블이 문서 높이와 일치해야 한다. */
export function canvasHeightSnapshotMatches(
  snapshot: { text: string; label: string | null }, height: number,
): boolean {
  return snapshot.text.trim() === String(height) && snapshot.label === `높이 ${height}px`;
}

export const STUDIO_LOGICAL_CANVAS_SELECTOR = "[data-studio-logical-w][data-studio-logical-h]";

export function parseStudioLogicalCanvasSize(width: string | null, height: string | null): CanvasSize | null {
  const w = Number(width);
  const h = Number(height);
  return Number.isSafeInteger(w) && w > 0 && Number.isSafeInteger(h) && h > 0 ? { width: w, height: h } : null;
}

export type CanvasSize = { readonly width: number; readonly height: number };
export const NAVER_CANVAS_SIZE: CanvasSize = { width: 690, height: 8_000 };
export const KAKAO_CANVAS_SIZE: CanvasSize = { width: 720, height: 8_000 };

export function sameCanvasSize(first: CanvasSize | null, second: CanvasSize): boolean {
  return first !== null && first.width === second.width && first.height === second.height;
}

export function classifyStudioCanvasResizeResult(input: {
  readonly expected: CanvasSize;
  readonly previous: CanvasSize;
  readonly actual: CanvasSize | null;
  readonly authorityAlertVisible: boolean;
  readonly currentOrigin: string;
  readonly ownedPreviewOrigin?: string;
}): "applied" | "denied" | "failed" {
  if (sameCanvasSize(input.actual, input.expected) && !input.authorityAlertVisible) return "applied";
  if (
    input.ownedPreviewOrigin && input.currentOrigin === input.ownedPreviewOrigin
    && studioOwnedPreviewSessionEndpoint(input.ownedPreviewOrigin)
    && input.authorityAlertVisible && sameCanvasSize(input.actual, input.previous)
  ) return "denied";
  return "failed";
}
