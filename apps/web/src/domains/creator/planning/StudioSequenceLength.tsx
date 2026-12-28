import { useState } from "react";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

const button = buttonClass({ variant: "outline", className: "min-h-11 min-w-11 h-auto whitespace-normal py-2" });

interface Props {
  readonly count: number;
  readonly maximum: number;
  readonly retained: number;
  readonly start: number;
  readonly onChange: (count: number) => void;
}

/** 숫자 입력 중에는 실제 저장 범위를 바꾸지 않는다. 적용한 뒤에도 뒷부분은 저장 전까지 되살릴 수 있다. */
export function StudioSequenceLength({ count, maximum, retained, start, onChange }: Props) {
  const t = useBilingual("StudioEpisodeSequence");
  const [value, setValue] = useState(String(count));
  const size = Number(value);
  const valid = Number.isSafeInteger(size) && size >= 1 && size <= maximum;
  const last = start + retained - 1;
  const hidden = retained - count;
  if (maximum <= 1) return null;
  return <div className="space-y-2">
    <details className="rounded-lg border border-line px-3">
      <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-2 font-semibold">
        {t("편수 조절", "Adjust episode count")}
        <span className="text-xs text-fg-2">{t(`현재 ${count}편`, `${count} episodes`)} ▾</span>
      </summary>
      <div className="space-y-2 pb-3">
        <div className="flex flex-wrap items-center gap-2">
          {[3, 5].filter(n => n <= maximum).map(n => <button key={n} type="button" className={button}
            aria-pressed={size === n} onClick={() => setValue(String(n))}>
            {t(`${n}편`, `${n} episodes`)}
          </button>)}
          <label className="flex items-center gap-2">
            {t("전체 편수", "Total episodes")}
            <input className="min-h-11 w-20 rounded-lg border border-line-strong bg-panel px-2 text-center text-base text-fg"
              type="number" inputMode="numeric" min={1} max={maximum} step={1} value={value} aria-invalid={!valid}
              onChange={event => setValue(event.target.value)} />
          </label>
          <button type="button" className={button} disabled={!valid || size === count} onClick={() => onChange(size)}>
            {t("편수 적용", "Apply count")}
          </button>
        </div>
        <p role="status" className="text-xs leading-5 text-fg-2">{!valid
          ? t(`1~${maximum} 사이의 정수를 적어 주세요.`, `Enter a whole number from 1 to ${maximum}.`)
          : size > retained
            ? t(`${last}화의 결말을 유지하고 그 뒤에 ${size - retained}편을 새로 짜요.`, `Keep episode ${last}’s ending and draft ${size - retained} more after it.`)
            : size < count
              ? t(`앞 ${size}편만 보여요. 뒤에 남은 ${retained - size}편은 저장 전에 다시 불러올 수 있어요.`, `Show the first ${size}. Restore the other ${retained - size} before saving.`)
              : size > count ? t("직접 고친 대본과 컷 수는 그대로 불러와요. 손대지 않은 도입은 앞 화의 결말과 이어져요.", "Restore your edits and panel targets. Untouched openings follow the previous ending.")
                : t("편수를 늘리거나 줄여도 앞에서 고친 대본과 컷 수는 그대로예요.", "Changing the count keeps your existing edits and panel targets.")}</p>
      </div>
    </details>
    {hidden > 0 && <div className="flex flex-wrap items-center gap-2">
      <p className="text-sm">{t(`뒤 ${hidden}편은 잠시 빼 뒀어요. 지금 저장하거나 복사하면 제외돼요.`,
        `The last ${hidden} drafts are set aside. Saving or copying now excludes them.`)}</p>
      <button type="button" className={button} onClick={() => onChange(retained)}>
        {t(`${retained}편으로 복원`, `Restore all ${retained} episodes`)}
      </button>
    </div>}
  </div>;
}
