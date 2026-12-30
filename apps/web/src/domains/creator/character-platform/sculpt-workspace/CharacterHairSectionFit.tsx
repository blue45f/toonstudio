import { ArrowDown, ArrowUp, RotateCcw } from "lucide-react";

import { AVATAR_FORGE_HAIR_LIMITS } from "../../vrm/studio-vrm-avatar-forge";
import { STUDIO_FOCUS_RING } from "../../studio-panel-ui";
import { HAIR_SECTION_PERCENT, hairSectionAdjustments, type HairSection } from "../../vrm/studio-vrm-hair-sections";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

import { CharacterPrecisionRange } from "./CharacterPrecisionRange";
import type { CharacterShaperInspectorProps } from "./character-sculpt-ui-contract";
import type { AvatarForgeHairParams } from "../../vrm/studio-vrm-avatar-forge";

type HairFitKey = `${HairSection}StrandWidth` | "sideLength" | "backLength";
export type AdjustableHairSection = ReturnType<typeof hairSectionAdjustments> & { readonly id: HairSection };

type HairFitProps = Pick<CharacterShaperInspectorProps, "binding"> & {
  readonly locked: boolean;
  readonly hair: AvatarForgeHairParams;
  readonly before: AvatarForgeHairParams | null;
};

const fitButton = cn("flex min-h-11 min-w-11 w-full items-center justify-center gap-1.5 rounded-lg border border-line bg-panel px-2 text-xs font-semibold text-fg-2 hover:bg-raised disabled:opacity-45", STUDIO_FOCUS_RING);

export function FringeClearance({ binding, locked, hair, before }: HairFitProps) {
  const bt = useBilingual("FringeClearance");
  if (!hairSectionAdjustments(hair, "front").width) return null;
  const { min, max, step } = AVATAR_FORGE_HAIR_LIMITS.fringe;
  const nudge = (direction: number) => Math.min(max, Math.max(min, Number((hair.fringe + direction * step * 5).toFixed(2))));
  const actions = [
    { label: bt("앞머리 올리기", "Raise bangs"), value: nudge(-1), Icon: ArrowUp },
    { label: bt("앞머리 내리기", "Lower bangs"), value: nudge(1), Icon: ArrowDown },
  ];
  return (
    <div className="space-y-1.5 px-3 py-2 text-xs leading-relaxed text-fg-2 [word-break:keep-all]">
      <p className="flex flex-wrap justify-between gap-1 font-semibold">
        {bt("앞머리 길이", "Fringe length")}
        <span className="tabular-nums" aria-live="polite">
          {before && before.fringe !== hair.fringe && <>{before.fringe.toFixed(2)}× → </>}{hair.fringe.toFixed(2)}×
        </span>
      </p>
      <div className="grid grid-cols-2 gap-1.5">
        {actions.map(({ label, value, Icon }) => (
          <button key={label} type="button" className={fitButton} disabled={locked || value === hair.fringe}
            onClick={() => binding.commitHairParams({ fringe: value }, label)}>
            <Icon size={14} className="shrink-0" aria-hidden />{label}
          </button>
        ))}
      </div>
      <p>{bt("눈이나 눈썹이 가리면 앞머리를 올려 보세요. ‘잠깐 확대’에서 정면과 좌우 사선을 확인하세요.",
        "If bangs cover the eyes or brows, raise them. Use Zoom in to check the front and both angles.")}</p>
    </div>
  );
}

export function HairSectionFit({
  binding, locked, hair, before, section: available,
}: HairFitProps & {
  readonly section: AdjustableHairSection;
}) {
  const bt = useBilingual("HairSectionFit");
  const { min, max, neutral } = HAIR_SECTION_PERCENT;
  const section = available.id;
  const controls: { key: HairFitKey; label: string }[] = [];
  if (available.length && section !== "front") {
    controls.push({ key: `${section}Length`, label: section === "side"
      ? bt("옆머리 길이", "Side hair length") : bt("뒷머리 길이", "Back hair length") });
  }
  if (available.width) {
    const width = {
      front: bt("앞머리 가닥 폭", "Fringe strand width"),
      side: bt("옆머리 가닥 폭", "Side strand width"),
      back: bt("뒷머리 가닥 폭", "Back strand width"),
    };
    controls.push({ key: `${section}StrandWidth`, label: width[section] });
  }
  if (!controls.length) return null;
  const reset = {
    front: bt("앞머리 폭을 100%로", "Reset fringe width to 100%"),
    side: bt("옆머리 치수를 100%로", "Reset side hair to 100%"),
    back: bt("뒷머리 치수를 100%로", "Reset back hair to 100%"),
  }[section];
  const restore = {
    front: bt("앞머리 치수 되돌리기", "Restore fringe measurements"),
    side: bt("옆머리 치수 되돌리기", "Restore side measurements"),
    back: bt("뒷머리 치수 되돌리기", "Restore back measurements"),
  }[section];
  const dimensions: (HairFitKey | "fringe")[] = controls.map(({ key }) => key);
  if (section === "front") dimensions.push("fringe");
  const previous = before && dimensions.some(key => before[key] !== hair[key])
    ? Object.fromEntries(dimensions.map(key => [key, before[key] ?? neutral])) : null;
  const changed = controls.some(({ key }) => (hair[key] ?? neutral) !== neutral);
  return (
    <div className="space-y-2">
      {controls.map(({ key, label }) => (
        <CharacterPrecisionRange key={key} binding={binding} label={label} editLabel={label}
          value={hair[key] ?? neutral} min={min} max={max} defaultValue={neutral} step={1}
          disabled={locked} format={value => Math.round(value) + "%"}
          stepForValue={value => ({ kind: "forge-hair", hair: { [key]: Math.round(value) } })}
          onCommit={value => binding.commitHairParams({ [key]: Math.round(value) }, label)} />
      ))}
      {previous && (
        <button type="button" disabled={locked} className={fitButton}
          onClick={() => binding.commitHairParams(previous, restore)}>
          <RotateCcw size={14} aria-hidden />{restore}
        </button>
      )}
      <button type="button" disabled={!changed || locked} className={fitButton}
        onClick={() => binding.commitHairParams(Object.fromEntries(controls.map(({ key }) => [key, neutral] as const)), reset)}>
        <RotateCcw size={14} aria-hidden />{reset}
      </button>
    </div>
  );
}
