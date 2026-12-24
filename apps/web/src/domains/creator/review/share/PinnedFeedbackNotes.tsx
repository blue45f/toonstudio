import { cn } from "@/shared/lib/utils";
import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import type { PinnedFeedbackNote } from "./pinned-feedback-notes";
import { pinnedReviewDate } from "./pinned-review-date";

/** 그림 위의 번호. 그림과 크기가 같은 relative 상자 안에 둔다. */
export function PinnedFeedbackPins({ notes, activeId, onSelect }: {
  readonly notes: readonly PinnedFeedbackNote[];
  readonly activeId?: string | null;
  readonly onSelect?: (note: PinnedFeedbackNote) => void;
}) {
  const bt = useBilingual("PinnedFeedbackNotes");
  return <div className="pointer-events-none absolute inset-0 z-10 overflow-hidden">
    {notes.map((note) => note.pin ? <button
      key={note.id}
      type="button"
      aria-label={formatI18nTemplate(bt("{n}번 의견", "Comment {n}"), { n: note.number })}
      aria-pressed={activeId === note.id}
      onClick={() => onSelect?.(note)}
      style={{ left: `${note.pin.xRatio * 100}%`, top: `${note.pin.yRatio * 100}%` }}
      className={cn(
        "pointer-events-auto absolute grid size-8 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full pointer-coarse:size-11",
        "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
        activeId === note.id && "z-10",
      )}
    >
      <span className={cn(
        "grid size-7 place-items-center rounded-full border-2 border-on-accent bg-accent text-xs font-bold tabular-nums text-on-accent shadow",
        activeId === note.id && "ring-2 ring-accent",
      )}>{note.number}</span>
    </button> : null)}
  </div>;
}

/**
 * 한 페이지에 남은 의견. 모르는 사람이 쓴 글이라 글자로만 그린다. 주소를 링크로 바꾸지 않고 번역으로도 보내지 않는다.
 */
export function PinnedFeedbackList({ notes, activeId, onSelect }: {
  readonly notes: readonly PinnedFeedbackNote[];
  readonly activeId?: string | null;
  /** 번호를 누르면 그림에서 그 자리를 보인다. 자리를 찍지 않은 의견의 번호는 누를 수 없다. */
  readonly onSelect?: (note: PinnedFeedbackNote) => void;
}) {
  const bt = useBilingual("PinnedFeedbackNotes");
  const badge = "grid size-7 place-items-center rounded-full text-xs font-bold tabular-nums";
  return <ol className="m-0 list-none divide-y divide-line p-0">
    {notes.map((note) => <li key={note.id} aria-current={activeId === note.id ? "true" : undefined}
      className={cn("flex items-start gap-1 rounded-lg py-1.5", activeId === note.id && "bg-accent-soft")}>
      {note.pin && onSelect ? <button type="button" onClick={() => onSelect(note)}
        aria-label={formatI18nTemplate(bt("{n}번 의견의 자리 보기", "Show where comment {n} points"), { n: note.number })}
        className="grid size-11 shrink-0 place-items-center rounded-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent">
        <span aria-hidden="true" className={cn(badge, "bg-accent text-on-accent")}>{note.number}</span>
      </button> : <span aria-hidden="true" className="grid size-11 shrink-0 place-items-center">
        <span className={cn(badge, "border border-line text-fg-2")}>{note.number}</span>
      </span>}
      <div className="min-w-0 flex-1 py-1.5 pr-2">
        <p className="m-0 flex flex-wrap items-baseline gap-x-2 text-sm">
          <bdi className="font-semibold text-fg [overflow-wrap:anywhere]">{note.reviewerName}</bdi>
          <time className="text-xs tabular-nums text-fg-3" dateTime={note.createdAt}>{pinnedReviewDate(note.createdAt)}</time>
        </p>
        {note.text
          ? <p dir="auto" className="m-0 mt-0.5 whitespace-pre-wrap text-sm text-fg-2 [overflow-wrap:anywhere]">{note.text}</p>
          : <p className="m-0 mt-0.5 text-sm text-fg-3">{bt("글 없이 자리만 찍었어요.", "Marked a spot without a comment.")}</p>}
      </div>
    </li>)}
  </ol>;
}
