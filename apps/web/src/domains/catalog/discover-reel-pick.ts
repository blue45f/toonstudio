import type { Title } from "@/shared/lib/types";

import type { DiscoverHomeSnapshot } from "./discover-home";
import { hasWorkingCoverImage, validShelfTitles } from "./discover-spotlight-pick";

/** 첫 화면에 보여 줄 대표 작품 카드 상한(1결정 · 최대 3장). */
const DISCOVER_REEL_LIMIT = 3;

/** 오늘의 작품 → 편집 추천 → 오늘 연재 → 평점 순. 실제 표지가 있는 작품을 앞에 둔다. */
export function pickDiscoverReel(snapshot: DiscoverHomeSnapshot | null): readonly Title[] {
  if (!snapshot) return [];
  const pool = [
    ...(snapshot.spotlight ? [snapshot.spotlight] : []),
    ...validShelfTitles(snapshot.featured),
    ...validShelfTitles(snapshot.todayReleases),
    ...validShelfTitles(snapshot.topRated),
  ];
  const seen = new Set<string>();
  const unique = pool.filter((title) => {
    if (!title?.id?.trim() || seen.has(title.id)) return false;
    seen.add(title.id);
    return true;
  });
  const withCover = unique.filter((title) => hasWorkingCoverImage(title));
  const rest = unique.filter((title) => !hasWorkingCoverImage(title));
  return [...withCover, ...rest].slice(0, DISCOVER_REEL_LIMIT);
}
