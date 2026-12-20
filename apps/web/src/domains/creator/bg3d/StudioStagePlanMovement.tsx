"use no memo";
// 배치 버튼을 누르는 시점에 다시 읽어야 하는 선택과 카메라는 가변 호스트에 있다.
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp } from "lucide-react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { STUDIO_FOCUS_RING } from "../studio-panel-ui";
import type { StudioBg3dSceneAssistantHost } from "./studio-bg3d-assistant-host";
import { readStagePlanAxes } from "./studio-stage-overhead-objects";
import { stageHeldPropNudgeIssue, stageSelectionIssue, stageSelectionNotice } from "./studio-stage-selection";
import { useStageLinkedMovement } from "./useStageLinkedMovement";

type Host = StudioBg3dSceneAssistantHost;
type Props = { readonly h: Host; readonly busy: boolean };

function blockMovement(h: Host) {
  return Boolean(h.frozenCut || h.isTransforming || h.physicsInteractionLocked || h.immersiveSceneActive);
}

/** 촬영 시점은 그대로 두고 화면 가로축 또는 카메라 방향을 따라 바닥에서 한 번에 이동한다. */
export function StudioStagePlanMovement({ h, busy }: Props) {
  const bt = useBilingual("StudioStagePlanMovement");
  const selection = h.selectedIds;
  const actor = selection?.size ? null : h.effectiveSelectedSharedCharacter ?? null;
  const linked = useStageLinkedMovement(h, actor, busy);
  if (!selection?.size && !actor) return null;
  const blocked = () => stageSelectionIssue([...(h.customModels ?? []), ...(h.primitives ?? [])], selection, h.effectivelyVisibleLayerIds);
  const held = () => stageHeldPropNudgeIssue(h.customModels, selection);
  const gripIssue = held();
  const disabled = busy || blockMovement(h)
    || (actor ? linked.disabled : !h.nudgeSceneSelection || Boolean(blocked() || gripIssue));
  const move = (depth: boolean, sign: -1 | 1) => {
    if (disabled || blockMovement(h)) return;
    const axes = readStagePlanAxes(h);
    if (!axes) return;
    const axis = depth ? axes.toward : axes.right;
    if (actor) linked.nudge(axis, sign);
    else if (selection?.size && h.selectedIds === selection && !blocked() && !held()) h.nudgeSceneSelection?.(axis, sign);
  };
  const multiple = (selection?.size ?? 0) > 1;
  const steps = [
    [ArrowLeft, false, -1, bt("왼쪽", "Left"), bt("화면 왼쪽으로 10 cm", "10 cm to screen left")],
    [ArrowUp, true, -1, bt("멀리", "Away"), bt("카메라에서 멀리 10 cm", "10 cm away from camera")],
    [ArrowDown, true, 1, bt("가까이", "Closer"), bt("카메라 쪽으로 10 cm", "10 cm toward camera")],
    [ArrowRight, false, 1, bt("오른쪽", "Right"), bt("화면 오른쪽으로 10 cm", "10 cm to screen right")],
  ] as const;
  return (
    <div role="group" aria-label={bt("카메라 기준 이동", "Camera-relative movement")} className="grid min-w-0 gap-1.5">
      <span className="text-xs font-medium text-fg-2">{multiple
        ? bt("{n}개 함께 · 10 cm씩", "Move {n} together · 10 cm steps").replace("{n}", String(selection?.size))
        : bt("화면 기준 · 10 cm씩", "Screen directions · 10 cm steps")}</span>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(2.75rem,1fr))] gap-1">
        {steps.map(([Icon, depth, sign, label, name]) => (
          <button type="button" key={name} aria-label={name} title={name} disabled={disabled}
            onClick={() => move(depth, sign)}
            className={"flex min-h-12 flex-col items-center justify-center gap-1 rounded-lg border border-line bg-card py-1 text-xs font-semibold text-fg hover:bg-raised disabled:opacity-50 " + STUDIO_FOCUS_RING}>
            <Icon aria-hidden size={16} />{label}
          </button>
        ))}
      </div>
      {gripIssue && <p role="status" className="text-xs leading-relaxed text-fg-2 [word-break:keep-all]">{stageSelectionNotice(gripIssue)}</p>}
      {linked.message && <p role="status" className="text-xs leading-relaxed text-fg-2 [word-break:keep-all]">{linked.message}</p>}
    </div>
  );
}
