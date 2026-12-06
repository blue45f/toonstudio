import { workspaceTaskRoute } from "../workspace/workspace-task-route.ts";
import { isPublicCreativeRoute } from "../site-public-routes.ts";
import { trimTrailingSlashes } from "../../lib/trim-trailing-slashes.ts";

export type ExperienceMode = "vivid" | "calm";
export type ExperienceLocale = string;export const EXPERIENCE_MODE_KEY = "toonstudio:site-experience:v1";

export function parseExperienceMode(value: string | null): ExperienceMode {
  return value === "vivid" ? "vivid" : "calm";
}

function normalizedExperiencePath(pathname: string): string {
  return trimTrailingSlashes(pathname).toLowerCase() || "/";
}

/** Editors and administrative tools never inherit promotional chrome or effects. */
export function supportsSiteExperience(pathname: string): boolean {
  const path = normalizedExperiencePath(pathname);
  return !/^\/title\/[^/]+\/read\/\d+$/u.test(path) && !/^\/(?:studio|shaper|brush-lab|music|production|admin|auth|ai|login|signup)(?:\/|$)/u.test(path);
}

const STUDIO_ROUTE_GUIDE_PATHS = new Set([
  "/studio/ai-settings", "/studio/assets", "/studio/ecosystem", "/studio/growth-ip",
  "/studio/engines", "/studio/environment", "/studio/immersive", "/studio/import", "/studio/jobs",
  "/studio/manual", "/studio/new", "/studio/templates", "/studio/toolchain",
]);

/**
 * 라우터(app/routes/groups)에 실제로 있는 경로의 첫 마디. 여기에 없는 경로는 404로 보고 여정 안내를 붙이지 않는다.
 * 순수 Node 가 이 파일을 읽어 app 계층을 import 할 수 없으므로 목록을 두고,
 * site-experience-policy.test.ts 가 라우터 정의와 양방향으로 맞는지 확인한다.
 */
export const KNOWN_ROUTE_ROOTS: ReadonlySet<string> = new Set([
  "about", "accessibility", "account", "admin", "ai", "asset-points", "auth", "author", "authors", "automation",
  "brand-film", "brush-lab", "business", "business-plan", "calendar",
  "canvas", "challenges", "character", "character-chat", "character-lab", "character-shaper",
  "collaborate", "community", "compare", "contact", "copyright", "create", "creator",
  "creator-hub", "creator-support", "creators", "cuts", "design", "developers", "devices",
  "discover", "docs", "draw-app", "ecosystem", "events", "explore", "features", "feedback",
  "fortune", "guide", "help", "home", "hub", "insights", "install", "integrations", "ir", "learn",
  "library", "lists", "login", "make", "manual", "market", "marketplace", "me", "membership", "memberships",
  "messages", "more", "motion-webtoon", "music", "my", "new", "news", "newsletter",
  "notifications", "now", "offline", "onboarding", "open-creation", "opportunities", "pencafe", "play", "pricing",
  "principles", "privacy", "product-tour", "production", "promo-library", "publish", "publishing",
  "random", "ranking", "read", "recipes", "recommend", "references", "research", "reviews", "search",
  "settings", "shaper", "share", "showcase", "sitemap", "status", "story", "story-lab", "studio", "signup",
  "support", "support-creators", "support-us", "tags", "team", "tech", "terms", "title", "tour",
  "u", "watch",
]);

/** 첫 마디가 라우터에 있는 경로인지. "/"는 언제나 있다. */
export function isKnownRouteRoot(pathname: string): boolean {
  const path = normalizedExperiencePath(pathname);
  if (path === "/") return true;
  const root = path.slice(1).split("/", 1)[0] ?? "";
  return KNOWN_ROUTE_ROOTS.has(root);
}

export interface RoutePurposeSceneOptions {
  /**
   * 라우터가 이 경로를 404(route id "not-found")로 그렸는지. 첫 마디만으로는 `/library/없는-경로` 같은
   * 깊은 404를 가려낼 수 없으므로, 라우터 일치 결과를 아는 쪽(AppRouter)이 넘긴다.
   */
  readonly notFound?: boolean;
}

/**
 * Route-purpose scenes may explain document-like Studio pages, but never cover an immersive
 * editor, asset authoring tool, review room, renderer, or administration surface.
 */
export function supportsRoutePurposeScene(pathname: string, options: RoutePurposeSceneOptions = {}): boolean {
  const path = normalizedExperiencePath(pathname);
  // 404는 어느 여정에도 속하지 않는다. 라우터가 알려 준 404와 라우터에 없는 첫 마디 모두 여정 띠를 붙이지 않는다.
  if (options.notFound === true || !isKnownRouteRoot(path)) return false;
  // 공개 페이지는 각 도메인의 표제와 소개를 사용한다. 공통 소개 카드를 다시 쌓지 않는다.
  if (isPublicCreativeRoute(path)) return false;
  // 작업 공간과 작품 목록, 워치 컴패니언은 자체 안내 정책을 유지한다.
  if (["/home", "/team", "/hub", "/studio", "/watch"].includes(path)) return false;
  if (workspaceTaskRoute(path)) return false;
  if (supportsSiteExperience(path)) return true;
  if (STUDIO_ROUTE_GUIDE_PATHS.has(path) || path.startsWith("/studio/manual/")) return true;
  return /^\/studio\/p\/[^/]+\/(?:overview|story|production|assets|review|export|settings)$/u.test(path);
}
