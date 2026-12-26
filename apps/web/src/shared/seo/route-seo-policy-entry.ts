// 라우트 SEO 정책 지연 진입 리프(repoStatic=0). use-document-title.ts의 140개 정적 소비자와 분리한다.
import { SITE_URL } from "@toonstudio/contracts/business";

import { resolveSeoRoutePolicy } from "@/shared/lib/seo-route-policy";

const ROBOTS_OVERRIDE_ATTR = "data-seo-robots-override";

function ensureMeta(selector: string, name: string): HTMLMetaElement {
  const existing = document.head.querySelector<HTMLMetaElement>(selector);
  if (existing) return existing;
  const element = document.createElement("meta");
  element.name = name;
  document.head.appendChild(element);
  return element;
}

export function applyRouteSeoPolicy(pathname: string, lang: string): void {
  const { canonicalPath, robots } = resolveSeoRoutePolicy(pathname);
  const canonicalUrl = `${SITE_URL}${canonicalPath}`;
  let canonical = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (!canonical) {
    canonical = document.createElement("link");
    canonical.rel = "canonical";
    document.head.appendChild(canonical);
  }
  canonical.href = canonicalUrl;
  for (const name of ["robots", "googlebot"] as const) {
    const meta = ensureMeta(`meta[name="${name}"]`, name);
    if (!meta.hasAttribute(ROBOTS_OVERRIDE_ATTR)) meta.content = robots;
  }
  document.documentElement.lang = lang;
  document.head.querySelector<HTMLMetaElement>('meta[property="og:url"]')?.setAttribute("content", canonicalUrl);
}
