import { Check } from "lucide-react";
import type { KeyboardEventHandler, Ref } from "react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { episodeDisplayTitle } from "./story-continuation";
import { initiallyFixed, sequenceBudgetRange, type SequenceBudget } from "./story-sequence-budget";

interface Props {
  readonly budget: SequenceBudget;
  readonly input: Ref<HTMLInputElement>;
  readonly id: string;
  readonly ko: boolean;
  readonly invalid: boolean;
  readonly onKeyDown: KeyboardEventHandler<HTMLElement>;
  readonly onChange: (next: SequenceBudget) => void;
}

export function StudioSequenceBudget({ budget, input, id, ko, invalid, onChange, onKeyDown }: Props) {
  const t = useBilingual("StudioEpisodeSequence");
  const { minimum, maximum, reserved, fixed, free, blocked } = sequenceBudgetRange(budget);
  const { episodes, byScript, total } = budget;
  const different = episodes.some(item => item.fixed !== initiallyFixed(item.row));
  const remaining = Number(total) - reserved;
  const showRemaining = !blocked && free.length > 0 && /^\d{1,5}$/u.test(total) && remaining >= 0;
  return <>
    <div className="flex min-w-0 flex-wrap items-center gap-2">
      <label htmlFor={id} className="font-semibold">
        {t(`${episodes.length}편 총 컷 수`, `Total panels for ${episodes.length} episodes`)}
      </label>
      <input id={id} ref={input} type="number" inputMode="numeric" step={1} min={minimum} max={maximum} onKeyDown={onKeyDown}
        className="min-h-11 w-28 rounded-lg border border-line-strong bg-panel px-3 text-base tabular-nums text-fg focus-visible:outline-accent"
        value={total} onChange={event => onChange({ ...budget, total: event.target.value })}
        aria-invalid={invalid} aria-describedby={invalid ? `${id}-hint ${id}-error` : `${id}-hint`} />
    </div>
    <p className="text-sm leading-6 text-fg-2" id={`${id}-hint`} aria-live="polite">
      {blocked ? t(`${blocked.row.number}화의 고정 컷 수를 확인하세요.`, `Review the locked count for episode ${blocked.row.number}.`)
        : !free.length ? t("나눠 받을 회차의 고정을 풀어 주세요.", "Unlock an episode to redistribute panels.")
        : t(`총 ${minimum}~${maximum}컷 · ${fixed}편 ${reserved}컷 고정`,
          `${minimum}–${maximum} total · ${reserved} panels locked across ${fixed} episodes`)}
      {showRemaining && t(` · 나머지 ${free.length}편에 ${remaining}컷`, ` · ${remaining} panels for ${free.length} episodes`)}
    </p>
    <fieldset className="flex min-w-0 flex-wrap gap-x-4">
      <legend className="sr-only">{t("나누는 기준", "Distribution method")}</legend>
      {[true, false].map(useScript => <label key={String(useScript)} className="relative inline-flex min-h-11 min-w-11 cursor-pointer items-center gap-2 rounded-lg focus-within:outline-2 focus-within:outline-accent">
        <input type="radio" className="absolute inset-0 h-full w-full cursor-pointer opacity-0" name={`${id}-method`}
          checked={byScript === useScript} onKeyDown={onKeyDown}
          onChange={() => onChange({ ...budget, byScript: useScript })} />
        <span aria-hidden="true" className="flex size-5 shrink-0 items-center justify-center rounded-full border border-line-strong">
          {byScript === useScript && <span className="size-3 rounded-full bg-fg" />}
        </span>
        {useScript ? t("대본에 맞춰", "Use scripts") : t("지금 분량 비율 유지", "Keep current proportions")}
      </label>)}
    </fieldset>
    <p className="text-sm leading-6 text-fg-2">
      {byScript
        ? t("대사와 지문이 길거나 동작과 반전이 많은 화에 컷을 더 배정해요.", "Longer lines, action and reveals get more panels.")
        : t("장면마다 필요한 컷을 남기고 지금의 컷 수 비율에 맞춰요.", "Keep enough panels for every scene and follow the current proportions.")}
      {" "}{t("직접 고친 분량과 불러온 기획은 기본으로 고정해요.", "Edited counts and imported plans start locked.")}
    </p>
    <fieldset className="min-w-0">
      <legend className="font-semibold">{t("컷 수를 고정할 회차", "Lock panel counts")}</legend>
      {(fixed > 1 || different) && <div className="flex flex-wrap gap-x-3">
        {fixed > 1 && <button type="button" onKeyDown={onKeyDown} className="min-h-11 min-w-11 text-sm underline underline-offset-4"
          onClick={() => onChange({ ...budget, episodes: episodes.map(item => ({ ...item, fixed: false })) })}>
          {t("고정 모두 풀기", "Unlock all")}
        </button>}
        {different && <button type="button" onKeyDown={onKeyDown} className="min-h-11 min-w-11 text-sm underline underline-offset-4"
          onClick={() => onChange({ ...budget, episodes: episodes.map(item => ({ ...item, fixed: initiallyFixed(item.row) })) })}>
          {t("처음 고정으로 복원", "Restore initial locks")}
        </button>}
      </div>}
      <div className="max-h-60 overflow-y-auto divide-y divide-line border-y border-line">
        {episodes.map(({ row, minimum: floor, fixed: keep }, index) => <label key={row.number}
          className="relative flex min-h-[45px] min-w-11 cursor-pointer flex-wrap items-center gap-x-2 rounded-md p-1 tabular-nums focus-within:outline-2 focus-within:-outline-offset-2 focus-within:outline-accent">
          {/* divide-y의 1px 테두리를 제외해도 실제 체크박스 조작 영역은 44px 이상이어야 한다. */}
          <input type="checkbox" className="absolute inset-0 h-full min-h-[44px] w-full cursor-pointer opacity-0" checked={keep}
            aria-label={t(`${row.number}화 컷 수 고정`, `Lock episode ${row.number}`)} onKeyDown={onKeyDown}
            onChange={() => onChange({ ...budget, episodes: episodes.map((item, i) => i === index ? { ...item, fixed: !keep } : item) })} />
          <span aria-hidden="true" className="flex size-5 shrink-0 items-center justify-center rounded border border-line-strong">
            {keep && <Check className="size-4" />}
          </span>
          <span className="min-w-0 flex-1 truncate" title={row.draft.title}>{row.draft.title.trim()
            ? episodeDisplayTitle({ title: row.draft.title, episodeNumber: row.number }, ko)
            : t(`${row.number}화`, `Episode ${row.number}`)}</span>
          <span className="ml-auto text-sm text-fg-2">{t(`${row.count || "–"}컷 · 최소 ${floor}컷`, `${row.count || "–"} panels · min ${floor}`)}</span>
        </label>)}
      </div>
    </fieldset>
  </>;
}
