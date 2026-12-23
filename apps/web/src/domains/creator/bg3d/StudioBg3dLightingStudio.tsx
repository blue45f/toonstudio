import { Check, ChevronDown, Lightbulb, SunMedium } from "lucide-react";
import { useEffect, useId } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import {
  LtRangeControl,
  LtToggleRow,
} from "./studio-bg3d-control-fields";
import {
  STUDIO_BG3D_CONTROL_BUTTON,
  roundStudioBg3dNumber,
  studioBg3dClassNames as cx,
} from "./studio-bg3d-editor-ui";
import {
  STUDIO_BG3D_LIGHT_AZIMUTH_MAX_DEG,
  STUDIO_BG3D_LIGHT_AZIMUTH_MIN_DEG,
  STUDIO_BG3D_LIGHT_ELEVATION_MAX_DEG,
  STUDIO_BG3D_LIGHT_ELEVATION_MIN_DEG,
  studioBg3dLightAnglesToDirection,
  studioBg3dLightDirectionToAngles,
} from "./studio-bg3d-light-direction";
import {
  STUDIO_BG3D_LIGHTING_STUDIO_PRESETS,
  resolveStudioBg3dLightingStudioPreset,
  type StudioBg3dWebtoonAtmospherePreset,
  type StudioBg3dWebtoonAtmospherePresetId,
} from "./studio-bg3d-lighting-studio";
import { StudioBg3dCharacterLightSyncCard } from "./StudioBg3dCharacterLightSyncCard";
import { StudioBg3dLocalLightsPanel } from "./StudioBg3dLocalLightsPanel";
import { StudioBg3dPathtraceInspectSection } from "./StudioBg3dPathtraceInspectSection";
import { StudioBg3dWebtoonAtmosphereStrip } from "./StudioBg3dWebtoonAtmosphereStrip";
import { publishLocalStudioBg3dLightRigPose } from "./useStudioBg3dLiveLightRigPoseSync";
import { scheduleStudioScene3dIdlePrewarm } from "../scene-3d/studio-scene3d-idle-prewarm";
import {
  STUDIO_BG3D_ENVIRONMENT_INTENSITY_MAX,
  STUDIO_BG3D_ENVIRONMENT_INTENSITY_MIN,
  resolveStudioBg3dEnvironmentSettings,
  type StudioBg3dEnvironmentSettings,
} from "./studio-bg3d-hdri-environment";
import {
  STUDIO_BG3D_HDRI_ENVIRONMENT_ASSETS,
  type StudioBg3dHdriEnvironmentAssetId,
} from "./studio-bg3d-hdri-environment-assets";
import {
  STUDIO_BG3D_HDRI_LIGHTING_PRESETS,
  getStudioBg3dHdriLightingPreset,
  resolveStudioBg3dHdriLightingPreset,
  type StudioBg3dHdriLightingPresetId,
} from "./studio-bg3d-hdri-lighting-presets";

import type { StudioBg3d2dCharacterLightSyncPayload } from "./studio-bg3d-2d-character-light-sync";
import type { StudioBg3dLightAngles } from "./studio-bg3d-light-direction";
import type {
  StudioBg3dDirectionalLightSettings,
  StudioBg3dLightingSettings,
} from "./studio-bg3d-scene-document";

const HEX_COLOR_PATTERN = /^#[\da-f]{6}$/iu;

export interface StudioBg3dLightingStudioProps {
  readonly lighting: StudioBg3dLightingSettings;
  readonly exposure: number;
  readonly disabled?: boolean;
  readonly onUpdateLighting: (patch: Partial<StudioBg3dLightingSettings>) => void;
  readonly onUpdateExposure: (value: number) => void;
  /** Commit coalesced light history at pointer-up / discrete edit boundaries. */
  readonly onCommitLightingHistory?: () => void;
  /**
   * HDRI 프리셋 적용 시 태양 시간대(0–24시)도 함께 맞출 때 호출됩니다.
   * 제공되지 않으면 조명+노출만 바뀝니다.
   */
  readonly onApplyHdriSunTime?: (sunTimeHours: number) => void;
  /**
   * HDRI 프리셋과 어울리는 대기 날씨 프리셋 ID를 함께 적용할 때 호출됩니다.
   * 제공되지 않으면 조명+노출만 바뀝니다.
   */
  readonly onLinkHdriWeatherPreset?: (weatherPresetId: string, sunTimeHours: number) => void;
  /** 현재 연결된 대기 날씨 프리셋 ID — 연동 뱃지 표시에 사용합니다. */
  readonly linkedWeatherPresetId?: string;
  /** 현재 활성화된 7종 웹툰 분위기 프리셋 ID. */
  readonly activeWebtoonAtmosphereId?: StudioBg3dWebtoonAtmospherePresetId | null;
  /** 7종 웹툰 분위기(조명·안개·외곽선·날씨) 원클릭 적용 핸들러. */
  readonly onApplyWebtoonAtmosphere?: (preset: StudioBg3dWebtoonAtmospherePreset) => void;
  /** 3D 배경 광원·색온도를 2D 캐릭터 그라데이션 맵·림라이트로 동기화할 때 호출됩니다. */
  readonly onSync2dCharacterLight?: (payload: StudioBg3d2dCharacterLightSyncPayload) => void;
}

