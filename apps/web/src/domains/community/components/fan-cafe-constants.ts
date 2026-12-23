import { KIND_LABEL, KIND_LABEL_EN } from "./fan-cafe-utils";

import type { SceneId } from "@/shared/components/scene/scene-media";
import type { FanCafePostKind } from "@/shared/lib/types";

export const TAG_CHIP_LIMIT = 10;
export const FAN_CAFE_REPLY_MAX_LENGTH = 700;
export const FAN_CAFE_POST_TITLE_MAX_LENGTH = 80;
export const FAN_CAFE_POST_TEXT_MAX_LENGTH = 1200;
export const FAN_CAFE_POST_TAGS_MAX_LENGTH = 80;
export const FAN_CAFE_ACTIVITY_STORAGE_KEY = "toonstudio-fan-cafe-activity-log-v1";

export type FanCafeKindFilter = FanCafePostKind | "all";

/** 글 갈래. 고르는 목록은 그림판이라 갈래마다 그림을 하나씩 건다. */
export const KIND_ITEMS: { value: FanCafeKindFilter; label: string; labelEn: string; scene: SceneId }[] = [
  { value: "all", label: "전체", labelEn: "All", scene: "pinboard" },
  { value: "talk", label: KIND_LABEL.talk, labelEn: KIND_LABEL_EN.talk, scene: "together" },
  { value: "theory", label: KIND_LABEL.theory, labelEn: KIND_LABEL_EN.theory, scene: "seek" },
  { value: "fanart", label: KIND_LABEL.fanart, labelEn: KIND_LABEL_EN.fanart, scene: "portrait" },
  { value: "cosplay", label: KIND_LABEL.cosplay, labelEn: KIND_LABEL_EN.cosplay, scene: "armor" },
  { value: "event", label: KIND_LABEL.event, labelEn: KIND_LABEL_EN.event, scene: "fest" },
  { value: "cheer", label: KIND_LABEL.cheer, labelEn: KIND_LABEL_EN.cheer, scene: "champion" },
];

export const MAX_REPLY_DEPTH = 4;

// 글쓰기 잠금(예: 회원 카페 미가입) — 잠금 사유와 해제 액션을 패널 밖에서 주입한다.
export interface FanCafeComposeLock {
  message: string;
  actionLabel?: string;
  onAction?: () => void;
}
