/**
 * 눈동자 슬롯 인스펙터의 「눈 하이라이트」 구역(G10).
 *
 * 값은 바인딩의 `snapshot.eyeHighlight` 에서 읽고, 바꿀 때마다 `commitEyeHighlight` 로 실행 취소 한 단계를 남긴다.
 * 두 눈 함께 편집이면 오른눈(캐릭터 기준) 값을 고치고 왼눈을 그 값(대칭이면 좌우 대칭)으로 맞춘다.
 */
import { Check } from "lucide-react";
import { useMemo, useState } from "react";

import { STUDIO_FOCUS_RING } from "../studio-panel-ui";
import {
  CHARACTER_EYE_HIGHLIGHT_LIMITS,
  DEFAULT_CHARACTER_EYE_HIGHLIGHT,
  editCharacterEyeHighlight,
  type CharacterEyeHighlightLookV3,
  type CharacterEyeHighlightMode,
  type CharacterEyeHighlightShape,
  type CharacterEyeHighlightSpotV3,
  type CharacterEyeSide,
} from "../contracts/character-document-v3/character-eye-highlight";
import { analyzeCharacterEyeHighlightRig, type CharacterEyeHighlightRigSource } from "../character-platform/runtime/character-eye-highlight-surfaces";

import { CHARACTER_EYE_HIGHLIGHT_SHAPE_SPECS, characterEyeHighlightSvgElements } from "./character-eye-highlight-shapes";
import { CharacterChipGroup, CharacterRangeControl } from "./CharacterShaperControls";
import { InspectorNote as Note, InspectorSection as Section, InspectorToggleRow as ToggleRow } from "./CharacterShaperInspectorParts";

import type { CharacterShaperBinding } from "./character-shaper-ui-contract";
import type { StudioVrmPoserHost } from "../vrm/StudioVrmPoserHost";

import { cn } from "@/shared/lib/utils";

const MODE_OPTIONS: readonly { readonly id: CharacterEyeHighlightMode; readonly label: string; readonly hint: string }[] = [
  { id: "eye", label: "눈에 고정", hint: "눈알과 함께 움직여요" },
  { id: "screen", label: "화면 기준", hint: "고개를 돌려도 화면에서 같은 자리예요" },
  { id: "light", label: "조명 기준", hint: "주광이 비치는 반사점에 놓여요. 위치를 0 에 두면 반사점 그대로예요" },
  { id: "world", label: "공간 기준", hint: "장면의 정면 방향에 고정돼요" },
];

const SIDE_OPTIONS: readonly { readonly id: CharacterEyeSide; readonly label: string }[] = [
  { id: "right", label: "오른눈" },
  { id: "left", label: "왼눈" },
];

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

const signed = (value: number) => `${value > 0 ? "+" : ""}${value.toFixed(2)}`;

