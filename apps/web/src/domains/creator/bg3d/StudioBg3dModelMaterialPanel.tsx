import type { StudioBg3dModelMaterialUpdate } from "./studio-bg3d-model-material-edit";
import { useEffect, useState, useSyncExternalStore } from "react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { DEFAULT_STUDIO_BG3D_MATERIAL_UV } from "../contracts/studio-bg3d-material-uv";
import { DEFAULT_STUDIO_BG3D_MATERIAL_OVERRIDE, type StudioBg3dMaterialOverride, type StudioBg3dMaterialUvTransform } from "./studio-bg3d-scene-document";
import { copyStudioBg3dMaterialSettings, readStudioBg3dMaterialClipboard, subscribeStudioBg3dMaterialClipboard } from "./studio-bg3d-material-clipboard";
import { StudioBg3dSurfaceLookBar } from "./StudioBg3dSurfaceLookBar";

const BUTTON = "min-h-11 min-w-11 rounded-lg border border-line bg-panel px-2 text-xs font-medium text-fg-2 disabled:opacity-40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent";
const INPUT = "min-h-11 min-w-0 w-full rounded-lg border border-line bg-panel px-2 text-xs text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent";

function MaterialNumberField({ label, value, min, max, onCommit }: {
  readonly label: string; readonly value: number; readonly min: number; readonly max: number; readonly onCommit: (value: number) => void;
}) {
  const [draft, setDraft] = useState(String(value));
  useEffect(() => setDraft(String(value)), [value]);
  return <label className="min-w-0 space-y-1 text-xs text-fg-2"><span>{label}</span>
    <input className={INPUT} aria-label={label} type="number" step="any" min={min} max={max} value={draft}
      onChange={event => setDraft(event.target.value)}
      onBlur={() => { const next = Number(draft); if (draft.trim() && Number.isFinite(next) && next >= min && next <= max) onCommit(next); else setDraft(String(value)); }}
      onKeyDown={event => { if (event.key === "Enter") event.currentTarget.blur(); if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); setDraft(String(value)); } }} />
  </label>;
}

