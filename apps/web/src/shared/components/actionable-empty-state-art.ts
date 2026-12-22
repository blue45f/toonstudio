/** 빈 상태의 다음 행동을 설명하는 그림. 실제 작품 썸네일과 구분한다. */
export type ActionableEmptyStateArt = "search" | "library" | "notifications" | "team" | "market" | "generic";

/** 집중형 도구·기술 오류는 none으로 그림을 생략할 수 있다. */
export type ActionableEmptyStateArtOption = ActionableEmptyStateArt | "none";

export const ACTIONABLE_EMPTY_STATE_ART: Readonly<Record<ActionableEmptyStateArt, string>> = {
  search: "/brand/ink-tide/states/search.webp",
  library: "/brand/ink-tide/states/shelf.webp",
  notifications: "/brand/ink-tide/states/mailbox.webp",
  team: "/brand/ink-tide/states/table.webp",
  market: "/brand/ink-tide/states/basket.webp",
  generic: "/brand/ink-tide/states/blank.webp",
};
