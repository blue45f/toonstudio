"use no memo";
// 도우미 호스트는 같은 객체에서 선택과 편집 잠금을 바꾼다.
import { Minus, Plus, RotateCcw, RotateCw } from "lucide-react";
import { useState } from "react";

import { STUDIO_FOCUS_RING } from "../studio-panel-ui";
import { stageCharacterIssue } from "./studio-stage-character-readiness";
import type { StudioBg3dSceneAssistantHost } from "./studio-bg3d-assistant-host";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

type Actor = NonNullable<StudioBg3dSceneAssistantHost["effectiveSelectedSharedCharacter"]>;
interface Props {
  readonly h: Pick<StudioBg3dSceneAssistantHost, "sharedCharacterStatuses" | "sharedCharacterCaptureElementIds"
    | "commitSharedCharacterTransform" | "selectedIds" | "isTransforming" | "effectiveSelectedSharedCharacterElementId">;
  readonly actor: Actor;
  readonly busy: boolean;
}

type Axis = "x" | "z" | "turn";

/** 원고의 인물이나 뼈를 수정하지 않고 이 배경에서의 접지점과 방향만 바꾼다. */
export function StudioStageLinkedPlacement({ h, actor, busy }: Props) {
  const bt = useBilingual("StudioStageLinkedPlacement");
  const [error, setError] = useState<string | null>(null);
  const status = h.sharedCharacterStatuses?.[actor.runtimeKey];
  const included = h.sharedCharacterCaptureElementIds?.includes(actor.elementId);
  const issue = stageCharacterIssue(actor, h.sharedCharacterStatuses, bt);
  const reason = actor.locked ? bt("잠긴 인물이에요.", "This character is locked.")
    : issue ?? (status !== "ready" ? bt("인물을 불러오고 있어요.", "Loading the character.")
      : !included ? bt("참고용 인물이에요. 위에서 배경과의 연결을 확인해 주세요.",
        "Reference only. Check the link to the scene above.") : null);
  const { position, rotationY } = actor.stageTransform;
  const nudge = (axis: Axis, sign: -1 | 1) => {
    if (busy || reason || !h.commitSharedCharacterTransform || h.selectedIds?.size || h.isTransforming
      || h.effectiveSelectedSharedCharacterElementId !== actor.elementId) return;
    const next: [number, number, number] = [...position];
    if (axis !== "turn") {
      const index = axis === "x" ? 0 : 2;
      next[index] = Number((next[index] + sign * 0.1).toFixed(5));
    }
    const yaw = rotationY + sign * Math.PI / 12;
    const result = h.commitSharedCharacterTransform({
      elementId: actor.elementId, expectedRuntimeKey: actor.runtimeKey, expectedPlacementHash: actor.placementHash,
      transform: { position: next, rotationY: axis === "turn" ? Math.atan2(Math.sin(yaw), Math.cos(yaw)) : rotationY },
    });
    setError(result.ok ? null : result.message);
  };
  const controls = [
    { axis: "x", label: bt("가로", "Across"), value: Math.round(position[0] * 100) + " cm", step: "10 cm" },
    { axis: "z", label: bt("깊이", "Depth"), value: Math.round(position[2] * 100) + " cm", step: "10 cm" },
    { axis: "turn", label: bt("회전", "Turn"), value: Math.round(rotationY * 180 / Math.PI) + "°", step: "15°" },
  ] as const;
  return (
    <section data-testid="linked-cast-position" aria-label={bt("원고 인물 위치와 방향", "Linked character placement")}>
      <div className="grid grid-cols-3 gap-1">
        {controls.map(({ axis, label, value, step }) => (
          <div key={axis} role="group" aria-label={label}
            className="grid min-w-0 gap-1 rounded-xl bg-card px-0 py-1 text-center text-xs font-medium text-fg-2">
            <span className="flex flex-wrap items-center justify-center gap-x-1" aria-live="polite">
              {label}<strong className="tabular-nums text-fg">{value}</strong>
            </span>
            <div className="flex justify-evenly">
              {([-1, 1] as const).map(sign => {
                const Icon = axis === "turn" ? sign > 0 ? RotateCw : RotateCcw : sign > 0 ? Plus : Minus;
                const name = label + " " + (sign > 0 ? "+" : "-") + step;
                return <button key={sign} type="button" aria-label={name} title={name} disabled={busy || Boolean(reason)}
                  className={"grid size-11 place-items-center rounded-lg bg-panel text-fg hover:bg-raised disabled:opacity-50 " + STUDIO_FOCUS_RING}
                  onClick={() => nudge(axis, sign)}><Icon size={17} aria-hidden /></button>;
              })}
            </div>
          </div>
        ))}
      </div>
      {(reason || error) && <p className="mt-1 text-xs leading-relaxed text-fg-2 [word-break:keep-all] [overflow-wrap:anywhere]" role="status">{reason ?? error}</p>}
    </section>
  );
}