function clamp(value: number, minimum: number, maximum: number, fallback: number): number {
  const finite = Number.isFinite(value) ? value : fallback;
  return Math.min(maximum, Math.max(minimum, finite));
}

function safeColor(value: string): string {
  return HEX_COLOR_PATTERN.test(value) ? value.toLowerCase() : "#ffffff";
}

function StudioBg3dLightColorField({
  id,
  label,
  value,
  disabled = false,
  onChange,
  onCommit,
}: {
  readonly id: string;
  readonly label: string;
  readonly value: string;
  readonly disabled?: boolean;
  readonly onChange: (value: string) => void;
  readonly onCommit?: () => void;
}) {
  const color = safeColor(value);
  return (
    <label
      htmlFor={id}
      className="flex min-h-11 items-center justify-between gap-3 border-b border-line/70 py-2 text-xs font-semibold text-fg-2"
    >
      <span>{label}</span>
      <span className="flex min-w-0 items-center gap-2">
        <output
          className="truncate font-mono text-xs uppercase tabular-nums text-fg-3"
        >
          {color}
        </output>
        <input
          id={id}
          type="color"
          aria-label={label}
          value={color}
          disabled={disabled}
          onChange={(event) => onChange(event.target.value)}
          onBlur={onCommit}
          onPointerUp={onCommit}
          className="size-11 shrink-0 cursor-pointer rounded-lg border border-line bg-transparent p-1 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-45 sm:size-9 pointer-coarse:size-11"
        />
      </span>
    </label>
  );
}

