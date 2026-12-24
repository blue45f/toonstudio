import { savedThumbPage } from "../project/saved-thumb-page";

import type { StudioAutosavePayload } from "../studio-autosave";
import type { ThumbPageLike } from "../studio-page-thumbs";

export interface PreviewCandidate {
  readonly page: ThumbPageLike;
  readonly savedAt: number;
}

export function studioProjectPreviewFromAutosave(payload: StudioAutosavePayload): PreviewCandidate | null {
  const page = savedThumbPage(payload, "preview-page");
  if (!page) return null;
  const savedAt = Date.parse(payload.savedAt);
  return { page, savedAt: Number.isFinite(savedAt) ? savedAt : 0 };
}

export type PreviewDurableRecord = Readonly<{
  state: "snapshot";
  savedAt: string;
  payload: StudioAutosavePayload;
}> | Readonly<{ state: "cleared"; savedAt: string }> | null;

/** 같은 시각이면 삭제 표식을 먼저, 같은 종류이면 OPFS 기록을 먼저 선택한다. */
export function latestStudioPreviewRecord(opfs?: PreviewDurableRecord, sqlite?: PreviewDurableRecord): PreviewDurableRecord {
  const records = [opfs, sqlite].filter((row): row is NonNullable<PreviewDurableRecord> => row != null);
  records.sort((left, right) => Date.parse(right.savedAt) - Date.parse(left.savedAt)
    || Number(right.state === "cleared") - Number(left.state === "cleared"));
  return records[0] ?? null;
}
