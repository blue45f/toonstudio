import { useId, useLayoutEffect, useRef } from "react";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { episodeDisplayTitle } from "./story-continuation";
import type { SequenceEntry } from "./story-episode-sequence";
import { MAX_STORY_PANELS, minimumPanelCount } from "./story-panel-count";

interface Props {
  readonly rows: readonly SequenceEntry[];
  readonly issues: readonly string[];
  readonly ko: boolean;
  readonly index: number;
  readonly onSelect: (index: number, focusEditor?: boolean) => void;
  readonly onCount: (index: number, count: string) => void;
}

export function StudioSequenceOutline({ rows, issues, ko, index, onSelect, onCount }: Props) {
  const t = useBilingual("StudioEpisodeSequence");
  const list = useRef<HTMLOListElement>(null);
  const active = useRef<HTMLLIElement>(null);
  const id = useId();
  const long = rows.length > 5;
  const titles = rows.map(row => row.draft.title.trim()
    ? episodeDisplayTitle({ episodeNumber: row.number, title: row.draft.title }, ko)
    : t(`${row.number}화 제목 없음`, `Untitled episode ${row.number}`));

  // 키보드로 회차를 고를 때 페이지와 입력 초점은 그대로 두고 목차 안에서만 옮긴다.
  useLayoutEffect(() => {
    if (!long || !list.current || !active.current) return;
    const bounds = list.current.getBoundingClientRect();
    const row = active.current.getBoundingClientRect();
    if (row.top < bounds.top) list.current.scrollTop += row.top - bounds.top - 4;
    else if (row.bottom > bounds.bottom) list.current.scrollTop += row.bottom - bounds.bottom + 4;
  }, [index, long, rows.length]);

  return <div className="min-w-0 space-y-2">
    {long && <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-end gap-2">
      <label className="min-w-0 font-semibold">
        {t("편집할 회차", "Episode to edit")}
        <select className="mt-1 block min-h-11 w-full min-w-0 truncate rounded-lg border border-line-strong bg-panel px-2 text-base font-normal text-fg sm:text-sm"
          value={rows[index]?.number} onChange={event => onSelect(event.currentTarget.selectedIndex, false)}>
          {rows.map((row, i) => <option key={row.number} value={row.number}>{titles[i]}</option>)}
        </select>
      </label>
      <button type="button" className={buttonClass({ variant: "outline", className: "min-h-11" })}
        onClick={() => onSelect(index, true)}>{t("대본 보기", "View script")}</button>
    </div>}
    <ol ref={list} aria-label={t("회차별 전개", "Episode outline")}
      className={`min-w-0 divide-y divide-line border-y border-line p-1 ${long ? "max-h-80 overflow-y-auto" : ""}`}>
      {rows.map((row, i) => {
        const min = Math.max(1, minimumPanelCount(row.analysis.beats));
        const count = Number(row.count);
        const issue = issues[i];
        const issueId = `${id}-issue-${row.number}`;
        return <li key={row.number} ref={i === index ? active : undefined}
          className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 py-1">
          <button type="button" aria-pressed={i === index} onClick={() => onSelect(i)}
            aria-label={t(`${row.number}화 편집`, `Edit episode ${row.number}`)}
            aria-describedby={issue ? issueId : undefined}
            className="min-h-11 min-w-0 rounded-md border-s-2 border-transparent px-2 py-1.5 text-start focus-visible:outline-2 focus-visible:outline-accent aria-pressed:border-accent aria-pressed:bg-accent-soft">
            <span className="block truncate font-semibold">{titles[i]}</span>
            <span className="line-clamp-2 text-xs leading-5 text-fg-2">{row.summary}</span>
          </button>
          <label className="flex items-center gap-1 text-xs text-fg-2">
            <input type="number" inputMode="numeric" min={min} max={MAX_STORY_PANELS} step={1}
              aria-label={t(`${row.number}화 목표 컷 수`, `Target panels for episode ${row.number}`)}
              aria-invalid={!Number.isSafeInteger(count) || count < min || count > MAX_STORY_PANELS}
              aria-describedby={issue ? issueId : undefined}
              className="min-h-11 w-20 rounded-lg border border-line-strong bg-panel px-1 text-center text-base tabular-nums text-fg focus-visible:outline-2 focus-visible:outline-accent aria-invalid:border-bad"
              value={row.count} onChange={event => onCount(i, event.target.value)} />
            {t("컷", "panels")}
          </label>
          {issue && <p id={issueId} className="col-span-2 px-2 py-1 text-xs leading-5 text-fg">{issue}</p>}
        </li>;
      })}
    </ol>
  </div>;
}
