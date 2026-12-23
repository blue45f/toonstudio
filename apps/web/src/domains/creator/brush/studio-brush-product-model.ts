/** Canonical user-facing model for the single Brush Studio product. */

export const STUDIO_BRUSH_LABELS = Object.freeze({
  product: "브러시 스튜디오",
  choose: "브러시 선택",
  editCurrent: "현재 브러시 편집",
  create: "새 브러시 만들기",
  manage: "브러시 관리",
  fullEditor: "전체 편집",
  expertSettings: "전문가 설정",
} as const);
export const STUDIO_BRUSH_CREATE_ROUTE = "/studio/assets/brushes/new";

function decodePathSegment(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

export function createHref(entries: Readonly<Record<string, string | null>> = {}): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(entries)) {
    if (value) params.set(key, value);
  }
  params.sort();
  const query = params.toString();
  return query ? `${STUDIO_BRUSH_CREATE_ROUTE}?${query}` : STUDIO_BRUSH_CREATE_ROUTE;
}

/** Preserve the active manuscript context while entering the canonical full Brush Studio. */
export function studioBrushEditorHref(pathname: string): string {
  const document = /^\/studio\/p\/([^/]+)\/d\/([^/?#]+)/u.exec(pathname);
  if (document?.[1] && document[2]) {
    return createHref({
      context: "document",
      documentId: decodePathSegment(document[2]),
      projectId: decodePathSegment(document[1]),
    });
  }

  const work = /^\/studio\/work\/([^/?#]+)/u.exec(pathname);
  if (work?.[1]) {
    return createHref({ context: "work", workId: decodePathSegment(work[1]) });
  }

  const remix = /^\/studio\/remix\/([^/?#]+)/u.exec(pathname);
  if (remix?.[1]) {
    return createHref({ context: "remix", sourceWorkId: decodePathSegment(remix[1]) });
  }

  return STUDIO_BRUSH_CREATE_ROUTE;
}
