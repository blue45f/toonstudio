/** 보기 저장에 함께 담는 주소 값. 열 배치·접힘·묶기·정렬도 팀 보기의 일부다. */
export const VIEW_KEYS = [
  "boardQuery",
  "boardEpisode",
  "boardProcess",
  "boardAssignment",
  "boardFocus",
  "boardDue",
  "boardPriority",
  "boardArchived",
  "boardSort",
  "boardGroup",
  "boardLayout",
  "boardColumns",
  "boardCollapsed",
] as const;

/** "필터 초기화"가 지우는 값. 보기 방식(레이아웃·열·묶기·정렬)은 필터가 아니므로 남긴다. */
export const FILTER_ONLY_KEYS = ["boardQuery", "boardEpisode", "boardProcess", "boardAssignment", "boardFocus", "boardDue", "boardPriority", "boardArchived"] as const;
