import { canonicalSitePath } from "@/shared/lib/site-route-authority";

import {
  resolveCreationJourneyGroupIdForPath,
  type CreationJourneyGroupId,
} from "../creation-journey-groups";
import { isSeriesManagementPath } from "../site-series-path";

/** 경로가 속한 3대 창작 여정 그룹(그리기 · 연재/팀 · 소재/배움)을 돌려준다. */
export function workspaceNavigationJourneyGroup(pathname: string): CreationJourneyGroupId | null {
  return resolveCreationJourneyGroupIdForPath(pathname);
}

/** 한 화면에서 현재 목적지를 나타내는 항목은 하나만 남긴다. */
export function workspaceNavigationActiveId(pathname: string): string | null {
  const path = canonicalSitePath(pathname);
  if (path === "/" || path === "/home" || path === "/studio/space" || /^\/studio\/p\/[^/]+\/space$/u.test(path)) return "workspace-home";
  if (isSeriesManagementPath(path)) return "production";
  const matches = (prefix: string) => path === prefix || path.startsWith(`${prefix}/`);
  if (["/studio", "/story-lab", "/creator", "/automation", "/creator-support", "/cuts/studio"].some(matches)) return "studio";
  // /create 정확 경로는 작품 시작 시트라 제작 문맥이다. 하위 경로(작품·연재·챌린지)는 갤러리 문맥을 유지한다.
  if (path === "/create") return "studio";
  if (["/community", "/showcase", "/create", "/reviews", "/events", "/pencafe", "/newsletter", "/character-chat", "/support-creators"].some(matches)) return "community";
  const explore = [
    "/hub", "/discover", "/explore", "/ranking", "/market", "/asset-points", "/research",
    "/learn", "/opportunities", "/fortune", "/library", "/search", "/title", "/author",
    "/calendar", "/recommend", "/insights", "/now", "/play", "/news", "/tags", "/authors", "/references", "/compare", "/random", "/cuts",
  ];
  if (explore.some(matches)) return "explore";
  const all = [
    "/sitemap", "/help", "/settings", "/about", "/support", "/support-us", "/contact", "/business",
    "/accessibility", "/copyright", "/design", "/guide", "/features", "/product-tour", "/brand-film", "/promo-library", "/developers",
    "/my", "/me", "/messages", "/notifications", "/membership", "/memberships", "/account/points", "/pricing",
  ];
  return all.some(matches) ? "all-menu" : null;
}

/** Navigation context is a pointer, never a grant of access or document authority. */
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
  "/studio/publish", "/studio/storyworld", "/studio/mcp", "/production",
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
