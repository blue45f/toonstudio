import { useMemo } from "react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { ED_SMART_CHARACTER_PART_SLOTS, type EdSmartCharacterPartSlot, type EdSmartCharacterState } from "./studio-smart-editor-magic-suite";
import { buildSmartCharacterSvgAsset, smartCharacterPartVariant } from "./studio-smart-character-svg";
import type { StudioSmartEditorInsert } from "./studio-smart-editor-insertion";

interface StudioSmartCharacterComposerProps {
  readonly state: EdSmartCharacterState;
  readonly onChange: (next: EdSmartCharacterState) => void;
  readonly selectedPart: EdSmartCharacterPartSlot;
  readonly onSelectPart: (slot: EdSmartCharacterPartSlot) => void;
  readonly onInsertAsset?: StudioSmartEditorInsert;
  readonly disabled?: boolean;
}

const PART_LABELS: Record<EdSmartCharacterPartSlot, readonly [string, string]> = {
  body: ["상의", "Top"], left_arm: ["왼팔", "Left arm"], right_arm: ["오른팔", "Right arm"],
  left_hand: ["왼손", "Left hand"], right_hand: ["오른손", "Right hand"], leg: ["하의", "Bottom"],
  face_shape: ["얼굴형", "Face shape"], face_expression: ["표정", "Expression"],
  front_hair: ["앞머리", "Front hair"], back_hair: ["뒷머리", "Back hair"],
  glasses: ["안경", "Glasses"], beard: ["수염", "Beard"], wrinkle: ["주름", "Wrinkles"],
  face_effect: ["얼굴 효과", "Face effect"], accessary: ["액세서리", "Accessory"], accessary_head: ["머리 장식", "Head accessory"],
};
const TWO_VARIANT_PARTS: readonly EdSmartCharacterPartSlot[] = ["glasses", "beard", "face_effect", "accessary", "accessary_head"];

export function StudioSmartCharacterComposer({
  state, onChange, selectedPart, onSelectPart, onInsertAsset, disabled = false,
}: StudioSmartCharacterComposerProps) {
  const pick = useBilingual("studio.smartCharacterComposer");
  const asset = useMemo(() => buildSmartCharacterSvgAsset(state), [state]);
  return (
    <div className="flex min-w-0 flex-col gap-2 [word-break:keep-all]" data-testid="ed-smart-character-tab">
      <div className="flex flex-wrap gap-1" role="group" aria-label={pick("스마트 캐릭터 시점 방향", "Character view")}>
        {(["front", "side", "back"] as const).map((view) => (
          <button key={view} type="button" aria-pressed={state.viewDirection === view}
            onClick={() => onChange({ ...state, viewDirection: view })}
            className="min-h-11 rounded border border-line bg-panel px-3 text-xs font-semibold text-fg aria-pressed:border-accent aria-pressed:bg-accent-soft">
            {view === "front" ? pick("정면", "Front") : view === "side" ? pick("측면", "Side") : pick("후면", "Back")}
          </button>
        ))}
      </div>
      <img src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(asset.svg)}`}
        alt={pick("현재 설정의 벡터 캐릭터", "Vector character with current settings")}
        width={asset.width} height={asset.height}
        className="h-48 max-w-full self-center rounded-xl border border-line bg-panel object-contain" />
      <div className="grid grid-cols-2 gap-2">
        <label className="flex flex-col gap-1">
          <span>{pick("머리 회전", "Head rotation")} {state.headAngleDeg}°</span>
          <input className="min-h-11 min-w-0" aria-label={pick("머리 회전", "Head rotation")} type="range" min={-45} max={45} value={state.headAngleDeg}
            onChange={(event) => onChange({ ...state, headAngleDeg: Number(event.target.value) })} />
        </label>
        <label className="flex flex-col gap-1">
          <span>{pick("몸통 기울기", "Body tilt")} {state.bodyAngleDeg}°</span>
          <input className="min-h-11 min-w-0" aria-label={pick("몸통 기울기", "Body tilt")} type="range" min={-45} max={45} value={state.bodyAngleDeg}
            onChange={(event) => onChange({ ...state, bodyAngleDeg: Number(event.target.value) })} />
        </label>
      </div>
      <label className="flex flex-col gap-1">
        <span>{pick("캐릭터 파트", "Character part")}</span>
        <select aria-label={pick("캐릭터 파트", "Character part")} value={selectedPart}
          onChange={(event) => {
            const selected = ED_SMART_CHARACTER_PART_SLOTS.find((slot) => slot === event.target.value);
            if (selected) onSelectPart(selected);
          }} className="min-h-11 rounded border border-line bg-field px-2">
          {ED_SMART_CHARACTER_PART_SLOTS.map((slot) => <option key={slot} value={slot}>{pick(...PART_LABELS[slot])}</option>)}
        </select>
      </label>
      <div className="grid grid-cols-2 gap-2">
        <label className="flex flex-col gap-1">
          <span>{pick("파트 모양", "Part style")}</span>
          <select aria-label={pick("파트 모양", "Part style")} value={smartCharacterPartVariant(state.partPresets[selectedPart])}
            onChange={(event) => {
              const value = event.target.value;
              if (!["01", "02", "03", "none"].includes(value)) return;
              onChange({ ...state, partPresets: { ...state.partPresets, [selectedPart]: `${selectedPart}-${value}` } });
            }} className="min-h-11 rounded border border-line bg-field px-2">
            <option value="01">{pick("기본", "Basic")}</option>
            {selectedPart !== "wrinkle" ? <option value="02">{pick("변형 1", "Variation 1")}</option> : null}
            {selectedPart !== "wrinkle" && !TWO_VARIANT_PARTS.includes(selectedPart)
              ? <option value="03">{pick("변형 2", "Variation 2")}</option> : null}
            <option value="none">{pick("숨기기", "Hide")}</option>
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span>{pick("파트 색상", "Part color")}</span>
          <input aria-label={pick("파트 색상", "Part color")} type="color" value={state.partColorsHex[selectedPart]}
            onChange={(event) => onChange({ ...state, partColorsHex: { ...state.partColorsHex, [selectedPart]: event.target.value } })}
            className="min-h-11 w-full rounded border border-line bg-field p-1" />
        </label>
      </div>
      <div className="flex flex-wrap gap-2">
        {(["flipX", "flipY"] as const).map((axis) => <label key={axis} className="inline-flex min-h-11 items-center gap-2">
          <input type="checkbox" checked={state[axis]} onChange={(event) => onChange({ ...state, [axis]: event.target.checked })} />
          {axis === "flipX" ? pick("좌우 반전", "Flip horizontally") : pick("상하 반전", "Flip vertically")}
        </label>)}
      </div>
      {onInsertAsset ? <button type="button" disabled={disabled} onClick={() => onInsertAsset(asset)}
        className="min-h-11 rounded-lg bg-accent px-3 font-semibold text-on-accent disabled:opacity-50">
        {pick("캐릭터를 SVG 요소로 넣기", "Insert character as SVG")}
      </button> : null}
    </div>
  );
}
