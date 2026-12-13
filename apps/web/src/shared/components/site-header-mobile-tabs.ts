import { useEffect } from "react";

import { canonicalSitePath } from "@/shared/lib/site-route-authority";
import { isSeriesManagementPath } from "./site-series-path";

import {
  SITE_NAVIGATION_ITEMS,
  UNIFIED_MOBILE_TABS,
  siteNavigationGroupForPath,
  type SiteNavigationItem,
} from "./site-navigation";
import { siteMobilePurposeHref, type SiteMobilePurposeHref } from "./site-mobile-purpose";

/**
 * 폰 하단 탭은 공개 셸과 작업공간 셸이 같은 다섯 칸을 같은 순서로 쓴다.
 * 홈 · 만들기 · 내 작업 · 연재 관리 · 더보기. 작품 찾기·소재·계정 같은 나머지 목적지는 더보기 판과 ⌘K에서 닿는다.
 */
export const SITE_MOBILE_BOTTOM_TABS: readonly SiteNavigationItem[] = [
  ...UNIFIED_MOBILE_TABS,
  SITE_NAVIGATION_ITEMS.allMenu,
];

export type SiteMobileBottomTabId = "home" | "make" | "studio" | "production" | "all-menu";

const under = (path: string, prefix: string) => path === prefix || path.startsWith(`${prefix}/`);

/**
 * 두 셸이 함께 쓰는 현재 칸 판정.
 * `/` 홈, `/create` 만들기, 원고와 도구는 내 작업, 공개 일정과 원고 전달은 연재 관리,
 * 그 밖에 더보기 판으로 닿는 화면(작품 찾기 포함)은 더보기. 소개 문서처럼 어느 목적에도 속하지 않으면 없음.
 */
export function siteMobileBottomTabIdForPath(
  pathname: string,
  purposeHref: SiteMobilePurposeHref | null = siteMobilePurposeHref(pathname),
): SiteMobileBottomTabId | null {
  const path = canonicalSitePath(pathname);
  if (path === "/") return "home";
  if (path === "/create") return "make";
  if (isSeriesManagementPath(path)) return "production";
  if (under(path, "/studio")) return "studio";
  if (under(path, "/sitemap") || purposeHref !== null || siteNavigationGroupForPath(path) !== null) return "all-menu";
  return null;
}

let modalityUsers = 0;
let releaseModality: (() => void) | null = null;

/**
 * 마지막 입력이 키보드인지 포인터인지 :root[data-site-tab-input]에 적는다.
 * 하단 탭의 현재 표시 선과 더보기 판은 키보드로 옮기거나 열면 움직이지 않는다(0ms).
 */
export function useSiteTabInputModality(): void {
  useEffect(() => {
    modalityUsers += 1;
    if (modalityUsers === 1) {
      const root = document.documentElement;
      const onKeyDown = (event: KeyboardEvent) => {
        if (event.metaKey || event.ctrlKey || event.altKey) return;
        root.dataset.siteTabInput = "keyboard";
      };
      const onPointerDown = () => { root.dataset.siteTabInput = "pointer"; };
      document.addEventListener("keydown", onKeyDown, true);
      document.addEventListener("pointerdown", onPointerDown, true);
      releaseModality = () => {
        document.removeEventListener("keydown", onKeyDown, true);
        document.removeEventListener("pointerdown", onPointerDown, true);
        delete root.dataset.siteTabInput;
      };
    }
    return () => {
      modalityUsers -= 1;
      if (modalityUsers === 0) {
        releaseModality?.();
        releaseModality = null;
      }
    };
  }, []);
}

/** 지금 입력이 키보드였는지(위 훅이 적은 값). */
export function siteTabInputIsKeyboard(): boolean {
  return typeof document !== "undefined" && document.documentElement.dataset.siteTabInput === "keyboard";
}
