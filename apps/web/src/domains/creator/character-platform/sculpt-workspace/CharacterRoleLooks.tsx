import { Check, ChevronDown, Shirt } from "lucide-react";
import { useId, useState } from "react";

import { STUDIO_FOCUS_RING } from "../../studio-panel-ui";
import { CharacterStylePortrait } from "../../vrm/CharacterStylePortrait";
import { CHARACTER_ROLE_LOOKS, type CharacterRoleLook } from "./character-role-looks";

import type { CharacterShaperBinding } from "./character-sculpt-ui-contract";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

export function CharacterRoleLooks({ binding, disabled, results }: {
  readonly results?: readonly CharacterRoleLook[];
  readonly binding: CharacterShaperBinding;
  readonly disabled: boolean;
}) {
  const bt = useBilingual("CharacterRoleLooks");
  const [open, setOpen] = useState(Boolean(results));
  const [failed, setFailed] = useState(false);
  const listId = useId();
  const controls = binding.roleLooks;
  if (!controls) return null;
  const title = bt("배역별 스타일", "Character roles");
  const locked = disabled || binding.compareActive || Boolean(binding.previewEntryId) || !controls.available;
  return (
    <section aria-label={title} className="mx-3 mt-2 min-w-0 rounded-xl border border-line bg-card p-2 text-xs text-fg [word-break:keep-all]">
      <button
        type="button" aria-expanded={open} aria-controls={listId}
        className={cn("flex min-h-11 w-full flex-wrap items-center gap-1.5 rounded-lg px-2 text-left font-bold hover:bg-raised", STUDIO_FOCUS_RING)}
        onClick={() => { setOpen(!open); setFailed(false); }}
      >
        <Shirt size={15} aria-hidden />
        <span>{title}</span>
        <span className="rounded-md border border-line bg-panel px-1.5 py-1 font-medium">{bt("실험 의상", "Experimental outfits")}</span>
        <ChevronDown size={14} aria-hidden className={cn("ml-auto", open && "rotate-180")} />
      </button>
      <div id={listId} hidden={!open}>
        <p className="px-1 pb-2 leading-relaxed text-fg-2">
          {controls.available
            ? bt("체형과 얼굴, 헤어, 옷, 장식을 한 번에 바꿔요. 포즈에 따라 옷이 몸과 겹칠 수 있어요.",
              "Change build, face, hair, clothing and accessories together. Check the fit in your pose.")
            : bt("의상 치수와 장식 부착 위치를 확인할 수 있는 모델이 필요해요.",
              "Choose a model with outfit measurements and accessory anchors.")}
        </p>
        {open && <div className="grid gap-1.5" role="group" aria-label={title}>
          {(results ?? CHARACTER_ROLE_LOOKS).map(look => {
            const label = bt(look.name.ko, look.name.en);
            const active = controls.matches(look);
            const issue = controls.accessoryIssue(look);
            const blocked = locked || Boolean(issue);
            const description = issue === "clips-full"
              ? bt("양쪽에 머리핀이 있어요. 한쪽 핀을 빼면 이 배역을 적용할 수 있어요.",
                "Both sides already have a hair clip. Remove one clip to apply this role.")
              : issue === "invalid"
                ? bt("원고에 저장된 머리핀 위치를 확인해 주세요.", "Check the hair clip placement in your document.")
                : bt(look.details.ko, look.details.en);
            return (
              <button key={look.id} type="button" aria-pressed={active} aria-label={label} aria-describedby={`${listId}-${look.id}`}
                data-testid={`character-role-${look.id}`} disabled={blocked}
                onClick={() => { if (!blocked) setFailed(!controls.apply(look, label)); }}
                className={cn(
                  "flex min-h-11 min-w-0 items-center gap-2 rounded-xl border p-2 text-left disabled:cursor-not-allowed",
                  active ? "border-accent bg-accent-soft" : "border-line bg-panel enabled:hover:bg-raised", STUDIO_FOCUS_RING,
                )}>
                <span aria-hidden className="grid size-[4.5rem] shrink-0 place-items-center overflow-hidden rounded-lg bg-card">
                  <CharacterStylePortrait id={look.id}>
                    <Shirt size={26} color={look.top.color} />
                  </CharacterStylePortrait>
                </span>
                <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                  <span className="flex items-center gap-1 font-bold">{label}{active && <Check size={14} className="shrink-0" aria-hidden />}</span>
                  <span id={`${listId}-${look.id}`} className="mt-0.5 block leading-snug text-fg-2">{description}</span>
                  <span aria-hidden className="mt-1.5 flex gap-1">
                    {[look.hair.baseColor, look.top.color, look.bottom.color, look.shoes.color, look.accessory.color].map(color =>
                      <span key={color} className="h-2 w-4 rounded-sm border border-line" style={{ backgroundColor: color }} />)}
                  </span>
                </span>
              </button>
            );
          })}
        </div>}
        {failed && <p role="alert" className="mt-2 px-1 text-fg">
          {bt("배역을 적용하지 못했어요. 모델과 장식의 상태를 확인해 주세요.",
            "Could not apply the role. Check the model and its accessories.")}
        </p>}
      </div>
    </section>
  );
}
