/** 메뉴에는 현재 원고의 식별자만 전달한다. 권한은 해당 화면에서 확인한다. */
export interface WorkspaceNavigationContext {
  readonly projectId?: string | null;
  readonly personal?: boolean;
}

export function workspaceNavigationContext(pathname: string, search: string): WorkspaceNavigationContext {
  const match = /^\/studio\/p\/([^/]+)(?:\/|$)/u.exec(pathname);
  if (match) {
    // Keep malformed identities explicit rather than silently selecting another work.
    try { return { projectId: decodeURIComponent(match[1]!) }; }
    catch { return { projectId: match[1]! }; }
  }
  const params = new URLSearchParams(search);
  return params.get("scope") === "personal" ? { personal: true }
    : { projectId: params.get("project") };
}

const PERSONAL_SCOPE_PATHS = new Set(["/", "/home", "/team", "/hub"]);
const PROJECT_CONTEXT_PATHS = new Set([
  "/", "/home", "/team", "/hub",
  "/studio/comic", "/studio/easy-comic", "/studio/motion-webtoon",
  "/studio/bg3d", "/studio/poser", "/studio/character", "/studio/assets",
  "/studio/publish", "/studio/review", "/studio/storyworld", "/studio/mcp", "/production",
  "/market", "/research", "/learn",
  "/studio/assets/characters/new", "/studio/assets/brushes/new",
]);

/** Carry only workspace identity; panels, tabs and arbitrary URL values stay local. */
export function workspaceNavigationHref(href: string, context: WorkspaceNavigationContext): string {
  const [rawPath, existingQuery] = href.split("?");
  if (!rawPath || rawPath.includes("://") || !PROJECT_CONTEXT_PATHS.has(rawPath)) return href;
  const params = new URLSearchParams(existingQuery);
  if (context.personal) {
    if (!PERSONAL_SCOPE_PATHS.has(rawPath)) return href;
    params.set("scope", "personal");
  } else if (context.projectId) {
    params.set("project", context.projectId);
  }
  return params.size ? `${rawPath}?${params.toString()}` : href;
}
