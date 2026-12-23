import { isPublicCreativeRoute } from "@/shared/components/site-public-routes";

import { BETA_OPEN_EVENT } from "./event-catalog";
import { trimTrailingSlashes } from "@/shared/lib/trim-trailing-slashes";

/** 창작 입력과 영상 시청을 홍보 카드로 가리지 않는다. */
const TASK_PAGES = new Set(["/create", "/product-tour", "/brand-film", "/promo-library"]);
/** 부탁받은 원고를 넘겨 보고 의견을 남기는 화면. */
const REVIEW_PAGES = "/showcase/reviews";

function normalizePathname(pathname: string): string {
  return trimTrailingSlashes(pathname.toLowerCase()) || "/";
}

function matchesSurfacePrefix(normalized: string, prefix: string): boolean {
  return normalized === prefix || normalized.startsWith(`${prefix}/`);
}

/**
 * The public root is the product's orientation screen. Keep first-visit promotion
 * available on discovery pages without covering the primary service explanation.
 */
export function betaOpenEventGateEligible(pathname: string): boolean {
  if (!BETA_OPEN_EVENT.firstVisitExposure) return false;
  const normalized = normalizePathname(pathname);
  if (normalized === "/" || normalized === "/events" || normalized.startsWith("/events/")) return false;
  // 소개와 여섯 단계 예시에서 그림이나 다음 작업 버튼을 가리지 않는다.
  if (matchesSurfacePrefix(normalized, "/about") || matchesSurfacePrefix(normalized, REVIEW_PAGES) || TASK_PAGES.has(normalized)) return false;
  return isPublicCreativeRoute(normalized);
}
