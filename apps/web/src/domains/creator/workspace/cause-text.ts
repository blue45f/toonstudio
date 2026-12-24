const HANGUL = /[가-힣]/u;

/**
 * 작업이 실패한 까닭을 화면에 보일 글로 고른다. 엔진은 까닭을 한국어로만 던지므로, 다른 언어의 화면에는
 * 그 대신 화면 언어로 적은 안내(`fallback`)를 보여 준다.
 */
export function causeText(cause: unknown, fallback: string): string {
  const message = cause instanceof Error ? cause.message.trim() : "";
  if (!message) return fallback;
  return HANGUL.test(message) && !HANGUL.test(fallback) ? fallback : message;
}
