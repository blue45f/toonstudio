import { useState } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

import type { StudioHybridDccObjectTransform } from "./studio-hybrid-dcc-object-transform";

interface TransformFieldsProps {
  readonly transform: StudioHybridDccObjectTransform;
  readonly busy: boolean;
  readonly onCommit: (
    channel: "position" | "rotationEulerRad" | "scale",
    axis: 0 | 1 | 2,
    displayValue: string,
  ) => void;
}

const AXES = [
  { index: 0, name: "X", color: "text-bad" },
  { index: 1, name: "Y", color: "text-good" },
  { index: 2, name: "Z", color: "text-accent" },
] as const;

function revealField(input: HTMLInputElement) {
  // 58dvh 패널의 경계가 소수 픽셀에 걸려도 포커스 테두리까지 스크롤 여백 안에 둔다.
  input.scrollIntoView?.({ block: "nearest", inline: "nearest" });
}

function TransformInput({
  label, step, value, busy, onCommit,
}: {
  readonly label: string;
  readonly step: number;
  readonly value: number;
  readonly busy: boolean;
  readonly onCommit: (displayValue: string) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft === null || busy) return;
    setDraft(null);
    onCommit(draft);
  };

  return (
    <input
      aria-label={label}
      type="number"
      step={step}
      readOnly={busy}
      value={draft ?? Number(value.toFixed(4))}
      className="min-h-11 w-full min-w-0 scroll-my-2 rounded-md border border-line bg-canvas pl-6 pr-1 text-right font-mono text-xs tabular-nums text-fg focus:border-accent focus:outline-none"
      onFocus={(event) => revealField(event.currentTarget)}
      onChange={(event) => {
        if (draft === null) revealField(event.currentTarget);
        setDraft(event.currentTarget.value);
      }}
      onKeyDown={(event) => {
        if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
        event.preventDefault();
        commit();
      }}
      onBlur={commit}
    />
  );
}

/** 같은 오브젝트를 편집하는 동안에는 저장 후에도 다음 입력칸과 포커스를 유지한다. */
export function StudioHybridDccTransformFields({ transform, busy, onCommit }: TransformFieldsProps) {
  const bt = useBilingual("StudioHybridDccPanel");
  const rows = [
    { key: "position", label: bt("위치", "Position"), unit: "m", step: 0.1 },
    { key: "rotationEulerRad", label: bt("회전", "Rotation"), unit: "°", step: 1 },
    { key: "scale", label: bt("크기", "Scale"), unit: "×", step: 0.1 },
  ] as const;

  return (
    <fieldset className="min-w-0 rounded-xl border border-line p-2.5" aria-busy={busy}>
      <legend className="px-1 text-xs font-semibold text-fg-3">
        {bt("위치 · 회전 · 크기", "Position · rotation · scale")}
      </legend>
      <p className="mb-2 text-xs leading-relaxed text-fg-3 [word-break:keep-all]">
        {bt(
          "기즈모로 움직이거나 숫자를 입력하세요. Enter나 다른 칸으로 옮기면 되돌리기 한 번으로 저장돼요.",
          "Drag the gizmo or type a number. Enter or moving focus saves it as one undo step.",
        )}
      </p>
      {rows.map((row) => (
        <div key={row.key} className="mb-2 last:mb-0">
          <div className="mb-1 flex items-center justify-between text-xs text-fg-3">
            <span>{row.label}</span><span>{row.unit}</span>
          </div>
          <div className="grid grid-cols-3 gap-1">
            {AXES.map(({ index, name, color }) => {
              const stored = transform[row.key][index];
              return (
                <label key={name} className="relative min-w-0">
                  <span className={cn("absolute left-2 top-1/2 -translate-y-1/2 text-xs font-bold", color)}>
                    {name}
                  </span>
                  <TransformInput
                    label={`${row.label} ${name}`}
                    step={row.step}
                    value={row.key === "rotationEulerRad" ? stored * 180 / Math.PI : stored}
                    busy={busy}
                    onCommit={(displayValue) => onCommit(row.key, index, displayValue)}
                  />
                </label>
              );
            })}
          </div>
        </div>
      ))}
    </fieldset>
  );
}
