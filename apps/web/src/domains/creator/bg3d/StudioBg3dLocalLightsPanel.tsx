import { useId, useState } from "react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { createStudioBg3dLocalLight, parseStudioBg3dLocalLights, STUDIO_BG3D_LOCAL_LIGHT_LIMIT, type StudioBg3dLocalLight } from "../contracts/studio-bg3d-local-lights";
import type { StudioBg3dLightingSettings } from "./studio-bg3d-scene-document";

const FIELD = "min-h-11 w-full min-w-0 rounded-lg border border-line bg-panel px-2 text-sm text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-50";
const BUTTON = "min-h-11 min-w-11 rounded-lg border border-line bg-panel px-3 text-xs font-semibold text-fg hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-50";

function NumberField({ label, value, min, max, disabled, onCommit }: {
  readonly label: string; readonly value: number; readonly min: number; readonly max: number; readonly disabled: boolean;
  readonly onCommit: (value: number) => void;
}) {
  const [draft, setDraft] = useState(String(value));
  return <label className="grid min-w-0 gap-1 text-xs text-fg-2">{label}
    <input type="number" className={FIELD} aria-label={label} value={draft} min={min} max={max} step="any" disabled={disabled}
      onChange={(event) => setDraft(event.currentTarget.value)} onBlur={() => {
        const number = Number(draft);
        if (!disabled && draft.trim() !== "" && Number.isFinite(number) && number >= min && number <= max && number !== value) onCommit(number);
        else setDraft(String(value));
      }} onKeyDown={(event) => {
        if (event.key === "Enter") event.currentTarget.blur();
        if (event.key === "Escape") setDraft(String(value));
      }} />
  </label>;
}

function CoordinateFields({ label, value, disabled, onCommit }: {
  readonly label: string; readonly value: readonly [number, number, number]; readonly disabled: boolean;
  readonly onCommit: (value: readonly [number, number, number]) => void;
}) {
  return <div className="grid grid-cols-3 gap-2">{([0, 1, 2] as const).map((axis) => <NumberField key={`${axis}:${value[axis]}`}
    label={`${label} ${["X", "Y", "Z"][axis]}`} value={value[axis]} min={-10_000} max={10_000} disabled={disabled}
    onCommit={(coordinate) => onCommit(axis === 0 ? [coordinate, value[1], value[2]] : axis === 1 ? [value[0], coordinate, value[2]] : [value[0], value[1], coordinate])} />)}</div>;
}

function LightEditor({ light, disabled, onChange, onCommit, onRemove }: {
  readonly light: StudioBg3dLocalLight; readonly disabled: boolean;
  readonly onChange: (value: StudioBg3dLocalLight, commit?: boolean) => void; readonly onCommit: () => void; readonly onRemove: () => void;
}) {
  const bt = useBilingual("bg3d-local-lights");
  return <details className="rounded-lg border border-line p-2">
    <summary className="flex min-h-11 cursor-pointer items-center gap-2 text-xs font-semibold text-fg"><span className="min-w-0 break-words">{light.name}</span><span className="ml-auto shrink-0 text-fg-2">{light.enabled ? bt("켜짐", "On") : bt("꺼짐", "Off")}</span></summary>
    <div className="space-y-2">
      <label className="grid gap-1 text-xs text-fg-2">{bt("조명 이름", "Light name")}<input key={light.name} className={FIELD} aria-label={bt("조명 이름", "Light name")} defaultValue={light.name} maxLength={64} disabled={disabled}
        onBlur={(event) => { const name = event.currentTarget.value.trim(); if (name && name !== light.name) onChange({ ...light, name }); else event.currentTarget.value = light.name; }} /></label>
      <label className="flex min-h-11 items-center gap-2 text-xs text-fg"><input type="checkbox" checked={light.enabled} disabled={disabled} onChange={(event) => onChange({ ...light, enabled: event.currentTarget.checked })} />{bt("조명 켜기", "Enable light")}</label>
      <div className="grid grid-cols-2 gap-2">
        <label className="grid gap-1 text-xs text-fg-2">{bt("조명 색상", "Light color")}<input type="color" className={FIELD} aria-label={bt("조명 색상", "Light color")} value={light.color} disabled={disabled} onChange={(event) => onChange({ ...light, color: event.currentTarget.value }, false)} onBlur={onCommit} onPointerUp={onCommit} /></label>
        <NumberField key={`intensity:${light.intensity}`} label={bt("조명 세기", "Light intensity")} value={light.intensity} min={0} max={10_000} disabled={disabled} onCommit={(intensity) => onChange({ ...light, intensity })} />
      </div>
      <CoordinateFields label={bt("위치", "Position")} value={light.position} disabled={disabled} onCommit={(position) => onChange({ ...light, position })} />
      {light.kind !== "point" ? <CoordinateFields label={bt("목표", "Target")} value={light.target} disabled={disabled} onCommit={(target) => onChange({ ...light, target })} /> : null}
      {light.kind !== "rect" ? <>
        <NumberField key={`range:${light.range}`} label={bt("조명 범위(m)", "Light range (m)")} value={light.range} min={0.1} max={1000} disabled={disabled} onCommit={(range) => onChange({ ...light, range })} />
        <label className="flex min-h-11 items-center gap-2 text-xs text-fg"><input type="checkbox" checked={light.castsShadow} disabled={disabled} onChange={(event) => onChange({ ...light, castsShadow: event.currentTarget.checked })} />{bt("지역 조명 그림자", "Local light shadows")}</label>
      </> : <div className="grid grid-cols-2 gap-2">
        <NumberField key={`width:${light.width}`} label={bt("빛 면 너비(m)", "Light width (m)")} value={light.width} min={0.01} max={1000} disabled={disabled} onCommit={(width) => onChange({ ...light, width })} />
        <NumberField key={`height:${light.height}`} label={bt("빛 면 높이(m)", "Light height (m)")} value={light.height} min={0.01} max={1000} disabled={disabled} onCommit={(height) => onChange({ ...light, height })} />
        <NumberField key={`roll:${light.rollDegrees}`} label={bt("빛 면 회전(°)", "Light roll (°)")} value={light.rollDegrees} min={-180} max={180} disabled={disabled} onCommit={(rollDegrees) => onChange({ ...light, rollDegrees })} />
      </div>}
      {light.kind === "spot" ? <div className="grid grid-cols-2 gap-2">
        <NumberField key={`angle:${light.angleDegrees}`} label={bt("빛 반각(°)", "Cone half angle (°)")} value={light.angleDegrees} min={1} max={89} disabled={disabled} onCommit={(angleDegrees) => onChange({ ...light, angleDegrees })} />
        <NumberField key={`penumbra:${light.penumbra}`} label={bt("빛 가장자리 부드러움", "Cone softness")} value={light.penumbra} min={0} max={1} disabled={disabled} onCommit={(penumbra) => onChange({ ...light, penumbra })} />
      </div> : null}
      <button type="button" className={BUTTON} disabled={disabled} onClick={onRemove}>{bt("이 조명 삭제", "Delete this light")}</button>
    </div>
  </details>;
}

