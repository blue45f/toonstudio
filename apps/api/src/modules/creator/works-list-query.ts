import { parseCreatorCommunityContentGroup, parseCreatorCommunityProvenance } from "@toonstudio/contracts/creator-community-publication-contract";
import type { CreatorCommunityContentGroup, CreatorCommunityProvenance } from "@toonstudio/contracts/creator-community-publication-contract";

import { parseCreatorSort, type CreatorWorkSort } from "./works-contract";
import type { CreatorWorkListQueryDto } from "./creator.dto";

export interface CreatorWorkListOptions {
  titleId?: string;
  userId?: string;
  sort?: CreatorWorkSort;
  tag?: string;
  viewerId?: string;
  includeHidden?: boolean;
  // 커뮤니티 확장 필터 — 시리즈 회차 / 챌린지 참여작 / 팔로잉 피드(팔로우한 창작자의 작품)
  seriesId?: string;
  challengeId?: string;
  followedBy?: string;
  contentType?: CreatorCommunityContentGroup;
  portfolio?: boolean;
  provenance?: CreatorCommunityProvenance;
  bookmarkedBy?: string;
  /** 목록 상한. 없으면 기본 상한을 적용해 전체 작품을 한 번에 싣지 않는다. */
  limit?: number;
}

export function buildCreatorWorkListOptions(
  q: CreatorWorkListQueryDto,
  viewerId?: string,
): CreatorWorkListOptions {
  return {
    titleId: q.titleId ?? undefined,
    userId: q.userId ?? undefined,
    sort: parseCreatorSort(q.sort),
    tag: q.tag ?? undefined,
    seriesId: q.seriesId ?? undefined,
    challengeId: q.challengeId ?? undefined,
    contentType: parseCreatorCommunityContentGroup(q.contentType),
    portfolio: Boolean(q.portfolio),
    provenance: parseCreatorCommunityProvenance(q.provenance) ?? undefined,
    bookmarkedBy: q.bookmarked ? viewerId : undefined,
    limit: q.limit ?? undefined,
    viewerId: viewerId ?? undefined,
  };
}

/** 시리즈에는 발견 목록보다 넉넉한 상한을 적용하되 전체 목록을 한꺼번에 읽지 않는다. */
export function resolveCreatorWorkListLimit(options: Pick<CreatorWorkListOptions, "limit" | "seriesId">): number {
  const { limit, seriesId } = options;
  return typeof limit === "number" && Number.isFinite(limit)
    ? Math.max(1, Math.min(1000, Math.floor(limit)))
    : seriesId ? 1000 : 200;
}
