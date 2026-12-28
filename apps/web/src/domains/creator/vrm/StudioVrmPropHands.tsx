import { ArrowLeftRight, Hand, Plus } from "lucide-react";
import { useId, useLayoutEffect, useRef, type KeyboardEvent } from "react";

import { STUDIO_FOCUS_RING } from "../studio-panel-ui";
import { boneLabel, handPropLabel, heldOn, holdingHand, isHandBone, oppositeHand, type VrmHandReplacement } from "./studio-vrm-prop-hands";
import { propDefById, PROP_ATTACH_BONES, type PropAttachBone, type PropDef, type PropInstance } from "./studio-vrm-props";

import type { studioVrmHairClipCopy } from "./studio-vrm-hair-clip-copy";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { isImeKeyboardEvent } from "@/shared/lib/palette-ime-guard";
import { cn } from "@/shared/lib/utils";

type Copy = (ko: string, en: string) => string;
type Add = (definition: PropDef, replace?: VrmHandReplacement) => void;

const buttonClass = "min-h-11 min-w-11 rounded-lg border border-line bg-card px-2 text-xs font-semibold text-fg hover:bg-raised disabled:opacity-50 [word-break:keep-all] [overflow-wrap:anywhere]";

export function StudioVrmPropAttachmentPoint({ item, items, disabled, onChange }: {
  readonly item: PropInstance;
  readonly items: readonly PropInstance[];
  readonly disabled: boolean;
  readonly onChange: (bone: PropAttachBone) => void;
}) {
  const bt = useBilingual("StudioVrmPropAttachmentPoint");
  const id = useId();
  const hand = holdingHand(item);
  const other = oppositeHand(item.bone);
  const matches = heldOn(items, other);
  const canSwap = hand && matches.length === 1 && heldOn(items, hand).length === 1;
  const oppositeLabel = boneLabel(other, bt);
  const swap = canSwap ? bt("{item} 자리와 맞바꾸기", "Swap with {item}").replace("{item}", handPropLabel(matches[0].propId, bt)) : null;
  return (
    <div className="mt-3 space-y-1.5 text-xs font-semibold text-fg-2">
      <label htmlFor={id}>{bt("부착 부위", "Attach to")}</label>
      <select id={id} value={item.bone} disabled={disabled}
        className={cn("min-h-11 w-full rounded-lg border border-line bg-card px-2.5 text-xs text-fg disabled:opacity-45", STUDIO_FOCUS_RING)}
        onChange={event => {
          const bone = PROP_ATTACH_BONES.find(id => id === event.currentTarget.value);
          if (bone && bone !== item.bone) onChange(bone);
        }}>
        {PROP_ATTACH_BONES.map(bone => {
          const occupied = isHandBone(bone) && bone !== item.bone && heldOn(items, bone).length > 0
            && propDefById(item.propId)?.category === "hand";
          const label = boneLabel(bone, bt);
          return <option key={bone} value={bone} disabled={occupied && !canSwap}>
            {occupied && swap ? `${label} · ${swap}` : label}
          </option>;
        })}
      </select>
      {hand && (canSwap || !matches.length) && (
        <button type="button" disabled={disabled} onClick={() => onChange(other)}
          className={cn(buttonClass, "flex w-full items-center justify-center gap-1.5 border-accent/40 bg-accent-soft", STUDIO_FOCUS_RING)}>
          <ArrowLeftRight size={15} aria-hidden className="shrink-0" />
          <span>{swap ?? bt("{hand}으로 옮기기", "Move to {hand}").replace("{hand}", oppositeLabel)}</span>
        </button>
      )}
    </div>
  );
}

export function CatalogButton({ definition, clip, disabled, onAdd, bt }: {
  readonly bt: Copy;
  readonly clip: ReturnType<typeof studioVrmHairClipCopy>;
  readonly definition: PropDef;
  readonly disabled: boolean;
  readonly onAdd: (definition: PropDef, origin: HTMLButtonElement) => void;
}) {
  const label = clip?.label ?? handPropLabel(definition.id, bt);
  return (
    <button type="button" disabled={disabled}
      aria-label={clip ? `${clip.action("{clip} 추가.", "Add {clip}.")} ${clip.hint}`
        : bt(`${definition.label} 추가. ${definition.hint}`, `Add ${label}`)}
      title={clip?.hint}
      className={cn("flex min-h-12 min-w-11 items-center justify-between gap-1.5 rounded-lg border border-line bg-card px-2 py-1.5 text-left text-fg-2 transition-colors hover:border-accent/40 hover:bg-raised hover:text-fg disabled:cursor-not-allowed disabled:opacity-40",
        STUDIO_FOCUS_RING)}
      onClick={event => onAdd(definition, event.currentTarget)}>
      <span className="min-w-0 text-xs font-semibold leading-tight break-keep [overflow-wrap:anywhere]">{label}</span>
      <Plus size={14} className="shrink-0 text-accent" aria-hidden />
    </button>
  );
}

export interface PendingHandChoice {
  readonly definition: PropDef;
  readonly origin: HTMLButtonElement;
  readonly items: readonly PropInstance[];
}

export function StudioVrmHandPrompt({ active, close, add }: {
  readonly active: PendingHandChoice;
  readonly close: () => void;
  readonly add: Add;
}) {
  const bt = useBilingual("StudioVrmHandPrompt");
  const cancel = useRef<HTMLButtonElement>(null);
  const title = useId();
  useLayoutEffect(() => { cancel.current?.focus(); }, [active]);

  function cancelChoice() {
    close();
    active.origin.focus();
  }

  function escape(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.key !== "Escape" || isImeKeyboardEvent(event.nativeEvent)) return;
    event.preventDefault();
    event.stopPropagation();
    cancelChoice();
  }

  return (
    <div role="group" aria-labelledby={title} data-studio-escape-scope="true"
      className="my-2 space-y-1.5 rounded-xl border border-accent/50 bg-accent-soft p-2 text-xs text-fg [word-break:keep-all]">
      <p className="font-bold" id={title}>{bt("어느 손에 들까요? · {item}", "Choose a hand for {item}.")
        .replace("{item}", handPropLabel(active.definition.id, bt))}</p>
      <p>{bt("고른 손의 소품만 교체해요. 실행 취소로 되돌릴 수 있어요.", "Only the item in that hand will be replaced. You can undo this.")}</p>
      <div className="grid grid-cols-2 gap-1.5">
        {(["rightHand", "leftHand"] as const).map(hand => {
          const held = heldOn(active.items, hand);
          const [old] = held;
          const single = held.length === 1;
          const side = boneLabel(hand, bt);
          const action = single ? bt("{item} 교체", "Replace {item}").replace("{item}", handPropLabel(old.propId, bt))
            : bt("겹친 소품을 먼저 정리하세요.", "Remove overlapping items first.");
          return <button key={hand} type="button" disabled={!single} aria-label={`${side} ${action}`} onKeyDown={escape}
            className={cn(buttonClass, "flex flex-col items-center justify-center gap-1 px-1 py-1.5", STUDIO_FOCUS_RING)}
            onClick={() => {
              if (!single) return;
              close();
              add(active.definition, { hand, uid: old.uid });
            }}>
            <span className="inline-flex items-center justify-center gap-1"><Hand aria-hidden size={14} />{side}</span>{" "}
            <span>{action}</span>
          </button>;
        })}
      </div>
      <button type="button" ref={cancel} className={cn(buttonClass, "w-full", STUDIO_FOCUS_RING)}
        onKeyDown={escape} onClick={cancelChoice}>{bt("교체 취소", "Cancel replacement")}</button>
    </div>
  );
}
