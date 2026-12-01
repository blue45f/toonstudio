/** Label, value readout and range input used by the brush dynamics panels. */
export interface CompactRangeProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  display: string;
  onChange: (value: number) => void;
}

export function CompactRange({
  label,
  value,
  min,
  max,
  step,
  display,
  onChange,
}: CompactRangeProps) {
  return (
    <label className="block rounded-lg border border-line bg-card/55 px-2.5 py-2">
      <span className="flex items-center justify-between gap-2 text-[0.68rem] font-semibold text-fg-2">
        <span>{label}</span>
        <span className="tabular-nums text-fg">{display}</span>
      </span>
      <input
        type="range"
        aria-label={label}
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(event) => onChange(Number(event.currentTarget.value))}
        className="mt-1 h-8 w-full cursor-pointer accent-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
      />
    </label>
  );
}
