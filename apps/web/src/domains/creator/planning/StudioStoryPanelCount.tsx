import { useMemo, useState, type Ref } from "react";

import { buttonClass } from "@/shared/components/ui/button-utils";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useI18n } from "@/shared/lib/i18n";
import { StudioPanelCountInput } from "./StudioPanelCountInput";
import { joinedPanelNumbers, MAX_STORY_PANELS, minimumPanelCount, panelNumberRanges, previewStoryPanelCount, replaceChapterPanels, selectChapterPanels, type StoryPanelPreview } from "./story-panel-count";
import type { StudioStoryBeat } from "./storyboard-planner";

export function StudioStoryPanelCount({ inputRef, beats, count, onChange, preview, label, segments }: {
  readonly inputRef?: Ref<HTMLInputElement>;
  readonly beats: readonly StudioStoryBeat[];
  readonly count: string;
  readonly onChange: (value: string) => void;
  readonly preview: StoryPanelPreview | null;
  readonly label: string;
  readonly segments?: ReadonlyMap<string, number>;
}) {
  const bt = useBilingual("StudioStoryPanelCount");
  const min = minimumPanelCount(beats, segments);
  const max = Math.max(MAX_STORY_PANELS, beats.length);
  const changed = preview && preview.beats.length !== beats.length;
  const removed = preview && panelNumberRanges(preview.removed);
  return <div className="min-w-0 space-y-2 [word-break:keep-all]">
    <StudioPanelCountInput inputRef={inputRef} label={label} current={beats.length} min={min} max={max} count={count} onChange={onChange} />
    <p className="text-xs leading-relaxed text-fg-2">
      {bt(`늘리면 반응 컷을 넣어요. 줄이면 손대지 않은 반응 컷부터 빼고, 같은 장면의 지문과 대사를 순서대로 묶어요. 최소 ${min}컷을 남겨요.`,
        `Add silent reactions, or remove untouched suggestions first and combine action and dialogue within each scene. Keep at least ${min} panels.`)}
    </p>
    {!preview && Number(count) >= min && Number(count) <= max && Number.isInteger(Number(count)) &&
      <p role="alert" className="text-sm text-bad">{bt("한 컷에 글이 너무 많아요. 컷 수를 늘려 주세요.", "There is too much text for a panel. Increase the count.")}</p>}
    {removed && <p className="text-sm font-semibold text-fg [overflow-wrap:anywhere]">
      {bt(`${removed}컷 반응 정리`, `Remove reactions ${removed}`)}
    </p>}
    {changed && <ol aria-label={bt("컷 조절 미리보기", "Panel adjustment preview")}
      className="max-h-64 space-y-2 overflow-y-auto rounded-lg border border-line p-3 text-sm text-fg [overflow-wrap:anywhere] focus-visible:outline-2 focus-visible:outline-accent">
      {preview.beats.map((beat, i) => {
        const origin = preview.origins[i];
        if (!origin) return null;
        const { first, last, inserted } = origin;
        const merged = last !== first && joinedPanelNumbers(first, last, preview.removed);
        return <li key={beat.id} className="grid grid-cols-[auto_minmax(0,1fr)] gap-3">
          <b className="text-fg-2 tabular-nums">{i + 1}</b>
          <div>
            {inserted ? <strong className="me-2 text-xs">{bt("반응 컷 추가", "New reaction")}</strong> :
              merged && <strong className="me-2 text-xs">{bt(`${merged}컷 합침`, `Merged ${merged}`)}</strong>}
            <span className="whitespace-pre-line">{beat.summary}</span>
            {beat.dialogue && !beat.dialogue.split("\n").every(line => beat.summary.includes(line)) &&
              <p className="whitespace-pre-line text-fg-2">{beat.dialogue}</p>}
          </div>
        </li>;
      })}
    </ol>}
  </div>;
}

type Change = { readonly before: readonly StudioStoryBeat[]; readonly after: readonly StudioStoryBeat[] };
type PanelTarget = { readonly value: string; readonly source: readonly StudioStoryBeat[] };

