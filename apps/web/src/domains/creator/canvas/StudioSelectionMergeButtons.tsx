import { Combine } from "lucide-react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

const BUTTON = "flex shrink-0 items-center gap-1 rounded-md border border-line bg-card px-2 py-1 font-semibold text-fg-2 transition-colors hover:bg-raised max-lg:min-h-11 pointer-coarse:min-h-11 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-45 disabled:hover:bg-card";

export interface StudioSelectionMergeButtonsProps {
  /** 함께 고른 말풍선 병합. 고른 것에 말풍선이 둘 이상 없으면 넘기지 않는다. */
  readonly onMergeBubbles?: () => void;
  /** 말풍선을 병합할 수 없는 까닭. 할 수 있으면 null이다. */
  readonly bubbleMergeDisabledReason: string | null;
  /** 함께 고른 컷 합치기. 고른 것에 컷이 둘 이상 없으면 넘기지 않는다. 합칠 수 없는 모양은 누른 뒤에 알린다. */
  readonly onMergeCuts?: () => void;
  readonly cutMergeDisabledReason: string | null;
}

/** 함께 고른 것을 하나로 만드는 단추들. */
export function StudioSelectionMergeButtons({ onMergeBubbles, bubbleMergeDisabledReason, onMergeCuts, cutMergeDisabledReason }: StudioSelectionMergeButtonsProps) {
  const bt = useBilingual("studio.canvasStatusRail");
  return (
    <>
      {onMergeBubbles ? (
        <button
          type="button" onClick={onMergeBubbles} disabled={bubbleMergeDisabledReason !== null} className={BUTTON}
          aria-label={bt("선택한 말풍선 병합", "Merge selected balloons")}
          title={bubbleMergeDisabledReason ?? bt("겹친 말풍선을 하나의 외곽선으로 병합해요(실행취소 1회).", "Merges overlapping balloons into one outline (one undo step).")}
        >
          <Combine size={13} aria-hidden />
          <span>{bt("말풍선 병합", "Merge balloons")}</span>
        </button>
      ) : null}
      {onMergeCuts ? (
        <button
          type="button" onClick={onMergeCuts} disabled={cutMergeDisabledReason !== null} className={BUTTON}
          title={cutMergeDisabledReason ?? bt("이웃한 컷 둘을 간격까지 메워 한 컷으로 만들어요. 되돌리기 한 번으로 돌아와요.", "Turns two neighboring cuts into one and fills the gap. One undo brings them back.")}
        >
          <Combine size={13} aria-hidden />
          <span>{bt("컷 합치기", "Merge cuts")}</span>
        </button>
      ) : null}
    </>
  );
}