function StudioBg3dDirectionalLightEditor({
  idPrefix,
  label,
  description,
  light,
  disabled = false,
  onUpdate,
  onCommitHistory,
}: {
  readonly idPrefix: string;
  readonly label: string;
  readonly description: string;
  readonly light: StudioBg3dDirectionalLightSettings;
  readonly disabled?: boolean;
  readonly onUpdate: (patch: Partial<StudioBg3dDirectionalLightSettings>) => void;
  readonly onCommitHistory?: () => void;
}) {
  const angles = studioBg3dLightDirectionToAngles(light.direction);
  const updateDirection = (patch: Partial<StudioBg3dLightAngles>) => {
    onUpdate({
      direction: studioBg3dLightAnglesToDirection({
        azimuthDeg: patch.azimuthDeg ?? angles.azimuthDeg,
        elevationDeg: patch.elevationDeg ?? angles.elevationDeg,
      }),
    });
  };

  return (
    <section aria-labelledby={`${idPrefix}-title`} className="border-t border-line/70 pt-3">
        <div className="mb-1 flex min-w-0 items-start justify-between gap-3">
        <div className="min-w-0">
          <h4 id={`${idPrefix}-title`} className="flex items-center gap-1.5 text-xs font-bold text-fg">
            <SunMedium size={14} className="shrink-0 text-accent" aria-hidden />
            <span>{label}</span>
            {label === "키 라이트" ? (
              <span className="rounded bg-accent/10 px-1.5 py-0.5 text-[11px] font-semibold text-accent">주조명</span>
            ) : label === "필 라이트" ? (
              <span className="rounded bg-panel px-1.5 py-0.5 text-[11px] font-semibold text-fg-3">채움광</span>
            ) : null}
          </h4>
          <p className="mt-0.5 text-xs leading-relaxed text-fg-3 [word-break:keep-all]">
            {description}
          </p>
        </div>
        <span
          className="mt-0.5 size-4 shrink-0 rounded-full border border-line-strong"
          style={{ backgroundColor: safeColor(light.color) }}
          aria-hidden
        />
      </div>

      <StudioBg3dLightColorField
        id={`${idPrefix}-color`}
        label={`${label} 색상`}
        value={light.color}
        disabled={disabled}
        onChange={(color) => onUpdate({ color })}
        onCommit={onCommitHistory}
      />
      <LtRangeControl
        id={`${idPrefix}-intensity`}
        label={`${label} 세기`}
        min={0}
        max={20}
        step={0.05}
        value={clamp(light.intensity, 0, 20, 1)}
        valueText={light.intensity.toFixed(2)}
        disabled={disabled}
        onChange={(intensity) => onUpdate({ intensity })}
        onChangeEnd={onCommitHistory}
      />
      <LtRangeControl
        id={`${idPrefix}-azimuth`}
        label={`${label} 방위각`}
        min={STUDIO_BG3D_LIGHT_AZIMUTH_MIN_DEG}
        max={STUDIO_BG3D_LIGHT_AZIMUTH_MAX_DEG}
        step={1}
        value={roundStudioBg3dNumber(angles.azimuthDeg, 1)}
        valueText={`${Math.round(angles.azimuthDeg)}°`}
        disabled={disabled}
        onChange={(azimuthDeg) => updateDirection({ azimuthDeg })}
        onChangeEnd={onCommitHistory}
      />
      <LtRangeControl
        id={`${idPrefix}-elevation`}
        label={`${label} 고도각`}
        min={STUDIO_BG3D_LIGHT_ELEVATION_MIN_DEG}
        max={STUDIO_BG3D_LIGHT_ELEVATION_MAX_DEG}
        step={1}
        value={roundStudioBg3dNumber(angles.elevationDeg, 1)}
        valueText={`${Math.round(angles.elevationDeg)}°`}
        disabled={disabled}
        onChange={(elevationDeg) => updateDirection({ elevationDeg })}
        onChangeEnd={onCommitHistory}
      />
      <LtToggleRow
        label={`${label} 그림자`}
        checked={light.castsShadow}
        disabled={disabled}
        onChange={(castsShadow) => {
          onUpdate({ castsShadow });
          onCommitHistory?.();
        }}
      />
    </section>
  );
}

function hdriSwatchBackground(swatch: readonly [string, string, string]): string {
  return `linear-gradient(135deg, ${swatch[0]} 0%, ${swatch[1]} 52%, ${swatch[2]} 100%)`;
}

