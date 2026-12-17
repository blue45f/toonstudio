export interface ExternalReviewPinCoordinate {
  readonly imageIndex: number;
  readonly xPercent: number;
  readonly yPercent: number;
  readonly cleanNote: string;
}

export interface ExternalReviewDraftPin {
  readonly submissionId: string;
  readonly imageIndex: number;
  readonly xPercent: number;
  readonly yPercent: number;
}

export type ExternalReviewKeyboardPinResult =
  | { readonly kind: "move"; readonly pin: ExternalReviewDraftPin }
  | { readonly kind: "confirm"; readonly pin: ExternalReviewDraftPin }
  | { readonly kind: "cancel" }
  | null;

const PIN_PREFIX_PATTERN = /^\[(?:pin|핀):\s*(?:img(\d{1,3})\s+)?(\d{1,3})%,\s*(\d{1,3})%\]\s*/u;

export function parsePinCoordinateFromNote(note: string): ExternalReviewPinCoordinate | null {
  const match = PIN_PREFIX_PATTERN.exec(note);
  if (!match) return null;
  // 이미지 번호가 없는 옛 핀은 첫 이미지로 해석한다.
  const imageIndex = match[1] ? Math.max(0, Number(match[1]) - 1) : 0;
  const xPercent = Math.min(96, Math.max(4, Number(match[2])));
  const yPercent = Math.min(96, Math.max(4, Number(match[3])));
  return { imageIndex, xPercent, yPercent, cleanNote: note.slice(match[0].length) };
}

export function clampPinPercent(raw: number): number {
  return Number.isFinite(raw) ? Math.round(Math.min(96, Math.max(4, raw))) : 45;
}

/**
 * 키보드만으로도 핀을 찍을 수 있게 방향키 이동·Enter/Space 확정·Escape 취소를 계산한다.
 */
export function resolveExternalReviewKeyboardPinAction(
  submissionId: string,
  imageIndex: number,
  selectedPin: ExternalReviewDraftPin | null,
  key: string,
  shiftKey: boolean,
): ExternalReviewKeyboardPinResult {
  const step = shiftKey ? 10 : 2;
  const current: ExternalReviewDraftPin =
    selectedPin?.submissionId === submissionId && selectedPin.imageIndex === imageIndex
      ? selectedPin
      : { submissionId, imageIndex, xPercent: 50, yPercent: 50 };
  const moves: Record<string, { xPercent: number; yPercent: number }> = {
    ArrowLeft: { xPercent: current.xPercent - step, yPercent: current.yPercent },
    ArrowRight: { xPercent: current.xPercent + step, yPercent: current.yPercent },
    ArrowUp: { xPercent: current.xPercent, yPercent: current.yPercent - step },
    ArrowDown: { xPercent: current.xPercent, yPercent: current.yPercent + step },
  };
  const move = moves[key];
  if (move) {
    return {
      kind: "move",
      pin: {
        submissionId,
        imageIndex,
        xPercent: clampPinPercent(move.xPercent),
        yPercent: clampPinPercent(move.yPercent),
      },
    };
  }
  if (key === "Escape") return { kind: "cancel" };
  if (key === "Enter" || key === " ") return { kind: "confirm", pin: current };
  return null;
}
