import { trimTrailingSlashes } from "@/shared/lib/trim-trailing-slashes";

const ACTIVE_PROJECT_CONTEXT_KEY = "toonstudio:active-project-context:v1";

function decodedSegment(value: string | undefined): string | null {
  if (!value) return null;
  try {
    const decoded = decodeURIComponent(value).trim();
    return decoded && decoded.length <= 160 ? decoded : null;
  } catch {
    return null;
  }
}

export function activeProjectIdFromLocation(pathname: string, search = ""): string | null {
  const normalized = trimTrailingSlashes(pathname) || "/";
  const patterns = [
    /^\/studio\/p\/([^/]+)(?:\/|$)/u,
    /^\/studio\/(?:work|remix)\/([^/]+)(?:\/|$)/u,
    /^\/production\/projects\/([^/]+)(?:\/|$)/u,
  ] as const;
  for (const pattern of patterns) {
    const match = pattern.exec(normalized);
    const value = decodedSegment(match?.[1]);
    if (value) return value;
  }
  const params = new URLSearchParams(search);
  for (const key of ["project", "projectId"] as const) {
    const values = params.getAll(key);
    if (values.length !== 1) continue;
    const value = decodedSegment(values[0] ?? undefined);
    if (value) return value;
  }
  return null;
}

// 원고의 저장 권위가 아닌 탭 내 이동 문맥이다. 호출자는 window.sessionStorage만 전달한다.
export function readActiveProjectContext(sessionStorage: Pick<Storage, "getItem"> | null): string | null {
  if (!sessionStorage) return null;
  try {
    return decodedSegment(sessionStorage.getItem(ACTIVE_PROJECT_CONTEXT_KEY) ?? undefined);
  } catch {
    return null;
  }
}

export function writeActiveProjectContext(
  sessionStorage: Pick<Storage, "setItem" | "removeItem"> | null,
  projectId: string | null,
): void {
  if (!sessionStorage) return;
  try {
    if (!projectId) {
      sessionStorage.removeItem(ACTIVE_PROJECT_CONTEXT_KEY);
      return;
    }
    const normalized = decodedSegment(projectId);
    if (normalized) sessionStorage.setItem(ACTIVE_PROJECT_CONTEXT_KEY, normalized);
  } catch {
    // Private and embedded contexts may deny session storage.
  }
}

const matchPrefix = (pathname: string, prefix: string) =>
  pathname === prefix || pathname.startsWith(`${prefix}/`);

function safeInternalReturnPath(raw: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 512 || !trimmed.startsWith("/") || trimmed.startsWith("//") || trimmed.includes("\\") || trimmed.includes("#")) return null;
  return trimmed;
}

export function activeProjectReturnHref(projectId: string, search = ""): string {
  const fromQuery = safeInternalReturnPath(new URLSearchParams(search).get("returnTo"));
  return fromQuery ?? `/studio/p/${encodeURIComponent(projectId)}/overview`;
}

export function contextualProjectHref(
  pathname: string,
  projectId: string,
): { readonly href: string; readonly labelKo: string; readonly labelEn: string } {
  const encoded = encodeURIComponent(projectId);
  if (matchPrefix(pathname, "/market")) return { href: `/studio/assets?project=${encoded}&view=market`, labelKo: "이 작품에 소재 추가", labelEn: "Add assets to this work" };
  if (matchPrefix(pathname, "/research")) return { href: `/research?project=${encoded}`, labelKo: "이 작품의 리서치로 저장", labelEn: "Save research to this work" };
  if (matchPrefix(pathname, "/learn")) return { href: `/learn?project=${encoded}`, labelKo: "이 작품에서 실습", labelEn: "Practice in this work" };
  if (matchPrefix(pathname, "/collaborate")) return { href: `/collaborate/new?project=${encoded}`, labelKo: "이 작품에 팀원 연결", labelEn: "Connect a collaborator" };
  if (matchPrefix(pathname, "/community")) return { href: `/community/promote/new?project=${encoded}`, labelKo: "이 작품으로 이야기 시작", labelEn: "Start a conversation" };
  if (matchPrefix(pathname, "/showcase")) return { href: `/showcase?project=${encoded}`, labelKo: "이 작품의 참고로 보기", labelEn: "View for this work" };
  return { href: `/studio/p/${encoded}/overview`, labelKo: "프로젝트 열기", labelEn: "Open project" };
}

export function activeProjectContextBadge(pathname: string, projectId: string, search = "") {
  const returnHref = activeProjectReturnHref(projectId, search);
  const contextual = contextualProjectHref(pathname, projectId);
  const badgeKo = matchPrefix(pathname, "/research") ? "작품 리서치 연결"
    : matchPrefix(pathname, "/learn") ? "작품 실습 연결"
      : matchPrefix(pathname, "/market") ? "작품 소재 연결" : "현재 작품 연결";
  const badgeEn = matchPrefix(pathname, "/research") ? "Research linked"
    : matchPrefix(pathname, "/learn") ? "Lesson practice linked"
      : matchPrefix(pathname, "/market") ? "Assets linked" : "Active work";
  return { badgeKo, badgeEn, returnHref, contextualHref: contextual.href };
}

export function supportsActiveProjectBridge(pathname: string): boolean {
  return ["/market", "/research", "/learn", "/collaborate", "/community", "/showcase", "/story-lab"]
    .some((route) => matchPrefix(pathname, route));
}
