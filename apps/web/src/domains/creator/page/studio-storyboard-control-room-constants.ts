import { serializeStoryboardControlRoomCsv, type StoryboardControlFilter, type StoryboardControlRoomRow } from "../planning/storyboard-control-room";
import { PAGE_REVIEW_STATUS_LABELS } from "../studio-page-review";
import type { ThumbPageLike } from "../studio-page-thumbs";

export type StoryboardGridPage = ThumbPageLike & {
  id: string;
  name?: string;
  note?: string;
  shotType?: string;
  cameraAngle?: string;
  /** 컷 단위 포즈 추천으로 적용된 포즈 프리셋 id (studio-cut-pose). 없으면 미적용. */
  posePresetId?: string;
  review?: unknown;
};

export const CELL_SIZE_PRESETS = {
  s: "grid-cols-[repeat(auto-fill,minmax(6.25rem,1fr))]",
  m: "grid-cols-[repeat(auto-fill,minmax(8.5rem,1fr))]",
  l: "grid-cols-[repeat(auto-fill,minmax(12rem,1fr))]",
} as const;

export const FILTER_LABELS: Record<StoryboardControlFilter, string> = {
  all: "전체 페이지",
  ...PAGE_REVIEW_STATUS_LABELS,
  attention: "확인 필요",
  "continuity-risk": "연속 동일 구도",
  locked: "잠금 페이지",
  "missing-metadata": "샷 정보 누락",
  unassigned: "담당자 미지정",
};

export const PRIORITY_ORDER = ["blocker", "attention", "ready"] as const;

export function downloadStoryboardReviewCsv(rows: readonly StoryboardControlRoomRow<StoryboardGridPage>[]): void {
  const csv = serializeStoryboardControlRoomCsv(rows);
  const blob = new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `toonstudio-storyboard-review-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}
