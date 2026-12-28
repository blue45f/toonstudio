import { useId, useState } from "react";

import { STUDIO_FOCUS_RING } from "../studio-panel-ui";
import { useStudioVrmBilingual } from "./studio-vrm-i18n";

import { isImeKeyboardEvent } from "@/shared/lib/palette-ime-guard";
import { cn } from "@/shared/lib/utils";

const AXIS_LABELS = ["X", "Y", "Z"] as const;
const DECIMAL_DRAFT_PATTERN = /^-?(?:\d+(?:[.,]\d*)?|[.,]\d*)?$/;

function formattedNumber(value: number, precision: number, suffix: string): string {
  return `${value.toFixed(precision)}${suffix}`;
}

function editableNumber(value: number, precision: number): string {
  return String(Number(value.toFixed(precision)));
}

interface NumericDraftInputProps {
  readonly disabled: boolean;
  readonly label: string;
  readonly max: number;
  readonly min: number;
  readonly onCommit: (value: number) => void;
  readonly precision: number;
  readonly step: number;
  readonly value: number;
}

function NumericDraftInput({
  disabled,
  label,
  max,
  min,
  onCommit,
  precision,
  step,
  value,
}: NumericDraftInputProps) {
  const [draft, setDraft] = useState<string | null>(null);
  const displayedValue = draft ?? editableNumber(value, precision);

  function restore(): void {
    setDraft(null);
  }

  function commit(): void {
    if (draft === null) return;
    const normalizedDraft = draft.trim().replace(",", ".");
    if (!/\d/.test(normalizedDraft)) {
      restore();
      return;
    }
    const next = Number(normalizedDraft);
    if (!Number.isFinite(next)) {
      restore();
      return;
    }
    const bounded = Math.min(max, Math.max(min, next));
    if (bounded !== value) onCommit(bounded);
    restore();
  }

  return (
    <input
      type="text"
      inputMode="decimal"
      autoComplete="off"
      spellCheck={false}
      value={displayedValue}
      disabled={disabled}
      aria-label={label}
      data-min={min}
      data-max={max}
      data-step={step}
      data-studio-escape-scope={draft !== null ? "true" : undefined}
      className={cn(
        "min-h-11 w-full rounded-lg border border-line bg-panel px-1.5 text-right text-xs tabular-nums text-fg disabled:cursor-not-allowed disabled:opacity-45",
        STUDIO_FOCUS_RING
      )}
      onChange={(event) => {
        const nextDraft = event.target.value;
        if (DECIMAL_DRAFT_PATTERN.test(nextDraft)) setDraft(nextDraft);
      }}
      onBlur={commit}
      onKeyDown={(event) => {
        if (isImeKeyboardEvent(event.nativeEvent)) return;
        if (event.key === "Enter") {
          event.preventDefault();
          commit();
        } else if (event.key === "Escape" && draft !== null) {
          event.preventDefault();
          event.stopPropagation();
          restore();
        }
      }}
    />
  );
}

interface AxisFieldProps {
  readonly axis: 0 | 1 | 2;
  readonly disabled: boolean;
  readonly label: string;
  readonly max: number;
  readonly min: number;
  readonly onChange: (value: number) => void;
  readonly precision: number;
  readonly step: number;
  readonly suffix: string;
  readonly value: number;
}

export function PropAxisField({
  axis,
  disabled,
  label,
  max,
  min,
  onChange,
  precision,
  step,
  suffix,
  value,
}: AxisFieldProps) {
  const bt = useStudioVrmBilingual("StudioVrmPropAxis");
  const rangeId = useId();
  const axisLabel = AXIS_LABELS[axis];
  const accessibleLabel = bt("{label} {axis}축", "{label} {axis} axis").replace("{label}", label).replace("{axis}", axisLabel);
  const valueText = formattedNumber(value, precision, suffix);

  return (
    <div className="grid min-h-11 grid-cols-[1.25rem_minmax(0,1fr)_4.5rem] items-center gap-2">
      <label htmlFor={rangeId} className="text-xs font-bold text-fg-3">
        {axisLabel}
      </label>
      <input
        id={rangeId}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        aria-label={accessibleLabel}
        aria-valuetext={valueText}
        className="h-11 min-w-0 cursor-pointer touch-pan-y accent-accent disabled:cursor-not-allowed disabled:opacity-45"
        onChange={(event) => onChange(Number(event.target.value))}
      />
      <NumericDraftInput
        min={min}
        max={max}
        step={step}
        precision={precision}
        value={value}
        disabled={disabled}
        label={`${accessibleLabel} ${bt("직접 입력", "value")}`}
        onCommit={onChange}
      />
    </div>
  );
}

interface ScalarFieldProps {
  readonly disabled: boolean;
  readonly label: string;
  readonly max: number;
  readonly min: number;
  readonly onChange: (value: number) => void;
  readonly precision: number;
  readonly step: number;
  readonly suffix: string;
  readonly value: number;
}

export function PropScalarField({
  disabled,
  label,
  max,
  min,
  onChange,
  precision,
  step,
  suffix,
  value,
}: ScalarFieldProps) {
  const bt = useStudioVrmBilingual("StudioVrmPropScalar");
  const rangeId = useId();
  const valueText = formattedNumber(value, precision, suffix);
  return (
    <div className="grid min-h-11 grid-cols-[minmax(0,1fr)_4.5rem] items-center gap-2">
      <div className="min-w-0">
        <label htmlFor={rangeId} className="block text-xs font-semibold text-fg-2">
          {label}
        </label>
        <input
          id={rangeId}
          type="range"
          min={min}
          max={max}
          step={step}
          value={value}
          disabled={disabled}
          aria-valuetext={valueText}
          className="h-11 w-full cursor-pointer touch-pan-y accent-accent disabled:cursor-not-allowed disabled:opacity-45"
          onChange={(event) => onChange(Number(event.target.value))}
        />
      </div>
      <NumericDraftInput
        min={min}
        max={max}
        step={step}
        precision={precision}
        value={value}
        disabled={disabled}
        label={`${label} ${bt("직접 입력", "value")}`}
        onCommit={onChange}
      />
    </div>
  );
}