export function StudioCurrentPanelCount({ beats, chapterId, chapterTitle, onReplace }: {
  readonly beats: readonly StudioStoryBeat[];
  readonly chapterId: string;
  readonly chapterTitle: string;
  readonly onReplace: (beats: readonly StudioStoryBeat[]) => boolean;
}) {
  const bt = useBilingual("StudioCurrentPanelCount");
  const ko = useI18n(state => state.lang).startsWith("ko");
  const [entry, setEntry] = useState<PanelTarget | null>(null);
  const [undo, setUndo] = useState<Change | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [wholeProject, setWholeProject] = useState(false);
  const { beats: chapter, segments } = useMemo(() => selectChapterPanels(beats, chapterId), [beats, chapterId]);
  const chooseScope = chapter.length > 0 && chapter.length !== beats.length;
  const chapterOnly = chooseScope && !wholeProject;
  const selected = chapterOnly ? chapter : beats;
  const boundaries = chapterOnly ? segments : undefined;
  // 현재 화의 컷이 사라져도 입력한 목표가 작품 전체에 적용되지 않도록, 미리 본 계획을 함께 기억한다.
  const source = entry?.source;
  const stale = useMemo(() => source && source !== beats && JSON.stringify(source) !== JSON.stringify(beats), [source, beats]);
  const target = entry?.value ?? String(selected.length);
  const preview = useMemo(() => stale ? null : previewStoryPanelCount(selected, Number(target), ko, { segments: boundaries }),
    [selected, target, ko, boundaries, stale]);
  const canUndo = useMemo(() => undo && JSON.stringify(beats) === JSON.stringify(undo.after), [beats, undo]);
  const changeScope = (whole: boolean) => {
    setWholeProject(whole);
    setEntry(null);
    setNotice("");
    setError("");
  };
  const label = bt("현재 컷 계획 조절", "Adjust current panel plan");
  const panel = "mt-2 space-y-3 rounded-xl border border-line-strong bg-card p-3 sm:p-4";
  if (stale) return <section aria-label={label} className={panel}>
    <p role="alert" className="text-sm leading-6 text-fg [word-break:keep-all]">
      {chapter.length === 0 && source?.some(beat => beat.sourceChapterId === chapterId)
        ? bt("현재 회차에 남은 컷이 없어요. 입력한 목표는 다른 회차에 적용하지 않았어요.",
          "This episode no longer has panels. Your target was not applied to other episodes.")
        : bt("편집하는 동안 컷 계획이 바뀌었어요. 새 계획을 확인한 뒤 목표 컷 수를 다시 입력해 주세요.",
          "The panel plan changed while you were editing. Review it and enter your target again.")}
    </p>
    <button type="button" className={buttonClass({ variant: "outline", className: "min-h-11" })} onClick={() => changeScope(false)}>
      {bt("바뀐 컷 계획 확인", "Review updated plan")}
    </button>
  </section>;
  const replace = (next: readonly StudioStoryBeat[], undoing: boolean) => {
    if (!onReplace(next)) {
      setError(bt("저장하지 못했어요. 다른 탭에서 바뀐 내용이나 저장 공간을 확인해 주세요.", "Not saved. Check edits in another tab or your storage."));
      return;
    }
    setUndo(undoing ? null : { before: beats, after: next });
    setError("");
    setEntry(null);
    setNotice(undoing ? bt("조절 전 컷 계획으로 돌아왔어요.", "Restored the previous plan.") :
      chapterOnly ? bt(`현재 회차를 ${target}컷으로 조절했어요. 작품 전체는 ${next.length}컷이에요.`, `This chapter now has ${target} panels, ${next.length} in the project.`) : bt(`컷 계획을 ${next.length}컷으로 저장했어요.`, `Saved a ${next.length}-panel plan.`));
  };
  return <section aria-label={label} className={panel}>
    {!chapter.length && <p className="text-sm text-fg">{bt("현재 회차에 연결된 컷이 없어 작품 전체를 조절해요.",
      "This episode has no linked panels. Adjustments apply to the entire project.")}</p>}
    {chooseScope && <label className="block text-sm font-semibold text-fg">
      {bt("조절할 범위", "Adjust panels in")}
      <select value={wholeProject ? "project" : "chapter"} className="mt-1 block min-h-11 w-full min-w-0 rounded-lg border border-line-strong bg-panel px-2"
        onChange={event => changeScope(event.target.value === "project")}>
        <option value="chapter">{bt(`현재 회차 · ${chapterTitle} (${chapter.length}컷)`, `Current chapter · ${chapterTitle} (${chapter.length} panels)`)}</option>
        <option value="project">{bt(`작품 전체 (${beats.length}컷)`, `Entire project (${beats.length} panels)`)}</option>
      </select>
    </label>}
    <StudioStoryPanelCount label={bt("현재 계획의 목표 컷 수", "Target panels for the current plan")}
      beats={selected} count={target} preview={preview} segments={boundaries}
      onChange={value => { setEntry({ value, source: beats }); setError(""); setNotice(""); }} />
    {boundaries && new Set(boundaries.values()).size > 1 && <p className="text-xs leading-relaxed text-fg-2 [word-break:keep-all]">
      {bt("사이에 다른 컷이 있어요. 대사 순서를 지키기 위해 이어진 컷끼리만 합쳐요.", "Other panels sit between these scenes. Only consecutive panels can be merged so dialogue stays in order.")}
    </p>}
    <p className="text-xs text-fg-2">{bt("작품의 컷 계획만 바뀌어요. 회차 대본과 그려 둔 원고는 유지돼요.", "Only the project panel plan changes. Scripts and artwork stay intact.")}</p>
    <div className="flex flex-wrap gap-2">
      <button type="button" className={buttonClass({ className: "min-h-11" })} disabled={!preview || selected.length === preview.beats.length}
        onClick={() => { if (preview) replace(chapterOnly ? replaceChapterPanels(beats, chapterId, preview) : preview.beats, false); }}>{bt("컷 수 적용", "Apply panel count")}</button>
      {undo && canUndo && <button type="button" className={buttonClass({ variant: "outline", className: "min-h-11" })}
        onClick={() => replace(undo.before, true)}>{bt("컷 수 조절 취소", "Undo panel adjustment")}</button>}
    </div>
    {notice && <p role="status" className="text-sm text-fg">{notice}</p>}
    {error && <p role="alert" className="text-sm text-bad">{error}</p>}
  </section>;
}
