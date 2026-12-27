import { RotateCcw, SlidersHorizontal } from "lucide-react";
import { useState } from "react";

import { STUDIO_FOCUS_RING } from "../../studio-panel-ui";
import { HAIR_MOTION_KEYS } from "../../vrm/studio-vrm-hair-motion";
import { hasVrmHairJoints } from "../../vrm/studio-vrm-physics";
import { HAIR_SECTIONS, HAIR_SECTION_PERCENT, hairSectionAdjustments, type HairSection } from "../../vrm/studio-vrm-hair-sections";
import { AVATAR_FORGE_HAIR_STYLE_RECIPES } from "../../vrm/studio-vrm-avatar-forge";
import { useT } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

import { currentHairPalette } from "./character-hair-combinations";
import { CharacterPrecisionRange } from "./CharacterPrecisionRange";
import { formatCharacterNumber } from "./character-sculpt-precision";
import { resolveHairCommitPatch } from "./character-sculpt-custom-quality";
import { CharacterColorControl, CharacterRangeControl } from "./CharacterSculptControls";
import { InspectorNote, InspectorSection, InspectorToggleRow } from "./CharacterSculptInspectorParts";
import type { CharacterShaperInspectorProps } from "./character-sculpt-ui-contract";
import type { AvatarForgeHairParams } from "../../vrm/studio-vrm-avatar-forge";

type HairAdvancedControlsProps = Pick<CharacterShaperInspectorProps, "binding"> & {
  readonly locked: boolean;
  readonly hair: AvatarForgeHairParams;
  readonly baseColor: string;
  readonly tipColor: string;
  readonly hasCut: boolean;
  readonly replaceOriginal: boolean;
};

type HairFitKey = `${HairSection}StrandWidth` | "sideLength" | "backLength";
type AdjustableSection = ReturnType<typeof hairSectionAdjustments> & { readonly id: HairSection };

