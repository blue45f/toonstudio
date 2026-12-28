/** 겹쳐 입은 옷과 모델 원본 의상의 색·표시 상태를 따로 편집한다. */
import { Check, Eye, EyeOff, Layers } from "lucide-react";
import { useId, useState } from "react";

import { STUDIO_FOCUS_RING } from "../../studio-panel-ui";
import { COSTUME_PALETTES, COSTUME_SLOT_LABELS } from "../../vrm/studio-vrm-costume";
import {
  mergeWardrobeCostumeVisibility, selectableWardrobeItemsBySlot, WARDROBE_FIT_MAX, WARDROBE_FIT_MIN, WARDROBE_SLOT_LABELS,
} from "../../vrm/studio-vrm-wardrobe";
import { frozenStatus3Text } from "../../studio-authoring-tools-status-i18n";

import { CharacterColorControl, CharacterRangeControl } from "./CharacterSculptControls";
import { CharacterGarmentRegionEditor } from "./CharacterGarmentRegionEditor";
import { InspectorNote as Note, InspectorSection as Section } from "./CharacterSculptInspectorParts";

import type { CharacterWardrobeChange } from "../application/character-garment-look-plan";
import type { CharacterSlotKind } from "./character-sculpt-contract";
import type { CharacterShaperInspectorProps } from "./character-sculpt-ui-contract";
import type { CostumeSlot } from "../../vrm/studio-vrm-costume";
import type { StudioVrmCostumeMeshEntry } from "../../vrm/studio-vrm-costume-runtime";
import type { WardrobeEquip, WardrobeSlot } from "../../vrm/studio-vrm-wardrobe";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";
import { resolveJosa } from "@/shared/lib/resolve-josa";

const WARDROBE_SLOTS_BY_SLOT: Partial<Record<CharacterSlotKind, readonly WardrobeSlot[]>> = {
  top: ["top", "outer"],
  bottom: ["bottom"],
  shoes: ["shoes"],
};

const COSTUME_SLOTS_BY_SLOT: Partial<Record<CharacterSlotKind, readonly CostumeSlot[]>> = {
  top: ["innerwear", "tops", "outer", "onepiece"],
  bottom: ["bottoms"],
  shoes: ["shoes"],
};

const OUTFIT_LAYERS: readonly WardrobeSlot[] = ["top", "outer", "bottom", "shoes"];

const SWATCH_TONE =
  "grid size-11 min-h-11 min-w-11 place-items-center rounded-lg border border-line transition-colors duration-150 hover:border-line-strong motion-reduce:transition-none";

