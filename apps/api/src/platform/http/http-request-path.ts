const MAXIMUM_SAFE_HTTP_PATH_LENGTH = 2_048;

function boundedPathWithoutControlCharacters(value: string): string {
  let result = "";
  for (const character of value) {
    const codePoint = character.codePointAt(0);
    if (
      codePoint === undefined
      || codePoint <= 0x1f
      || codePoint === 0x7f
    ) {
      continue;
    }
    result += character;
    if (result.length >= MAXIMUM_SAFE_HTTP_PATH_LENGTH) break;
  }
  return result;
}

const CREDENTIAL_PATH_MARKERS = new Set([
  "review",
  "guest-links",
  "version-shares",
]);

/** 공유 토큰이 경로 구간에 실린 옛 링크도 로그·오류 응답에 원문이 남지 않게 가린다. */
function redactCredentialPathSegments(pathname: string): string {
  const segments = pathname.split("/");
  for (let index = 0; index < segments.length - 1; index += 1) {
    let marker = segments[index]!.toLowerCase();
    try {
      marker = decodeURIComponent(marker);
    } catch {
      // 깨진 인코딩 구간은 소문자 원문으로 본다.
    }
    if (CREDENTIAL_PATH_MARKERS.has(marker) && segments[index + 1]) {
      segments[index + 1] = "[redacted]";
    }
  }
  return segments.join("/");
}

/**
 * Returns only a bounded request pathname suitable for public error envelopes and logs.
 * Query strings and fragments can carry OAuth codes, signed URLs and bearer credentials, so
 * callers must never fall back to the original URL after this function rejects a value.
 */
export function normalizeSafeHttpPathname(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;

  const trimmed = value.trim();
  if (trimmed.length === 0) return undefined;

  let pathname = trimmed;
  if (/^https?:\/\//iu.test(pathname)) {
    try {
      pathname = new URL(pathname).pathname;
    } catch {
      return undefined;
    }
  } else {
    const queryIndex = pathname.indexOf("?");
    const fragmentIndex = pathname.indexOf("#");
    const boundary = [queryIndex, fragmentIndex]
      .filter((index) => index >= 0)
      .reduce(
        (lowest, index) => Math.min(lowest, index),
        pathname.length,
      );
    pathname = pathname.slice(0, boundary);
  }

  pathname = boundedPathWithoutControlCharacters(pathname);
  if (pathname.length === 0 || !pathname.startsWith("/")) return undefined;
  return redactCredentialPathSegments(pathname);
}

export function safeHttpRequestPathname(request: {
  readonly originalUrl?: unknown;
  readonly url?: unknown;
  readonly path?: unknown;
}): string {
  return normalizeSafeHttpPathname(request.originalUrl)
    ?? normalizeSafeHttpPathname(request.url)
    ?? normalizeSafeHttpPathname(request.path)
    ?? "/";
}
