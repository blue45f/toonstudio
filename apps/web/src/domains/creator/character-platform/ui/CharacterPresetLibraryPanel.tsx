/**
 * 워크벤치 「프리셋」 탭(G12) — 파츠 묶음 저장(체크리스트 · 펜선 포함 · 이름 · 공유 범위 · 썸네일)과 내 프리셋 목록.
 *
 * 묶음은 고른 파츠의 슬롯 선택과, 켜 두면 그 파츠 위에 그린 3D 펜선을 함께 담는다. 썸네일은 저장할 때 고른
 * 파츠 영역을 지금 카메라로 오프스크린에 그린다. 펜선을 담은 프리셋을 적용하면 잉크 처리 팝오버가 열린다.
 */
import { Download, Save, Trash2, Upload } from "lucide-react";
import { useCallback, useId, useMemo, useRef, useState } from "react";

import { STUDIO_FOCUS_RING } from "../../studio-panel-ui";
import { creatorSub2StatusText } from "../../status-i18n/studio-sub-extended-status-i18n";
import { characterInkPartKey } from "../../contracts/character-document/character-surface-ink-part-scope";
import {
  CHARACTER_PRESET_PARTS,
  characterPresetPartCoversInkKey,
} from "../presets/character-part-preset-bundle";
import { CHARACTER_PRESET_SCOPES, characterPartPresetHasInk, type CharacterPartPreset, type CharacterPresetScope } from "../presets/character-part-preset";

import { presetPartLabel, presetScopeLabel, presetStoreErrorLabel, presetStrokeLabel, presetTypeLabel } from "./character-preset-copy";
import { CharacterPresetApplyPopover } from "./CharacterPresetApplyPopover";

import type { CharacterPresetPartDefinition } from "../presets/character-part-preset-bundle";
import type { CharacterShaperBinding } from "../sculpt-workspace/character-sculpt-ui-contract";
import type { CharacterSlotKind } from "../sculpt-workspace/character-sculpt-contract";
import type { useCharacterPlatformWorkbench } from "./use-character-platform-workbench";
import type { ReactNode } from "react";

import { cn } from "@/shared/lib/utils";
import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";

type Workbench = ReturnType<typeof useCharacterPlatformWorkbench>;

const BUTTON = cn(
  "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-line bg-card px-3 text-xs font-semibold text-fg-2",
  "transition-colors hover:bg-raised hover:text-fg disabled:cursor-not-allowed disabled:opacity-40 motion-reduce:transition-none",
  STUDIO_FOCUS_RING,
);
const PRIMARY_BUTTON = cn(BUTTON, "border-accent/60 bg-accent text-on-accent hover:bg-accent-2 hover:text-on-accent");
const ICON_BUTTON = cn(
  "grid size-11 shrink-0 place-items-center rounded-xl border border-line bg-card text-fg-2 hover:bg-raised hover:text-fg",
  STUDIO_FOCUS_RING,
);
const FIELD = cn("mt-1 h-11 w-full rounded-xl border border-line bg-panel px-3 text-sm", STUDIO_FOCUS_RING);

const GROUPS: readonly { readonly id: CharacterPresetPartDefinition["group"]; readonly ko: string; readonly en: string }[] = [
  { id: "face", ko: "얼굴", en: "Face" },
  { id: "hair", ko: "헤어", en: "Hair" },
  { id: "outfit", ko: "의상 · 소품", en: "Outfit & accessories" },
];

function Section({ title, description, children }: { readonly title: string; readonly description?: string; readonly children: ReactNode }) {
  return (
    <section className="rounded-2xl border border-line bg-card/70 p-3 [word-break:keep-all]">
      <h3 className="text-sm font-bold text-fg">{title}</h3>
      {description ? <p className="mt-1 text-xs leading-relaxed text-fg-3">{description}</p> : null}
      <div className="mt-3 space-y-2">{children}</div>
    </section>
  );
}

function hasSlotSelection(binding: CharacterShaperBinding, slot: CharacterSlotKind): boolean {
  const value = binding.recipe.slots[slot];
  return Array.isArray(value) ? value.length > 0 : typeof value === "string" && value.length > 0;
}

/** 지금 펜선을 파츠 키별로 센다. 범위가 없는 예전 획은 따로 센다. */
function useInkCounts(document: Workbench["surfaceInk"]["document"]) {
  return useMemo(() => {
    const counts = new Map<string, number>();
    let unscoped = 0;
    for (const layer of document.layers) {
      for (const stroke of layer.strokes) {
        if (!stroke.partScope) { unscoped += 1; continue; }
        const key = characterInkPartKey(stroke.partScope);
        counts.set(key, (counts.get(key) ?? 0) + 1);
      }
    }
    const forPart = (part: CharacterPresetPartDefinition) => {
      let total = 0;
      for (const [key, count] of counts) if (characterPresetPartCoversInkKey(part, key)) total += count;
      return total;
    };
    return { forPart, unscoped };
  }, [document]);
}

