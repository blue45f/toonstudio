import type { RankedTitle } from "@/shared/lib/ranking";

/** 비교 화면 주소. 1위와 2위가 있으면 두 작품을 미리 골라 둔다. */
export function rankingCompareHref(items: readonly RankedTitle[]): string {
  const [first, second] = items;
  if (!first || !second) return "/compare";
  return `/compare?a=${encodeURIComponent(first.title.slug)}&b=${encodeURIComponent(second.title.slug)}`;
}
