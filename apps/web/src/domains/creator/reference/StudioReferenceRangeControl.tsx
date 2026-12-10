import { useEffect, useRef, useState, type KeyboardEvent, type ReactElement } from "react";

export function StudioReferenceRangeControl({
  label,
  ariaLabel,
  value,
  min,
  max,
  step,
  format,
  onPreview,
  onCommit,
  onCancel,
}: {
  label: string;
  ariaLabel: string;
  value: number;
  min: number;
  max: number;
  step: number;
  format: (value: number) => string;
  onPreview: (value: number) => void;
  onCommit: (value: number) => void;
  onCancel: () => void;
}): ReactElement {
  const [draft, setDraft] = useState(value);
  const draftRef = useRef(value);
  const editingRef = useRef(false);
  const startValueRef = useRef(value);

  useEffect(() => {
    if (editingRef.current) return;
    draftRef.current = value;
    setDraft(value);
  }, [value]);

  function beginEditing(): void {
    if (editingRef.current) return;
    editingRef.current = true;
    startValueRef.current = value;
  }

  function preview(next: number): void {
    beginEditing();
    draftRef.current = next;
    setDraft(next);
    onPreview(next);
  }

  function finish(): void {
    if (!editingRef.current) return;
    editingRef.current = false;
    const next = draftRef.current;
    if (next !== startValueRef.current) onCommit(next);
    else onCancel();
  }

  function rollback(): void {
    if (!editingRef.current) return;
    editingRef.current = false;
    const startValue = startValueRef.current;
    draftRef.current = startValue;
    setDraft(startValue);
    onCancel();
  }

  return (
    <label className="grid grid-cols-[3.25rem_minmax(4rem,1fr)_3rem] items-center gap-1.5 text-xs text-fg-3">
      <span>{label}</span>
      <input
        type="range"
        aria-label={ariaLabel}
        min={min}
        max={max}
        step={step}
        value={draft}
        className="min-h-11 min-w-0 accent-accent"
        onPointerDown={beginEditing}
        onChange={(event) => preview(Number(event.target.value))}
        onPointerUp={finish}
        onPointerCancel={rollback}
        onLostPointerCapture={rollback}
        onKeyDown={(event: KeyboardEvent<HTMLInputElement>) => {
          if (event.key !== "Escape") return;
          event.preventDefault();
          rollback();
        }}
        onKeyUp={finish}
        onBlur={finish}
      />
      <output className="text-right font-medium tabular-nums text-fg-2">{format(draft)}</output>
    </label>
  );
}
