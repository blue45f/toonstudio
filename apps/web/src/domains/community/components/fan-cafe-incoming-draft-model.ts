import { validateAttachmentImages } from "@toonstudio/contracts/image-attach";
import type { FanCafePostKind } from "@/shared/lib/types";
import { FAN_CAFE_POST_TEXT_MAX_LENGTH, FAN_CAFE_POST_TITLE_MAX_LENGTH } from "./fan-cafe-constants";

export interface IncomingFanCafeDraft {
  readonly id: string;
  readonly title: string;
  readonly text: string;
  readonly images: readonly string[];
  readonly composeKind: FanCafePostKind;
}
export interface IncomingDraftTarget {
  readonly storageReady: boolean;
  readonly pendingDraft: unknown;
  readonly title: string;
  readonly text: string;
  readonly tags: string;
  readonly images: readonly string[];
  readonly attachments?: readonly unknown[];
}
export function canApplyIncomingFanCafeDraft(target: IncomingDraftTarget): boolean {
  return target.storageReady && target.pendingDraft === null && target.title.length === 0
    && target.text.length === 0 && target.tags.length === 0 && target.images.length === 0 && !target.attachments?.length;
}
export function isValidIncomingFanCafeDraft(value: IncomingFanCafeDraft): boolean {
  return value.id.length > 0 && value.id.length <= 100
    && value.title.trim().length >= 2 && value.title.length <= FAN_CAFE_POST_TITLE_MAX_LENGTH
    && value.text.trim().length >= 2 && value.text.length <= FAN_CAFE_POST_TEXT_MAX_LENGTH
    && ["talk", "theory", "fanart", "cosplay", "event", "cheer"].includes(value.composeKind)
    && !validateAttachmentImages(value.images).error;
}
