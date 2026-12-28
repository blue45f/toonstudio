import { RotateCcw } from "lucide-react";

import { STUDIO_FOCUS_RING } from "../../studio-panel-ui";
import { HAIR_SECTION_PERCENT, hairSectionAdjustments, type HairSection } from "../../vrm/studio-vrm-hair-sections";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

import { CharacterPrecisionRange } from "./CharacterPrecisionRange";
import type { CharacterShaperInspectorProps } from "./character-sculpt-ui-contract";
import type { AvatarForgeHairParams } from "../../vrm/studio-vrm-avatar-forge";

type HairFitKey = `${HairSection}StrandWidth` | "sideLength" | "backLength";
export type AdjustableHairSection = ReturnType<typeof hairSectionAdjustments> & { readonly id: HairSection };

export function HairSectionFit({
  binding, locked, hair, section: available,
}: Pick<CharacterShaperInspectorProps, "binding"> & {
  readonly locked: boolean;
  readonly hair: AvatarForgeHairParams;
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
      <button type="button" disabled={!changed || locked}
        className={cn("flex min-h-11 min-w-11 w-full items-center justify-center gap-1.5 rounded-lg border border-line bg-panel px-2 text-xs font-semibold text-fg-2 hover:bg-raised disabled:opacity-45", STUDIO_FOCUS_RING)}
        onClick={() => binding.commitHairParams(Object.fromEntries(controls.map(({ key }) => [key, neutral] as const)), reset)}>
        <RotateCcw size={14} aria-hidden />{reset}
      </button>
    </div>
  );
}
