import { useState } from "react";

import { STUDIO_FOCUS_RING } from "../../studio-panel-ui";
import { handPropLabel, holdingHand } from "../../vrm/studio-vrm-prop-hands";
import { paintedVrmPropOriginalId, type PropInstance } from "../../vrm/studio-vrm-props";
import { InspectorSection } from "./CharacterSculptInspectorParts";

import type { CharacterOutputHost } from "./character-sculpt-ui-contract";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

type ChangeHandItem = NonNullable<CharacterOutputHost["changeHandItem"]>;
type Side = "left" | "right";
type Failure = Exclude<ReturnType<ChangeHandItem>, "applied" | "unchanged">;

export function CharacterHandItems({ hands, items, disabled, changeHandItem }: {
  readonly hands: readonly { readonly side: Side; readonly hand: string }[];
  readonly items: readonly PropInstance[];
  readonly disabled: boolean;
  readonly changeHandItem: ChangeHandItem;
}) {
  const bt = useBilingual("CharacterHandItems");
  const [error, setError] = useState<{ side: Side; reason: Failure; items: readonly PropInstance[] } | null>(null);
  const rows = hands.map(({ hand, side }) => {
    const bone = side === "left" ? "leftHand" : "rightHand";
    const held = items.filter(item => {
      const primary = holdingHand(item);
      const secondary = item.rig?.secondary;
      return primary === bone || (primary && secondary?.enabled && secondary.bone === bone);
    });
    const blocked = held.length > 1 || Boolean(held[0]?.rig?.secondary?.enabled);
    const current = held[0] ? paintedVrmPropOriginalId(held[0].propId) : null;
    return { side, hand, held, blocked, current };
  });
  const conflict = bt("양손에 걸치거나 겹친 소품은 고급 편집에서 바꿔 주세요.", "Use advanced editing for two-handed or overlapping items.");
  return (
    <InspectorSection title={bt("손 소품", "Hand items")}>
      {rows.map(({ side, hand, held, blocked, current }) => (
        <div key={side} role="group" aria-label={hand + " " + bt("소품", "hand items")} className="space-y-1">
          <p role="status" aria-atomic="true" className="text-xs font-semibold leading-relaxed text-fg [word-break:keep-all] [overflow-wrap:anywhere]">
            {hand} · {held.length ? held.map(item => handPropLabel(item.propId, bt)).join(", ") : bt("빈손", "Empty")}
            {held.length === 1 && held[0].rig?.autoFingerPose ? <span className="text-fg-2"> · {bt("자동 그립", "Auto grip")}</span> : null}
          </p>
          <div className="flex flex-wrap gap-1">
            {(["pencil", "smartphone", null] as const).map(item => {
              const label = item ? handPropLabel(item, bt) : bt("놓기", "Release");
              const name = item
                ? bt("{hand} {item} 쥐기", "Hold {item} in {hand} hand").replace("{hand}", hand).replace("{item}", label)
                : bt("{hand} 소품 놓기", "Release item in {hand} hand").replace("{hand}", hand);
              const selected = current === item;
              return (
                <button key={item ?? "release"} type="button" aria-label={name} aria-pressed={item ? selected : undefined}
                  disabled={disabled || blocked} aria-disabled={selected || undefined}
                  onClick={() => {
                    if (disabled || blocked || selected) return;
                    const result = changeHandItem(side, item);
                    setError(result === "applied" || result === "unchanged" ? null : { side, reason: result, items });
                  }}
                  className={cn("min-h-11 min-w-11 rounded-lg border px-1 py-1 text-xs font-semibold [word-break:keep-all] [overflow-wrap:anywhere] disabled:cursor-not-allowed",
                    item === "smartphone" ? "flex-[1.5_1_5.25rem]" : "flex-[1_1_3rem]",
                    selected && item ? "border-accent/55 bg-accent-soft text-fg" : "border-line bg-card text-fg-2",
                    selected ? "cursor-default" : "enabled:hover:bg-raised", STUDIO_FOCUS_RING)}>
                  {label}
                </button>
              );
            })}
          </div>
          {!disabled && !blocked && error?.side === side && error.items === items ? (
            <p role="alert" className="text-xs leading-relaxed text-fg [word-break:keep-all]">
              {hand} · {error.reason === "blocked" ? conflict : error.reason === "busy"
                ? bt("작업이 끝나면 다시 시도해 주세요.", "Try again when the current task finishes.")
                : bt("이 손은 자동 그립을 지원하지 않아요.", "This hand doesn’t support auto grip.")}
            </p>
          ) : null}
        </div>
      ))}
      {rows.some(row => row.blocked) ? <p className="text-xs leading-relaxed text-fg-2 [word-break:keep-all]">{conflict}</p> : null}
      {rows.some(row => !row.blocked && row.held[0]?.rig?.autoFingerPose) ? (
        <p className="text-xs leading-relaxed text-fg-2 [word-break:keep-all]">
          {bt("자동 그립이 손 모양보다 우선해요. 놓으면 원래 손 모양이 보여요.", "Auto grip overrides hand poses. Release the item to see the original pose.")}
        </p>
      ) : null}
    </InspectorSection>
  );
}
