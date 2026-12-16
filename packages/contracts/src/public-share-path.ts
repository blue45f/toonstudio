export type PublicShareRoute =
  | { readonly kind: "ranking"; readonly canonicalPath: "/ranking" }
  | { readonly kind: "play"; readonly canonicalPath: "/play" }
  | { readonly kind: "author"; readonly name: string; readonly canonicalPath: string }
  | { readonly kind: "profile"; readonly userId: string; readonly canonicalPath: string }
  | { readonly kind: "creator-work"; readonly id: string; readonly canonicalPath: string }
  | { readonly kind: "creator-series"; readonly id: string; readonly canonicalPath: string }
  | { readonly kind: "community-post"; readonly id: string; readonly canonicalPath: string }
  | { readonly kind: "community-cafe"; readonly slug: string; readonly canonicalPath: string }
  | { readonly kind: "pencafe"; readonly name: string; readonly canonicalPath: string }
  | { readonly kind: "collaboration"; readonly id: string; readonly canonicalPath: string }
  | { readonly kind: "promotion"; readonly id: string; readonly canonicalPath: string };

// 2026-12-11 판본과 Search Console의 표준 주소를 대조한 작품만 묶는다.
// 원본 slug는 열람·리뷰·결제 링크에 그대로 쓰며 제목 일치로 다른 작품을 추론하지 않는다.
const catalogEditions = new Map<string, { edition: string; canonicalSlug: string }>([
  ["mb-C000079357", { edition: "단행본", canonicalSlug: "rd-505107661" }],
  ["mb-C000079359", { edition: "회차판", canonicalSlug: "rd-505107661" }],
]);

export function catalogEditionLabel(slug: string): string | undefined {
  return catalogEditions.get(slug)?.edition;
}

export function canonicalCatalogSlug(slug: string): string {
  return catalogEditions.get(slug)?.canonicalSlug ?? slug;
}

const MAX_PATH_LENGTH = 512;
const MAX_SEGMENT_LENGTH = 160;
export const RESERVED_CREATE_SEGMENTS: ReadonlySet<string> = new Set(["challenges", "promo", "series"]);
export const RESERVED_COLLABORATION_SEGMENTS: ReadonlySet<string> = new Set([
  "new", "moderation", "positions", "gallery", "workspace",
]);
export const RESERVED_PROMOTION_SEGMENTS: ReadonlySet<string> = new Set(["new", "moderation"]);

function hasControlCharacter(value: string): boolean {
  return [...value].some((character) => {
    const codePoint = character.codePointAt(0) ?? 0;
    return codePoint <= 0x1f || codePoint === 0x7f;
  });
}

function decodeSegment(value: string): string | null {
  if (!value || value.length > MAX_SEGMENT_LENGTH * 3) return null;
  try {
    const decoded = decodeURIComponent(value);
    if (
      !decoded
      || decoded.length > MAX_SEGMENT_LENGTH
      || decoded.includes("/")
      || decoded.includes("\\")
      || hasControlCharacter(decoded)
    ) {
      return null;
    }
    return decoded;
  } catch {
    return null;
  }
}

function encoded(value: string): string {
  return encodeURIComponent(value);
}

/**
 * Parse only public routes that intentionally expose a share entry point.
 * The returned canonical path normalizes legacy showcase aliases without
 * accepting query strings, fragments, repeated slashes, or nested IDs.
 */
export function parsePublicSharePath(pathname: string): PublicShareRoute | null {
  if (
    typeof pathname !== "string"
    || pathname.length === 0
    || pathname.length > MAX_PATH_LENGTH
    || !pathname.startsWith("/")
    || pathname.includes("?")
    || pathname.includes("#")
    || pathname.includes("\\")
    || pathname.includes("//")
    || hasControlCharacter(pathname)
  ) {
    return null;
  }

  if (pathname === "/ranking") return { kind: "ranking", canonicalPath: "/ranking" };
  if (pathname === "/play") return { kind: "play", canonicalPath: "/play" };

  const segments = pathname.split("/").slice(1);
  const values = segments.map(decodeSegment);
  if (values.some((value) => value === null)) return null;
  const decoded = values as string[];
  const leaf = decoded[decoded.length - 1];

  if (decoded.length === 2 && decoded[0] === "author") {
    return {
      kind: "author",
      name: leaf,
      canonicalPath: `/author/${encoded(leaf)}`,
    };
  }
  if (decoded.length === 2 && decoded[0] === "u") {
    return {
      kind: "profile",
      userId: leaf,
      canonicalPath: `/u/${encoded(leaf)}`,
    };
  }
  if (
    decoded.length === 2
    && decoded[0] === "create"
    && !RESERVED_CREATE_SEGMENTS.has(decoded[1])
  ) {
    return {
      kind: "creator-work",
      id: leaf,
      canonicalPath: `/create/${encoded(leaf)}`,
    };
  }
  if (decoded.length === 3 && (decoded[0] === "create" || decoded[0] === "showcase") && decoded[1] === "series") {
    return {
      kind: "creator-series",
      id: leaf,
      canonicalPath: `/create/series/${encoded(leaf)}`,
    };
  }
  if (decoded.length === 3 && decoded[0] === "showcase" && decoded[1] === "work") {
    return {
      kind: "creator-work",
      id: leaf,
      canonicalPath: `/create/${encoded(leaf)}`,
    };
  }
  if (decoded.length === 3 && decoded[0] === "community" && decoded[1] === "post") {
    return {
      kind: "community-post",
      id: leaf,
      canonicalPath: `/community/post/${encoded(leaf)}`,
    };
  }
  if (decoded.length === 3 && decoded[0] === "community" && decoded[1] === "cafes") {
    return {
      kind: "community-cafe",
      slug: leaf,
      canonicalPath: `/community/cafes/${encoded(leaf)}`,
    };
  }
  if (
    decoded.length === 3
    && decoded[0] === "community"
    && decoded[1] === "promote"
    && !RESERVED_PROMOTION_SEGMENTS.has(decoded[2])
  ) {
    return {
      kind: "promotion",
      id: leaf,
      canonicalPath: `/community/promote/${encoded(leaf)}`,
    };
  }
  if (decoded.length === 2 && decoded[0] === "pencafe") {
    return {
      kind: "pencafe",
      name: leaf,
      canonicalPath: `/pencafe/${encoded(leaf)}`,
    };
  }
  if (
    decoded.length === 2
    && decoded[0] === "collaborate"
    && !RESERVED_COLLABORATION_SEGMENTS.has(decoded[1])
  ) {
    return {
      kind: "collaboration",
      id: leaf,
      canonicalPath: `/collaborate/${encoded(leaf)}`,
    };
  }
  return null;
}
