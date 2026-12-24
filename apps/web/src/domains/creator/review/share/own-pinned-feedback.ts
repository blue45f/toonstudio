import { z } from "zod";
import { pinnedShareFeedbackSchema, pinnedShareId } from "@toonstudio/studio-project-model/pinned-review-share";

import type { PinnedShareFeedback } from "./pinned-feedback-notes";

/**
 * 검수 링크를 연 사람이 이 브라우저에서 보낸 의견. 서버는 다른 검수자의 글이 새지 않게 손님에게 의견을 돌려주지
 * 않으므로, 보낸 사람이 자기 글을 다시 볼 곳은 여기뿐이다. 링크의 토큰은 적지 않고, 기한이 지난 공유의 글은 지운다.
 */
const STORAGE_KEY = "toonstudio:pinned-review-sent-feedback";
const MAX_SHARES = 30;
/** 서버가 공유 하나에 받는 의견 수와 같다. */
const MAX_PER_SHARE = 100;

const tableSchema = z.record(pinnedShareId, z.object({
  expiresAt: z.string(),
  items: z.array(pinnedShareFeedbackSchema).max(MAX_PER_SHARE),
}));
type Table = z.infer<typeof tableSchema>;

function readTable(): Table {
  try {
    const parsed = tableSchema.safeParse(JSON.parse(globalThis.localStorage.getItem(STORAGE_KEY) ?? "{}"));
    if (!parsed.success) return {};
    return Object.fromEntries(Object.entries(parsed.data).filter(([, share]) => Date.parse(share.expiresAt) > Date.now()));
  } catch {
    // 저장소가 막혔거나 저장본을 읽을 수 없다. 보낸 의견은 서버에 있으므로 빈 목록으로 시작한다.
    return {};
  }
}

export function readOwnPinnedFeedback(shareId: string): readonly PinnedShareFeedback[] {
  return readTable()[shareId]?.items ?? [];
}

export function rememberOwnPinnedFeedback(shareId: string, expiresAt: string, feedback: PinnedShareFeedback): void {
  const { [shareId]: known, ...others } = readTable();
  const items = [...new Map([...(known?.items ?? []), feedback].map((item) => [item.id, item])).values()].slice(-MAX_PER_SHARE);
  const next = [
    [shareId, { expiresAt, items }] as const,
    // 자리가 모자라면 먼저 끝나는 공유부터 잊는다.
    ...Object.entries(others).sort(([, left], [, right]) => Date.parse(right.expiresAt) - Date.parse(left.expiresAt)),
  ].filter(([, share]) => Date.parse(share.expiresAt) > Date.now()).slice(0, MAX_SHARES);
  try {
    globalThis.localStorage.setItem(STORAGE_KEY, JSON.stringify(Object.fromEntries(next)));
  } catch {
    // 저장소가 막혀도 의견은 이미 서버에 갔다. 이 화면을 닫을 때까지만 보인다.
  }
}
