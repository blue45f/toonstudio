/**
 * 모바일 검토 핀 모델(M9).
 */

export interface ReviewPin {
  readonly xRatio: number;
  readonly yRatio: number;
}

export function pinFromPointer(input: {
  readonly clientX: number;
  readonly clientY: number;
  readonly rect: { readonly left: number; readonly top: number; readonly width: number; readonly height: number };
}): ReviewPin | null {
  const { rect } = input;
  if (rect.width <= 0 || rect.height <= 0) return null;
  const xRatio = (input.clientX - rect.left) / rect.width;
  const yRatio = (input.clientY - rect.top) / rect.height;
  if (xRatio < 0 || xRatio > 1 || yRatio < 0 || yRatio > 1) return null;
  return { xRatio, yRatio };
}

/** 서버 피드백에 위치 필드가 없어 본문 앞에 위치를 적어 함께 보낸다. */
export function bodyWithPin(body: string, pin: ReviewPin | null): string {
  if (!pin) return body;
  const x = Math.round(pin.xRatio * 100);
  const y = Math.round(pin.yRatio * 100);
  return `[핀 위치 가로 ${x}% · 세로 ${y}%] ${body}`;
}

