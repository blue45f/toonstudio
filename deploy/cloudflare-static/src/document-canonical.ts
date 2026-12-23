import { SITE_URL } from "@toonstudio/contracts/business";

import { resolveSeoRoutePolicy } from "../../../apps/web/src/shared/lib/seo-route-policy";

const HEAD_END = /<\/head>/iu;
const CANONICAL_LINK = /<link\b[^>]*\brel=["']canonical["'][^>]*>/iu;
const OG_URL = /(<meta\b[^>]*\bproperty=["']og:url["'][^>]*\bcontent=["'])[^"']*(["'][^>]*>)/iu;

function escapeAttribute(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

/**
 * 색인 대상 경로의 대표 주소. 앱의 `useRouteSeoPolicy`와 같은 정책을 쓰고 query는 싣지 않는다.
 * 편집기·계정·검색처럼 색인하지 않는 경로는 null이다.
 */
export function resolveDocumentCanonicalUrl(pathname: string): string | null {
  const { canonicalPath, indexable } = resolveSeoRoutePolicy(pathname);
  return indexable ? `${SITE_URL}${canonicalPath}` : null;
}

/**
 * 공용 앱 셸은 모든 경로에서 같은 HTML이라, 대표 주소가 첫 응답에 없으면 검색엔진이 스크립트를 실행하기 전에
 * 서로 다른 페이지를 중복으로 묶는다(2026-12-16 `/recommend`가 `/explore`의 중복으로 판정). 셸을 돌려줄 때
 * 현재 경로의 canonical과 og:url을 넣는다. 화면이 뜬 뒤에는 앱이 같은 태그를 이어서 갱신한다.
 */
export function withDocumentCanonical(html: string, canonicalUrl: string): string {
  if (!HEAD_END.test(html)) return html;
  const href = escapeAttribute(canonicalUrl);
  const link = `<link rel="canonical" href="${href}" />`;
  const withLink = CANONICAL_LINK.test(html)
    ? html.replace(CANONICAL_LINK, () => link)
    : html.replace(HEAD_END, (headEnd) => `${link}${headEnd}`);
  return withLink.replace(OG_URL, (_match, before: string, after: string) => `${before}${href}${after}`);
}
