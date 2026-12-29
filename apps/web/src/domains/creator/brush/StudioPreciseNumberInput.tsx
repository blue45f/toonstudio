import { useRef, useState, type KeyboardEvent } from "react";

import { cn } from "@/shared/lib/utils";

import { formatStudioPreciseNumber, normalizeStudioPreciseNumber } from "./studio-precise-number";

export interface StudioPreciseNumberInputProps {
  id?: string;
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  suffix?: string;
  disabled?: boolean;
  className?: string;
  touch?: boolean;
  /** 입력 중 범위 안의 값만 눈금에 비춘다. null이면 적용된 값으로 돌아간다. */
  onPreview?: (next: number | null) => void;
  onChange: (next: number) => void;
}

/** 빈칸이나 첫 자리에는 최솟값을 적용하지 않고, Enter 또는 초점 이동 때 한 번만 확정한다. */
export function StudioPreciseNumberInput({
  id,
  label,
  value,
  min,
  max,
  step = 1,
  suffix,
  disabled = false,
  className,
  touch = false,
  onPreview,
  onChange,
}: StudioPreciseNumberInputProps) {
  const [draft, setDraft] = useState<string | null>(null);
  const displayed = draft ?? formatStudioPreciseNumber(value, step);
  // Enter가 터치 키보드를 닫을 때 같은 이벤트 안에서 blur도 발생한다.
  const pending = useRef(false);
  const finish = (apply: boolean) => {
    if (!pending.current) return;
    pending.current = false;
    setDraft(null);
    onPreview?.(null);
    if (!apply || disabled || !draft) return;
    const parsed = Number(draft);
    if (!Number.isFinite(parsed)) return;
    const next = normalizeStudioPreciseNumber(parsed, min, max, step);
    if (next !== value) onChange(next);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Enter") {
      event.preventDefault();
      event.stopPropagation();
      finish(true);
      if (touch) event.currentTarget.blur();
      else event.currentTarget.select();
    } else if (event.key === "Escape" && pending.current) {
      // 첫 Esc는 입력만 취소한다. 한 번 더 누르면 상위 설정 창을 닫을 수 있다.
      event.preventDefault();
      event.stopPropagation();
      finish(false);
      event.currentTarget.select();
    }
  };

  return (
    <span className={cn("relative inline-flex shrink-0 items-center", className)}>
      <input
        id={id}
        type="number" role="spinbutton"
        inputMode={Number.isInteger(step) && min >= 0 ? "numeric" : "decimal"}
        enterKeyHint={touch ? "done" : undefined}
        min={min}
        max={max}
        step={step}
        value={displayed}
        disabled={disabled}
        aria-label={label}
        aria-valuetext={suffix && displayed ? `${displayed}${suffix}` : undefined}
        onFocus={(event) => event.currentTarget.select()}
        onChange={(event) => {
          const input = event.currentTarget;
          pending.current = true;
          setDraft(input.value);
          onPreview?.(input.value && input.validity.valid ? input.valueAsNumber : null);
        }}
        onBlur={() => finish(true)}
        onKeyDown={handleKeyDown}
        className={cn(
          "min-h-11 min-w-11 rounded-lg border border-line bg-card px-1.5 text-right font-bold tabular-nums text-fg",
          "outline-none focus:border-accent focus:ring-2 focus:ring-accent/25",
          "disabled:cursor-not-allowed disabled:opacity-45",
          touch ? "w-full text-base" : "w-14 text-sm",
          suffix && "pr-5 [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none",
        )}
      />
      {suffix ? (
        <span aria-hidden className="pointer-events-none absolute right-1 text-xs font-semibold text-fg-2">
          {suffix}
        </span>
      ) : null}
    </span>
  );
}
