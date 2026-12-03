/**
 * 워크벤치 「프리셋」 탭(G12) — 파츠 묶음 저장(체크리스트 · 펜선 포함 · 이름 · 공유 범위 · 썸네일)과 내 프리셋 목록.
 *
 * 묶음은 고른 파츠의 슬롯 선택과, 켜 두면 그 파츠 위에 그린 3D 펜선을 함께 담는다. 썸네일은 저장할 때 고른
 * 파츠 영역을 지금 카메라로 오프스크린에 그린다. 펜선을 담은 프리셋을 적용하면 잉크 처리 팝오버가 열린다.
 */
import { Download, Save, Trash2, Upload } from "lucide-react";
import { useCallback, useId, useMemo, useRef, useState } from "react";

import { STUDIO_FOCUS_RING } from "../../studio-panel-ui";
import { creatorSub2StatusText } from "../../status-i18n/studio-creator-sub2-status-i18n-r3c13b";
import { characterInkPartKey } from "../../contracts/character-document-v3/character-surface-ink-part-scope";
import {
  CHARACTER_PRESET_PARTS,
  characterPresetPartCoversInkKey,
  describeCharacterPresetParts,
} from "../presets/character-part-preset-bundle";
import { CHARACTER_PRESET_SCOPES, characterPartPresetHasInk, type CharacterPartPreset, type CharacterPresetScope } from "../presets/character-part-preset";

import { CharacterPresetApplyPopover } from "./CharacterPresetApplyPopover";

import type { CharacterPresetPartDefinition } from "../presets/character-part-preset-bundle";
import type { CharacterShaperBinding } from "../../character-shaper/character-shaper-ui-contract";
import type { CharacterSlotKind } from "../../character-shaper/character-shaper-contract";
import type { useCharacterPlatformWorkbench } from "./use-character-platform-workbench";
import type { ReactNode } from "react";

import { cn } from "@/shared/lib/utils";

type Workbench = ReturnType<typeof useCharacterPlatformWorkbench>;

const BUTTON = cn(
  "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-line bg-card px-3 text-[0.72rem] font-semibold text-fg-2",
  "transition-colors hover:bg-raised hover:text-fg disabled:cursor-not-allowed disabled:opacity-40 motion-reduce:transition-none",
  STUDIO_FOCUS_RING,
);
const PRIMARY_BUTTON = cn(BUTTON, "border-accent/60 bg-accent text-on-accent hover:bg-accent-2 hover:text-on-accent");
const ICON_BUTTON = cn(
  "grid size-11 shrink-0 place-items-center rounded-xl border border-line bg-card text-fg-2 hover:bg-raised hover:text-fg",
  STUDIO_FOCUS_RING,
);
const FIELD = cn("mt-1 h-11 w-full rounded-xl border border-line bg-panel px-3 text-sm", STUDIO_FOCUS_RING);

const SCOPE_LABELS: Readonly<Record<CharacterPresetScope, string>> = { personal: "나만", project: "이 프로젝트", team: "팀" };
const GROUPS: readonly { readonly id: CharacterPresetPartDefinition["group"]; readonly label: string }[] = [
  { id: "face", label: "얼굴" },
  { id: "hair", label: "헤어" },
  { id: "outfit", label: "의상 · 소품" },
];