export function StudioBg3dModelMaterialPanel({ override, disabled, onChange }: {
  readonly override: StudioBg3dMaterialOverride | undefined;
  readonly disabled: boolean;
  readonly onChange: (update: StudioBg3dModelMaterialUpdate, atomic?: boolean) => void;
}) {
  const bt = useBilingual("StudioBg3dModelMaterialPanel");
  const copied = useSyncExternalStore(subscribeStudioBg3dMaterialClipboard, readStudioBg3dMaterialClipboard, () => null);
  const [feedback, setFeedback] = useState("");
  const uv = override?.uvTransform ?? DEFAULT_STUDIO_BG3D_MATERIAL_UV;
  const updateUv = (field: keyof StudioBg3dMaterialUvTransform, axis: 0 | 1, value: number) => onChange(current => {
    const before = current.uvTransform ?? DEFAULT_STUDIO_BG3D_MATERIAL_UV;
    const next = field === "rotationDegrees" ? value : (axis === 0 ? [value, before[field][1]] as const : [before[field][0], value] as const);
    return { ...current, uvTransform: { ...before, [field]: next } };
  }, true);
  return <fieldset disabled={disabled} className="space-y-3 rounded-xl border border-line bg-card/55 p-2.5" data-bg3d-model-material="true">
    <legend className="sr-only">{bt("모델 재질 설정", "Model material settings")}</legend>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <label className="flex min-h-11 items-center gap-2 text-xs font-semibold text-fg-2">
        <input type="checkbox" checked={Boolean(override)} onChange={event => onChange(event.target.checked ? { ...DEFAULT_STUDIO_BG3D_MATERIAL_OVERRIDE } : null, true)} />
        {bt("인스턴스 재질 편집", "Edit instance material")}
      </label>
      {override ? <button type="button" className={BUTTON} onClick={() => onChange(null, true)}>{bt("원본 복원", "Restore original")}</button> : null}
    </div>
    {override ? <div className="space-y-2 border-t border-line/70 pt-2">
      <label className="grid grid-cols-[5rem_minmax(0,1fr)] items-center gap-2 text-xs text-fg-2">
        {bt("색상 방식", "Color mode")}
        <select className={INPUT} value={override.colorMode} onChange={event => onChange(current => ({ ...current, colorMode: event.target.value as StudioBg3dMaterialOverride["colorMode"] }))}>
          <option value="original">{bt("원본", "Original")}</option><option value="multiply">{bt("곱하기", "Multiply")}</option><option value="replace">{bt("교체", "Replace")}</option>
        </select>
      </label>
      <label className="grid grid-cols-[5rem_3rem_minmax(0,1fr)] items-center gap-2 text-xs text-fg-2">
        {bt("재질 색", "Material color")}
        <input type="color" className="h-11 w-11 rounded border border-line bg-panel" disabled={override.colorMode === "original"} value={override.color}
          onChange={event => onChange(current => ({ ...current, color: event.target.value }))} />
        <input type="range" className="min-h-11 min-w-0 w-full" aria-label={bt("재질 색상 혼합 강도", "Material color mix strength")} min="0" max="1" step="0.01" disabled={override.colorMode === "original"} value={override.colorStrength}
          onChange={event => onChange(current => ({ ...current, colorStrength: Number(event.target.value) }))} />
      </label>
      <label className="grid grid-cols-[5rem_minmax(0,1fr)_2.5rem] items-center gap-2 text-xs text-fg-2">
        {bt("불투명도", "Opacity")}
        <input type="range" className="min-h-11 min-w-0 w-full" min="0" max="1" step="0.01" value={override.opacityMultiplier} onChange={event => onChange(current => ({ ...current, opacityMultiplier: Number(event.target.value) }))} />
        <span className="text-right tabular-nums">{Math.round(override.opacityMultiplier * 100)}%</span>
      </label>
      <div className="flex flex-wrap gap-x-4 gap-y-2 text-xs text-fg-2">
        <label className="flex min-h-11 items-center gap-2"><input type="checkbox" checked={override.wireframe} onChange={event => onChange(current => ({ ...current, wireframe: event.target.checked }))} />{bt("와이어프레임", "Wireframe")}</label>
        <label className="flex min-h-11 items-center gap-2"><input type="checkbox" checked={override.doubleSided} onChange={event => onChange(current => ({ ...current, doubleSided: event.target.checked }))} />{bt("양면 렌더링", "Double sided")}</label>
      </div>
    </div> : <p className="break-keep text-xs leading-relaxed text-fg-3">{bt("원본 재질을 보존하고 이 배치에만 설정을 적용합니다.", "Settings apply to this instance while preserving the source material.")}</p>}
    <StudioBg3dSurfaceLookBar disabled={disabled} color={override?.color ?? "#ffffff"} materialId={override?.surfaceMaterialId ?? null}
      onSelectMaterial={(_entry, material) => onChange({ ...material, ...(override?.uvTransform ? { uvTransform: override.uvTransform } : {}) }, true)}
      onApplyLook={look => onChange(current => ({ ...current, color: look.color, colorMode: "replace", ...(look.materialId ? { surfaceMaterialId: look.materialId } : {}) }), true)} />
    <details className="rounded-lg border border-line p-2" open={Boolean(override?.uvTransform)}>
      <summary className="min-h-11 cursor-pointer py-3 text-xs font-semibold text-fg-2">{bt("텍스처 UV 크기·위치·회전", "Texture UV scale, offset, and rotation")}</summary>
      <div className="grid min-w-0 grid-cols-2 gap-2">
        <MaterialNumberField label={bt("UV 크기 X", "UV scale X")} value={uv.scale[0]} min={0.01} max={100} onCommit={value => updateUv("scale", 0, value)} />
        <MaterialNumberField label={bt("UV 크기 Y", "UV scale Y")} value={uv.scale[1]} min={0.01} max={100} onCommit={value => updateUv("scale", 1, value)} />
        <MaterialNumberField label={bt("UV 위치 X", "UV offset X")} value={uv.offset[0]} min={-100} max={100} onCommit={value => updateUv("offset", 0, value)} />
        <MaterialNumberField label={bt("UV 위치 Y", "UV offset Y")} value={uv.offset[1]} min={-100} max={100} onCommit={value => updateUv("offset", 1, value)} />
        <MaterialNumberField label={bt("UV 회전 (°)", "UV rotation (°)")} value={uv.rotationDegrees} min={-360} max={360} onCommit={value => updateUv("rotationDegrees", 0, value)} />
        <button type="button" className={`${BUTTON} self-end`} disabled={!override?.uvTransform} onClick={() => onChange(current => ({ ...current, uvTransform: undefined }), true)}>{bt("UV 초기화", "Reset UV")}</button>
      </div>
      <p className="mt-2 break-keep text-[11px] leading-relaxed text-fg-3">{bt("입력 후 Enter를 누르면 적용합니다. 원본 UV·래핑 방식 위에 중앙 기준 변환을 더하며, UV나 이미지가 없는 재질에는 보이지 않습니다.", "Press Enter to apply. Adds a centered transform to the original UV and wrapping. Materials without UVs or an image show no change.")}</p>
    </details>
    <div className="grid grid-cols-2 gap-2">
      <button type="button" className={BUTTON} disabled={!override} onClick={() => { if (override && copyStudioBg3dMaterialSettings(override)) setFeedback(bt("재질 설정을 복사했어요. 다른 모델을 선택해 붙여넣으세요.", "Material settings copied. Select another model to paste.")); }}>{bt("재질 설정 복사", "Copy material settings")}</button>
      <button type="button" className={BUTTON} disabled={!copied} onClick={() => { if (copied) { onChange(copied, true); setFeedback(bt("재질 설정을 적용했어요.", "Material settings applied.")); } }}>{bt("재질 설정 붙여넣기", "Paste material settings")}</button>
    </div>
    <p className="break-keep text-[11px] leading-relaxed text-fg-3">{bt("색·표면 재질·UV 설정을 현재 앱 안에서 복사합니다. 모델 원본의 재질 슬롯·이미지와 페인트 획은 옮기지 않습니다.", "Copies color, surface material, and UV settings within this app. Source material slots, images, and paint strokes are not transferred.")}</p>
    {feedback ? <p role="status" className="break-keep text-xs text-fg-2">{feedback}</p> : null}
  </fieldset>;
}