function ShapePicker({ value, disabled, onSelect }: {
  readonly value: CharacterEyeHighlightShape;
  readonly disabled: boolean;
  readonly onSelect: (shape: CharacterEyeHighlightShape) => void;
}) {
  return (
    <div role="group" aria-label="하이라이트 모양" className="grid grid-cols-2 gap-1 min-[360px]:grid-cols-3">
      {CHARACTER_EYE_HIGHLIGHT_SHAPE_SPECS.map((spec) => {
        const active = spec.id === value;
        return (
          <button key={spec.id} type="button" aria-pressed={active} disabled={disabled} title={`${spec.labelKo} · ${spec.hintKo}`}
            onClick={() => onSelect(spec.id)} data-eye-highlight-shape={spec.id}
            className={cn("flex min-h-11 min-w-0 items-center gap-1.5 rounded-xl border px-2 py-1 text-left text-[0.68rem] font-semibold [word-break:keep-all]",
              "transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-40 motion-reduce:transition-none", STUDIO_FOCUS_RING,
              active ? "border-accent bg-accent-soft text-accent" : "border-line bg-card text-fg-2 hover:bg-raised hover:text-fg")}>
            <svg viewBox="0 0 100 100" aria-hidden className="size-7 shrink-0 rounded-full bg-fg text-panel">
              {characterEyeHighlightSvgElements(spec).map((element, index) => element.kind === "circle"
                ? <circle key={index} cx={element.cx} cy={element.cy} r={element.r} fill="currentColor" />
                : element.kind === "polygon"
                  ? <polygon key={index} points={element.points} fill="currentColor" />
                  : <path key={index} d={element.d} fill="currentColor" />)}
            </svg>
            <span className="min-w-0 truncate">{spec.labelKo}</span>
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
  const support = useMemo(() => describeSupport(h.vrm), [h.vrm]);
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
    const result = binding.commitEyeHighlight?.(next, `눈 하이라이트: ${label}`);
    setMessage(result && !result.ok ? result.reason ?? "눈 하이라이트를 바꾸지 못했어요." : null);
  };
  const editSpot = (patch: Partial<CharacterEyeHighlightSpotV3>, label: string) =>
    commit(editCharacterEyeHighlight(look, { spot: patch, side }), label);
  const editLook = (patch: Partial<Omit<CharacterEyeHighlightLookV3, "left" | "right">>, label: string) =>
    commit(editCharacterEyeHighlight(look, { look: patch, side }), label);
  const { size, opacity, offset, rotation } = CHARACTER_EYE_HIGHLIGHT_LIMITS;

  return (
    <Section
      title="눈 하이라이트"
      hint="눈동자 위에 하이라이트를 따로 그려요. 눈 흰자와 홍채 안에만 보이고 눈꺼풀과 앞머리에 가려져요. PSD 에서는 「눈 하이라이트」 레이어로 나와요."
      collapsible
      defaultOpen={false}
    >
      <div data-testid="shaper-eyeball-highlight-controls" className="space-y-2">
        {!support.supported && support.reason ? <Note tone="warn">{support.reason}</Note> : null}
        {!commitAvailable ? <Note>이 편집기에서는 눈 하이라이트를 저장할 수 없어요.</Note> : null}
        {message ? <Note tone="warn">{message}</Note> : null}
        <ToggleRow label="하이라이트 그리기" hint={look.enabled ? "켜져 있어요. 끄면 설정은 그대로 두고 그리지 않아요." : "켜면 기본 모양을 화면 기준으로 그려요."}
          checked={look.enabled} disabled={blocked || (!support.supported && !look.enabled)}
          onToggle={() => commit(stored ? { ...look, enabled: !look.enabled } : DEFAULT_CHARACTER_EYE_HIGHLIGHT, look.enabled ? "끄기" : "켜기")} />
        <p className="text-[0.66rem] font-bold text-fg-2">위치 기준</p>
        <CharacterChipGroup label="위치 기준" value={look.mode} columns={2} disabled={editsLocked}
          options={MODE_OPTIONS} onSelect={(id) => editLook({ mode: id as CharacterEyeHighlightMode }, "위치 기준")} />
        <p className="text-[0.62rem] leading-relaxed text-fg-3 [word-break:keep-all]">
          {MODE_OPTIONS.find((option) => option.id === look.mode)?.hint}. 가로 · 세로 위치는 그 기준에서 더 옮기는 양이에요.
        </p>
        <p className="text-[0.66rem] font-bold text-fg-2">모양</p>
        <ShapePicker value={spot.shape} disabled={editsLocked} onSelect={(shape) => editSpot({ shape }, "모양")} />
        <ToggleRow label="두 눈 함께 편집" hint="켜면 오른눈(캐릭터 기준)을 고치고 왼눈을 같은 값으로 맞춰요."
          checked={look.linked} disabled={editsLocked} onToggle={() => editLook({ linked: !look.linked }, "두 눈 함께 편집")} />
        {look.linked ? (
          <ToggleRow label="왼눈 좌우 대칭" hint="왼눈의 가로 위치 · 회전 · 모양을 오른눈과 마주 보게 뒤집어요."
            checked={look.mirror} disabled={editsLocked} onToggle={() => editLook({ mirror: !look.mirror }, "좌우 대칭")} />
        ) : (
          <div className="space-y-1">
            <p className="text-[0.66rem] font-bold text-fg-2">편집할 눈</p>
            <CharacterChipGroup label="편집할 눈" value={editSide} columns={2} disabled={editsLocked}
              options={SIDE_OPTIONS} onSelect={(id) => setEditSide(id === "left" ? "left" : "right")} />
            <p className="text-[0.62rem] leading-relaxed text-fg-3 [word-break:keep-all]">캐릭터 자신의 오른쪽 · 왼쪽이에요.</p>
          </div>
        )}
        <CharacterRangeControl label="크기" value={spot.size} min={size.min} max={size.max} step={size.step} defaultValue={1}
          format={(value) => `×${value.toFixed(2)}`} disabled={editsLocked} onCommit={(value) => editSpot({ size: value }, "크기")} />
        <CharacterRangeControl label="불투명도" hint="0% 는 보이지 않고 100% 는 완전히 덮어요." value={spot.opacity} min={opacity.min} max={opacity.max}
          step={opacity.step} defaultValue={0.9} format={(value) => `${Math.round(value * 100)}%`} disabled={editsLocked}
          onCommit={(value) => editSpot({ opacity: value }, "불투명도")} />
        <CharacterRangeControl label="가로 위치" hint="눈동자 반지름 단위예요. +는 오른쪽이에요." value={spot.offsetX} min={offset.min} max={offset.max}
          step={offset.step} defaultValue={-0.3} format={signed} disabled={editsLocked} onCommit={(value) => editSpot({ offsetX: value }, "가로 위치")} />
        <CharacterRangeControl label="세로 위치" hint="+는 위쪽이에요." value={spot.offsetY} min={offset.min} max={offset.max} step={offset.step}
          defaultValue={0.35} format={signed} disabled={editsLocked} onCommit={(value) => editSpot({ offsetY: value }, "세로 위치")} />
        <CharacterRangeControl label="회전" value={spot.rotation} min={rotation.min} max={rotation.max} step={rotation.step} unit="°"
          defaultValue={0} disabled={editsLocked} onCommit={(value) => editSpot({ rotation: value }, "회전")} />
        <ToggleRow label="모델 기본 하이라이트 숨기기"
          hint={support.modelHighlightCount > 0
            ? "모델에 따로 그려진 하이라이트 재질을 숨겨 두 하이라이트가 겹치지 않게 해요."
            : "이 모델에는 따로 숨길 하이라이트 재질이 없어요(눈 텍스처에 그려진 하이라이트는 숨길 수 없어요)."}
          checked={look.hideModelHighlight} disabled={editsLocked || support.modelHighlightCount === 0}
          onToggle={() => editLook({ hideModelHighlight: !look.hideModelHighlight }, "모델 기본 하이라이트")} />
      </div>
    </Section>
  );
}
