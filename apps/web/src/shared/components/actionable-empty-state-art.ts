/** 빈 상태의 다음 행동을 설명하는 그림. 실제 작품 썸네일과 구분한다. */
export type ActionableEmptyStateArt = "search" | "library" | "notifications" | "team" | "market" | "generic";

/** 집중형 도구·기술 오류는 none으로 그림을 생략할 수 있다. */
export type ActionableEmptyStateArtOption = ActionableEmptyStateArt | "none";

export const ACTIONABLE_EMPTY_STATE_ART: Readonly<Record<ActionableEmptyStateArt, string>> = {
  search: "/brand/ink-tide/states/search.webp",
  library: "/brand/atelier-editorial/atelier-spot-empty-library.webp",
  notifications: "/brand/atelier-editorial/atelier-spot-empty-notifications.webp",
  team: "/brand/ink-tide/states/table.webp",
  market: "/brand/atelier-editorial/atelier-spot-empty-market.webp",
  generic: "/brand/ink-tide/states/blank.webp",
};

/** 각 빈 상태 삽화의 실제 픽셀 비율을 유지해 잘림과 CLS를 막는다. */
export const ACTIONABLE_EMPTY_STATE_ART_DIMENSIONS: Readonly<
  Record<ActionableEmptyStateArt, { readonly width: number; readonly height: number }>
> = {
  search: { width: 560, height: 560 },
  library: { width: 1280, height: 720 },
  notifications: { width: 1280, height: 720 },
  team: { width: 560, height: 560 },
  market: { width: 1280, height: 720 },
  generic: { width: 560, height: 560 },
};
