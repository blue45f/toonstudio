import { r3c07StatusText } from "./studio-panel-extended-status-i18n";
import { useId, useState, useSyncExternalStore } from "react";

import {
  readStudioTransformLengthUnit,
  setStudioTransformLengthUnit,
  studioTransformLengthFromDisplay,
  studioTransformLengthToDisplay,
  subscribeStudioTransformLengthUnit,
} from "./transform/studio-transform-length-unit";

import {
  formatStudioTransformFieldValue,
  resolveStudioTransformFieldDraft,
  stepStudioTransformFieldValue,
  type StudioTransformPercentMode,
} from "./selection/transform-field-math";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

export const STUDIO_TRANSFORM_FIELD_SYNTAX_HINT = "숫자 · +=10 · *=2 · 150% · Shift/Alt + ↑↓";
export const STUDIO_TRANSFORM_FIELD_SYNTAX_HINT_EN = "Numbers · +=10 · *=2 · 150% · Shift/Alt + ↑↓";

export interface StudioTransformFieldProps {
  readonly label: string;
  readonly controlId: string;
  readonly priority: "essential" | "advanced";
  readonly value: number;
  readonly disabled?: boolean;
  readonly disabledReason?: string | null;
  readonly mixed?: boolean;
  readonly step?: number;
  readonly coarseStep?: number;
  readonly fineStep?: number;
  readonly min?: number;
  readonly max?: number;
  readonly suffix?: string;
  /** 있으면 우클릭으로 픽셀과 페이지 너비 퍼센트를 고른다. */
  readonly lengthReference?: number;
  readonly hideUnitButton?: boolean;
  readonly percentMode?: StudioTransformPercentMode;
  readonly onCommit: (next: number) => void;
}

