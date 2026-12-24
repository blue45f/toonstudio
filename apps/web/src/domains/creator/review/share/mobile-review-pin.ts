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

/** 서버가 받는 의견 글의 길이. 앞에 적는 자리까지 합친 길이다. */
const FEEDBACK_BODY_LIMIT = 4_000;
const LONGEST_PIN_PREFIX = "[핀 위치 가로 99.9% · 세로 99.9%] ".length;
/** 검토자가 직접 적을 수 있는 길이. 자리를 찍어도 서버 한도를 넘지 않는다. */
export const REVIEW_COMMENT_MAX_LENGTH = FEEDBACK_BODY_LIMIT - LONGEST_PIN_PREFIX;

const PIN_PREFIX = /^\[핀 위치 가로 (\d{1,3}(?:\.\d)?)% · 세로 (\d{1,3}(?:\.\d)?)%\] ?/u;

/** 긴 페이지에서는 1%도 수십 px이라 소수 한 자리까지 적는다. */
const percent = (ratio: number) => Math.round(ratio * 1_000) / 10;

/** 서버 피드백에 위치 필드가 없어 본문 앞에 위치를 적어 함께 보낸다. */
export function bodyWithPin(body: string, pin: ReviewPin | null): string {
  if (!pin) return body;
  return `[핀 위치 가로 ${percent(pin.xRatio)}% · 세로 ${percent(pin.yRatio)}%] ${body}`;
}

/** bodyWithPin이 적은 자리를 읽어 글과 나눈다. 그림 밖을 가리키면 사람이 쓴 글로 본다. */
export function splitPinnedBody(body: string): { readonly pin: ReviewPin | null; readonly text: string } {
  const match = PIN_PREFIX.exec(body);
  if (!match) return { pin: null, text: body };
  const xRatio = Number(match[1]) / 100;
  const yRatio = Number(match[2]) / 100;
  if (xRatio > 1 || yRatio > 1) return { pin: null, text: body };
  return { pin: { xRatio, yRatio }, text: body.slice(match[0].length) };
}
