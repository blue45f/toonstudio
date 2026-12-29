import { useMemo, useRef, useState } from "react";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import type { StoryDirection } from "./story-continuation";
import { previewEpisodeReply, sequenceEntryIssue, type SequenceEntry } from "./story-episode-sequence";

interface Props {
  readonly row: SequenceEntry;
  readonly rows: readonly SequenceEntry[];
  readonly index: number;
  readonly ko: boolean;
  readonly lead: string;
  readonly open: boolean;
  readonly onOpen: (open: boolean) => void;
  readonly onChoose: (entry: SequenceEntry) => void;
}

const base = "min-h-11 min-w-11 h-auto whitespace-normal py-2";
const choice = buttonClass({ variant: "outline", className: `${base} aria-pressed:bg-accent-soft aria-pressed:border-accent aria-pressed:font-bold` });
const quiet = buttonClass({ variant: "quiet", className: base });

export function StudioEpisodeAlternative({ row, rows, index, ko, lead, open, onOpen, onChoose }: Props) {
  const t = useBilingual("StudioEpisodeAlternative");
  const [direction, setDirection] = useState<StoryDirection>("clue");
  const toggle = useRef<HTMLButtonElement>(null);
  const directions = {
    clue: t("단서 추적", "Follow a clue"),
    relationship: t("마음의 변화", "A change of heart"),
    reversal: t("반전", "Twist"),
  };
  const candidate = useMemo(() => {
    if (!open) return null;
    const neighbors = rows.slice(Math.max(index - 1, 0), index + 2);
    return previewEpisodeReply(row, direction, ko, lead, neighbors);
  }, [row, rows, index, direction, ko, lead, open]);
  const issue = candidate && sequenceEntryIssue(candidate, ko);
  const restore = useMemo(() => !open && row.reply?.original !== undefined
    ? previewEpisodeReply(row, "restore", ko, lead) : null, [row, ko, lead, open]);
  const finish = (entry: SequenceEntry | null) => {
    if (entry) onChoose(entry);
    onOpen(false);
    toggle.current?.focus();
  };
  const insertion = candidate?.reply?.original === "" && !row.reply;
  const number = row.number;

  return <div className="min-w-0 space-y-2 text-sm leading-6 text-fg [overflow-wrap:anywhere] [word-break:keep-all]">
    <div className="flex flex-wrap gap-2">
      <button ref={toggle} type="button" className={choice} aria-expanded={open} onClick={() => onOpen(!open)}>
        {open ? t("전개 비교 접기", "Close comparison") : t(`${number}화 다른 전개 보기`, `Explore alternatives for episode ${number}`)}
      </button>
      {restore && <button type="button" className={quiet} onClick={() => finish(restore)}>
        {t("전개 변경 취소", "Undo story change")}
      </button>}
    </div>
    {open && <section aria-label={t(`${number}화 전개 비교`, `Compare episode ${number}`)}
      className="min-w-0 space-y-3 border-s-2 border-accent ps-3">
      <p>{t("사건 뒤에 인물이 어떻게 반응할지 골라 보세요. 도입과 결말, 목표 컷 수는 그대로예요.",
        "Choose how the character reacts. The opening, ending and panel target stay the same.")}</p>
      <div className="flex flex-wrap gap-2" role="group" aria-label={t("전개 방향", "Story direction")}>
        {(["clue", "relationship", "reversal"] as const).map(key =>
          <button key={key} type="button" className={choice} aria-pressed={direction === key}
            onClick={() => setDirection(key)}>{directions[key]}</button>)}
      </div>
      {candidate?.reply ? <>
        {insertion ? <p>{t("직접 쓴 문장을 남기고 두 번째 장면 끝에 덧붙여요.",
          "Your writing stays intact. The new lines will follow the end of scene two.")}</p> : <>
          <h5 className="font-semibold">{t("현재 대본", "Current lines")}</h5>
          <p className="whitespace-pre-wrap font-serif">{row.reply?.text}</p>
        </>}
        <h5 className="font-semibold">{t("제안한 행동과 대사", "Proposed action and dialogue")}</h5>
        <p aria-live="polite" className="whitespace-pre-wrap font-serif">{candidate.reply.text}</p>
        {issue && <p role="alert">{issue}</p>}
      </> : <p role="status">{t("대본을 그대로 뒀어요. 장면 구분과 대본 길이를 확인하거나 다른 방향을 골라 주세요.",
        "Your script is unchanged. Check its length and scene headings, or try another direction.")}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="button" className={buttonClass({ className: base })} disabled={!candidate || Boolean(issue)}
          onClick={() => finish(candidate)}>
          {t(`${number}화에 적용`, `Apply to episode ${number}`)}
        </button>
        <button type="button" className={quiet} onClick={() => finish(null)}>{t("기존 대본 유지", "Keep current script")}</button>
      </div>
    </section>}
  </div>;
}
