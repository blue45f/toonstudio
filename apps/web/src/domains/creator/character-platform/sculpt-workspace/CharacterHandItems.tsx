import { useState, useSyncExternalStore } from "react";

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

const noSubscription = () => () => {};

export function CharacterHandItems({ hands, items, disabled, changeHandItem, propFileFailures }: {
  readonly hands: readonly { readonly side: Side; readonly hand: string }[];
  readonly items: readonly PropInstance[];
  readonly disabled: boolean;
  readonly changeHandItem: ChangeHandItem;
  readonly propFileFailures?: CharacterOutputHost["propFileFailures"];
}) {
  const bt = useBilingual("CharacterHandItems");
  const failures = useSyncExternalStore(propFileFailures?.subscribe ?? noSubscription,
    () => propFileFailures?.getSnapshot(), () => undefined);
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
    const failed = held.filter(item => failures?.some(entry => entry.uid === item.uid && entry.propId === item.propId));
    const autoGrip = !failed.length && held.length === 1 && held[0].rig?.autoFingerPose;
    const namedOnButton = held.length === 1 && (current === "pencil" || current === "smartphone");
    return { side, hand, held, blocked, current, autoGrip, failed, namedOnButton };
  });
  const conflict = bt("양손에 걸치거나 겹친 소품은 고급 편집에서 바꿔 주세요.", "Use advanced editing for two-handed or overlapping items.");
  return (
    <InspectorSection title={bt("손 소품", "Hand items")}>
      {rows.map(({ side, hand, held, blocked, current, autoGrip, failed, namedOnButton }) => (
        <div key={side} role="group" aria-label={hand + " " + bt("소품", "hand items")}
          className="grid min-w-0 grid-cols-[minmax(0,1.2fr)_minmax(44px,1fr)_minmax(44px,1.55fr)_minmax(44px,1.1fr)] gap-1 text-xs [word-break:keep-all] [overflow-wrap:anywhere]">
          <p role="status" aria-atomic="true" className="relative flex min-w-0 flex-col justify-center font-medium leading-tight text-fg-2">
            <strong className="font-bold text-fg">{hand}</strong>
            {/* 선택 버튼에 이름이 보이는 경우에도 상태 변경은 손과 소품을 함께 읽어 준다. */}
            <span className={namedOnButton && (autoGrip || failed.length) ? "sr-only" : undefined}>
              <span className="sr-only"> · </span>{held.length ? held.map(item => handPropLabel(item.propId, bt)).join(", ") : bt("빈손", "Empty")}
            </span>
            {autoGrip ? <span><span className="sr-only"> · </span>{bt("자동 그립", "Auto grip")}</span> : null}
          </p>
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
                className={cn("min-h-11 min-w-[44px] whitespace-normal rounded-lg border px-0.5 py-1 text-xs font-semibold leading-tight [word-break:keep-all] [overflow-wrap:anywhere] disabled:cursor-not-allowed",
                  selected && item ? "border-accent bg-scrim text-on-scrim [--color-disabled-fg:var(--color-on-scrim)]" : "border-line bg-card text-fg",
                  selected ? "cursor-default" : "enabled:hover:bg-raised", STUDIO_FOCUS_RING)}>
                {label}
              </button>
            );
          })}
          {failed.length > 0 ? (
            <p role="alert" className="col-span-full min-w-0 leading-relaxed text-fg">
              <strong>{hand} · {failed.map(item => handPropLabel(item.propId, bt)).join(", ")}</strong>
              {" · "}{bt("3D 파일을 불러오지 못했어요.", "The 3D file failed to load.")}{" "}
              {blocked ? bt("고급 편집에서 놓았다가 다시 쥐어 주세요.", "Release the item in advanced editing, then hold it again.")
                : bt("놓았다가 다시 쥐어 주세요.", "Release the item, then hold it again.")}
            </p>
          ) : null}
          {!disabled && !blocked && error?.side === side && error.items === items ? (
            <p role="alert" className="col-span-full leading-relaxed text-fg">
              {hand} · {error.reason === "blocked" ? conflict : error.reason === "busy"
                ? bt("작업이 끝나면 다시 시도해 주세요.", "Try again when the current task finishes.")
                : bt("이 손은 자동 그립을 지원하지 않아요.", "This hand doesn’t support auto grip.")}
            </p>
          ) : null}
        </div>
      ))}
      {rows.some(row => row.blocked) ? <p className="text-xs leading-relaxed text-fg-2 [word-break:keep-all]">{conflict}</p> : null}
      {rows.every(row => !row.failed.length) && rows.some(row => !row.blocked && row.autoGrip) ? (
        <p className="text-xs leading-relaxed text-fg-2 [word-break:keep-all]">
          {bt("자동 그립이 손 모양보다 우선해요. 놓으면 원래 손 모양이 보여요.", "Auto grip overrides hand poses. Release the item to see the original pose.")}
        </p>
      ) : null}
    </InspectorSection>
  );
}
