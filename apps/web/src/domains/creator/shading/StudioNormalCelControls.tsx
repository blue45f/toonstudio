import { createNormalLightingCelPreset, createNormalLightingCelSettings, NORMAL_LIGHTING_CEL_RANGES } from "./studio-normal-cel-settings";
import "./studio-normal-cel-i18n";

import type { NormalLightingCelSettings, NormalLightingSettings } from "@toonstudio/contracts/studio-normal-lighting";

import { useT } from "@/shared/lib/i18n";

const field = "min-h-11 min-w-0 w-full rounded border border-line bg-field px-2 text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent";
const button = "min-h-11 min-w-11 rounded border border-line bg-card px-3 py-2 text-xs text-fg hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-50";
const directions = [
  [0, "n", "위"], [1, "ne", "오른쪽 위"], [2, "e", "오른쪽"], [3, "se", "오른쪽 아래"],
  [4, "s", "아래"], [5, "sw", "왼쪽 아래"], [6, "w", "왼쪽"], [7, "nw", "왼쪽 위"],
] as const;

function ToneRange({ label, value, min, max, step, onChange }: {
  label: string; value: number; min: number; max: number; step: number; onChange: (value: number) => void;
}) {
  return <label className="grid min-w-0 gap-1 text-xs">
    <span className="flex flex-wrap justify-between gap-2"><span>{label}</span><span aria-hidden="true">{Number(value.toFixed(3))}</span></span>
    <input type="range" aria-label={label} className="min-h-11 min-w-11 w-full accent-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
      value={value} min={min} max={max} step={step} onChange={(event) => {
        const next = event.currentTarget.valueAsNumber;
        if (Number.isFinite(next)) onChange(Math.min(max, Math.max(min, next)));
      }} />
  </label>;
}

/** 기존 연속 조명을 유지하고, 명시적으로 켠 셀 스타일만 같은 설정·실행 취소 경로에 보낸다. */
export function StudioNormalCelControls({ settings, onChange }: {
  settings: NormalLightingSettings; onChange: (next: NormalLightingSettings) => void;
}) {
  const t = useT();
  const cel = settings.cel ?? createNormalLightingCelSettings();
  const patch = (value: Partial<NormalLightingCelSettings>) => onChange({ ...settings, cel: { ...cel, ...value } });
  return <fieldset data-studio-normal-cel-controls="true" className="min-w-0 space-y-2 rounded-lg border border-line bg-card p-2 text-fg [word-break:keep-all]">
    <legend className="rounded bg-card px-1 text-xs font-semibold text-fg">{t("studio.normalCel.title", "셀 명암 스타일")}</legend>
    <label className="flex min-h-11 min-w-11 items-center gap-2 text-xs text-fg">
      <input type="checkbox" checked={cel.enabled} onChange={(event) => patch({ enabled: event.currentTarget.checked })} />
      {t("studio.normalCel.enabled", "셀 명암 사용")}
    </label>
    <p className="text-xs leading-relaxed text-fg-3">{t("studio.normalCel.intro", "그림자와 빛을 단계로 나눠요. 끄면 현재 광원의 연속 조명으로 돌아가요.")}</p>
    {cel.enabled ? <>
      <fieldset className="min-w-0 space-y-2">
        <legend className="text-xs font-semibold text-fg">{t("studio.normalCel.presets", "셀 명암 프리셋")}</legend>
        <p className="text-xs leading-relaxed text-fg-3">{t("studio.normalCel.presetHint", "선택하면 광원 한 개와 주변광·톤 설정을 함께 바꿔요. 조명 설정 실행 취소로 되돌릴 수 있어요.")}</p>
        <div className="grid min-w-0 grid-cols-2 gap-1">
          {directions.map(([direction, key, fallback]) => <button key={key} type="button" className={button}
            data-studio-normal-cel-preset={key} onClick={() => onChange(createNormalLightingCelPreset(settings, direction))}>
            {t("studio.normalCel.preset." + key, "셀 명암 · " + fallback)}
          </button>)}
        </div>
      </fieldset>
      <details>
        <summary className="min-h-11 min-w-11 cursor-pointer py-3 text-xs font-semibold text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent">
          {t("studio.normalCel.adjustments", "셀 명암 세부 조절")}
        </summary>
        <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
          <ToneRange label={t("studio.normalCel.shadowThreshold", "그림자 경계")} value={cel.shadowThreshold}
            {...NORMAL_LIGHTING_CEL_RANGES.shadowThreshold} max={Math.max(0, cel.highlightThreshold - 0.01)} onChange={(shadowThreshold) => patch({ shadowThreshold })} />
          <ToneRange label={t("studio.normalCel.highlightThreshold", "빛 경계")} value={cel.highlightThreshold}
            {...NORMAL_LIGHTING_CEL_RANGES.highlightThreshold} min={Math.min(1, cel.shadowThreshold + 0.01)} onChange={(highlightThreshold) => patch({ highlightThreshold })} />
          <ToneRange label={t("studio.normalCel.smoothness", "경계 부드러움")} value={cel.smoothness}
            {...NORMAL_LIGHTING_CEL_RANGES.smoothness} onChange={(smoothness) => patch({ smoothness })} />
          <ToneRange label={t("studio.normalCel.cleanup", "작은 점 정리 (이웃 수)")} value={cel.cleanup}
            {...NORMAL_LIGHTING_CEL_RANGES.cleanup} onChange={(cleanup) => patch({ cleanup: Math.round(cleanup) })} />
          <label className="grid min-w-0 gap-1 text-xs text-fg">{t("studio.normalCel.shadowColor", "셀 그림자 색")}
            <input type="color" className={field} value={cel.shadowColor} onChange={(event) => patch({ shadowColor: event.currentTarget.value })} />
          </label>
          <label className="grid min-w-0 gap-1 text-xs text-fg">{t("studio.normalCel.highlightColor", "셀 빛 색")}
            <input type="color" className={field} value={cel.highlightColor} onChange={(event) => patch({ highlightColor: event.currentTarget.value })} />
          </label>
          <ToneRange label={t("studio.normalCel.gamma", "명암 곡선")} value={cel.gamma}
            {...NORMAL_LIGHTING_CEL_RANGES.gamma} onChange={(gamma) => patch({ gamma })} />
          <ToneRange label={t("studio.normalCel.gain", "광량 보정")} value={cel.gain}
            {...NORMAL_LIGHTING_CEL_RANGES.gain} onChange={(gain) => patch({ gain })} />
          <ToneRange label={t("studio.normalCel.mix", "셀 명암 혼합")} value={cel.mix}
            {...NORMAL_LIGHTING_CEL_RANGES.mix} onChange={(mix) => patch({ mix })} />
        </div>
        <p className="mt-2 text-xs leading-relaxed text-fg-3">{t("studio.normalCel.cleanupHint", "작은 점 정리는 주변 8픽셀 중 같은 명암의 이웃이 적은 픽셀의 명암 색을 없애요. 혼합 0은 연속 조명, 1은 셀 명암이에요.")}</p>
      </details>
    </> : null}
  </fieldset>;
}