function HairSectionFit({
  binding, locked, hair, section: available,
}: Pick<HairAdvancedControlsProps, "binding" | "locked" | "hair"> & { readonly section: AdjustableSection }) {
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

export function CharacterShaperHairAdvancedControls({
  binding, locked: inspectorLocked, hair, baseColor, tipColor, hasCut, replaceOriginal,
}: HairAdvancedControlsProps) {
  const t = useT();
  const bt = useBilingual("CharacterShaperHairAdvancedControls");
  const locked = inspectorLocked || binding.compareActive || binding.previewEntryId != null;
  const [selected, setSelected] = useState<HairSection | null>(null);
  const adjustable = hasCut ? HAIR_SECTIONS.map(({ id }) => ({ id, ...hairSectionAdjustments(hair, id) }))
    .filter(({ width, length }) => width || length) : [];
  const section = selected ? adjustable.find(part => part.id === selected) : adjustable[0];
  const palette = currentHairPalette(
    hair, binding.profile.originalHairColors, binding.snapshot.customColors.hair, binding.recipe.colors.hairTip,
  );
  const partColors = HAIR_SECTIONS.some(({ id }) => hair[`${id}Tint`]);
  function commitPart(patch: Partial<AvatarForgeHairParams>, label: string) {
    const activation = hasCut ? {} : {
      ...AVATAR_FORGE_HAIR_STYLE_RECIPES.bob, style: "bob" as const,
      baseColor: palette?.baseColor ?? baseColor,
      tipColor: palette?.tipColor ?? tipColor,
    };
    binding.commitHairParams(resolveHairCommitPatch({ ...activation, ...patch }, {
      style: hasCut ? hair.style : "none", replaceOriginal,
    }), label);
  }
  return (
    <InspectorSection
      title={t("studio.character.hairParts.title", "앞·옆·뒷머리 조합")}
      hint={t("studio.character.hairParts.hint", "한 부위씩 커트를 바꾸거나 색을 다르게 칠할 수 있어요.")}
      collapsible
      defaultOpen={false}
    >
      <div data-testid="shaper-hair-three-part-strip" className="space-y-2">
        {HAIR_SECTIONS.map(({ id, name, options }) => {
          const partKey = `${id}Part` as const;
          const label = t(`studio.character.hairParts.${id}`, name);
          const canAdjust = adjustable.some(part => part.id === id);
          return (
            <div key={id} className="grid grid-cols-[minmax(4.5rem,2fr)_minmax(2.75rem,3fr)] items-center gap-2 text-xs text-fg-2">
              {canAdjust ? (
                <button type="button" aria-pressed={section?.id === id} disabled={locked}
                  aria-label={bt("{part} 다듬기", "Adjust {part}").replace("{part}", label)}
                  onClick={() => setSelected(id)}
                  className={cn("inline-flex min-h-11 min-w-11 items-center justify-center gap-1 rounded-lg border px-1 font-semibold disabled:opacity-45",
                    STUDIO_FOCUS_RING, section?.id === id ? "border-accent bg-accent-soft text-accent" : "border-line bg-card hover:bg-raised")}>
                  <SlidersHorizontal size={14} aria-hidden className="shrink-0" />
                  <span className="min-w-0 [overflow-wrap:anywhere]">{label}</span>
                </button>
              ) : <span className="min-w-0 [overflow-wrap:anywhere]">{label}</span>}
              <select
                aria-label={t(`studio.character.hairParts.${id}Select`, `3분할 ${name} 파츠`)}
                disabled={locked}
                value={hair[partKey] ?? ""}
                onChange={(event) => {
                  setSelected(id);
                  commitPart({ [partKey]: event.currentTarget.value || undefined }, `헤어: ${label}`);
                }}
                className={cn("min-h-11 min-w-11 rounded-lg border border-line bg-panel px-2 text-xs text-fg", STUDIO_FOCUS_RING)}
              >
                <option value="">{t("studio.character.hairParts.base", "기본 스타일")}</option>
                {options.map((option) => (
                  <option key={option.id} value={option.id}>{t(`studio.character.hairParts.${option.id}`, option.labelKo)}</option>
                ))}
              </select>
            </div>
          );
        })}
      </div>
      {section && <HairSectionFit hair={hair} binding={binding} locked={locked} section={section} />}
      <InspectorToggleRow
        label={t("studio.character.hairParts.tint", "부위별 색상")}
        hint={t("studio.character.hairParts.tintHint", "끄면 세 부위가 헤어 팔레트의 기본색을 따라요.")}
        checked={partColors}
        disabled={locked}
        onToggle={() => {
          const color = partColors ? undefined : palette?.baseColor ?? baseColor;
          commitPart({ frontTint: color, sideTint: color, backTint: color }, "헤어: 부위별 색상");
        }}
      />
      {partColors && HAIR_SECTIONS.map(({ id, name }) => {
        const tintKey = `${id}Tint` as const;
        const label = t(`studio.character.hairParts.${id}`, name);
        return <CharacterColorControl key={id} label={t(`studio.character.hairParts.${id}Color`, `${name} 색`)}
          value={hair[tintKey] ?? baseColor} disabled={locked}
          allowClear={!!hair[tintKey]}
          clearLabel={bt("{part} 색을 기본색으로", "Use the base color for {part}").replace("{part}", label)}
          onCommit={(color) => commitPart({ [tintKey]: color ?? undefined }, `헤어: ${label} 색`)} />;
      })}
    </InspectorSection>
  );
}

/** 움직임은 원본 모델의 머리 관절에만 적용한다. 생성한 헤어의 조형 설정과 분리한다. */
export function CharacterHairMotionControls({
  h, binding, hair, locked,
}: Pick<CharacterShaperInspectorProps, "h" | "binding"> & Pick<HairAdvancedControlsProps, "hair" | "locked">) {
  const bt = useBilingual("CharacterShaperHairAdvancedControls");
  const available = hasVrmHairJoints(h.vrm);
  const changed = HAIR_MOTION_KEYS.some((key) => (hair[key] ?? 1) !== 1);
  const title = bt("머리카락 움직임", "Hair movement");
  const reset = bt("머리카락 움직임 초기화", "Reset hair movement");
  const axes = [
    { key: "motionStiffness", label: bt("탄성", "Stiffness"),
      hint: bt("높을수록 원래 모양으로 빨리 돌아와요.", "Higher values restore the original shape faster.") },
    { key: "motionGravity", label: bt("중력", "Gravity"),
      hint: bt("높을수록 아래로 더 처져요.", "Higher values pull hair downward.") },
    { key: "motionDrag", label: bt("공기 저항", "Air resistance"),
      hint: bt("높을수록 흔들림이 빨리 멎어요.", "Higher values slow the swing sooner.") },
  ] as const;
  return (
    <InspectorSection title={title} collapsible defaultOpen={false}>
      <div data-testid="shaper-hair-springbone-controls" className="space-y-2 [word-break:keep-all]">
        {!available ? (
          <InspectorNote>
            {bt("이 모델에는 움직임을 조절할 수 있는 머리카락 관절이 없어요.",
              "This model has no adjustable hair joints.")}
          </InspectorNote>
        ) : (
          <>
            <p className="text-xs leading-relaxed text-fg-2">
              {bt("원본 머리 전체에 같은 배율을 적용해요. 100%에서 부위별 원래 값이 유지돼요.",
                "The same scale applies to all original hair. At 100%, each part keeps its own values.")}
            </p>
            {hair.replaceOriginal && (
              <InspectorNote>
                {bt("원본 헤어가 숨겨져 있어요. 원본을 다시 표시하면 움직임을 볼 수 있어요.",
                  "Original hair is hidden. Show it to see the movement.")}
              </InspectorNote>
            )}
            {axes.map(({ key, label, hint }) => (
              <CharacterRangeControl key={key} label={label} hint={hint}
                value={(hair[key] ?? 1) * 100} min={0} max={200} step={1}
                format={(percent) => formatCharacterNumber(percent, 1) + "%"}
                defaultValue={100} disabled={locked}
                onCommit={(percent) => binding.commitHairParams({ [key]: percent / 100 }, title + " · " + label)}
              />
            ))}
          </>
        )}
        {(available || changed) && (
          <button type="button" className={STUDIO_FOCUS_RING + " min-h-11 w-full rounded-lg border border-line bg-panel px-3 text-xs font-bold text-fg disabled:opacity-60"}
            disabled={locked || !changed}
            onClick={() => binding.commitHairParams({ motionStiffness: 1, motionGravity: 1, motionDrag: 1 }, reset)}>
            {reset}
          </button>
        )}
      </div>
    </InspectorSection>
  );
}
