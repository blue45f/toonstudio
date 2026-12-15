import { Minus, Plus, RotateCcw, RotateCw } from "lucide-react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { STUDIO_FOCUS_RING } from "../studio-panel-ui";
import type { StageNudgeAxis } from "./studio-bg3d-selection-nudge";

interface Props {
  readonly placement?: {
    readonly position: readonly [number, number, number];
    readonly rotationY: number;
  };
  readonly disabled: boolean;
  readonly onNudge: (axis: StageNudgeAxis, direction: -1 | 1) => void;
}

/** 한 명을 고르면 실제 좌표를, 묶음이나 부모가 있는 물체는 월드 축을 따라 움직일 간격을 표시한다. */
export function StudioStageNudgeControls({ placement, disabled, onNudge }: Props) {
  const bt = useBilingual("StudioStageNudgeControls");
  const controls = [
    { axis: "x", label: bt("가로", "Across"), value: placement && Math.round(placement.position[0] * 100) + " cm", step: "10 cm" },
    { axis: "z", label: bt("깊이", "Depth"), value: placement && Math.round(placement.position[2] * 100) + " cm", step: "10 cm" },
    { axis: "turn", label: bt("회전", "Turn"), value: placement && Math.round(placement.rotationY * 180 / Math.PI) + "°", step: "15°" },
  ] as const;
  return (
    <div className="grid grid-cols-[repeat(auto-fit,minmax(5.5rem,1fr))] gap-1">
      {controls.map(({ axis, label, value, step }) => (
        <div key={axis} role="group" aria-label={label}
          className="grid min-w-0 gap-1 rounded-xl bg-card py-1 text-center text-xs font-medium text-fg-2">
          <span className="flex flex-wrap items-center justify-center gap-x-1" aria-live="polite">
            {label}<strong className="tabular-nums text-fg">{value ?? step}</strong>
          </span>
          <div className="flex justify-evenly">
            {([-1, 1] as const).map(sign => {
              const Icon = axis === "turn" ? sign > 0 ? RotateCw : RotateCcw : sign > 0 ? Plus : Minus;
              const name = label + " " + (sign > 0 ? "+" : "-") + step;
              return <button key={sign} type="button" aria-label={name} title={name} disabled={disabled}
                className={"grid size-11 shrink-0 place-items-center rounded-lg bg-panel text-fg hover:bg-raised disabled:opacity-50 " + STUDIO_FOCUS_RING}
                onClick={() => onNudge(axis, sign)}><Icon size={17} aria-hidden /></button>;
            })}
          </div>
        </div>
      ))}
    </div>
  );
}
