import { useId, useLayoutEffect, useRef, useState, type KeyboardEventHandler } from "react";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { previewSequenceTargets, type SequenceEntry } from "./story-episode-sequence";
import { createSequenceBudget, previewSequenceBudget, type SequenceBudget } from "./story-sequence-budget";
import { StudioSequenceBudget } from "./StudioSequenceBudget";

const action = buttonClass({ variant: "outline", className: "min-h-11 min-w-11 h-auto whitespace-normal py-2" });
type Targets = ReturnType<typeof previewSequenceTargets>;
interface Props {
  readonly rows: readonly SequenceEntry[];
  readonly count: number;
  readonly ko: boolean;
  readonly open: boolean;
  readonly onOpen: (open: boolean) => void;
  readonly onChange: (rows: readonly SequenceEntry[]) => void;
}

export function StudioSequenceTargets({ rows, count, ko, open, onOpen, onChange }: Props) {
  const t = useBilingual("StudioEpisodeSequence");
  const id = useId();
  const [text, setText] = useState("");
  const [budget, setBudget] = useState<SequenceBudget | null>(null);
  const dividing = budget !== null;
  const [proposal, setProposal] = useState<Targets | null>(null);
  const [undo, setUndo] = useState<{ before: readonly SequenceEntry[]; after: readonly SequenceEntry[] } | null>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const total = useRef<HTMLInputElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const divide = useRef<HTMLButtonElement>(null);
  const opened = useRef(false);
  // 목록을 고친 뒤에는 예전 분량을 다시 덮어쓸 수 없다.
  if (undo && undo.after !== rows) setUndo(null);
  useLayoutEffect(() => {
    if (open) {
      const field = dividing ? total.current : input.current;
      field?.focus();
      field?.select();
    } else if (opened.current) (dividing ? divide : trigger).current?.focus();
    opened.current = open;
  }, [open, dividing]);

  if (!open) return <div className="flex flex-wrap items-center gap-2">
    <button type="button" className={action} ref={trigger} onClick={() => {
      setBudget(null);
      setText(rows.slice(0, count).map(row => row.count || "-").join(", "));
      setProposal(null);
      onOpen(true);
    }}>{t("여러 화 컷 수 한 번에 입력", "Enter panel counts together")}</button>
    <button type="button" className={action} ref={divide} onClick={() => {
      setBudget(createSequenceBudget(rows.slice(0, count)));
      setProposal(null);
      onOpen(true);
    }}>{t("총 컷 수로 나누기", "Distribute a total")}</button>
    {undo?.after === rows && <button type="button" className={action} onClick={() => {
      onChange(undo.before);
      setUndo(null);
      (dividing ? divide : trigger).current?.focus();
    }}>{t("컷 수 일괄 변경 취소", "Undo panel count changes")}</button>}
  </div>;

  const first = rows[0]?.number;
  const last = rows[count - 1]?.number;
  const cancelOnEscape: KeyboardEventHandler<HTMLElement> = event => {
    if (event.key !== "Escape" || event.nativeEvent.isComposing) return;
    event.preventDefault();
    event.stopPropagation();
    onOpen(false);
  };
  return <div role="group" aria-label={t("여러 화 컷 수 입력", "Panel counts by episode")} className="min-w-0 space-y-3">
    {budget ? <StudioSequenceBudget budget={budget} ko={ko} id={id} input={total} invalid={proposal?.ok === false}
      onKeyDown={cancelOnEscape} onChange={next => { setBudget(next); setProposal(null); }} /> : <>
      <label htmlFor={id} className="block font-semibold">
        {t(`${first}~${last}화 목표 컷 수`, `Panel targets for episodes ${first}–${last}`)}
      </label>
      <p id={`${id}-hint`} className="text-sm leading-6 text-fg-2">
        {t(`앞에서부터 ${count}개를 쉼표나 줄바꿈으로 나누세요. 표에서 한 줄이나 한 열을 붙여 넣어도 돼요. 그대로 둘 화에는 ‘-’를 적으세요.`,
          `Enter ${count} counts in order, separated by commas or new lines. Paste a row or column from a spreadsheet. Use - to keep a target.`)}
      </p>
      <textarea id={id} ref={input} rows={Math.max(3, text.split("\n", 6).length)} spellCheck={false}
        aria-invalid={proposal?.ok === false} onKeyDown={cancelOnEscape}
        aria-describedby={proposal?.ok === false ? `${id}-hint ${id}-error` : `${id}-hint`}
        value={text} onChange={event => { setText(event.target.value); setProposal(null); }}
        className="block min-h-20 w-full min-w-0 rounded-lg border border-line-strong bg-panel p-3 text-base tabular-nums text-fg focus-visible:outline-2 focus-visible:outline-accent" />
    </>}
    {proposal && !proposal.ok && <p id={`${id}-error`} role="alert" className="text-fg">{proposal.message}</p>}
    {proposal?.ok && <div className="space-y-2">
      <p role="status" className="font-semibold">{proposal.changes.length
        ? t(`${proposal.changes.length}편 변경 예정 · 총 ${proposal.total}컷`, `${proposal.changes.length} episodes will change · ${proposal.total} panels total`)
        : t("바뀔 컷 수가 없어요.", "All targets are unchanged.")}</p>
      {proposal.changes.length > 0 && <ol aria-label={t("컷 수 변경 미리보기", "Panel count changes")}
        tabIndex={proposal.changes.length > 7 ? 0 : undefined}
        className="max-h-56 space-y-1 overflow-y-auto border-y border-line py-2 tabular-nums">
        {proposal.changes.map(({ number, before, after }) => <li key={number}>
          {t(`${number}화 · ${before ? before + "컷" : "미정"} → ${after}컷`,
            `Episode ${number} · ${before || "unset"} → ${after} panels`)}
        </li>)}
      </ol>}
    </div>}
    <div className="flex flex-wrap gap-2">
      {proposal?.ok && proposal.changes.length > 0
        ? <button type="button" className={action} onKeyDown={cancelOnEscape} onClick={() => {
          setUndo({ before: rows, after: proposal.rows });
          onChange(proposal.rows);
        }}>{t("목차에 반영", "Apply to outline")}</button>
        : <button type="button" className={action} onKeyDown={cancelOnEscape} disabled={!(budget?.total ?? text).trim()} onClick={() => {
          const result = budget ? previewSequenceBudget(rows, count, budget, ko) : previewSequenceTargets(rows, count, text, ko);
          setProposal(result);
          if (!result.ok) {
            if (result.selection) input.current?.setSelectionRange(result.selection.start, result.selection.end);
            (budget ? total : input).current?.focus();
          }
        }}>{t("바뀔 컷 수 확인", "Preview count changes")}</button>}
      <button type="button" className={action} onKeyDown={cancelOnEscape} onClick={() => onOpen(false)}>{t("입력 취소", "Cancel input")}</button>
    </div>
    <p className="text-xs leading-5 text-fg-2">{t("목차에만 반영해요. 대본과 기존 컷은 그대로예요.",
      "Only the outline changes. Scripts and existing panels stay intact.")}</p>
  </div>;
}
