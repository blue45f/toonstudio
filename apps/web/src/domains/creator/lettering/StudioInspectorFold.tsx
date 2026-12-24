import type { ReactNode } from "react";

/** 속성 패널에서 접어 두는 묶음. 접혀 있어도 지금 값이 보이게 한다. */
export function StudioInspectorFold({ title, value, children }: { readonly title: string; readonly value?: string; readonly children: ReactNode }) {
  return (
    <details className="mt-2.5 rounded-lg border border-line/60 bg-card/45 p-2 [word-break:keep-all]">
      <summary className="flex min-h-11 cursor-pointer items-center justify-between text-xs font-semibold text-fg-2 transition-[background-color,border-color,color,transform] duration-150 motion-reduce:transition-none hover:text-fg">
        <span>{title}</span>
        {value ? <span className="text-xs tabular-nums text-fg-3">{value}</span> : null}
      </summary>
      {children}
    </details>
  );
}

export function StudioInspectorFoldRow({ label, children }: { readonly label: string; readonly children: ReactNode }) {
  return (
    <label className="flex min-h-11 items-center justify-between gap-2 text-xs text-fg-2">
      <span>{label}</span>
      {children}
    </label>
  );
}

export function StudioInspectorFoldSlider({ label, name, value, shown, controlId, disabled = false, min, max, step, onChange }: {
  readonly label: string;
  /** 화면 낭독기가 읽는 이름. 앞의 제목 없이 들어도 무엇인지 알 수 있어야 한다. */
  readonly name: string;
  readonly value: number;
  readonly shown: string;
  readonly controlId: string;
  readonly disabled?: boolean;
  readonly min: number;
  readonly max: number;
  readonly step: number;
  readonly onChange: (value: number) => void;
}) {
  return (
    <StudioInspectorFoldRow label={label}>
      <span className="flex items-center gap-2">
        <input
          type="range" aria-label={name} min={min} max={max} step={step} value={value} disabled={disabled}
          data-inspector-priority="advanced" data-inspector-control-id={controlId}
          onChange={(event) => onChange(Number(event.currentTarget.value))}
          className="w-24 accent-accent cursor-pointer sm:w-28 h-2"
        />
        <span className="w-10 text-right tabular-nums text-fg-3">{shown}</span>
      </span>
    </StudioInspectorFoldRow>
  );
}
