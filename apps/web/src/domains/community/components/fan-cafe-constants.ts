import { KIND_LABEL, KIND_LABEL_EN } from "./fan-cafe-utils";

import type { FanCafePostKind } from "@/shared/lib/types";

export const TAG_CHIP_LIMIT = 10;
export const FAN_CAFE_REPLY_MAX_LENGTH = 700;
export const FAN_CAFE_POST_TITLE_MAX_LENGTH = 80;
export const FAN_CAFE_POST_TEXT_MAX_LENGTH = 1200;
export const FAN_CAFE_POST_TAGS_MAX_LENGTH = 80;
export const FAN_CAFE_ACTIVITY_STORAGE_KEY = "toonstudio-fan-cafe-activity-log-v1";

export type FanCafeKindFilter = FanCafePostKind | "all";

export const KIND_ITEMS: { value: FanCafeKindFilter; label: string; labelEn: string }[] = [
  { value: "all", label: "전체", labelEn: "All" },
  { value: "talk", label: KIND_LABEL.talk, labelEn: KIND_LABEL_EN.talk },
  { value: "theory", label: KIND_LABEL.theory, labelEn: KIND_LABEL_EN.theory },
  { value: "fanart", label: KIND_LABEL.fanart, labelEn: KIND_LABEL_EN.fanart },
  { value: "cosplay", label: KIND_LABEL.cosplay, labelEn: KIND_LABEL_EN.cosplay },
  { value: "event", label: KIND_LABEL.event, labelEn: KIND_LABEL_EN.event },
  { value: "cheer", label: KIND_LABEL.cheer, labelEn: KIND_LABEL_EN.cheer },
];

export const MAX_REPLY_DEPTH = 4;

// 글쓰기 잠금(예: 회원 카페 미가입) — 잠금 사유와 해제 액션을 패널 밖에서 주입한다.
export interface FanCafeComposeLock {
  message: string;
  actionLabel?: string;
  onAction?: () => void;
}
