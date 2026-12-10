import { studioOwnedPreviewSessionEndpoint } from "./studio-collaboration-preview-session";

/** 표시 숫자와 스크린리더 이름이 동일한 문서 높이를 말해야 한다. */
export function canvasHeightSnapshotMatches(
  snapshot: { text: string; label: string | null }, height: number,
): boolean {
  return snapshot.text.trim() === String(height) && snapshot.label === `높이 ${height}px`;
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
