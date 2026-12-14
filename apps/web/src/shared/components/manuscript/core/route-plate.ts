import { useContext } from "react";
import { UNSAFE_LocationContext as LocationContext } from "react-router-dom";

import { SITE_NAVIGATION_GROUPS } from "@/shared/components/site-navigation";
import { canonicalSitePath } from "@/shared/lib/site-route-authority";

import { DOMAIN_PLATE } from "./print-plates";
import type { PlateId, SpectrumDomain } from "./print-types";

/**
 * 메뉴 그룹 id → 구역 도메인. `SiteMenuDestinations.tsx` 의 GROUP_SPECTRUM_DOMAINS 사본이다
 * (원본은 내보내지 않는다). route-plate.test.ts 가 원본 소스를 읽어 같은지 확인한다.
 */
export const GROUP_PLATE_DOMAIN: Readonly<Record<string, SpectrumDomain>> = {
  create: "draw",
  stage3d: "3d",
  publish: "collab",
  grow: "market",
  discover: "character",
  connect: "collab",
};

/**
 * 그룹 밖 화면(또는 그룹과 다른 판을 쓰기로 한 화면)의 구역. 접두가 같거나 더 길면 그룹보다 먼저다.
 */
export const OUTSIDE_GROUP_PLATES: Readonly<Record<string, SpectrumDomain>> = {
  "/features": "draw",
  "/about": "draw",
  "/product-tour": "draw",
  "/login": "draw",
  "/signup": "draw",
  "/home": "draw",
  "/studio/assets": "draw",
  "/pricing": "3d",
  "/learn": "3d",
  "/help": "3d",
  "/studio/manual": "3d",
  "/explore": "character",
  "/search": "character",
  "/title": "character",
  "/library": "character",
  "/my": "collab",
  "/settings": "collab",
  "/production": "collab",
  "/showcase": "collab",
};

const FALLBACK_PLATE: PlateId = "vermilion";

function matchLength(path: string, href: string): number {
  const target = canonicalSitePath(href);
  if (target === "/") return path === "/" ? 1 : -1;
  return path === target || path.startsWith(`${target}/`) ? target.length : -1;
}

/**
 * 경로 → 판. ① 메뉴 지도 항목의 가장 긴 접두 → 그룹 → 도메인, ② 그룹 밖 표(같거나 더 긴 접두면 이쪽),
 * ③ 둘 다 없으면 주홍(404·오류 포함).
 */
export function plateForPath(pathname: string): PlateId {
  const path = canonicalSitePath(pathname);
  let domain: SpectrumDomain | null = null;
  let longest = -1;
  for (const group of SITE_NAVIGATION_GROUPS) {
    const groupDomain = GROUP_PLATE_DOMAIN[group.id];
    if (!groupDomain) continue;
    for (const entry of group.items) {
      const length = matchLength(path, entry.href);
      if (length > longest) {
        longest = length;
        domain = groupDomain;
      }
    }
  }
  for (const [href, outsideDomain] of Object.entries(OUTSIDE_GROUP_PLATES)) {
    const length = matchLength(path, href);
    if (length >= 0 && length >= longest) {
      longest = length;
      domain = outsideDomain;
    }
  }
  return domain ? DOMAIN_PLATE[domain] : FALLBACK_PLATE;
}

/** 지금 화면의 판. 라우터 밖(견본·시험 등)에서는 주홍. useLocation 은 라우터 밖에서 던지므로 문맥을 직접 읽는다. */
export function useRoutePlate(): PlateId {
  const location = useContext(LocationContext) as { location?: { pathname?: string } } | null;
  const pathname = location?.location?.pathname;
  return typeof pathname === "string" ? plateForPath(pathname) : FALLBACK_PLATE;
}
