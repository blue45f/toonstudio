import { Check, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";

import { STUDIO_FOCUS_RING } from "../../studio-panel-ui";
import { frozenStatus3Text } from "../../studio-authoring-tools-status-i18n";
import { StudioVrmHairClipSide } from "../../vrm/StudioVrmHairClipSide";
import { studioVrmHairClipCopy } from "../../vrm/studio-vrm-hair-clip-copy";
import { getStudioVrmHairClip, isStudioVrmHairClip } from "../../vrm/studio-vrm-hair-clips";
import { defaultPropRigScale } from "../../vrm/studio-vrm-prop-profile";
import { propDefById, type PropInstance } from "../../vrm/studio-vrm-props";
import { characterAccessoryEntry, commitHostAccessory, type CharacterAccessoryEdit } from "./character-accessory-settings";
import { CharacterColorControl, CharacterRangeControl } from "./CharacterSculptControls";
import { InspectorNote, InspectorSection } from "./CharacterSculptInspectorParts";

import type { CharacterShaperInspectorProps } from "./character-sculpt-ui-contract";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

type Props = Pick<CharacterShaperInspectorProps, "h" | "binding"> & {
  readonly locked: boolean;
  readonly hairOnly?: boolean;
};

/** 머리 장식은 소품 카드와 같은 장착 명령을 쓰고, 좌우와 색은 선택한 인스턴스에만 적용한다. */
export function CharacterAccessoryEditor({ h, binding, locked, hairOnly = false }: Props) {
  const bt = useBilingual("CharacterShaperInspector");
  const [error, setError] = useState<string | null>(null);
  const report = (result: { readonly ok: boolean; readonly reason: string | null }) =>
    setError(result.ok ? null : result.reason ?? bt("액세서리를 변경하지 못했어요.", "Could not edit the accessory."));
  const equipped: readonly PropInstance[] = Array.isArray(h.vrmPropItems) ? h.vrmPropItems : [];
  const choices = useMemo(() => hairOnly ? binding.catalog.entries.flatMap(entry => {
    if (entry.slot !== "accessory" || entry.apply.kind !== "prop") return [];
    const clip = getStudioVrmHairClip(entry.apply.propId);
    return clip ? [{ entry, clip }] : [];
  }) : [], [hairOnly, binding.catalog.entries]);
  const items = hairOnly ? equipped.filter(item => isStudioVrmHairClip(item.propId)) : equipped;
  const clips = items.map(item => studioVrmHairClipCopy(item.propId, bt));
  const names = items.map((item, index) => clips[index]?.label ?? propDefById(item.propId)?.label ?? item.propId);
  const seen = new Map<string, number>();
  const disabled = locked || binding.compareActive || Boolean(binding.previewEntryId) || (hairOnly && !binding.profile.propsReady);
  const title = bt("머리 장식", "Hair accessories");
  return (
    <InspectorSection title={hairOnly ? title : "장착한 액세서리"} collapsible={hairOnly} defaultOpen={false}
      hint={hairOnly ? undefined : "여러 개를 함께 달 수 있어요. 카드로 추가하고 여기서 다듬어요."}>
      {hairOnly && (binding.profile.propsReady ? (
        <>
          <p className="text-xs leading-relaxed text-fg-2">
            {bt("새 핀은 인물 왼쪽에 꽂혀요. 같은 쪽의 핀은 교체돼요.",
              "New clips go on the character’s left and replace any clip on that side.")}
          </p>
          <div role="group" aria-label={bt("머리핀 선택", "Choose hair clips")} className="grid grid-cols-3 gap-1.5">
            {choices.map(({ entry, clip }) => {
              const selected = binding.snapshot.propIds.includes(clip.id);
              const label = bt(clip.label, clip.labelEn);
              return (
                <button key={entry.id} type="button" data-character-hair-clip={clip.id}
                  disabled={disabled || binding.evaluate(entry).status === "unavailable"}
                  aria-pressed={selected} onClick={() => report(binding.commit(entry))}
                  className={cn("relative grid min-h-11 min-w-11 content-start justify-items-center gap-1 rounded-xl border px-1 py-1.5",
                    "text-xs font-semibold text-fg hover:bg-raised disabled:cursor-not-allowed disabled:opacity-45",
                    selected ? "border-accent bg-accent-soft" : "border-line bg-card", STUDIO_FOCUS_RING)}>
                  <img src={clip.thumbnailUrl} width={64} height={48} alt="" className="h-11 w-full max-w-16 object-contain" />
                  <span className="min-w-0 [overflow-wrap:anywhere]">{label}</span>
                  {selected && <span aria-hidden className="absolute right-1 top-1 grid size-5 place-items-center rounded-full bg-accent text-on-accent">
                    <Check size={14} />
                  </span>}
                </button>
              );
            })}
          </div>
        </>
      ) : <InspectorNote>{bt("이 모델에는 머리핀을 꽂을 수 없어요.", "This model doesn’t support hair clips.")}</InspectorNote>)}
      {error ? <p role="alert" className="text-xs text-bad [word-break:keep-all]">{error}</p> : null}
      {!hairOnly && !items.length && (
        <InspectorNote>{frozenStatus3Text("studio.frozenStatus3.shaper.emptyNoAccessory", "아직 장착한 액세서리가 없어요.")}</InspectorNote>
      )}
      {items.map((item, index) => {
        const clip = clips[index];
        const name = names[index];
        const ordinal = (seen.get(name) ?? 0) + 1;
        seen.set(name, ordinal);
        const label = ordinal > 1 || names.includes(name, index + 1) ? `${name} ${ordinal}` : name;
        const removeLabel = clip?.action("{clip} 빼기", "Remove {clip}", label) ?? `${label} 빼기`;
        const scale = item.rig ? item.rig.deltaScale : item.scale;
        const commit = (edit: CharacterAccessoryEdit, action: string) => {
          // 귀·손 소품은 별도 슬롯에서 관리한다.
          const result = binding.commitAccessory && characterAccessoryEntry(item.propId)
            ? binding.commitAccessory(item, edit, `${label} ${action}`)
            : commitHostAccessory(h, item, edit);
          report(result);
        };
        return (
          <div key={item.uid} className="space-y-2 rounded-xl border border-line/80 bg-card/70 p-2.5">
            <div className="flex items-center justify-between gap-2">
              <p className={cn("min-w-0 text-xs font-bold text-fg", clip ? "break-keep [overflow-wrap:anywhere]" : "truncate")}>{label}</p>
              <button
                type="button"
                disabled={disabled}
                aria-label={removeLabel}
                title={removeLabel}
                onClick={() => commit({ kind: "remove" }, bt("빼기", "Remove"))}
                className={cn(
                  "grid size-11 shrink-0 place-items-center rounded-lg border border-line bg-panel text-fg-3",
                  "transition-colors hover:border-bad/50 hover:text-bad disabled:cursor-not-allowed disabled:opacity-40 motion-reduce:transition-none",
                  STUDIO_FOCUS_RING,
                )}
              >
                <Trash2 size={14} aria-hidden />
              </button>
            </div>
            <StudioVrmHairClipSide item={item} label={label} disabled={disabled}
              onSelect={(side, action) => commit({ kind: "clip-side", side }, action)} />
            {!hairOnly && typeof scale === "number" ? (
              <CharacterRangeControl
                label={clip?.action("{clip} 크기", "{clip} scale", label) ?? `${label} 크기`}
                value={scale}
                min={0.2}
                max={4}
                step={0.05}
                unit="×"
                defaultValue={item.rig ? defaultPropRigScale(item.propId) : propDefById(item.propId)?.defaultScale ?? 1}
                disabled={disabled}
                onCommit={(scale) => commit({ kind: "scale", scale }, bt("크기", "Scale"))}
              />
            ) : null}
            {item.color !== null ? (
              <CharacterColorControl
                label={`${label} ${clip?.colorLabel ?? "색"}`}
                hint={hairOnly ? undefined : clip?.hint}
                value={item.color}
                disabled={disabled}
                onCommit={(color) => {
                  if (color === null) return;
                  commit({ kind: "color", color }, bt("색", "Color"));
                }}
              />
            ) : null}
          </div>
        );
      })}
    </InspectorSection>
  );
}
