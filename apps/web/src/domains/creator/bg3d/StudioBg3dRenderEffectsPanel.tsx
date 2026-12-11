import { useId, useState } from "react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { DEFAULT_STUDIO_BG3D_RENDER_EFFECTS, type StudioBg3dRenderEffects } from "../contracts/studio-bg3d-render-effects";
import type { StudioBg3dRenderEffectsPorts } from "./studio-bg3d-render-effects-ports";

const FIELD = "min-h-11 w-full min-w-0 rounded-lg border border-line bg-panel px-2 text-sm text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-50";
function NumberField({ label, value, minimum, maximum, disabled, onCommit }: {
  readonly label: string; readonly value: number; readonly minimum: number; readonly maximum: number; readonly disabled: boolean; readonly onCommit: (number: number) => string | null;
}) {
  const [draft, setDraft] = useState(String(value));
  return <label className="grid min-w-0 gap-1 text-xs text-fg-2"><span>{label}</span>
    <input type="number" aria-label={label} className={FIELD} value={draft} min={minimum} max={maximum} step="any" disabled={disabled}
      onChange={(event) => setDraft(event.currentTarget.value)} onBlur={() => {
        const number = Number(draft);
        if (!disabled && draft.trim() !== "" && Number.isFinite(number) && number >= minimum && number <= maximum && number !== value) { if (onCommit(number)) setDraft(String(value)); }
        else setDraft(String(value));
      }} onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); if (event.key === "Escape") setDraft(String(value)); }} />
  </label>;
}
function Toggle({ label, checked, disabled, onChange }: { readonly label: string; readonly checked: boolean; readonly disabled: boolean; readonly onChange: (value: boolean) => void }) {
  return <label className="flex min-h-11 items-center gap-2 text-sm font-semibold text-fg"><input type="checkbox" checked={checked} disabled={disabled} onChange={(event) => onChange(event.currentTarget.checked)} /><span>{label}</span></label>;
}

