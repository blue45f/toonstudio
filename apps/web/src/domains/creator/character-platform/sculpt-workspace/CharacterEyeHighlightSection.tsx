/**
 * 눈동자 슬롯 인스펙터의 「눈 하이라이트」 구역(G10).
 *
 * 값은 바인딩의 `snapshot.eyeHighlight` 에서 읽고, 바꿀 때마다 `commitEyeHighlight` 로 실행 취소 한 단계를 남긴다.
 * 두 눈 함께 편집이면 오른눈(캐릭터 기준) 값을 고치고 왼눈을 그 값(대칭이면 좌우 대칭)으로 맞춘다.
 */
import { Check } from "lucide-react";
import { useMemo, useState } from "react";

import { STUDIO_FOCUS_RING } from "../../studio-panel-ui";
import {
  CHARACTER_EYE_HIGHLIGHT_LIMITS,
  DEFAULT_CHARACTER_EYE_HIGHLIGHT,
  editCharacterEyeHighlight,
  type CharacterEyeHighlightLookV3,
  type CharacterEyeHighlightMode,
  type CharacterEyeHighlightShape,
  type CharacterEyeHighlightSpotV3,
  type CharacterEyeSide,
} from "../../contracts/character-document/character-eye-highlight";
import { analyzeCharacterEyeHighlightRig, CHARACTER_EYE_HIGHLIGHT_NO_EYES, CHARACTER_EYE_HIGHLIGHT_ONE_EYE, type CharacterEyeHighlightRigSource } from "../runtime/character-eye-highlight-surfaces";

import { CHARACTER_EYE_HIGHLIGHT_SHAPE_SPECS, characterEyeHighlightSvgElements } from "./character-eye-highlight-shapes";
import { CharacterChipGroup, CharacterRangeControl } from "./CharacterSculptControls";
import { InspectorNote as Note, InspectorSection as Section, InspectorToggleRow as ToggleRow } from "./CharacterSculptInspectorParts";

import type { CharacterShaperBinding } from "./character-sculpt-ui-contract";
import type { StudioVrmPoserHost } from "../../vrm/StudioVrmPoserHost";

import { cn } from "@/shared/lib/utils";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

const MODE_OPTIONS: readonly { readonly id: CharacterEyeHighlightMode; readonly label: string; readonly hint: string; readonly labelEn: string; readonly hintEn: string }[] = [
  { id: "eye", label: "눈에 고정", hint: "눈알과 함께 움직여요", labelEn: "Eye anchored", hintEn: "Moves with the eyeball" },
  { id: "screen", label: "화면 기준", hint: "고개를 돌려도 화면에서 같은 자리예요", labelEn: "Screen reference", hintEn: "Stays in the same screen position as the head turns" },
  { id: "light", label: "조명 기준", hint: "주광이 비치는 반사점에 놓여요. 위치를 0 에 두면 반사점 그대로예요", labelEn: "Light reference", hintEn: "Follows the key light reflection. Zero offset keeps that reflection point" },
  { id: "world", label: "공간 기준", hint: "장면의 정면 방향에 고정돼요", labelEn: "World reference", hintEn: "Anchored to the front of the scene" },
];

const SIDE_OPTIONS: readonly { readonly id: CharacterEyeSide; readonly label: string; readonly labelEn: string }[] = [
  { id: "right", label: "오른눈", labelEn: "Right eye" },
  { id: "left", label: "왼눈", labelEn: "Left eye" },
];

const SHAPE_COPY_EN: Readonly<Record<CharacterEyeHighlightShape, { label: string; hint: string }>> = {
  "classic-round": { label: "Classic round", hint: "Standard round comic and animation catchlight" },
  "romance-double-sparkle": { label: "Romance double sparkle", hint: "Two vertical highlights for sparkling romantic eyes" },
  "starlight-ring": { label: "Starlight ring", hint: "Lower reflection ring and star-shaped highlight" },
  "heart-glint": { label: "Heart glint", hint: "Heart-shaped highlight for expressive, comic or idol scenes" },
  "sharp-slit": { label: "Sharp slit", hint: "Sharp linear highlight for dramatic, action or fantasy scenes" },
};

interface Support {
  readonly supported: boolean;
  readonly reason: string | null;
  readonly modelHighlightCount: number;
}