export function StudioBg3dLocalLightsPanel({ lighting, disabled = false, onUpdateLighting, onCommitLightingHistory }: {
  readonly lighting: StudioBg3dLightingSettings; readonly disabled?: boolean;
  readonly onUpdateLighting: (patch: Partial<StudioBg3dLightingSettings>) => void; readonly onCommitLightingHistory?: () => void;
}) {
  const bt = useBilingual("bg3d-local-lights"), id = useId();
  const [error, setError] = useState<string | null>(null), lights = lighting.localLights ?? [];
  const update = (next: readonly StudioBg3dLocalLight[], commit = true) => {
    if (disabled) return;
    try {
      const localLights = parseStudioBg3dLocalLights(next);
      onUpdateLighting({ localLights }); if (commit) onCommitLightingHistory?.(); setError(null);
    } catch (cause) { setError(cause instanceof Error ? cause.message : bt("지역 조명을 변경하지 못했어요.", "Could not update local lights.")); }
  };
  return <section className="mt-3 min-w-0 space-y-2 border-t border-line pt-3 [word-break:keep-all]" aria-labelledby={id} data-testid="bg3d-local-lights-panel">
    <h4 id={id} className="text-xs font-bold text-fg">{bt("지역 조명", "Local lights")} ({lights.length}/{STUDIO_BG3D_LOCAL_LIGHT_LIMIT})</h4>
    <p className="text-xs leading-relaxed text-fg-2">{bt("현재 WebGL에서 지원해요. 지역 조명 그림자는 4개까지, 해상도는 최대 1024px입니다. 사각 조명은 PBR 재질에만 적용되며 그림자를 만들지 않습니다.", "Currently supported in WebGL. Up to four local shadow lights, at most 1024 px. Rectangular lights affect PBR materials and do not cast shadows.")}</p>
    <div className="grid grid-cols-3 gap-2">{(["point", "spot", "rect"] as const).map((kind) => {
      const name = kind === "point" ? bt("포인트", "Point") : kind === "spot" ? bt("스팟", "Spot") : bt("사각", "Rectangular");
      return <button key={kind} type="button" className={BUTTON} disabled={disabled || lights.length >= STUDIO_BG3D_LOCAL_LIGHT_LIMIT}
        onClick={() => update([...lights, createStudioBg3dLocalLight(kind, `light-${crypto.randomUUID()}`, `${name} ${lights.length + 1}`)])}>{name} +</button>;
    })}</div>
    {lights.length === 0 ? <p className="text-xs text-fg-2">{bt("추가한 지역 조명이 없어요.", "No local lights added.")}</p> : null}
    {lights.map((light) => <LightEditor key={light.id} light={light} disabled={disabled} onChange={(next, commit) => update(lights.map((entry) => entry.id === light.id ? next : entry), commit)} onCommit={() => { if (!disabled) onCommitLightingHistory?.(); }} onRemove={() => update(lights.filter((entry) => entry.id !== light.id))} />)}
    {error ? <p role="alert" className="text-xs text-fg">{error}</p> : null}
  </section>;
}
