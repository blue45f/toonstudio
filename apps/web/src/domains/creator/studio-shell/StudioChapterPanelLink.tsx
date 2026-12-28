import { useId, useState } from "react";

import { buttonClass } from "@/shared/components/ui/button-utils";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import type { StudioStoryChapter } from "../planning/story-adaptation";
import { panelSourceForChapter } from "../planning/story-panel-source";
import type { StudioStoryBeat } from "../planning/storyboard-planner";

type Panels = readonly StudioStoryBeat[];
type Props = {
  readonly chapter: StudioStoryChapter;
  readonly beats: Panels;
  readonly available: readonly number[];
  readonly onReplace: (beats: Panels) => boolean;
};

const field = "mt-1 block min-h-11 w-full min-w-0 rounded-lg border border-line-strong bg-panel px-2 text-sm text-fg";

/** 순서와 내용은 유지하고 작가가 확인한 연속 구간만 대본 회차에 연결한다. */
export function StudioChapterPanelLink({ chapter, beats, available, onReplace }: Props) {
  const t = useBilingual("StudioChapterPanelLink");
  const id = useId();
  const [range, setRange] = useState<{ start: number; end?: number; source: Panels } | null>(null);
  const [undo, setUndo] = useState<{ before: Panels; after: Panels; count: number } | null>(null);
  const [error, setError] = useState(false);
  const previous = undo && JSON.stringify(undo.after) === JSON.stringify(beats) ? undo : null;
  if (!available.length && !previous) return null;

  const changed = Boolean(range && range.source !== beats && JSON.stringify(range.source) !== JSON.stringify(beats));
  const start = range && available.includes(range.start) ? range.start : available[0] ?? -1;
  const endings: number[] = [];
  for (const index of available) {
    if (index < start) continue;
    if (index !== start + endings.length) break;
    endings.push(index);
  }
  const end = range?.start === start && range.end !== undefined && endings.includes(range.end)
    ? range.end : endings.at(-1) ?? -1;
  const count = end - start + 1;
  const options = (indices: readonly number[]) => indices.map(index => (
    <option value={index} key={index}>{t(`${index + 1}컷`, `Panel ${index + 1}`)}</option>
  ));
  const apply = (restore: boolean) => {
    const next = restore ? previous?.before : beats.map((beat, index) => index >= start && index <= end
      ? { ...beat, ...panelSourceForChapter(chapter) } : beat);
    if (!next || !onReplace(next)) { setError(true); return; }
    setUndo(restore ? null : { before: beats, after: next, count });
    setRange(null);
    setError(false);
  };

  return <details className="mt-2 rounded-xl border border-line bg-panel/40 text-sm text-fg [overflow-wrap:anywhere] [word-break:keep-all]" data-studio-link-panels>
    <summary className="min-h-11 cursor-pointer px-3 py-3 font-semibold">
      {available.length ? t(`회차에 연결할 수 있는 컷 ${available.length}개`, `${available.length} panels available to link`)
        : t("컷 연결 확인", "Review linked panels")}
    </summary>
    <div className="space-y-2 border-t border-line p-3">
      {previous && <div className="flex flex-wrap items-center gap-2">
        <p role="status">{t(`${previous.count}컷을 연결했어요.`, `Linked ${previous.count} panels.`)}</p>
        <button type="button" className={buttonClass({ variant: "outline", className: "min-h-11" })}
          onClick={() => apply(true)}>{t("컷 연결 취소", "Undo linking")}</button>
      </div>}
      {changed ? <button type="button" className={buttonClass({ variant: "outline", className: "min-h-11 whitespace-normal" })}
        onClick={() => setRange(null)}>{t("컷 계획이 바뀌었어요. 구간 다시 선택", "Panels changed. Select a range again")}</button> : available.length > 0 && <>
        <p>{t(`기존 컷이 ‘${chapter.title || "이 회차"}’에 속한다면 구간을 고르세요. 컷 순서와 내용은 그대로예요.`,
          `Choose existing panels that belong to “${chapter.title || "this chapter"}”. Their order and content stay the same.`)}</p>
        <div className="grid min-w-0 gap-2 sm:grid-cols-2">
          <div className="min-w-0">
            <label htmlFor={`${id}-start`}>{t("시작 컷", "First panel")}</label>
            <select id={`${id}-start`} aria-describedby={`${id}-from`} className={field} value={start}
              onChange={event => setRange({ start: Number(event.target.value), source: beats })}>{options(available)}</select>
            <p id={`${id}-from`} className="mt-1 whitespace-pre-line text-fg-2">{beats[start]?.summary || beats[start]?.dialogue}</p>
          </div>
          <div className="min-w-0">
            <label htmlFor={`${id}-end`}>{t("마지막 컷", "Last panel")}</label>
            <select id={`${id}-end`} aria-describedby={`${id}-to`} className={field} value={end}
              onChange={event => setRange({ start, end: Number(event.target.value), source: beats })}>{options(endings)}</select>
            <p id={`${id}-to`} className="mt-1 whitespace-pre-line text-fg-2">{beats[end]?.summary || beats[end]?.dialogue}</p>
          </div>
        </div>
        <button type="button" className={buttonClass({ variant: "outline", className: "min-h-11" })}
          onClick={() => apply(false)}>{t(`이 회차에 ${count}컷 연결`, `Link ${count} panels to this chapter`)}</button>
      </>}
      {error && <p role="alert" className="text-bad">{t("연결을 저장하지 못했어요. 다른 탭의 변경이나 저장 공간을 확인하세요.", "Could not save. Check other tabs or available storage.")}</p>}
    </div>
  </details>;
}