function StudioBg3dHdriLightingGallery({
  idPrefix,
  lighting,
  exposure,
  disabled = false,
  weatherLinked,
  onApplyPreset,
}: {
  readonly idPrefix: string;
  readonly lighting: StudioBg3dLightingSettings;
  readonly exposure: number;
  readonly disabled?: boolean;
  readonly weatherLinked: boolean;
  readonly onApplyPreset: (presetId: StudioBg3dHdriLightingPresetId) => void;
}) {
  const copy = useBilingual("bg3d-lighting-studio-hdri");
  const activePreset = resolveStudioBg3dHdriLightingPreset(lighting, exposure);

  return (
    <div>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 id={`${idPrefix}-hdri-title`} className="text-xs font-bold text-fg">
            {copy("HDRI 조명 프리셋", "HDRI lighting presets")}
          </h3>
          <p className="mt-0.5 text-xs leading-relaxed text-fg-3">
            {copy(
              "시간대 무드에 맞는 조명과 노출을 한 번에 적용해요. 태양 시간·날씨와 함께 연동돼요.",
              "Apply lighting and exposure for a time-of-day mood in one tap. Syncs with sun time and weather.",
            )}
          </p>
        </div>
        <span className="shrink-0 rounded-full border border-line bg-panel px-2 py-1 text-xs font-semibold text-fg-3">
          {copy("원터치", "One-tap")}
        </span>
      </div>

      <div
        className="mt-2 grid min-w-0 grid-cols-2 gap-1.5"
        role="group"
        aria-labelledby={`${idPrefix}-hdri-title`}
      >
        {STUDIO_BG3D_HDRI_LIGHTING_PRESETS.map((preset) => {
          const selected = preset.id === activePreset?.id;
          const label = copy(preset.labelKo, preset.labelEn);
          const tooltip = copy(preset.tooltipKo, preset.tooltipEn);
          const description = copy(preset.descriptionKo, preset.descriptionEn);
          return (
            <button
              key={preset.id}
              type="button"
              aria-label={copy(
                `${preset.labelKo} 조명 프리셋 적용`,
                `Apply ${preset.labelEn} lighting preset`,
              )}
              aria-pressed={selected}
              title={tooltip}
              disabled={disabled}
              data-testid={`bg3d-hdri-lighting-preset-${preset.id}`}
              className={cx(
                STUDIO_BG3D_CONTROL_BUTTON,
                "relative min-w-0 flex-col items-stretch gap-1.5 border-line bg-panel px-2.5 pb-2 pt-2 text-left text-fg-2 hover:bg-raised hover:text-fg",
                selected && "border-accent/60 bg-accent-soft text-accent",
              )}
              onClick={() => onApplyPreset(preset.id)}
            >
              <span
                className="h-9 w-full overflow-hidden rounded-md border border-line/60"
                style={{ background: hdriSwatchBackground(preset.swatch) }}
                aria-hidden
              />
              <span className="flex min-w-0 items-center justify-between gap-1.5">
                <span className="truncate text-xs font-bold">{label}</span>
                {selected ? <Check size={12} className="shrink-0" aria-hidden /> : null}
              </span>
              <span className="line-clamp-2 min-h-7 text-xs leading-snug text-fg-3">
                {description}
              </span>
              {selected && weatherLinked ? (
                <span className="w-fit rounded-full border border-accent/40 bg-accent/10 px-1.5 py-0.5 text-xs font-semibold text-accent">
                  {copy("날씨 연동 중", "Weather linked")}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>
      <p className="mt-1.5 text-xs leading-relaxed text-fg-3">
        {copy(
          "프리셋을 고르면 아래 수동 조명 슬라이더도 함께 바뀌어요. 이후 직접 건드리면 '사용자 조명'으로 표시돼요.",
          "Picking a preset also moves the manual sliders below. Editing them afterwards marks the rig as custom.",
        )}
      </p>
      <p className="mt-1 text-xs leading-relaxed text-fg-3">
        {copy("환경 이미지: Poly Haven (CC0)", "Environment images: Poly Haven (CC0)")}
      </p>
    </div>
  );
}

export function StudioBg3dLightingStudio({
  lighting,
  exposure,
  disabled = false,
  onUpdateLighting,
  onUpdateExposure,
  onCommitLightingHistory,
  onApplyHdriSunTime,
  onLinkHdriWeatherPreset,
  linkedWeatherPresetId,
  activeWebtoonAtmosphereId = null,
  onApplyWebtoonAtmosphere,
  onSync2dCharacterLight,
}: StudioBg3dLightingStudioProps) {
  const id = useId().replaceAll(":", "");
  useEffect(() => scheduleStudioScene3dIdlePrewarm(), []);
  const panelId = `${id}-bg3d-lighting-studio`;
  const copy = useBilingual("bg3d-lighting-studio-hdri");
  const activePreset = resolveStudioBg3dLightingStudioPreset(lighting, exposure);
  const activeHdriPreset = resolveStudioBg3dHdriLightingPreset(lighting, exposure);
  const envSettings = resolveStudioBg3dEnvironmentSettings(lighting);

  const updateEnvironment = (patch: Partial<StudioBg3dEnvironmentSettings>) => {
    onUpdateLighting({
      environment: {
        ...envSettings,
        ...patch,
      },
    });
  };

  const selectEnvironmentMap = (assetId: StudioBg3dHdriEnvironmentAssetId | null) => {
    if (assetId === null) {
      updateEnvironment({ source: "procedural", assetId: null });
    } else {
      updateEnvironment({ source: "hdri", assetId });
    }
    onCommitLightingHistory?.();
  };

  const updateDirectionalLight = (
    channel: "key" | "fill",
    patch: Partial<StudioBg3dDirectionalLightSettings>,
  ) => {
    const light = { ...lighting[channel], ...patch };
    if (patch.direction !== undefined || patch.intensity !== undefined) publishLocalStudioBg3dLightRigPose(channel, light);
    if (channel === "key") onUpdateLighting({ key: light });
    else onUpdateLighting({ fill: light });
  };

  const applyHdriPreset = (presetId: StudioBg3dHdriLightingPresetId) => {
    const preset = getStudioBg3dHdriLightingPreset(presetId);
    if (!preset) return;
    onUpdateLighting(preset.lighting);
    onUpdateExposure(preset.exposure);
    onApplyHdriSunTime?.(preset.sunTimeHours);
    onLinkHdriWeatherPreset?.(preset.weatherPresetId, preset.sunTimeHours);
    onCommitLightingHistory?.();
  };

  const applyWebtoonAtmosphere = (preset: StudioBg3dWebtoonAtmospherePreset) => {
    if (onApplyWebtoonAtmosphere) {
      onApplyWebtoonAtmosphere(preset);
      return;
    }
    onUpdateLighting(preset.lighting);
    onUpdateExposure(preset.exposure);
    onApplyHdriSunTime?.(preset.weather.sunTimeHours);
    onLinkHdriWeatherPreset?.(preset.weather.presetId, preset.weather.sunTimeHours);
    onCommitLightingHistory?.();
  };

  return (
    <details
      data-testid="bg3d-lighting-studio"
      className="group mt-4 overflow-hidden rounded-lg border border-line bg-card/45 open:bg-card/70"
    >
      <summary
        className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 px-3 py-2 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
      >
        <span className="flex min-w-0 items-center gap-2">
          <span className="grid size-8 shrink-0 place-items-center rounded-lg border border-line bg-panel text-accent">
            <Lightbulb size={15} aria-hidden />
          </span>
          <span className="min-w-0">
            <span className="block truncate text-xs font-bold text-fg">조명 스튜디오</span>
            <span className="block truncate text-xs tabular-nums text-fg-3">
              {activeHdriPreset
                ? copy(
                    `${activeHdriPreset.labelKo} 조명`,
                    `${activeHdriPreset.labelEn} lighting`,
                  )
                : (activePreset?.label ?? "사용자 조명")}{" "}
              · 키 {lighting.key.intensity.toFixed(2)}
              {" · "}필 {lighting.fill.intensity.toFixed(2)}
              {" · "}노출 {exposure.toFixed(2)}
            </span>
          </span>
        </span>
        <ChevronDown
          size={15}
          className="shrink-0 text-fg-3 transition-transform duration-200 group-open:rotate-180 motion-reduce:transition-none"
          aria-hidden
        />
      </summary>

      <div id={panelId} className="border-t border-line/70 px-3 pb-3 pt-3">
        <StudioBg3dWebtoonAtmosphereStrip
          variant="panel"
          activePresetId={activeWebtoonAtmosphereId}
          disabled={disabled}
          onSelectPreset={applyWebtoonAtmosphere}
        />
        <StudioBg3dCharacterLightSyncCard
          lighting={lighting}
          exposure={exposure}
          disabled={disabled}
          onUpdateLighting={onUpdateLighting}
          onUpdateExposure={onUpdateExposure}
          onCommitLightingHistory={onCommitLightingHistory}
          onSync2dCharacterLight={onSync2dCharacterLight}
        />
        <p className="mb-2.5 rounded-lg border border-accent/30 bg-accent/5 px-2.5 py-2 text-xs leading-relaxed text-fg-2 [word-break:keep-all]">
          {copy(
            "이 패널은 장면의 시간대와 분위기를 결정해요. 먼저 아래 HDRI 프리셋으로 큰 그림을 잡은 뒤, 필요하면 기존 조명 프리셋·슬라이더로 다듬으세요.",
            "This panel sets the time of day and mood. Start with an HDRI preset below, then refine with the lighting presets and sliders.",
          )}
        </p>
        <div className="mb-2.5 rounded-xl border border-line/70 bg-panel/60 p-2.5 [word-break:keep-all]">
          <div className="flex items-center gap-2.5">
            <svg viewBox="0 0 96 52" fill="none" aria-hidden="true" className="h-[52px] w-24 shrink-0 text-fg">
              <rect x="1" y="1" width="94" height="50" rx="6" fill="currentColor" fillOpacity="0.04" stroke="currentColor" strokeOpacity="0.2" strokeWidth="1" />
              {/* 하늘·바닥 반구광 */}
              <path d="M18 39a30 22 0 0 1 60 0" stroke="var(--color-accent)" strokeOpacity="0.35" strokeDasharray="3 2" strokeWidth="1.1" />
              {/* 중앙 피사체 */}
              <circle cx="48" cy="24" r="5" fill="var(--color-accent)" fillOpacity="0.24" stroke="var(--color-accent)" strokeWidth="1.3" />
              <path d="M40 38c1.5-5 4-7 8-7s6.5 2 8 7" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
              {/* 주조명(키) */}
              <circle cx="15" cy="14" r="4" fill="var(--color-accent)" />
              <path d="M20 17l17 6" stroke="var(--color-accent)" strokeWidth="1.5" strokeLinecap="round" />
              {/* 채움광(필) */}
              <circle cx="81" cy="20" r="3.5" fill="currentColor" fillOpacity="0.35" stroke="currentColor" strokeWidth="1.2" />
              <path d="M76 22l-16 3" stroke="currentColor" strokeOpacity="0.55" strokeDasharray="2 2" strokeWidth="1.2" />
              {/* 윤곽 역광 */}
              <circle cx="48" cy="7" r="2.6" fill="currentColor" fillOpacity="0.4" />
            </svg>
            <div className="min-w-0 flex-1 space-y-1 text-[11px] leading-snug text-fg-3">
              <p className="font-semibold text-fg-2">
                {copy("3점 조명 + 하늘 반사 한눈에 보기", "3-point & hemisphere light guide")}
              </p>
              <p>
                {copy(
                  "주조명(키)이 그림자를 만들고, 채움광(필)이 어두운 면을 부드럽게 밝히며, 주변광이 하늘·바닥 빛 반사를 채워줘요.",
                  "Key casts shadows, fill softens dark sides, and ambient lifts sky/ground bounce.",
                )}
              </p>
              <div className="pt-0.5">
                <div className="h-2 w-full rounded-full border border-line/60 bg-gradient-to-r from-warn via-card to-cool" aria-hidden="true" />
                <div className="mt-0.5 flex justify-between text-[11px] tabular-nums text-fg-3">
                  <span>{copy("2700K 따뜻한 전구", "2700K Warm")}</span>
                  <span>{copy("5600K 낮 햇빛", "5600K Day")}</span>
                  <span>{copy("8500K 푸른 새벽", "8500K Cool")}</span>
                </div>
              </div>
            </div>
          </div>
        </div>
        <div className="mb-2.5">
          <StudioBg3dHdriLightingGallery
            idPrefix={id}
            lighting={lighting}
            exposure={exposure}
            disabled={disabled}
            weatherLinked={
              !!linkedWeatherPresetId &&
              !!activeHdriPreset &&
              linkedWeatherPresetId === activeHdriPreset.weatherPresetId
            }
            onApplyPreset={applyHdriPreset}
          />
        </div>

        <section
          data-testid="bg3d-hdri-environment-controls"
          aria-labelledby={`${panelId}-hdri-env-title`}
          className="mb-3 border-t border-line/70 pt-3"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <h3 id={`${panelId}-hdri-env-title`} className="text-xs font-bold text-fg">
                {copy("HDRI 환경광(IBL) 맵 · 회전 · 세기", "HDRI IBL map · rotation · intensity")}
              </h3>
              <p className="mt-0.5 text-xs leading-relaxed text-fg-3">
                {copy(
                  "절차 파노라마 대신 실제 Poly Haven CC0 등거리 HDRI(.hdr 1k/2k)를 선택해 PBR 반사·환경광과 배경 하늘을 제어해요.",
                  "Switch from procedural panorama to bundled Poly Haven CC0 equirectangular HDRIs (.hdr 1k/2k) for PBR reflections and sky.",
                )}
              </p>
            </div>
            <span className="shrink-0 rounded-full border border-line bg-panel px-2 py-0.5 text-xs font-semibold text-fg-3">
              Poly Haven CC0
            </span>
          </div>

          <div
            className="mt-2 grid min-w-0 grid-cols-2 gap-1.5"
            role="group"
            aria-labelledby={`${panelId}-hdri-env-title`}
          >
            <button
              type="button"
              aria-label={copy("절차 파노라마 환경광 선택", "Select procedural panorama IBL")}
              aria-pressed={envSettings.source === "procedural"}
              disabled={disabled}
              data-testid="bg3d-hdri-map-procedural"
              className={cx(
                STUDIO_BG3D_CONTROL_BUTTON,
                "min-w-0 flex-col items-stretch gap-0.5 border-line bg-panel px-2.5 py-2 text-left text-fg-2 hover:bg-raised hover:text-fg",
                envSettings.source === "procedural" && "border-accent/60 bg-accent-soft text-accent",
              )}
              onClick={() => selectEnvironmentMap(null)}
            >
              <span className="flex items-center justify-between gap-1">
                <span className="truncate text-xs font-bold">
                  {copy("절차 파노라마 (기본)", "Procedural sky")}
                </span>
                {envSettings.source === "procedural" ? <Check size={12} className="shrink-0" aria-hidden /> : null}
              </span>
              <span className="truncate text-xs text-fg-3">
                {copy("하늘 프리셋 합성 환경광", "Synthesized sky gradient IBL")}
              </span>
            </button>
            {STUDIO_BG3D_HDRI_ENVIRONMENT_ASSETS.map((asset) => {
              const selected = envSettings.source === "hdri" && envSettings.assetId === asset.id;
              return (
                <button
                  key={asset.id}
                  type="button"
                  aria-label={copy(
                    `${asset.labelKo} HDRI 환경광 맵 선택`,
                    `Select ${asset.labelEn} HDRI environment map`,
                  )}
                  aria-pressed={selected}
                  title={copy(asset.descriptionKo, asset.descriptionEn)}
                  disabled={disabled}
                  data-testid={`bg3d-hdri-map-${asset.id}`}
                  className={cx(
                    STUDIO_BG3D_CONTROL_BUTTON,
                    "min-w-0 flex-col items-stretch gap-0.5 border-line bg-panel px-2.5 py-2 text-left text-fg-2 hover:bg-raised hover:text-fg",
                    selected && "border-accent/60 bg-accent-soft text-accent",
                  )}
                  onClick={() => selectEnvironmentMap(asset.id)}
                >
                  <span className="flex items-center justify-between gap-1">
                    <span className="truncate text-xs font-bold">
                      {copy(asset.labelKo, asset.labelEn)}
                    </span>
                    {selected ? <Check size={12} className="shrink-0" aria-hidden /> : null}
                  </span>
                  <span className="truncate text-xs text-fg-3">
                    {asset.polyHavenId} (1k/2k .hdr)
                  </span>
                </button>
              );
            })}
          </div>

          <LtRangeControl
            id={`${panelId}-hdri-env-intensity`}
            label={copy("HDRI 환경광 세기", "HDRI IBL intensity")}
            min={STUDIO_BG3D_ENVIRONMENT_INTENSITY_MIN}
            max={STUDIO_BG3D_ENVIRONMENT_INTENSITY_MAX}
            step={0.05}
            value={clamp(
              envSettings.intensity,
              STUDIO_BG3D_ENVIRONMENT_INTENSITY_MIN,
              STUDIO_BG3D_ENVIRONMENT_INTENSITY_MAX,
              1,
            )}
            valueText={`${envSettings.intensity.toFixed(2)}×`}
            disabled={disabled}
            onChange={(intensity) => updateEnvironment({ intensity })}
            onChangeEnd={onCommitLightingHistory}
          />
          <LtRangeControl
            id={`${panelId}-hdri-env-rotation`}
            label={copy("HDRI 수평 회전", "HDRI horizontal rotation")}
            min={0}
            max={360}
            step={1}
            value={roundStudioBg3dNumber(envSettings.rotationDegrees, 0)}
            valueText={`${Math.round(envSettings.rotationDegrees)}°`}
            disabled={disabled}
            onChange={(rotationDegrees) => updateEnvironment({ rotationDegrees })}
            onChangeEnd={onCommitLightingHistory}
          />
          <LtToggleRow
            label={copy("HDRI 배경 하늘 표시", "Show HDRI as background sky")}
            checked={envSettings.useAsBackground}
            disabled={disabled}
            onChange={(useAsBackground) => {
              updateEnvironment({ useAsBackground });
              onCommitLightingHistory?.();
            }}
          />
        </section>

        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-xs font-bold text-fg">스튜디오 라이트 프리셋</h3>
            <p className="mt-0.5 text-xs leading-relaxed text-fg-3">
              {copy(
                "배경, 안개, 시간대는 유지하고 조명과 렌더 노출만 바꿔요. HDRI 프리셋의 다듬기 단계에서 사용하세요.",
                "Changes only lighting and render exposure, keeping background, fog and time. Use this to refine after an HDRI preset.",
              )}
            </p>
          </div>
          <span className="shrink-0 rounded-full border border-line bg-panel px-2 py-1 text-xs font-semibold text-fg-3">
            비파괴
          </span>
        </div>

        <div className="mt-2 grid min-w-0 grid-cols-2 gap-1.5" role="group" aria-label="스튜디오 조명 프리셋">
          {STUDIO_BG3D_LIGHTING_STUDIO_PRESETS.map((preset) => {
            const selected = preset.id === activePreset?.id;
            return (
              <button
                key={preset.id}
                type="button"
                aria-label={`${preset.label} 조명 프리셋 적용`}
                aria-pressed={selected}
                title={preset.description}
                disabled={disabled}
                className={cx(
                  STUDIO_BG3D_CONTROL_BUTTON,
                  "relative min-w-0 flex-col items-stretch gap-1 border-line bg-panel px-2.5 text-left text-fg-2 hover:bg-raised hover:text-fg",
                  selected && "border-accent/60 bg-accent-soft text-accent",
                )}
                onClick={() => {
                  onUpdateLighting(preset.lighting);
                  onUpdateExposure(preset.exposure);
                  onCommitLightingHistory?.();
                }}
              >
                <span className="flex min-w-0 items-center justify-between gap-1.5">
                  <span className="truncate">{preset.label}</span>
                  {selected ? <Check size={12} className="shrink-0" aria-hidden /> : null}
                </span>
                <span className="flex h-1.5 overflow-hidden rounded-full border border-line/70" aria-hidden>
                  <span className="flex-1" style={{ backgroundColor: preset.lighting.ambientColor }} />
                  <span className="flex-1" style={{ backgroundColor: preset.lighting.key.color }} />
                  <span className="flex-1" style={{ backgroundColor: preset.lighting.fill.color }} />
                </span>
              </button>
            );
          })}
        </div>

        <section aria-labelledby={`${panelId}-ambient-title`} className="mt-3 border-t border-line/70 pt-3">
          <h4 id={`${panelId}-ambient-title`} className="text-xs font-bold text-fg">
            주변광
          </h4>
          <p className="mt-0.5 text-xs leading-relaxed text-fg-3">
            장면 전체의 어두운 면을 열어 주는 기본광이에요.
          </p>
          <StudioBg3dLightColorField
            id={`${panelId}-ambient-color`}
            label="주변광 색상"
            value={lighting.ambientColor}
            disabled={disabled}
            onChange={(ambientColor) => onUpdateLighting({ ambientColor })}
            onCommit={onCommitLightingHistory}
          />
          <LtRangeControl
            id={`${panelId}-ambient-intensity`}
            label="주변광 세기"
            min={0}
            max={10}
            step={0.05}
            value={clamp(lighting.ambientIntensity, 0, 10, 0.75)}
            valueText={lighting.ambientIntensity.toFixed(2)}
            disabled={disabled}
            onChange={(ambientIntensity) => onUpdateLighting({ ambientIntensity })}
            onChangeEnd={onCommitLightingHistory}
          />
        </section>

        <StudioBg3dDirectionalLightEditor
          idPrefix={`${panelId}-key`}
          label="키 라이트"
          description="형태와 주된 그림자 방향을 결정하는 핵심광이에요."
          light={lighting.key}
          disabled={disabled}
          onUpdate={(patch) => updateDirectionalLight("key", patch)}
          onCommitHistory={onCommitLightingHistory}
        />
        <StudioBg3dDirectionalLightEditor
          idPrefix={`${panelId}-fill`}
          label="필 라이트"
          description="키 라이트 반대편의 명암 대비를 조절하는 보조광이에요."
          light={lighting.fill}
          disabled={disabled}
          onUpdate={(patch) => updateDirectionalLight("fill", patch)}
          onCommitHistory={onCommitLightingHistory}
        />

        <StudioBg3dLocalLightsPanel lighting={lighting} disabled={disabled} onUpdateLighting={onUpdateLighting} onCommitLightingHistory={onCommitLightingHistory} />
        <section aria-labelledby={`${panelId}-render-title`} className="border-t border-line/70 pt-3">
          <h4 id={`${panelId}-render-title`} className="text-xs font-bold text-fg">
            렌더 노출
          </h4>
          <p className="mt-0.5 text-xs leading-relaxed text-fg-3">
            라이트 세기는 유지한 채 최종 화면의 전체 밝기를 조정해요.
          </p>
          <LtRangeControl
            id={`${panelId}-exposure`}
            label="노출"
            min={0.1}
            max={8}
            step={0.05}
            value={clamp(exposure, 0.1, 8, 1)}
            valueText={`${exposure.toFixed(2)}×`}
            disabled={disabled}
            onChange={onUpdateExposure}
          />
        </section>
        <StudioBg3dPathtraceInspectSection lighting={lighting} exposure={exposure} disabled={disabled} />
      </div>
    </details>
  );
}