/** Local-draft numeric editor: many keystrokes and arrow repeats still create one history commit. */
export function StudioTransformField({
  label,
  controlId,
  priority,
  value,
  disabled,
  disabledReason,
  mixed = false,
  step = 1,
  coarseStep,
  fineStep,
  min,
  max,
  suffix,
  lengthReference,
  hideUnitButton = false,
  percentMode = "relative",
  onCommit,
}: StudioTransformFieldProps) {
  const bt = useBilingual("studio.transformField");
  const [draft, setDraft] = useState<string | null>(null);
  const [invalid, setInvalid] = useState(false);
  const [unitMenu, setUnitMenu] = useState(false);
  const fieldId = useId();
  const errorId = `${fieldId}-error`;
  const lengthUnit = useSyncExternalStore(
    subscribeStudioTransformLengthUnit,
    readStudioTransformLengthUnit,
    readStudioTransformLengthUnit,
  );
  const settled = Number.isFinite(value) ? value : 0;
  const lengthActive = typeof lengthReference === "number" && lengthReference > 0;
  const unit = lengthActive && lengthUnit === "percent" ? "percent" : "px";
  const reference = lengthReference ?? 1;
  const displayed = studioTransformLengthToDisplay(settled, unit, reference);
  const displayMin = min === undefined ? undefined : studioTransformLengthToDisplay(min, unit, reference);
  const displayMax = max === undefined ? undefined : studioTransformLengthToDisplay(max, unit, reference);
  const inertHint = disabled ? (disabledReason ?? undefined) : undefined;
  const inputHint = inertHint ?? bt(STUDIO_TRANSFORM_FIELD_SYNTAX_HINT, STUDIO_TRANSFORM_FIELD_SYNTAX_HINT_EN);

  function commitDraft(reason: "submit" | "blur") {
    if (draft === null) return;
    const nextDisplay = resolveStudioTransformFieldDraft(draft, displayed, {
      min: displayMin,
      max: displayMax,
      percentMode,
    });
    const next = nextDisplay === null
      ? null
      : studioTransformLengthFromDisplay(nextDisplay, unit, reference);
    if (next === null) {
      if (reason === "blur") {
        setDraft(null);
        setInvalid(false);
      } else {
        setInvalid(true);
      }
      return;
    }
    setDraft(null);
    setInvalid(false);
    if (!mixed && next === settled) return;
    onCommit(next);
  }

  return (
    <div className="grid min-w-0 gap-0.5" title={inertHint}>
      <label htmlFor={fieldId} className="text-xs font-bold tracking-tight text-fg-3">{label}</label>
      <span
        className={cn(
          "flex w-full min-w-0 items-center gap-0.5 overflow-hidden rounded-lg border bg-card px-1.5 py-1 focus-within:border-accent/50",
          invalid ? "border-danger/70" : "border-line",
        )}
      >
        <input
          id={fieldId}
          type="text"
          role="spinbutton"
          inputMode="decimal"
          autoComplete="off"
          spellCheck={false}
          disabled={disabled}
          title={inputHint}
          value={draft ?? (mixed ? "" : formatStudioTransformFieldValue(displayed))}
          placeholder={mixed ? bt("혼합", "Mixed") : undefined}
          aria-label={label}
          aria-invalid={invalid || undefined}
          aria-describedby={invalid ? errorId : undefined}
          aria-valuemin={displayMin}
          aria-valuemax={displayMax}
          aria-valuenow={displayed}
          onContextMenu={(event) => {
            if (!lengthActive) return;
            event.preventDefault();
            setUnitMenu(true);
          }}
          data-inspector-control-id={controlId}
          data-inspector-priority={priority}
          className="w-0 min-w-0 flex-1 bg-transparent text-[0.8rem] font-semibold tabular-nums text-fg outline-none placeholder:text-fg-3 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-50"
          onChange={(event) => {
            setDraft(event.currentTarget.value);
            setInvalid(false);
          }}
          onBlur={() => commitDraft("blur")}
          onKeyDown={(event) => {
            if (event.key === "ArrowUp" || event.key === "ArrowDown") {
              event.preventDefault();
              event.stopPropagation();
              const nextDisplay = stepStudioTransformFieldValue({
                current: displayed,
                draft,
                direction: event.key === "ArrowUp" ? 1 : -1,
                step: unit === "percent" ? 1 : step,
                coarseStep: unit === "percent" ? 10 : coarseStep,
                fineStep,
                shiftKey: event.shiftKey,
                altKey: event.altKey,
                min: displayMin,
                max: displayMax,
                percentMode,
              });
              setDraft(formatStudioTransformFieldValue(nextDisplay));
              setInvalid(false);
            } else if (event.key === "Enter") {
              event.preventDefault();
              event.stopPropagation();
              commitDraft("submit");
            } else if (event.key === "Escape") {
              event.preventDefault();
              event.stopPropagation();
              setDraft(null);
              setInvalid(false);
            }
          }}
        />
        {lengthActive && !hideUnitButton ? (
          <button
            type="button"
            aria-label={bt("길이 단위", "Length unit")}
            aria-expanded={unitMenu}
            data-inspector-priority="contextual"
            data-inspector-control-id={`${controlId}.unit`}
            className="min-h-11 shrink-0 px-1 text-[0.6875rem] font-semibold text-fg-3"
            onClick={() => setUnitMenu((open) => !open)}
            onContextMenu={(event) => {
              event.preventDefault();
              setUnitMenu(true);
            }}
          >
            {unit === "percent" ? "%" : (suffix ?? "px")}
          </button>
        ) : suffix ? (
          <span className="shrink-0 text-xs font-semibold text-fg-3">{unit === "percent" ? "%" : suffix}</span>
        ) : null}
      </span>
      {unitMenu ? (
        <span className="flex gap-1" role="menu" aria-label={bt("길이 단위 고르기", "Choose a length unit")}>
          <button type="button" role="menuitem" data-inspector-priority="contextual" className="min-h-11 rounded border border-line px-2 text-xs" onClick={() => { setStudioTransformLengthUnit("px"); setDraft(null); setUnitMenu(false); }}>{bt("픽셀", "Pixels")}</button>
          <button type="button" role="menuitem" data-inspector-priority="contextual" className="min-h-11 rounded border border-line px-2 text-xs" onClick={() => { setStudioTransformLengthUnit("percent"); setDraft(null); setUnitMenu(false); }}>{bt("페이지 너비 %", "% of page width")}</button>
        </span>
      ) : null}
      {invalid ? (
        <span id={errorId} role="alert" className="text-xs font-medium leading-tight text-danger">
          {r3c07StatusText("studio.panelStatus.r3c07.transformField.invalidInput", "숫자 또는 안전한 수식을 입력해 주세요.")}
        </span>
      ) : null}
    </div>
  );
}