function readSource(vrm: unknown): CharacterEyeHighlightRigSource | null {
  if (typeof vrm !== "object" || vrm === null) return null;
  const scene: unknown = Reflect.get(vrm, "scene");
  return scene && typeof scene === "object" && typeof Reflect.get(scene, "traverse") === "function" ? vrm as CharacterEyeHighlightRigSource : null;
}

function describeSupport(vrm: unknown): Support {
  const source = readSource(vrm);
  if (!source) return { supported: false, reason: "캐릭터를 불러오면 눈 하이라이트를 쓸 수 있어요.", modelHighlightCount: 0 };
  try {
    source.scene.updateWorldMatrix(true, true);
    const rig = analyzeCharacterEyeHighlightRig(source);
    return { supported: rig.sides !== null, reason: rig.reason, modelHighlightCount: rig.modelHighlights.length };
  } catch {
    return { supported: false, reason: "이 모델의 눈 메시를 읽지 못했어요.", modelHighlightCount: 0 };
  }
}

const SUPPORT_REASON_EN = new Map([
  [CHARACTER_EYE_HIGHLIGHT_NO_EYES, "This model has no identifiable eye white or iris materials for highlights."],
  [CHARACTER_EYE_HIGHLIGHT_ONE_EYE, "The two eyes could not be separated for highlights."],
  ["캐릭터를 불러오면 눈 하이라이트를 쓸 수 있어요.", "Load a character to use eye highlights."],
  ["이 모델의 눈 메시를 읽지 못했어요.", "This model’s eye meshes could not be read."],
  ["눈 하이라이트 설정이 올바르지 않아요.", "The eye highlight settings are invalid."],
  ["눈 하이라이트를 바꾸지 못했어요.", "Could not change eye highlights."],
]);
function localizeReason(reason: string, bt: (ko: string, en: string) => string): string {
  const english = SUPPORT_REASON_EN.get(reason);
  return english ? bt(reason, english) : reason;
}

const signed = (value: number) => `${value > 0 ? "+" : ""}${value.toFixed(2)}`;

function ShapePicker({ value, disabled, onSelect }: {
  readonly value: CharacterEyeHighlightShape;
  readonly disabled: boolean;
  readonly onSelect: (shape: CharacterEyeHighlightShape) => void;
}) {
  const bt = useBilingual("CharacterEyeHighlightSection");
  return (
    <div role="group" aria-label={bt("하이라이트 모양", "Highlight shape")} className="grid grid-cols-2 gap-1 min-[360px]:grid-cols-3">
      {CHARACTER_EYE_HIGHLIGHT_SHAPE_SPECS.map((spec) => {
        const active = spec.id === value;
        const copy = SHAPE_COPY_EN[spec.id];
        const label = bt(spec.labelKo, copy.label);
        return (
          <button key={spec.id} type="button" aria-pressed={active} disabled={disabled} title={`${label} · ${bt(spec.hintKo, copy.hint)}`}
            onClick={() => onSelect(spec.id)} data-eye-highlight-shape={spec.id}
            className={cn("flex min-h-11 min-w-0 items-center gap-1.5 rounded-xl border px-2 py-1 text-left text-xs font-semibold [word-break:keep-all]",
              "transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-40 motion-reduce:transition-none", STUDIO_FOCUS_RING,
              active ? "border-accent bg-accent-soft text-accent" : "border-line bg-card text-fg-2 hover:bg-raised hover:text-fg")}>
            <svg viewBox="0 0 100 100" aria-hidden className="size-7 shrink-0 rounded-full bg-fg text-panel">
              {characterEyeHighlightSvgElements(spec).map((element, index) => element.kind === "circle"
                ? <circle key={index} cx={element.cx} cy={element.cy} r={element.r} fill="currentColor" />
                : element.kind === "polygon"
                  ? <polygon key={index} points={element.points} fill="currentColor" />
                  : <path key={index} d={element.d} fill="currentColor" />)}
            </svg>
            <span className="min-w-0 truncate">{label}</span>
            {active ? <Check size={12} aria-hidden className="ml-auto shrink-0" /> : null}
          </button>
        );
      })}
    </div>
  );
}