function Section({ title, description, children }: { readonly title: string; readonly description?: string; readonly children: ReactNode }) {
  return (
    <section className="rounded-2xl border border-line bg-card/70 p-3 [word-break:keep-all]">
      <h3 className="text-sm font-bold text-fg">{title}</h3>
      {description ? <p className="mt-1 text-[0.68rem] leading-relaxed text-fg-3">{description}</p> : null}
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
    <Section title="파츠 프리셋 저장" description="여러 파츠를 골라 한 묶음으로 저장해요. 켜 두면 그 파츠 위에 그린 3D 펜선도 함께 담아요.">
      <fieldset className="space-y-2">
        <legend className="text-[0.68rem] font-semibold text-fg-2">담을 파츠</legend>
        {GROUPS.map(({ id: group, label }) => (
          <div key={group} role="group" aria-labelledby={`${ids}-${group}`} className="space-y-1">
            <p id={`${ids}-${group}`} className="text-[0.62rem] font-semibold text-fg-3">{label}</p>
            <div className="grid grid-cols-2 gap-1.5">
              {CHARACTER_PRESET_PARTS.filter((part) => part.group === group).map((part) => {
                const strokes = ink.forPart(part);
                const selected = Boolean(part.slot && hasSlotSelection(binding, part.slot));
                const detail = [selected ? "선택 있음" : null, strokes > 0 ? `펜선 ${strokes}획` : null].filter(Boolean).join(" · ") || "담을 것 없음";
                const detailId = `${ids}-${part.id}-detail`;
                return (
                  <label key={part.id} data-character-preset-part={part.id}
                    className={cn("flex min-h-11 min-w-0 cursor-pointer items-center gap-2 rounded-lg border px-2 py-1.5",
                      checked.includes(part.id) ? "border-accent/50 bg-accent-soft/40" : "border-line bg-panel/70")}>
                    <input type="checkbox" aria-label={part.label} aria-describedby={detailId} checked={checked.includes(part.id)} onChange={() => toggle(part.id)}
                      className={cn("size-4 shrink-0 accent-[var(--color-accent)]", STUDIO_FOCUS_RING)} />
                    <span className="min-w-0">
                      <span aria-hidden className="block text-[0.7rem] font-semibold text-fg">{part.label}</span>
                      <span id={detailId} className="block truncate text-[0.6rem] text-fg-3">{detail}</span>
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
        <span>파츠에 그린 펜선 포함</span>
        <span aria-hidden>{includeInk ? "켬" : "끔"}</span>
      </button>
      {includeInk && ink.unscoped > 0 ? (
        <p className="text-[0.62rem] leading-relaxed text-fg-3">파츠 범위가 없는 예전 펜선 {ink.unscoped}획은 담지 않아요. 다시 그리면 파츠가 기록돼요.</p>
      ) : null}
      <label className="block text-[0.68rem] font-semibold text-fg-2">이름
        <input value={name} maxLength={60} onChange={(event) => setName(event.currentTarget.value)} placeholder="예: 차가운 고양이 눈" className={FIELD} />
      </label>
      <label className="block text-[0.68rem] font-semibold text-fg-2">공유 범위
        <select value={scope} onChange={(event) => { const value = event.currentTarget.value; setScope(CHARACTER_PRESET_SCOPES.find((item) => item === value) ?? "personal"); }} className={FIELD}>
          {CHARACTER_PRESET_SCOPES.map((item) => <option key={item} value={item}>{SCOPE_LABELS[item]}</option>)}
        </select>
      </label>
      <p className="text-[0.62rem] leading-relaxed text-fg-3">저장하면 고른 파츠 영역을 지금 카메라로 그려 썸네일을 만들어요.</p>
      <button type="button" className={PRIMARY_BUTTON} disabled={!canSave} onClick={() => { void save(); }}><Save size={14} aria-hidden />현재 파츠 저장</button>
    </Section>
  );
}

function presetMeta(preset: CharacterPartPreset): string {
  const parts = describeCharacterPresetParts(preset.payload.parts ?? []);
  const strokes = preset.payload.ink?.strokes.length ?? 0;
  return [
    preset.kind === "bundle" ? parts || "묶음" : preset.payload.slot ?? preset.kind,
    strokes > 0 ? `펜선 ${strokes}획` : null,
    SCOPE_LABELS[preset.scope],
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
    <Section title={`내 프리셋 · ${workbench.presets.length}개`}>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={BUTTON} onClick={onImport}><Upload size={14} aria-hidden />불러오기</button>
        <button type="button" className={BUTTON} disabled={workbench.presets.length === 0} onClick={onExport}><Download size={14} aria-hidden />백업</button>
      </div>
      {workbench.presetStoreMessage ? <p role="alert" className="text-[0.66rem] text-bad">{workbench.presetStoreMessage}</p> : null}
      {workbench.presets.length === 0 ? <p className="text-[0.68rem] text-fg-3">{creatorSub2StatusText("studio.creatorSub2.status.character.workbench.presetsEmpty", "저장한 프리셋이 없어요.")}</p> : (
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
                    <p className="truncate text-[0.72rem] font-bold text-fg">{preset.name}</p>
                    <p className="text-[0.62rem] leading-snug text-fg-3 [word-break:keep-all]">{presetMeta(preset)}</p>
                  </div>
                  <button type="button" className={BUTTON}
                    ref={(node) => { if (node) triggers.current.set(preset.presetId, node); else triggers.current.delete(preset.presetId); }}
                    aria-expanded={withInk ? open : undefined} aria-controls={withInk && open ? popoverId : undefined}
                    aria-haspopup={withInk ? "dialog" : undefined}
                    onClick={() => withInk ? toggle(open ? null : preset.presetId) : workbench.applyPreset(preset)}>
                    적용
                  </button>
                  <button type="button" aria-label={`${preset.name} 삭제`} className={ICON_BUTTON} onClick={() => workbench.removePreset(preset.presetId)}><Trash2 size={14} aria-hidden /></button>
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
