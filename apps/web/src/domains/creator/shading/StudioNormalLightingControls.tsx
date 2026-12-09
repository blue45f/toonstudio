import { useState } from "react";
import { StudioNormalCelControls } from "./StudioNormalCelControls";
import { createNormalLightingLight, NORMAL_LIGHTING_MAX_LIGHTS } from "./studio-normal-lighting";
import "./studio-normal-lighting-i18n";

import type { NormalLightingLight, NormalLightingSettings } from "./studio-normal-lighting";

import { useT } from "@/shared/lib/i18n";

const field = "min-h-11 min-w-0 w-full rounded border border-line bg-field px-2 text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent";
const button = "min-h-11 rounded border border-line bg-card px-3 text-fg hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-50";
function NumberControl({ label, value, min, max, step = 1, change }: {
  label: string; value: number; min: number; max: number; step?: number; change: (value: number) => void;
}) {
  // 마이너스·소수점의 입력 중간 상태는 초안으로 두고 문서 설정에는 유효한 수만 전달한다.
  const [draft, setDraft] = useState({ external: value, text: String(value) });
  const shown = draft.external === value ? draft : { external: value, text: String(value) };
  if (shown !== draft) setDraft(shown);
  return <label className="grid min-w-0 gap-1 text-xs"><span>{label}</span>
    <input type="number" className={field} value={shown.text} min={min} max={max} step={step}
      onBlur={() => setDraft({ external: value, text: String(value) })}
      onChange={(event) => {
        const text = event.currentTarget.value, parsed = event.currentTarget.valueAsNumber;
        if (!Number.isFinite(parsed)) { setDraft({ external: value, text }); return; }
        const next = Math.min(max, Math.max(min, parsed));
        setDraft({ external: next, text: next === parsed ? text : String(next) });
        change(next);
      }} />
  </label>;
}
export function StudioNormalLightingControls({ settings, onChange }: {
  settings: NormalLightingSettings; onChange: (next: NormalLightingSettings) => void;
}) {
  const t = useT();
  const patchLight = (id: string, patch: Partial<NormalLightingLight>) => onChange({
    ...settings, lights: settings.lights.map((entry) => entry.id === id ? { ...entry, ...patch } : entry),
  });
  const directions = [
    ["n", "위"], ["ne", "오른쪽 위"], ["e", "오른쪽"], ["se", "오른쪽 아래"],
    ["s", "아래"], ["sw", "왼쪽 아래"], ["w", "왼쪽"], ["nw", "왼쪽 위"],
  ] as const;
  return <div className="space-y-3 [word-break:keep-all]">
    <StudioNormalCelControls settings={settings} onChange={onChange} />
    <div className="grid grid-cols-2 gap-2">
      <NumberControl label={t("studio.normalLighting.ambient", "주변광 세기")} value={settings.ambient} min={0} max={2} step={0.05}
        change={(ambient) => onChange({ ...settings, ambient })} />
      <label className="grid gap-1 text-xs">{t("studio.normalLighting.ambientColor", "주변광 색")}
        <input className={field} type="color" value={settings.ambientColor}
          onChange={(event) => onChange({ ...settings, ambientColor: event.currentTarget.value })} />
      </label>
    </div>
    {settings.lights.map((light, index) => <fieldset key={light.id} className="min-w-0 space-y-2 rounded-lg border border-line p-2">
      <legend className="px-1 text-xs font-semibold">{t("studio.normalLighting.lightNumber", { number: index + 1 }, "광원 {number}")}</legend>
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex min-h-11 items-center gap-2 text-xs">
          <input type="checkbox" checked={light.enabled} onChange={(event) => patchLight(light.id, { enabled: event.currentTarget.checked })} />
          {t("studio.normalLighting.enabled", "켜기")}
        </label>
        <button className={button} type="button" onClick={() => onChange({ ...settings, lights: settings.lights.filter((entry) => entry.id !== light.id) })}>
          {t("studio.normalLighting.remove", "광원 삭제")}
        </button>
      </div>
      <label className="grid gap-1 text-xs">{t("studio.normalLighting.kind", "광원 종류")}
        <select className={field} value={light.kind} onChange={(event) => {
          const kind = event.currentTarget.value;
          if (kind === "directional" || kind === "point" || kind === "spot") patchLight(light.id, { kind });
        }}>
          <option value="directional">{t("studio.normalLighting.directional", "방향광")}</option>
          <option value="point">{t("studio.normalLighting.point", "점광원")}</option>
          <option value="spot">{t("studio.normalLighting.spot", "스포트라이트")}</option>
        </select>
      </label>
      <div className="grid grid-cols-2 gap-2">
        <label className="grid gap-1 text-xs">{t("studio.normalLighting.color", "빛 색")}
          <input className={field} type="color" value={light.color} onChange={(event) => patchLight(light.id, { color: event.currentTarget.value })} />
        </label>
        <NumberControl label={t("studio.normalLighting.intensity", "빛 세기")} value={light.intensity} min={0} max={4} step={0.05}
          change={(intensity) => patchLight(light.id, { intensity })} />
      </div>
      {light.kind === "directional" ? <>
        <div className="grid grid-cols-2 gap-2">
          <NumberControl label={t("studio.normalLighting.azimuth", "방위 (°)")} value={light.azimuth} min={0} max={360}
            change={(azimuth) => patchLight(light.id, { azimuth })} />
          <NumberControl label={t("studio.normalLighting.elevation", "고도 (°)")} value={light.elevation} min={-90} max={90}
            change={(elevation) => patchLight(light.id, { elevation })} />
        </div>
        <div className="grid grid-cols-2 gap-1" aria-label={t("studio.normalLighting.directions", "8방향 프리셋")}>
          {directions.map(([key, fallback], direction) => <button key={key} type="button" className={button}
            aria-pressed={light.azimuth === direction * 45}
            onClick={() => patchLight(light.id, { azimuth: direction * 45, elevation: 45 })}>
            {t("studio.normalLighting.direction." + key, fallback)}
          </button>)}
        </div>
      </> : <details>
        <summary className="min-h-11 cursor-pointer py-3 text-xs">{t("studio.normalLighting.position", "위치 · 거리 · 범위")}</summary>
        <p className="mb-2 text-xs text-fg-3">{t("studio.normalLighting.percentHint", "X·Y는 그림 폭·높이의 %, 거리·범위는 긴 변의 %예요.")}</p>
        <div className="grid grid-cols-2 gap-2">
          <NumberControl label={t("studio.normalLighting.x", "가로 위치 (%)")} value={light.x} min={-100} max={200} change={(x) => patchLight(light.id, { x })} />
          <NumberControl label={t("studio.normalLighting.y", "세로 위치 (%)")} value={light.y} min={-100} max={200} change={(y) => patchLight(light.id, { y })} />
          <NumberControl label={t("studio.normalLighting.height", "앞뒤 거리 (%)")} value={light.height} min={-200} max={200} change={(height) => patchLight(light.id, { height })} />
          <NumberControl label={t("studio.normalLighting.range", "도달 범위 (%)")} value={light.range} min={1} max={400} change={(range) => patchLight(light.id, { range })} />
          {light.kind === "spot" ? <>
            <NumberControl label={t("studio.normalLighting.targetX", "목표 가로 (%)")} value={light.targetX} min={-100} max={200} change={(targetX) => patchLight(light.id, { targetX })} />
            <NumberControl label={t("studio.normalLighting.targetY", "목표 세로 (%)")} value={light.targetY} min={-100} max={200} change={(targetY) => patchLight(light.id, { targetY })} />
            <NumberControl label={t("studio.normalLighting.cone", "빛 원뿔 각도 (°)")} value={light.cone} min={5} max={85} change={(cone) => patchLight(light.id, { cone })} />
          </> : null}
        </div>
      </details>}
      <details>
        <summary className="min-h-11 cursor-pointer py-3 text-xs">{t("studio.normalLighting.artistic", "후면광 · 림광")}</summary>
        <p className="mb-2 text-xs text-fg-3">{t("studio.normalLighting.artisticHint", "투과하는 후면빛과 가장자리 윤곽빛을 따로 더해요. 음수 고도·거리는 그림 뒤쪽이에요.")}</p>
        <label className="flex min-h-11 items-center gap-2 text-xs">
          <input type="checkbox" checked={(light.backlightStrength ?? 0) > 0}
            onChange={(event) => patchLight(light.id, { backlightStrength: event.currentTarget.checked ? 0.5 : 0 })} />
          {t("studio.normalLighting.backlightEnabled", "후면광 켜기")}
        </label>
        <NumberControl label={t("studio.normalLighting.backlightStrength", "후면광 세기")} value={light.backlightStrength ?? 0} min={0} max={2} step={0.05}
          change={(backlightStrength) => patchLight(light.id, { backlightStrength })} />
        <label className="flex min-h-11 items-center gap-2 text-xs">
          <input type="checkbox" checked={(light.rimStrength ?? 0) > 0}
            onChange={(event) => patchLight(light.id, { rimStrength: event.currentTarget.checked ? 0.5 : 0 })} />
          {t("studio.normalLighting.rimEnabled", "림광 켜기")}
        </label>
        <div className="grid grid-cols-2 gap-2">
          <NumberControl label={t("studio.normalLighting.rimStrength", "림광 세기")} value={light.rimStrength ?? 0} min={0} max={2} step={0.05}
            change={(rimStrength) => patchLight(light.id, { rimStrength })} />
          <NumberControl label={t("studio.normalLighting.rimPower", "림광 집중도")} value={light.rimPower ?? 4} min={1} max={16} step={0.5}
            change={(rimPower) => patchLight(light.id, { rimPower })} />
        </div>
        <p className="mt-2 text-xs text-fg-3">{t("studio.normalLighting.rimHint", "집중도가 높을수록 윤곽빛이 좁아져요. 평평한 노멀맵에는 림광이 나타나지 않아요.")}</p>
      </details>
    </fieldset>)}
    {settings.lights.length === 0 ? <p className="text-xs text-fg-3">{t("studio.normalLighting.noLights", "광원이 없으면 주변광만 반영해요.")}</p> : null}
    <button type="button" className={button} disabled={settings.lights.length >= NORMAL_LIGHTING_MAX_LIGHTS} onClick={() => {
      const used = new Set(settings.lights.map((entry) => entry.id));
      let index = 1; while (used.has("light-" + index)) index += 1;
      onChange({ ...settings, lights: [...settings.lights, createNormalLightingLight("light-" + index)] });
    }}>{t("studio.normalLighting.add", "광원 추가 (최대 8개)")}</button>
  </div>;
}
