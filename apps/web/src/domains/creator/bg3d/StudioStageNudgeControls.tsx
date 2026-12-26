import { useState } from "react";
import { Minus, Plus, RotateCcw, RotateCw } from "lucide-react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { STUDIO_FOCUS_RING } from "../studio-panel-ui";
import type { StudioBg3dSceneAssistantHost as Host } from "./studio-bg3d-assistant-host";
import { createStageModelResolver } from "./studio-stage-model-identity";
import { useStagePlanMovement } from "./useStagePlanMovement";
import type { StageNudgeAxis } from "./studio-bg3d-selection-nudge";

interface Props {
  readonly placement?: {
    readonly position: readonly [number, number, number];
    readonly rotationY: number;
  };
  readonly disabled: boolean;
  readonly onNudge: (axis: StageNudgeAxis, direction: -1 | 1) => void;
}

interface ActorProps {
  readonly h: Host;
  readonly busy: boolean;
  readonly placement: Props["placement"];
}

/** 좌표 버튼도 화면에서 끌 때와 같은 바닥을 따라간다. 필요하면 의자를 남기고 인물만 조정한다. */
export function StudioStageActorSteps({ h, busy, placement }: ActorProps) {
  const bt = useBilingual("StudioStageActorSteps");
  const movement = useStagePlanMovement(h, busy);
  const [actorOnly, setActorOnly] = useState(false);
  const identity = createStageModelResolver(h);
  const canDetach = h.customModels?.some(model => !h.selectedIds?.has(model.id) && model.visible !== false
    && identity(model).kind !== "character");
  return <>
    {(h.selectedIds?.size ?? 0) > 1 && <p className="mb-1 text-xs text-fg-2 [word-break:keep-all]">
      {bt("손에 든 소품은 인물과 함께 이동해요.", "Held props move with the character.")}
    </p>}
    <StudioStageNudgeControls placement={placement} disabled={movement.disabled}
      onNudge={(axis, sign) => movement.moveWorld(axis, sign, canDetach && actorOnly)} />
    {canDetach && <label className="flex min-h-11 cursor-pointer items-center gap-2 px-1 text-xs text-fg [word-break:keep-all]">
      <input type="checkbox" className={"size-4 shrink-0 accent-accent " + STUDIO_FOCUS_RING}
        checked={actorOnly} disabled={movement.disabled}
        onChange={e => { setActorOnly(e.currentTarget.checked); movement.clearWarning(); }} />
      {bt("높이를 유지하고 인물만 이동", "Move only the character at this height")}
    </label>}
    {movement.message && <p className="mt-1 text-xs leading-relaxed text-fg-2 [word-break:keep-all] [overflow-wrap:anywhere]" role="status">
      {movement.message}
    </p>}
  </>;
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
