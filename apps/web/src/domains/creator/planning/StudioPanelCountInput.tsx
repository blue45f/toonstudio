import { Minus, Plus } from "lucide-react";
import { useId, type Ref } from "react";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

interface Props {
  readonly inputRef?: Ref<HTMLInputElement>;
  readonly label: string;
  readonly count: string;
  readonly min: number;
  readonly max: number;
  readonly current: number;
  readonly onChange: (value: string) => void;
}

export function StudioPanelCountInput({ inputRef, label, count, min, max, current, onChange }: Props) {
  const bt = useBilingual("StudioPanelCountInput");
  const id = useId();
  const n = count === "" ? current : Number(count);
  const valid = count !== "" && Number.isSafeInteger(n) && n >= min && n <= max;
  const step = (delta: number) => onChange(String(Math.max(min, Math.min(max, Math.trunc(n) + delta))));
  const button = buttonClass({ variant: "outline", size: "icon", className: "size-11 shrink-0" });
  return <div className="min-w-0 space-y-1.5 text-sm">
    <label className="block font-semibold text-fg" htmlFor={id}>{label}</label>
    <div className="flex flex-wrap items-center gap-2">
      <div className="flex items-center gap-1">
        <button type="button" className={button} aria-label={bt("한 컷 줄이기", "One fewer panel")} disabled={n <= min} onClick={() => step(-1)}>
          <Minus size={16} aria-hidden="true" />
        </button>
        <input ref={inputRef} type="number" id={id} inputMode="numeric" min={min} max={max} step={1} value={count}
          aria-invalid={!valid} aria-describedby={`${id}-hint`} onChange={event => onChange(event.target.value)}
          className="min-h-11 w-20 rounded-lg border border-line-strong bg-panel px-1 text-center text-base font-semibold tabular-nums text-fg focus-visible:outline-2 focus-visible:outline-accent" />
        <button type="button" className={button} aria-label={bt("한 컷 늘리기", "One more panel")} disabled={n >= max} onClick={() => step(1)}>
          <Plus size={16} aria-hidden="true" />
        </button>
      </div>
      <span id={`${id}-hint`} className="text-xs text-fg-2" aria-live="polite">
        {valid ? bt(`${current}컷 → ${n}컷`, `${current} → ${n} panels`) : bt(`${min}~${max} 사이의 정수를 입력해 주세요.`, `Enter a whole number from ${min} to ${max}.`)}
      </span>
    </div>
  </div>;
}