export function CharacterShaperGarmentSection({
  h,
  binding,
  slot,
  locked,
}: Pick<CharacterShaperInspectorProps, "h" | "slot"> & Partial<Pick<CharacterShaperInspectorProps, "binding">> & { readonly locked: boolean }) {
  const bt = useBilingual("CharacterSculptGarmentSection");
  const layersId = useId();
  const [pick, setPick] = useState<{ section: CharacterSlotKind; layer: WardrobeSlot } | null>(null);
  const layer = pick?.section === slot ? pick.layer : slot === "shoes" || slot === "bottom" ? slot : "top";
  const names = { top: bt("상의", "Top"), outer: bt("겉옷", "Outerwear"), bottom: bt("하의", "Bottoms"), shoes: bt("신발", "Shoes") };
  const [issue, setIssue] = useState<string | null>(null);
  const changeLayer = (layer: WardrobeSlot, change: CharacterWardrobeChange, label: string) => {
    if (locked) return;
    if (binding?.commitWardrobeLayer) {
      const result = binding.commitWardrobeLayer(layer, change, label);
      setIssue(result.ok ? null : result.reason ?? bt("옷을 바꾸지 못했어요.", "Couldn’t change this garment."));
    } else if ("itemId" in change) h.equipWardrobeItem?.(layer, change.itemId);
    else h.updateWardrobeEquip?.(layer, change);
  };
  const wardrobeSlots = WARDROBE_SLOTS_BY_SLOT[slot] ?? [];
  const costumeSlots = COSTUME_SLOTS_BY_SLOT[slot] ?? [];
  const wardrobeState = (h.wardrobeState ?? {}) as Partial<Record<WardrobeSlot, WardrobeEquip>>;
  const costumeMeshes: readonly StudioVrmCostumeMeshEntry[] = Array.isArray(h.costumeMeshes) ? h.costumeMeshes : [];
  const hiddenKeys: readonly string[] = Array.isArray(h.costumeState?.hidden) ? h.costumeState.hidden : [];

  const equipped = wardrobeSlots
    .map((wardrobeSlot) => ({ wardrobeSlot, equip: wardrobeState[wardrobeSlot] ?? null }))
    .filter((row): row is { wardrobeSlot: WardrobeSlot; equip: WardrobeEquip } => row.equip !== null);
  const meshes = costumeMeshes.filter((entry) => costumeSlots.includes(entry.slot));
  // 표시 여부만 렌더러와 같은 방식으로 계산한다. 직접 숨긴 기록에는 자동으로 가린 메시를 섞지 않는다.
  const covered = new Set(mergeWardrobeCostumeVisibility(
    { hidden: [], recolor: {} }, wardrobeState, meshes, h.wardrobeAutoHide !== false,
  ).hidden);
  const presentCostumeSlots = costumeSlots.filter((costumeSlot) =>
    meshes.some((entry) => entry.slot === costumeSlot),
  );

  const worn = wardrobeState[layer];
  const items = selectableWardrobeItemsBySlot(layer);
  const select = (next: WardrobeSlot) => {
    setPick({ section: slot, layer: next });
    setIssue(null);
  };

  return (
    <>
      {issue && <p role="alert" className="text-xs text-fg [word-break:keep-all]">{issue}</p>}
      <Section
        title={bt("겹쳐 입기", "Layer clothing")}
        hint={bt("겉옷과 안에 입을 옷을 고르세요. 입은 옷을 다시 누르면 그 옷만 벗어요.",
          "Choose a top and outerwear. Select a worn item again to remove just that layer.")}
        collapsible
        defaultOpen={false}
      >
        <div
          data-testid="shaper-layered-outfit-overlay"
          className="space-y-2 rounded-xl border border-line/70 bg-card/70 p-2.5"
        >
          <div role="tablist" aria-label={bt("의상 층", "Clothing layers")} className="grid grid-cols-2 gap-1">
            {OUTFIT_LAYERS.map((key, index) => (
              <button key={key} type="button" role="tab" disabled={locked} id={layersId + "-" + key}
                aria-selected={key === layer} aria-controls={layersId} tabIndex={key === layer ? 0 : -1}
                onClick={() => select(key)}
                onKeyDown={event => {
                  const end = OUTFIT_LAYERS.length;
                  const dir = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
                  const next = event.key === "Home" ? 0 : event.key === "End" ? end - 1
                    : dir ? (end + index + dir) % end : null;
                  if (next === null) return;
                  event.preventDefault();
                  select(OUTFIT_LAYERS[next]!);
                  event.currentTarget.parentElement?.querySelectorAll("button")[next]?.focus();
                }}
                className={cn(
                  "inline-flex min-h-11 min-w-11 items-center justify-center gap-1 rounded-lg border px-1 text-xs font-semibold disabled:opacity-45 [word-break:keep-all]",
                  STUDIO_FOCUS_RING, key === layer
                    ? "border-accent bg-accent-soft text-fg" : "border-line bg-panel text-fg-2 hover:bg-raised",
                )}>
                {wardrobeState[key] ? (
                  <>
                    <span className="size-3 shrink-0 rounded-full border border-line-strong" aria-hidden style={{ backgroundColor: wardrobeState[key]?.color }} />
                    <span className="sr-only">{bt("착용 중", "Worn")}</span>
                  </>
                ) : <Layers size={12} aria-hidden />}
                {names[key]}
              </button>
            ))}
          </div>
          <div role="tabpanel" id={layersId} aria-labelledby={layersId + "-" + layer} className="space-y-2">
            <div className="grid grid-cols-2 gap-1">
              {items.map(item => {
                const active = worn?.itemId === item.id;
                return (
                  <button key={item.id} type="button" aria-pressed={active} disabled={locked}
                    onClick={() => changeLayer(layer, { itemId: active ? null : item.id }, item.label)}
                    className={cn(
                      "inline-flex min-h-11 min-w-11 items-center justify-center gap-1 rounded-lg border px-1 py-1 text-xs font-medium disabled:opacity-45 [word-break:keep-all]",
                      STUDIO_FOCUS_RING, active ? "border-accent bg-accent text-on-accent" : "border-line bg-panel text-fg-2 hover:bg-raised",
                    )}>
                    {active && <Check size={14} className="shrink-0" aria-hidden />}
                    {item.label}
                  </button>
                );
              })}
            </div>
            {worn && (
              <div role="group" aria-label={bt(`${names[layer]} 색`, `${names[layer]} color`)} className="flex flex-wrap gap-1">
                {COSTUME_PALETTES.slice(0, 6).map(palette => (
                  <button key={palette.id} type="button" disabled={locked}
                    aria-label={bt(`${names[layer]} ${palette.label} 색 적용`, `Set ${names[layer]} to ${palette.label}`)}
                    title={`${palette.label} · ${palette.color.toUpperCase()}`}
                    aria-pressed={worn.color === palette.color}
                    onClick={() => changeLayer(layer, { color: palette.color }, `${names[layer]} 색`)}
                    className={cn(SWATCH_TONE, STUDIO_FOCUS_RING, "aria-pressed:border-accent aria-pressed:bg-accent-soft disabled:opacity-45")}>
                    <span aria-hidden className="grid size-7 place-items-center rounded-md border border-line/60" style={{ backgroundColor: palette.color }}>
                      {worn.color === palette.color && <Check className="size-4 rounded-full bg-card text-fg" />}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </Section>

      <Section title="입힌 옷" hint="입힌 옷의 색과 품을 조절해요.">
        {equipped.length === 0 ? (
          <Note>
            {frozenStatus3Text(
              "studio.frozenStatus3.shaper.emptyNoCostume",
              "아직 이 슬롯에 입힌 옷이 없어요. 왼쪽 카드에서 하나 골라 보세요.",
            )}
          </Note>
        ) : (
          equipped.map(({ wardrobeSlot, equip }) => (
            <div key={wardrobeSlot} className="space-y-2">
              <p className="text-xs font-bold text-fg-3">{WARDROBE_SLOT_LABELS[wardrobeSlot]}</p>
              <CharacterColorControl
                label={`${WARDROBE_SLOT_LABELS[wardrobeSlot]} 색`}
                value={equip.color ?? null}
                disabled={locked}
                onCommit={(color) => {
                  if (color === null) return;
                  changeLayer(wardrobeSlot, { color }, `${WARDROBE_SLOT_LABELS[wardrobeSlot]} 색`);
                }}
              />
              {typeof equip.fit === "number" ? (
                <CharacterRangeControl
                  label={`${WARDROBE_SLOT_LABELS[wardrobeSlot]} 품`}
                  hint="몸에 붙게(작게) 또는 헐렁하게(크게)"
                  value={equip.fit}
                  min={WARDROBE_FIT_MIN}
                  max={WARDROBE_FIT_MAX}
                  step={0.01}
                  unit="×"
                  defaultValue={1}
                  disabled={locked}
                  onCommit={(fit) => changeLayer(wardrobeSlot, { fit }, `${WARDROBE_SLOT_LABELS[wardrobeSlot]} 품`)}
                />
              ) : null}
            </div>
          ))
        )}
      </Section>

      <CharacterGarmentRegionEditor h={h} binding={binding} wardrobeSlots={wardrobeSlots} costumeSlots={costumeSlots} locked={locked} />

      <Section title="모델 원본 의상" hint="모델이 원래 입고 있던 메시를 켜고 끄거나 색을 덮어요.">
        {meshes.length === 0 ? (
          <Note>
            {frozenStatus3Text(
              "studio.frozenStatus3.shaper.emptyNoOriginalCostume",
              "이 모델에는 이 부위로 분류된 원본 의상 메시가 없어요.",
            )}
          </Note>
        ) : (
          <>
            {presentCostumeSlots.map((costumeSlot) => (
              <div key={costumeSlot} role="group" aria-label={`${COSTUME_SLOT_LABELS[costumeSlot]} 색 덮기`} className="flex flex-wrap items-center gap-1">
                <span className="mr-1 text-xs font-bold text-fg-3">{COSTUME_SLOT_LABELS[costumeSlot]}</span>
                {COSTUME_PALETTES.slice(0, 6).map((palette) => (
                  <button
                    key={palette.id}
                    type="button"
                    disabled={locked}
                    aria-label={resolveJosa`${COSTUME_SLOT_LABELS[costumeSlot]} ${palette.label}(으)로 덮기`}
                    title={`${palette.label} ${palette.color.toUpperCase()}`}
                    onClick={() => h.recolorCostumeSlot(costumeSlot, palette.color)}
                    className={cn(SWATCH_TONE, STUDIO_FOCUS_RING, "disabled:cursor-not-allowed disabled:opacity-45")}
                  >
                    <span aria-hidden className="size-7 rounded-md border border-line/60" style={{ backgroundColor: palette.color }} />
                  </button>
                ))}
              </div>
            ))}
            {covered.size > 0 && <Note>{bt(
              "입힌 옷을 벗기면 자동으로 가려진 부분만 다시 보여요.",
              "Covered parts are hidden automatically. When you remove the outfit, only parts you hid stay hidden.",
            )}</Note>}
            <ul className="space-y-1">
              {meshes.map((entry) => {
                const manual = hiddenKeys.includes(entry.key);
                const automatic = !manual && covered.has(entry.key);
                const hidden = manual || automatic;
                const visibility = automatic ? bt("자동 숨김", "Auto-hidden") : manual ? bt("직접 숨김", "Hidden") : bt("표시", "Visible");
                const action = manual ? bt("직접 숨김 해제", "Clear manual hiding")
                  : automatic ? bt("입힌 옷으로 가려짐", "Covered by the outfit") : bt("숨기기", "Hide");
                return (
                  <li key={entry.key}>
                    <button
                      type="button"
                      aria-pressed={!hidden}
                      aria-label={`${entry.label} ${visibility}`}
                      disabled={locked || automatic}
                      title={`${entry.label} ${action}`}
                      onClick={() => h.toggleCostumeMesh(entry.key)}
                      className={cn(
                        "flex min-h-11 w-full items-center gap-2 rounded-xl border px-2.5 text-left text-xs font-semibold transition-colors disabled:cursor-not-allowed motion-reduce:transition-none",
                        STUDIO_FOCUS_RING,
                        hidden ? "border-line bg-card text-fg-2" : "border-accent/45 bg-accent-soft/60 text-accent",
                      )}
                    >
                      {hidden ? <EyeOff size={14} aria-hidden /> : <Eye size={14} aria-hidden />}
                      <span className="min-w-0 flex-1 truncate">{entry.label}</span>
                      <span className="shrink-0 text-xs font-bold">
                        {visibility}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </Section>
    </>
  );
}
