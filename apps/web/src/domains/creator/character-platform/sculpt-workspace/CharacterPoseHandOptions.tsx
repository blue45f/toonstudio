import { useId } from "react";

import { STUDIO_FOCUS_RING } from "../../studio-panel-ui";
import type { CharacterShaperBinding } from "./character-sculpt-ui-contract";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

export function CharacterPoseHandOptions({ binding, inline, onBeforeToggle }: {
  readonly binding: CharacterShaperBinding;
  readonly inline?: boolean;
  readonly onBeforeToggle?: () => void;
}) {
  const bt = useBilingual("CharacterPoseHandOptions");
  const hintId = useId();
  const hands = binding.poseHands;
  if (!hands?.choices.length) return null;
  const label = bt("포즈를 바꿀 때 유지할 손", "Keep hand shapes when changing poses");
  const hint = bt("끄면 다음에 고른 전신 포즈에 맞춰요.", "Turn off to match the next full-body pose you pick.");
  const blockedHint = bt("고정하거나 소품을 쥔 손은 유지해요.", "Pinned hands and hands holding props keep their shape.");
  return (
    <div role="group" aria-label={label} className={cn("flex items-center gap-1 text-xs text-fg",
      inline ? "shrink-0 border-r border-line pr-1" : "mx-2 mt-1.5 flex-wrap rounded-xl border border-line bg-card p-1.5")}>
      <div className={inline ? "sr-only" : "min-w-0 flex-1 basis-28 break-keep px-1 leading-snug [overflow-wrap:anywhere]"}>
        <p className="font-semibold">{label}</p>
        <p id={hintId} className="text-fg-2">{hint}</p>
      </div>
      {hands.choices.map(({ side, keep, blocked }) => {
        const name = side === "left" ? bt("왼손", "Left") : bt("오른손", "Right");
        const action = side === "left" ? bt("왼손 유지", "Keep left hand") : bt("오른손 유지", "Keep right hand");
        return (
          <button key={side} type="button" aria-pressed={keep} aria-label={action}
            aria-describedby={blocked ? undefined : hintId} title={blocked ? blockedHint : hint}
            disabled={blocked || Boolean(binding.busyReason || binding.compareActive)}
            onClick={() => { onBeforeToggle?.(); hands.toggle(side); }}
            className={cn("min-h-11 min-w-11 shrink-0 touch-manipulation rounded-lg border px-1.5 text-xs font-semibold disabled:opacity-60",
              STUDIO_FOCUS_RING, keep ? "border-accent bg-accent-soft text-fg" : "border-line bg-panel text-fg-2 hover:bg-raised")}>
            <span className="block">{name}</span>
            <span className="block">{blocked ? bt("고정", "Fixed") : keep ? bt("유지", "Keep") : bt("자동", "Auto")}</span>
          </button>
        );
      })}
    </div>
  );
}
