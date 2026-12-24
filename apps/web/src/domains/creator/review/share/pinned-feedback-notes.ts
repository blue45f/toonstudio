import type { PinnedShareOwnerView } from "@toonstudio/studio-project-model/pinned-review-share";

import { splitPinnedBody, type ReviewPin } from "./mobile-review-pin";

/** 검수 링크를 연 사람이 남긴 의견 하나. 서버가 주인과 보낸 사람에게 돌려주는 모양이다. */
export type PinnedShareFeedback = PinnedShareOwnerView["feedback"][number];

export interface PinnedFeedbackNote {
  readonly id: string;
  /** 그 페이지에서 남긴 순서. 그림 위의 번호와 같다. */
  readonly number: number;
  readonly reviewerName: string;
  readonly createdAt: string;
  readonly text: string;
  readonly pin: ReviewPin | null;
}

export interface PinnedFeedbackPage {
  readonly ordinal: number;
  readonly notes: readonly PinnedFeedbackNote[];
}

const oldestFirst = (left: PinnedShareFeedback, right: PinnedShareFeedback) =>
  Date.parse(left.createdAt) - Date.parse(right.createdAt) || left.id.localeCompare(right.id);

/** 의견을 페이지별로 묶고 번호를 매긴다. 같은 의견이 두 번 들어오면 하나로 센다. */
export function pinnedFeedbackByPage(feedback: readonly PinnedShareFeedback[]): readonly PinnedFeedbackPage[] {
  const pages = new Map<number, PinnedShareFeedback[]>();
  for (const item of new Map(feedback.map((entry) => [entry.id, entry])).values()) {
    const page = pages.get(item.pageOrdinal);
    if (page) page.push(item);
    else pages.set(item.pageOrdinal, [item]);
  }
  return [...pages]
    .sort(([left], [right]) => left - right)
    .map(([ordinal, items]) => ({
      ordinal,
      notes: items.sort(oldestFirst).map((item, index) => ({
        id: item.id,
        number: index + 1,
        reviewerName: item.reviewerName,
        createdAt: item.createdAt,
        ...splitPinnedBody(item.body),
      })),
    }));
}

/** 그림을 그 자리로 옮긴다. 같은 번호를 다시 눌러도 옮기도록 누를 때마다 request를 올린다. */
export interface PinnedSpotFocus {
  readonly x: number;
  readonly y: number;
  readonly request: number;
}

export function pinnedSpotFocus(note: PinnedFeedbackNote, request: number): PinnedSpotFocus | undefined {
  return note.pin ? { x: note.pin.xRatio, y: note.pin.yRatio, request } : undefined;
}
