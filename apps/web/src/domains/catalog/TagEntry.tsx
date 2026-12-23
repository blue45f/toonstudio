import type { CSSProperties } from "react";

import { genreBorder, genreTextColor, genreTint } from "@/shared/lib/genre-color";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";
import Link from "@/shared/navigation/router-link";

interface TagEntryProps {
  readonly tag: string;
  readonly count: number;
  /** 가장 많은 태그에 견준 비율(0~1). 주면 한 줄짜리 막대, null이면 작은 칩이다. */
  readonly share: number | null;
  readonly locale: string;
  /** 여러 태그를 고르는 중이면 이동 대신 고르기가 된다. */
  readonly picking: boolean;
  readonly picked: boolean;
  /** 고를 수 있는 수를 다 채웠다. */
  readonly full: boolean;
  readonly onPick: (tag: string) => void;
}

/** 태그 하나. 앞쪽은 작품 수만큼 긴 막대, 나머지는 칩. */
export function TagEntry({ tag, count, share, locale, picking, picked, full, onPick }: TagEntryProps) {
  const b = useBilingual("domains.catalog.TagsPage");
  const bar = share !== null;
  const style = {
    "--tag-fg": genreTextColor(tag, 0.9),
    "--tag-bg": genreTint(tag, bar ? 0.34 : 0.1),
    "--tag-border": genreBorder(tag, 0.28),
  } as CSSProperties;
  const className = cn(
    "relative isolate flex w-full items-center gap-2 overflow-hidden rounded-xl border text-left font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70",
    bar ? "min-h-16 bg-panel px-4 text-lg" : "min-h-12 bg-[var(--tag-bg)] px-3 text-sm",
    picked ? "border-accent text-accent" : "border-[var(--tag-border)] text-[var(--tag-fg)] hover:border-line-strong",
    picking && !picked && full ? "opacity-70" : undefined,
  );
  const body = (
    <>
      {bar ? (
        <span aria-hidden="true" data-tag-bar="" className="absolute inset-y-0 left-0 -z-10 bg-[var(--tag-bg)]" style={{ width: `${Math.max(2, share * 100)}%` }} />
      ) : null}
      <span className="min-w-0 flex-1 truncate">{tag}</span>
      <span className="numeral shrink-0 text-sm tabular-nums text-fg-2">{count.toLocaleString(locale)}</span>
    </>
  );
  return (
    <li className={cn("min-w-0", bar ? "col-span-full" : undefined)}>
      {picking ? (
        <button type="button" aria-pressed={picked} data-testid={`tags-select-btn-${tag}`} onClick={() => onPick(tag)} className={className} style={style}>
          {body}
        </button>
      ) : (
        <Link
          href={`/explore?tags=${encodeURIComponent(tag)}`}
          aria-label={b(`${tag}, 작품 ${count.toLocaleString(locale)}편`, `${tag}, ${count.toLocaleString(locale)} stories`)}
          className={className}
          style={style}
        >
          {body}
        </Link>
      )}
    </li>
  );
}
