import type { Title } from "@/shared/lib/types";
import { isRenderableCoverUrl } from "../../shared/lib/cover-proxy";
import type { DiscoverHomeSnapshot } from "./discover-home";

export function validShelfTitles(list: readonly Title[] | undefined | null): readonly Title[] {
  if (!Array.isArray(list)) return [];
  return list.filter((item): item is Title => Boolean(item && typeof item.id === "string" && item.id.trim().length > 0));
}

/** 실제 렌더링 가능한 정상 표지 URL을 가진 작품인지 판별한다(빈 값·만료된 KMAS URL 제외). */
export function hasWorkingCoverImage(title: Pick<Title, "coverImage"> | null | undefined): boolean {
  return isRenderableCoverUrl(title?.coverImage);
}

/** 탐색 허브 히어로의 대표 작품과 함께 보여 줄 추천 수. */
export const DISCOVER_SPOTLIGHT_EXTRA_COUNT = 2;

export interface DiscoverSpotlightPick {
  readonly lead: Title;
  readonly more: readonly Title[];
}

/**
 * 히어로에 둘 대표 작품을 고른다 — 편집 추천(spotlight) → featured → 평점 랭킹 순서를 기본으로
 * 하되, 첫 화면(above-the-fold)이 깨진 KMAS 폴백으로 채워지지 않도록 검증된 정상 표지를 가진
 * 작품을 우선 승격한다. 기본 후보군에 정상 표지가 부족할 때만 같은 스냅샷의 보조 레일에서
 * 정상 표지 작품을 보충한다.
 */
export function pickDiscoverSpotlight(snapshot: DiscoverHomeSnapshot): DiscoverSpotlightPick | null {
  const featured = validShelfTitles(snapshot.featured);
  const topRated = validShelfTitles(snapshot.topRated);
  const spotlightLead =
    snapshot.spotlight && typeof snapshot.spotlight.id === "string" && snapshot.spotlight.id.trim().length > 0
      ? snapshot.spotlight
      : null;

  const primaryPool: Title[] = [];
  const primaryIds = new Set<string>();
  for (const title of [...(spotlightLead ? [spotlightLead] : []), ...featured, ...topRated]) {
    if (primaryIds.has(title.id)) continue;
    primaryIds.add(title.id);
    primaryPool.push(title);
  }
  if (primaryPool.length === 0) return null;

  const targetCount = 1 + DISCOVER_SPOTLIGHT_EXTRA_COUNT;
  const primaryWithCover = primaryPool.filter((title) => hasWorkingCoverImage(title));
  const primaryWithoutCover = primaryPool.filter((title) => !hasWorkingCoverImage(title));

  const supplementalWithCover: Title[] = [];
  if (primaryWithCover.length < targetCount) {
    const seen = new Set(primaryIds);
    const supplementalPool = [
      ...validShelfTitles(snapshot.todayReleases),
      ...validShelfTitles(snapshot.waitFree),
      ...validShelfTitles(snapshot.newest),
    ];
    for (const title of supplementalPool) {
      if (primaryWithCover.length + supplementalWithCover.length >= targetCount) break;
      if (seen.has(title.id) || !hasWorkingCoverImage(title)) continue;
      seen.add(title.id);
      supplementalWithCover.push(title);
    }
  }

  const ordered = [...primaryWithCover, ...supplementalWithCover, ...primaryWithoutCover];
  const [lead, ...rest] = ordered;
  if (!lead) return null;
  return {
    lead,
    more: rest.slice(0, DISCOVER_SPOTLIGHT_EXTRA_COUNT),
  };
}
