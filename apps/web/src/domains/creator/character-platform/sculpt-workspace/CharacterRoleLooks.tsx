import { Check, ChevronDown, Shirt } from "lucide-react";
import { useId, useState } from "react";

import { STUDIO_FOCUS_RING } from "../../studio-panel-ui";
import { CHARACTER_ROLE_LOOKS, type CharacterRoleLook } from "./character-role-looks";

import type { CharacterShaperBinding } from "./character-sculpt-ui-contract";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

/** 옷 색과 머리 모양을 카드에서도 구별할 수 있게 배역별로 그린 작은 옷본. */
function RolePortrait({ look }: { readonly look: CharacterRoleLook }) {
  const florist = look.id === "florist";
  const vendor = look.id === "chestnut-vendor";
  const { hair, top, skin, accessory } = look;
  return (
    <svg viewBox="0 0 64 72" aria-hidden="true" className="h-[63px] w-14 shrink-0">
      <rect width="64" height="72" rx="13" fill={look.bottom.color} />
      <circle cx="32" cy="35" r="28" fill={skin} opacity=".68" />
      <g stroke={look.iris} strokeWidth="1.35" strokeLinejoin="round" strokeLinecap="round">
        {florist && <circle cx="17" cy="31" r="10" fill={hair.shadowColor} />}
        <path d="M5 72Q6 52 22 47L32 45L42 47Q58 52 59 72" fill={top.regions.sleeve?.color ?? top.color} />
        <path d="M17 72L16 51Q32 41 48 51L47 72" fill={top.color} />
        {florist ? (
          <>
            <path d="M20 49L32 66L44 49L35 44H29Z" fill={top.regions.trim?.color} />
            <path d="M19 63H26V69H19ZM38 63H45V69H38Z" fill={top.regions.pocket?.color} />
          </>
        ) : vendor ? (
          <path d="M21 55H43M20 62H44M20 69H44M32 51V72" stroke={look.iris} fill="none" />
        ) : (
          <>
            <path d="M14 51L19 49L21 72H15ZM45 49L50 51L49 72H43Z" fill={accessory.color} />
            <path d="M24 44Q9 45 21 55L32 61L43 55Q55 45 40 44Z" fill={top.regions.hood?.color} />
            <path d="M32 61V72" fill="none" />
          </>
        )}
        <path d="M27 40V47Q32 53 37 47V40" fill={skin} />
        <path d="M17 22Q18 9 32 9Q48 9 47 25L46 35Q44 43 32 46Q20 43 18 35Z" fill={skin} />
        <path fill={hair.baseColor} d={florist
          ? "M17 34C8 19 17 6 30 7C49 3 55 25 46 33L43 23Q35 22 31 15Q28 22 20 24Z"
          : vendor
            ? "M17 33L14 17L25 13H43L50 19L47 33L42 22L33 24L30 21L22 25Z"
            : "M17 33L11 22L15 21L12 16L20 15Q18 7 31 9L30 4L39 9Q51 8 51 22L48 28L46 33L42 22L35 26L36 20L23 26L25 21L18 26Z"} />
        {vendor && <>
          <path d="M15 18Q15 3 32 3T49 18Z" fill={accessory.color} />
          <path d="M14 16Q32 12 50 16V22Q32 19 14 22Z" fill={hair.shadowColor ?? hair.baseColor} />
        </>}
        {florist && <>
          <path d="M14 18C11 12 18 10 20 14C22 9 28 14 24 18C28 23 21 26 19 22C15 26 10 21 14 18Z" fill={accessory.color} />
          <circle cx="19" cy="18" r="2" fill={top.regions.trim?.color ?? skin} />
        </>}
        <path d="M24 29V32M39 29V32" stroke={look.iris} strokeWidth="2.7" />
        <path d="M28 38Q32 41 36 38" fill="none" />
      </g>
    </svg>
  );
}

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
                <RolePortrait look={look} />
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