export function CharacterEyeHighlightSection({ h, binding, locked }: {
  readonly h: StudioVrmPoserHost;
  readonly binding: CharacterShaperBinding;
  readonly locked: boolean;
}) {
  const bt = useBilingual("CharacterEyeHighlightSection");
  const support = useMemo(() => describeSupport(h.vrm), [h.vrm]);
  const modes = MODE_OPTIONS.map((option) => ({ ...option, label: bt(option.label, option.labelEn), hint: bt(option.hint, option.hintEn) }));
  const sides = SIDE_OPTIONS.map((option) => ({ ...option, label: bt(option.label, option.labelEn) }));
  const [editSide, setEditSide] = useState<CharacterEyeSide>("right");
  const [message, setMessage] = useState<string | null>(null);
  const stored = binding.snapshot.eyeHighlight;
  const look: CharacterEyeHighlightLookV3 = stored ?? { ...DEFAULT_CHARACTER_EYE_HIGHLIGHT, enabled: false };
  const side: CharacterEyeSide = look.linked ? "right" : editSide;
  const spot = look[side];
  const commitAvailable = typeof binding.commitEyeHighlight === "function";
  const blocked = locked || !commitAvailable;
  const editsLocked = blocked || !look.enabled;

  const commit = (next: CharacterEyeHighlightLookV3, label: string) => {
    const result = binding.commitEyeHighlight?.(next, bt("눈 하이라이트: {label}", "Eye highlights: {label}").replace("{label}", label));
    setMessage(result && !result.ok ? result.reason ?? "눈 하이라이트를 바꾸지 못했어요." : null);
  };
  const editSpot = (patch: Partial<CharacterEyeHighlightSpotV3>, label: string) =>
    commit(editCharacterEyeHighlight(look, { spot: patch, side }), label);
  const editLook = (patch: Partial<Omit<CharacterEyeHighlightLookV3, "left" | "right">>, label: string) =>
    commit(editCharacterEyeHighlight(look, { look: patch, side }), label);
  const { size, opacity, offset, rotation } = CHARACTER_EYE_HIGHLIGHT_LIMITS;

  return (
    <Section
      title={bt("눈 하이라이트", "Eye highlights")}
      hint={bt("눈동자 위에 하이라이트를 따로 그려요. 눈 흰자와 홍채 안에만 보이고 눈꺼풀과 앞머리에 가려져요. PSD 에서는 「눈 하이라이트」 레이어로 나와요.", "Draw separate highlights inside the eye whites and iris, occluded by eyelids and bangs. PSD export includes an Eye highlights layer.")}
      collapsible
      defaultOpen={false}
    >
      <div data-testid="shaper-eyeball-highlight-controls" className="space-y-2">
        {!support.supported && support.reason ? <Note tone="warn">{localizeReason(support.reason, bt)}</Note> : null}
        {!commitAvailable ? <Note>{bt("이 편집기에서는 눈 하이라이트를 저장할 수 없어요.", "This editor cannot save eye highlights.")}</Note> : null}
        {message ? <Note tone="warn">{localizeReason(message, bt)}</Note> : null}
        <ToggleRow label={bt("하이라이트 그리기", "Draw highlights")} hint={look.enabled ? bt("켜져 있어요. 끄면 설정은 그대로 두고 그리지 않아요.", "Enabled. Turn off to keep the settings without drawing.") : bt("켜면 기본 모양을 화면 기준으로 그려요.", "Enable to draw the default shape relative to the screen.")}
          checked={look.enabled} disabled={blocked || (!support.supported && !look.enabled)}
          onToggle={() => commit(stored ? { ...look, enabled: !look.enabled } : DEFAULT_CHARACTER_EYE_HIGHLIGHT, look.enabled ? bt("끄기", "Disable") : bt("켜기", "Enable"))} />
        <p className="text-xs font-bold text-fg-2">{bt("위치 기준", "Position reference")}</p>
        <CharacterChipGroup label={bt("위치 기준", "Position reference")} value={look.mode} columns={2} disabled={editsLocked}
          options={modes} onSelect={(id) => editLook({ mode: id as CharacterEyeHighlightMode }, bt("위치 기준", "Position reference"))} />
        <p className="text-xs leading-relaxed text-fg-3 [word-break:keep-all]">
          {modes.find((option) => option.id === look.mode)?.hint}. {bt("가로 · 세로 위치는 그 기준에서 더 옮기는 양이에요.", "Horizontal and vertical position offset from that reference.")}
        </p>
        <p className="text-xs font-bold text-fg-2">{bt("모양", "Shape")}</p>
        <ShapePicker value={spot.shape} disabled={editsLocked} onSelect={(shape) => editSpot({ shape }, bt("모양", "Shape"))} />
        <ToggleRow label={bt("두 눈 함께 편집", "Edit both eyes")} hint={bt("켜면 오른눈(캐릭터 기준)을 고치고 왼눈을 같은 값으로 맞춰요.", "Edit the character’s right eye and match the left eye.")}
          checked={look.linked} disabled={editsLocked} onToggle={() => editLook({ linked: !look.linked }, bt("두 눈 함께 편집", "Edit both eyes"))} />
        {look.linked ? (
          <ToggleRow label={bt("왼눈 좌우 대칭", "Mirror left eye")} hint={bt("왼눈의 가로 위치 · 회전 · 모양을 오른눈과 마주 보게 뒤집어요.", "Flip the left eye’s horizontal position, rotation and shape to mirror the right.")}
            checked={look.mirror} disabled={editsLocked} onToggle={() => editLook({ mirror: !look.mirror }, bt("좌우 대칭", "Mirror"))} />
        ) : (
          <div className="space-y-1">
            <p className="text-xs font-bold text-fg-2">{bt("편집할 눈", "Eye to edit")}</p>
            <CharacterChipGroup label={bt("편집할 눈", "Eye to edit")} value={editSide} columns={2} disabled={editsLocked}
              options={sides} onSelect={(id) => setEditSide(id === "left" ? "left" : "right")} />
            <p className="text-xs leading-relaxed text-fg-3 [word-break:keep-all]">{bt("캐릭터 자신의 오른쪽 · 왼쪽이에요.", "Right and left are relative to the character.")}</p>
          </div>
        )}
        <CharacterRangeControl label={bt("크기", "Size")} value={spot.size} min={size.min} max={size.max} step={size.step} defaultValue={1}
          format={(value) => `×${value.toFixed(2)}`} disabled={editsLocked} onCommit={(value) => editSpot({ size: value }, bt("크기", "Size"))} />
        <CharacterRangeControl label={bt("불투명도", "Opacity")} hint={bt("0% 는 보이지 않고 100% 는 완전히 덮어요.", "0% is invisible; 100% covers fully.")} value={spot.opacity} min={opacity.min} max={opacity.max}
          step={opacity.step} defaultValue={0.9} format={(value) => `${Math.round(value * 100)}%`} disabled={editsLocked}
          onCommit={(value) => editSpot({ opacity: value }, bt("불투명도", "Opacity"))} />
        <CharacterRangeControl label={bt("가로 위치", "Horizontal position")} hint={bt("눈동자 반지름 단위예요. +는 오른쪽이에요.", "Measured in iris radii. Positive values move right.")} value={spot.offsetX} min={offset.min} max={offset.max}
          step={offset.step} defaultValue={-0.3} format={signed} disabled={editsLocked} onCommit={(value) => editSpot({ offsetX: value }, bt("가로 위치", "Horizontal position"))} />
        <CharacterRangeControl label={bt("세로 위치", "Vertical position")} hint={bt("+는 위쪽이에요.", "Positive values move up.")} value={spot.offsetY} min={offset.min} max={offset.max} step={offset.step}
          defaultValue={0.35} format={signed} disabled={editsLocked} onCommit={(value) => editSpot({ offsetY: value }, bt("세로 위치", "Vertical position"))} />
        <CharacterRangeControl label={bt("회전", "Rotation")} value={spot.rotation} min={rotation.min} max={rotation.max} step={rotation.step} unit="°"
          defaultValue={0} disabled={editsLocked} onCommit={(value) => editSpot({ rotation: value }, bt("회전", "Rotation"))} />
        <ToggleRow label={bt("모델 기본 하이라이트 숨기기", "Hide model highlights")}
          hint={support.modelHighlightCount > 0
            ? bt("모델에 따로 그려진 하이라이트 재질을 숨겨 두 하이라이트가 겹치지 않게 해요.", "Hide separate highlight materials to prevent two highlights from overlapping.")
            : bt("이 모델에는 따로 숨길 하이라이트 재질이 없어요(눈 텍스처에 그려진 하이라이트는 숨길 수 없어요).", "This model has no separate highlight material to hide. Highlights painted on the eye texture cannot be hidden.")}
          checked={look.hideModelHighlight} disabled={editsLocked || support.modelHighlightCount === 0}
          onToggle={() => editLook({ hideModelHighlight: !look.hideModelHighlight }, bt("모델 기본 하이라이트", "Model highlights"))} />
      </div>
    </Section>
  );
}