export function CharacterPresetSaveSection({ workbench, binding }: { readonly workbench: Workbench; readonly binding: CharacterShaperBinding }) {
  const bt = useBilingual("CharacterPresetSaveSection");
  const ids = useId();
  const [checked, setChecked] = useState<readonly string[]>(["eyes"]);
  const [includeInk, setIncludeInk] = useState(true);
  const [name, setName] = useState("");
  const [scope, setScope] = useState<CharacterPresetScope>("personal");
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const ink = useInkCounts(workbench.surfaceInk.document);
  const hasContent = (part: CharacterPresetPartDefinition) =>
    Boolean(part.slot && hasSlotSelection(binding, part.slot)) || (includeInk && ink.forPart(part) > 0);
  const canSave = !saving && name.trim().length > 0 && CHARACTER_PRESET_PARTS.some((part) => checked.includes(part.id) && hasContent(part));
  const toggle = (id: string) => setChecked((current) => current.includes(id) ? current.filter((item) => item !== id) : [...current, id]);

  const save = async () => {
    const submitted = name;
    const cleaned = submitted.normalize("NFKC").trim().replace(/\s+/gu, " ");
    if (!cleaned || savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    try {
      if (await workbench.saveBundlePreset({ name: cleaned, parts: checked, includeInk, scope })) {
        setName((current) => current === submitted ? "" : current);
      }
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  return (
    <Section title={bt("파츠 프리셋 저장", "Save part preset")} description={bt("여러 파츠를 골라 한 묶음으로 저장해요. 켜 두면 그 파츠 위에 그린 3D 펜선도 함께 담아요.", "Save selected parts together, optionally including 3D ink drawn on them.")}>
      <fieldset className="space-y-2">
        <legend className="text-xs font-semibold text-fg-2">{bt("담을 파츠", "Parts to include")}</legend>
        {GROUPS.map(({ id: group, ko, en }) => (
          <div key={group} role="group" aria-labelledby={`${ids}-${group}`} className="space-y-1">
            <p id={`${ids}-${group}`} className="text-xs font-semibold text-fg-3">{bt(ko, en)}</p>
            <div className="grid grid-cols-2 gap-1.5">
              {CHARACTER_PRESET_PARTS.filter((part) => part.group === group).map((part) => {
                const strokes = ink.forPart(part);
                const selected = Boolean(part.slot && hasSlotSelection(binding, part.slot));
                const detail = [selected ? bt("선택 있음", "Selection available") : null, strokes > 0 ? presetStrokeLabel(bt, strokes) : null].filter(Boolean).join(" · ") || bt("담을 것 없음", "Nothing to include");
                const label = presetPartLabel(bt, part);
                const detailId = `${ids}-${part.id}-detail`;
                return (
                  <label key={part.id} data-character-preset-part={part.id}
                    className={cn("flex min-h-11 min-w-0 cursor-pointer items-center gap-2 rounded-lg border px-2 py-1.5",
                      checked.includes(part.id) ? "border-accent/50 bg-accent-soft/40" : "border-line bg-panel/70")}>
                    <input type="checkbox" aria-label={label} aria-describedby={detailId} checked={checked.includes(part.id)} onChange={() => toggle(part.id)}
                      className={cn("size-4 shrink-0 accent-[var(--color-accent)]", STUDIO_FOCUS_RING)} />
                    <span className="min-w-0">
                      <span aria-hidden className="block text-xs font-semibold text-fg">{label}</span>
                      <span id={detailId} className="block truncate text-xs text-fg-3">{detail}</span>
                    </span>
                  </label>
                );
              })}
            </div>
          </div>
        ))}
      </fieldset>
      <button type="button" role="switch" aria-checked={includeInk} onClick={() => setIncludeInk((value) => !value)}
        className={cn(BUTTON, "w-full justify-between", includeInk && "border-accent/50 bg-accent-soft text-accent")}>
        <span>{bt("파츠에 그린 펜선 포함", "Include ink drawn on parts")}</span>
        <span aria-hidden>{includeInk ? bt("켬", "On") : bt("끔", "Off")}</span>
      </button>
      {includeInk && ink.unscoped > 0 ? (
        <p className="text-xs leading-relaxed text-fg-3">{formatI18nTemplate(bt("파츠 범위가 없는 예전 펜선 {count}획은 담지 않아요. 다시 그리면 파츠가 기록돼요.", "Older ink without a part scope ({count}) is not included. Redraw it to record its part."), { count: ink.unscoped })}</p>
      ) : null}
      <label className="block text-xs font-semibold text-fg-2">{bt("이름", "Name")}
        <input value={name} maxLength={60} onChange={(event) => setName(event.currentTarget.value)} placeholder={bt("예: 차가운 고양이 눈", "e.g. Cool cat eyes")} className={FIELD} />
      </label>
      <label className="block text-xs font-semibold text-fg-2">{bt("공유 범위", "Sharing scope")}
        <select value={scope} onChange={(event) => { const value = event.currentTarget.value; setScope(CHARACTER_PRESET_SCOPES.find((item) => item === value) ?? "personal"); }} className={FIELD}>
          {CHARACTER_PRESET_SCOPES.map((item) => <option key={item} value={item}>{presetScopeLabel(bt, item)}</option>)}
        </select>
      </label>
      <p className="text-xs leading-relaxed text-fg-3">{bt("저장하면 고른 파츠 영역을 지금 카메라로 그려 썸네일을 만들어요.", "Saving creates a thumbnail of the selected parts using the current camera.")}</p>
      <button type="button" className={PRIMARY_BUTTON} disabled={!canSave} onClick={() => { void save(); }}><Save size={14} aria-hidden />{bt("현재 파츠 저장", "Save current parts")}</button>
    </Section>
  );
}

function presetMeta(preset: CharacterPartPreset, bt: (ko: string, en: string) => string): string {
  const strokes = preset.payload.ink?.strokes.length ?? 0;
  return [
    presetTypeLabel(bt, preset),
    strokes > 0 ? presetStrokeLabel(bt, strokes) : null,
    presetScopeLabel(bt, preset.scope),
    `v${preset.version}`,
  ].filter(Boolean).join(" · ");
}

export function CharacterPresetListSection({ workbench, onImport, onExport, registerEscape }: {
  readonly workbench: Workbench;
  readonly onImport: () => void;
  readonly onExport: () => void;
  /** 적용 팝오버가 열려 있는 동안 워크벤치 Esc 가 팝오버부터 닫게 하는 처리기 등록. */
  readonly registerEscape?: (handler: (() => boolean) | null) => void;
}) {
  const bt = useBilingual("CharacterPresetListSection");
  const [openId, setOpenId] = useState<string | null>(null);
  const openRef = useRef<string | null>(null);
  const triggers = useRef(new Map<string, HTMLButtonElement>());
  const toggle = (id: string | null) => { openRef.current = id; setOpenId(id); };
  const close = useCallback(() => {
    const current = openRef.current;
    openRef.current = null;
    setOpenId(null);
    // 닫으면 포커스를 그 프리셋의 「적용」 버튼으로 돌려준다.
    if (current) window.setTimeout(() => triggers.current.get(current)?.focus({ preventScroll: true }), 0);
  }, []);
  return (
    <Section title={formatI18nTemplate(bt("내 프리셋 · {count}개", "My presets · {count}"), { count: workbench.presets.length })}>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={BUTTON} onClick={onImport}><Upload size={14} aria-hidden />{bt("불러오기", "Import")}</button>
        <button type="button" className={BUTTON} disabled={workbench.presets.length === 0} onClick={onExport}><Download size={14} aria-hidden />{bt("백업", "Backup")}</button>
      </div>
      {workbench.presetStoreMessage ? <p role="alert" className="text-xs text-bad">{presetStoreErrorLabel(bt, workbench.presetStoreMessage)}</p> : null}
      {workbench.presets.length === 0 ? <p className="text-xs text-fg-3">{creatorSub2StatusText("studio.creatorSub2.status.character.workbench.presetsEmpty", "저장한 프리셋이 없어요.")}</p> : (
        <ul className="space-y-2">
          {workbench.presets.map((preset) => {
            const withInk = characterPartPresetHasInk(preset);
            const open = openId === preset.presetId;
            const popoverId = `preset-apply-${preset.presetId.replace(/[^A-Za-z0-9_-]/gu, "-")}`;
            return (
              <li key={preset.presetId} data-character-preset={preset.presetId} className="rounded-xl border border-line bg-panel/70 p-2">
                <div className="flex items-center gap-2">
                  {preset.thumbnail ? (
                    <img src={preset.thumbnail} alt="" draggable={false} data-character-preset-thumbnail="true"
                      className="size-12 shrink-0 rounded-lg border border-line bg-canvas object-cover" />
                  ) : null}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-bold text-fg">{preset.name}</p>
                    <p className="text-xs leading-snug text-fg-3 [word-break:keep-all]">{presetMeta(preset, bt)}</p>
                  </div>
                  <button type="button" className={BUTTON}
                    ref={(node) => { if (node) triggers.current.set(preset.presetId, node); else triggers.current.delete(preset.presetId); }}
                    aria-expanded={withInk ? open : undefined} aria-controls={withInk && open ? popoverId : undefined}
                    aria-haspopup={withInk ? "dialog" : undefined}
                    onClick={() => withInk ? toggle(open ? null : preset.presetId) : workbench.applyPreset(preset)}>
                    {bt("적용", "Apply")}
                  </button>
                  <button type="button" aria-label={formatI18nTemplate(bt("{name} 삭제", "Delete {name}"), { name: preset.name })} className={ICON_BUTTON} onClick={() => workbench.removePreset(preset.presetId)}><Trash2 size={14} aria-hidden /></button>
                </div>
                {open ? (
                  <div id={popoverId}>
                    <CharacterPresetApplyPopover preset={preset} registerEscape={registerEscape} onClose={close}
                      onApply={(choice) => workbench.applyPreset(preset, choice)} />
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </Section>
  );
}