export function StudioBg3dRenderEffectsPanel({ ports, disabled: locked = false }: { readonly ports?: StudioBg3dRenderEffectsPorts; readonly disabled?: boolean }) {
  const bt = useBilingual("bg3d-render-effects"), id = useId();
  const [error, setError] = useState<string | null>(null);
  const settings = ports?.settings ?? DEFAULT_STUDIO_BG3D_RENDER_EFFECTS;
  const disabled = locked || !ports || ports.disabled;
  const update = (next: StudioBg3dRenderEffects | null) => {
    if (disabled || !ports) return bt("현재는 화면 효과를 편집할 수 없어요.", "Effects cannot be edited right now.");
    const message = ports.onChange(next); setError(message); return message;
  };
  return <details className="mb-3 min-w-0 rounded-xl border border-line bg-raised p-3 [word-break:keep-all]" data-testid="bg3d-render-effects-panel">
    <summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold text-fg" id={id}>{bt("심도·블룸·색 보정", "Depth, bloom and color")}</summary>
    <div aria-labelledby={id} className="space-y-3">
      <p className="text-xs leading-relaxed text-fg-2">{bt("WebGL2 일반 화면과 beauty 출력에 적용해요. 선·톤 원본과 알파는 보존합니다. 최대 4,194,304픽셀까지 지원하며 타일 출력·WebGPU·XR에서는 효과를 꺼 주세요.", "Applies to the standard WebGL2 view and beauty output. Preserves raw line/tone input and alpha. Up to 4,194,304 pixels; turn effects off for tiled output, WebGPU or XR.")}</p>
      {!ports ? <p role="status" className="text-xs text-fg-2">{bt("현재 장면의 화면 효과 편집기를 준비 중이에요.", "Preparing the current scene effect editor.")}</p> : null}
      <section className="space-y-2 border-t border-line pt-2">
        <Toggle label={bt("아웃포커싱 켜기", "Enable depth of field")} checked={settings.dof.enabled} disabled={disabled} onChange={(enabled) => update({ ...settings, dof: { ...settings.dof, enabled } })} />
        <p className="text-xs leading-relaxed text-fg-2">{bt("원근 카메라의 실제 렌즈와 깊이를 사용해요. 초점 거리는 카메라 앞의 초점면까지이며, F 값이 작을수록 많이 흐려집니다.", "Uses the perspective camera lens and real scene depth. Focus distance is to the focus plane in front of the camera; smaller F values blur more.")}</p>
        <div className="grid grid-cols-2 gap-2">
          <NumberField key={`focus:${settings.dof.focusDistance}`} label={bt("초점 거리(m)", "Focus distance (m)")} value={settings.dof.focusDistance} minimum={0.1} maximum={1000} disabled={disabled || !settings.dof.enabled} onCommit={(focusDistance) => update({ ...settings, dof: { ...settings.dof, focusDistance } })} />
          <NumberField key={`f:${settings.dof.fStop}`} label={bt("F 값", "F stop")} value={settings.dof.fStop} minimum={0.7} maximum={64} disabled={disabled || !settings.dof.enabled} onCommit={(fStop) => update({ ...settings, dof: { ...settings.dof, fStop } })} />
          <NumberField key={`dof-radius:${settings.dof.maxBlurPx}`} label={bt("최대 흐림(px/1080p)", "Maximum blur (px/1080p)")} value={settings.dof.maxBlurPx} minimum={0} maximum={32} disabled={disabled || !settings.dof.enabled} onCommit={(maxBlurPx) => update({ ...settings, dof: { ...settings.dof, maxBlurPx } })} />
        </div>
      </section>
      <section className="space-y-2 border-t border-line pt-2">
        <Toggle label={bt("블룸 켜기", "Enable bloom")} checked={settings.bloom.enabled} disabled={disabled} onChange={(enabled) => update({ ...settings, bloom: { ...settings.bloom, enabled } })} />
        <Toggle label={bt("발광 재질만 번짐", "Emissive materials only")} checked={settings.bloom.emissiveOnly === true}
          disabled={disabled || !settings.bloom.enabled} onChange={(emissiveOnly) => update({ ...settings, bloom: { ...settings.bloom, emissiveOnly } })} />
        {settings.bloom.enabled && settings.bloom.emissiveOnly ? (
          <p className="text-xs leading-relaxed text-fg-2">{bt("재질의 발광색과 발광 맵에만 기준을 적용해요. 빛이 약하면 빛 번짐 기준을 낮춰 보세요.", "Only emission color and maps contribute. Lower the bloom threshold for dim lights.")}</p>
        ) : null}
        <div className="grid grid-cols-2 gap-2">
          <NumberField key={`threshold:${settings.bloom.threshold}`} label={bt("빛 번짐 기준", "Bloom threshold")} value={settings.bloom.threshold} minimum={0} maximum={10} disabled={disabled || !settings.bloom.enabled} onCommit={(threshold) => update({ ...settings, bloom: { ...settings.bloom, threshold } })} />
          <NumberField key={`intensity:${settings.bloom.intensity}`} label={bt("블룸 세기", "Bloom intensity")} value={settings.bloom.intensity} minimum={0} maximum={3} disabled={disabled || !settings.bloom.enabled} onCommit={(intensity) => update({ ...settings, bloom: { ...settings.bloom, intensity } })} />
          <NumberField key={`bloom-radius:${settings.bloom.radiusPx}`} label={bt("빛 번짐(px/1080p)", "Bloom radius (px/1080p)")} value={settings.bloom.radiusPx} minimum={1} maximum={32} disabled={disabled || !settings.bloom.enabled} onCommit={(radiusPx) => update({ ...settings, bloom: { ...settings.bloom, radiusPx } })} />
        </div>
      </section>
      <section className="space-y-2 border-t border-line pt-2">
        <Toggle label={bt("색 보정 켜기", "Enable color grading")} checked={settings.color.enabled} disabled={disabled} onChange={(enabled) => update({ ...settings, color: { ...settings.color, enabled } })} />
        <div className="grid grid-cols-2 gap-2">
          <NumberField key={`brightness:${settings.color.brightness}`} label={bt("밝기(EV)", "Brightness (EV)")} value={settings.color.brightness} minimum={-2} maximum={2} disabled={disabled || !settings.color.enabled} onCommit={(brightness) => update({ ...settings, color: { ...settings.color, brightness } })} />
          <NumberField key={`contrast:${settings.color.contrast}`} label={bt("대비", "Contrast")} value={settings.color.contrast} minimum={0} maximum={2} disabled={disabled || !settings.color.enabled} onCommit={(contrast) => update({ ...settings, color: { ...settings.color, contrast } })} />
          <NumberField key={`saturation:${settings.color.saturation}`} label={bt("채도", "Saturation")} value={settings.color.saturation} minimum={0} maximum={2} disabled={disabled || !settings.color.enabled} onCommit={(saturation) => update({ ...settings, color: { ...settings.color, saturation } })} />
        </div>
      </section>
      <button type="button" className="min-h-11 min-w-11 rounded-lg border border-line bg-panel px-3 text-xs font-semibold text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-50" disabled={disabled} onClick={() => update(null)}>{bt("화면 효과 모두 끄기", "Turn all effects off")}</button>
      {error ? <p role="alert" className="text-xs text-fg">{error}</p> : null}
    </div>
  </details>;
}
