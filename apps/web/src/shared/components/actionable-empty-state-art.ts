/** 빈 상태의 다음 행동을 설명하는 그림. 실제 작품 썸네일과 구분한다. */
export type ActionableEmptyStateArt = "search" | "library" | "notifications" | "team" | "market" | "generic";

/** 집중형 도구·기술 오류는 none으로 그림을 생략할 수 있다. */
export type ActionableEmptyStateArtOption = ActionableEmptyStateArt | "none";

export const ACTIONABLE_EMPTY_STATE_ART: Readonly<Record<ActionableEmptyStateArt, string>> = {
  search: "/brand/empty-states/empty-no-results.webp",
  library: "/brand/empty-states/empty-library.webp",
  notifications: "/brand/empty-states/empty-notifications.webp",
  team: "/brand/empty-states/empty-team-collab.webp",
  market: "/brand/empty-states/empty-market-shelf.webp",
  generic: "/brand/empty-states/empty-no-works.webp",
};
