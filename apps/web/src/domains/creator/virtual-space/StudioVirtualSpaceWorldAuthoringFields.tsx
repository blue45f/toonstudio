/**
 * Field primitives for `StudioVirtualSpaceWorldAuthoringPanel.tsx`.
 */

import type { ReactNode } from "react";

import { cn } from "@/shared/lib/utils";

export function Field({
  label,
  children,
  className,
}: {
  readonly label: string;
  readonly children: ReactNode;
  readonly className?: string;
}) {
  return (
    <label className={cn("grid min-w-0 gap-1 text-xs font-bold text-fg-3", className)}>
      <span>{label}</span>
      {children}
    </label>
  );
}

export function TextField({
  label,
  value,
  onChange,
  className,
}: {
  readonly label: string;
  readonly value: string | undefined;
  readonly onChange: (value: string) => void;
  readonly className?: string;
}) {
  return (
    <Field label={label} className={className}>
      <input
        value={value ?? ""}
        onChange={(event) => onChange(event.target.value)}
        className="min-h-9 min-w-0 rounded-lg border border-line bg-card px-2 text-xs text-fg outline-none focus:border-accent"
      />
    </Field>
  );
}

export function NumberField({
  label,
  value,
  onChange,
  min,
  max,
  step = 1,
  optional = false,
}: {
  readonly label: string;
  readonly value: number | undefined;
  readonly onChange: (value: number | undefined) => void;
  readonly min?: number;
  readonly max?: number;
  readonly step?: number;
  readonly optional?: boolean;
}) {
  return (
    <Field label={label}>
      <input
        type="number"
        value={value ?? ""}
        min={min}
        max={max}
        step={step}
        onChange={(event) => {
          if (optional && event.target.value === "") {
            onChange(undefined);
            return;
          }
          const next = Number(event.target.value);
          onChange(Number.isFinite(next) ? next : undefined);
        }}
        className="min-h-9 min-w-0 rounded-lg border border-line bg-card px-2 text-xs text-fg outline-none focus:border-accent"
      />
    </Field>
  );
}

export function SelectField<T extends string>({
  label,
  value,
  options,
  onChange,
  allowEmpty = false,
}: {
  readonly label: string;
  readonly value: T | undefined;
  readonly options: readonly T[];
  readonly onChange: (value: T | undefined) => void;
  readonly allowEmpty?: boolean;
}) {
  return (
    <Field label={label}>
      <select
        value={value ?? ""}
        onChange={(event) => onChange(event.target.value ? event.target.value as T : undefined)}
        className="min-h-9 min-w-0 rounded-lg border border-line bg-card px-2 text-xs text-fg outline-none focus:border-accent"
      >
        {allowEmpty ? <option value="">—</option> : null}
        {options.map((option) => <option key={option} value={option}>{option}</option>)}
      </select>
    </Field>
  );
}

export function GeometryFields({
  x,
  y,
  width,
  height,
  onChange,
  includeSize = true,
}: {
  readonly x: number;
  readonly y: number;
  readonly width?: number;
  readonly height?: number;
  readonly onChange: (patch: { x?: number; y?: number; width?: number; height?: number }) => void;
  readonly includeSize?: boolean;
}) {
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
      <NumberField label="X" value={x} onChange={(value) => value != null && onChange({ x: value })} />
      <NumberField label="Y" value={y} onChange={(value) => value != null && onChange({ y: value })} />
      {includeSize ? (
        <>
          <NumberField label="Width" value={width} min={1} onChange={(value) => value != null && onChange({ width: value })} />
          <NumberField label="Height" value={height} min={1} onChange={(value) => value != null && onChange({ height: value })} />
        </>
      ) : null}
    </div>
  );
}
