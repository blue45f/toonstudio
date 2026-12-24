import { Check, Contrast, SunMedium } from "lucide-react";
import { useId, useMemo } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import {
  STUDIO_BG3D_2D_LIGHT_SYNC_PRESETS,
  deriveCharacterLightSyncFromBg3dLighting,
  resolveStudioBg3d2dLightSyncPreset,
  type StudioBg3d2dCharacterLightSyncResult,
  type StudioBg3d2dLightSyncPreset,
  type StudioBg3d2dRimBlendMode,
} from "./studio-bg3d-2d-character-light-sync";

import type { StudioBg3dLightingSettings } from "./studio-bg3d-scene-document";

export interface StudioBg3dCharacterLightSyncCardProps {
  readonly lighting: StudioBg3dLightingSettings;
  readonly exposure: number;
  readonly disabled?: boolean;
  readonly onUpdateLighting: (patch: Partial<StudioBg3dLightingSettings>) => void;
  readonly onUpdateExposure: (value: number) => void;
  readonly onCommitLightingHistory?: () => void;
}

const COMPASS_SIZE = 48;
const COMPASS_CENTER = COMPASS_SIZE / 2;
const COMPASS_RADIUS = 18;

function blendModeLabel(mode: StudioBg3d2dRimBlendMode, copy: (ko: string, en: string) => string): string {
  switch (mode) {
    case "add":
      return copy("가산(add)", "Add");
    case "screen":
      return copy("스크린(screen)", "Screen");
    case "soft-light":
      return copy("소프트 라이트(soft-light)", "Soft Light");
  }
}

function gradientBarBackground(result: StudioBg3d2dCharacterLightSyncResult): string {
  const { shadow, midtone, highlight } = result.gradientMap;
  return `linear-gradient(90deg, ${shadow.color.srgbHex} 0%, ${midtone.color.srgbHex} 50%, ${highlight.color.srgbHex} 100%)`;
}

function LightDirectionPreviewDiagram({
  result,
  label,
}: {
  readonly result: StudioBg3d2dCharacterLightSyncResult;
  readonly label: string;
}) {
  const rimX = COMPASS_CENTER + result.rimLight.vector2d.x * COMPASS_RADIUS;
  const rimY = COMPASS_CENTER + result.rimLight.vector2d.y * COMPASS_RADIUS;
  const shadowX = COMPASS_CENTER + result.shadowCast.direction2d.x * COMPASS_RADIUS;
  const shadowY = COMPASS_CENTER + result.shadowCast.direction2d.y * COMPASS_RADIUS;

  return (
    <svg
      width={COMPASS_SIZE}
      height={COMPASS_SIZE}
      viewBox={`0 0 ${COMPASS_SIZE} ${COMPASS_SIZE}`}
      role="img"
      aria-label={label}
      className="size-12 shrink-0 rounded-lg border border-line bg-panel"
    >
      <circle
        cx={COMPASS_CENTER}
        cy={COMPASS_CENTER}
        r={COMPASS_RADIUS}
        className="fill-none stroke-line"
        strokeWidth={1}
      />
      <line
        x1={COMPASS_CENTER}
        y1={COMPASS_CENTER}
        x2={shadowX}
        y2={shadowY}
        stroke={result.shadowCast.color.srgbHex}
        strokeWidth={2}
        strokeDasharray="3 2"
        strokeLinecap="round"
      />
      <line
        x1={COMPASS_CENTER}
        y1={COMPASS_CENTER}
        x2={rimX}
        y2={rimY}
        stroke={result.rimLight.color.srgbHex}
        strokeWidth={2.2}
        strokeLinecap="round"
      />
      <circle
        cx={COMPASS_CENTER}
        cy={COMPASS_CENTER}
        r={3.5}
        className="fill-fg-2 stroke-panel"
        strokeWidth={1}
      />
      <circle
        cx={rimX}
        cy={rimY}
        r={4}
        fill={result.rimLight.color.srgbHex}
        className="stroke-line-strong"
        strokeWidth={1}
      />
    </svg>
  );
}

/**
 * 지금 3D 장면의 빛으로 셈한 그림자색·중간색·밝은색과 빛 방향을 보여 주는 참고 카드.
 * 2D 캐릭터에 넣는 길은 없다. 프리셋은 3D 장면의 조명과 노출만 바꾼다.
 */
export function StudioBg3dCharacterLightSyncCard({
  lighting,
  exposure,
  disabled = false,
  onUpdateLighting,
  onUpdateExposure,
  onCommitLightingHistory,
}: StudioBg3dCharacterLightSyncCardProps) {
  const copy = useBilingual("StudioBg3dCharacterLightSyncCard");
  const titleId = useId();

  const activePreset = useMemo(
    () => resolveStudioBg3d2dLightSyncPreset(lighting, exposure),
    [lighting, exposure],
  );
  const syncResult = useMemo(
    () => deriveCharacterLightSyncFromBg3dLighting(lighting, exposure),
    [lighting, exposure],
  );

  const handleApplyPreset = (preset: StudioBg3d2dLightSyncPreset) => {
    if (disabled) return;
    onUpdateLighting(preset.bg3dLighting);
    onUpdateExposure(preset.exposure);
    onCommitLightingHistory?.();
  };

  const stops = [
    {
      key: "shadow",
      label: copy("암부", "Shadow"),
      stage: syncResult.gradientMap.shadow,
    },
    {
      key: "midtone",
      label: copy("중간톤", "Midtone"),
      stage: syncResult.gradientMap.midtone,
    },
    {
      key: "highlight",
      label: copy("광원", "Highlight"),
      stage: syncResult.gradientMap.highlight,
    },
  ] as const;

  return (
    <section
      data-testid="bg3d-2d-character-light-sync-card"
      aria-labelledby={titleId}
      className="mb-3 rounded-xl border border-line bg-panel p-3 text-xs text-fg [word-break:keep-all]"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 id={titleId} className="flex items-center gap-1.5 text-xs font-bold text-fg">
            <Contrast size={14} className="shrink-0 text-accent" aria-hidden />
            <span>{copy("캐릭터 채색 참고", "Shading reference for characters")}</span>
          </h3>
          <p className="mt-1 text-xs leading-relaxed text-fg-3">
            {copy(
              "지금 3D 장면의 빛으로 셈한 그림자색, 밝은색, 빛 방향이에요. 2D 캐릭터를 칠할 때 보고 쓰세요. 그림에는 저절로 칠해지지 않아요.",
              "Shadow and highlight colors and light directions worked out from this 3D scene. Use them as a guide when you shade 2D characters. Nothing is painted on your drawing.",
            )}
          </p>
        </div>
        <span
          data-testid="bg3d-2d-light-sync-kelvin-badge"
          className="shrink-0 rounded-full border border-line bg-card px-2 py-0.5 font-mono text-xs font-semibold tabular-nums text-fg-2"
        >
          {syncResult.normalizedInput.colorTemperatureK}K
        </span>
      </div>

      {/* 지금 장면에서 셈한 값(색 세 단계 + 빛·그림자 방향) */}
      <div className="mt-2.5 rounded-lg border border-line bg-card p-2.5">
        <div className="flex items-center gap-2.5">
          <LightDirectionPreviewDiagram
            result={syncResult}
            label={copy(
              `림라이트 방향 ${Math.round(syncResult.rimLight.angleDeg)}도, 그림자 투사 ${Math.round(syncResult.shadowCast.angleDeg)}도`,
              `Rim light ${Math.round(syncResult.rimLight.angleDeg)} deg, shadow cast ${Math.round(syncResult.shadowCast.angleDeg)} deg`,
            )}
          />
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center justify-between gap-1 text-xs">
              <span className="font-semibold text-fg">
                {activePreset
                  ? copy(
                      `${activePreset.labelKo} 프리셋`,
                      `${activePreset.labelEn} preset`,
                    )
                  : copy("지금 3D 장면의 빛", "Light in this 3D scene")}
              </span>
              <span className="font-mono text-xs tabular-nums text-fg-3">
                {copy(
                  `방위 ${Math.round(syncResult.normalizedInput.azimuthDeg)}° · 고도 ${Math.round(syncResult.normalizedInput.elevationDeg)}°`,
                  `Az ${Math.round(syncResult.normalizedInput.azimuthDeg)}° · El ${Math.round(syncResult.normalizedInput.elevationDeg)}°`,
                )}
              </span>
            </div>
            <div
              data-testid="bg3d-2d-light-sync-rim-readout"
              className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-xs tabular-nums text-fg-2"
            >
              <span>
                {copy(
                  `림 ${syncResult.rimLight.thicknessPx.toFixed(1)}px`,
                  `Rim ${syncResult.rimLight.thicknessPx.toFixed(1)}px`,
                )}
              </span>
              <span>·</span>
              <span>{blendModeLabel(syncResult.rimLight.blendMode, copy)}</span>
              <span>·</span>
              <span>
                {copy(
                  `그림자 ${Math.round(syncResult.shadowCast.angleDeg)}°`,
                  `Shadow ${Math.round(syncResult.shadowCast.angleDeg)}°`,
                )}
              </span>
            </div>
          </div>
        </div>

        <div
          data-testid="bg3d-2d-light-sync-gradient-bar"
          className="mt-2 h-3 w-full rounded-md border border-line"
          style={{ background: gradientBarBackground(syncResult) }}
          aria-hidden
        />

        <div className="mt-2 grid grid-cols-3 gap-1.5">
          {stops.map(({ key, label, stage }) => (
            <div
              key={key}
              title={stage.color.oklchCss}
              className="flex min-w-0 items-center gap-1.5 rounded-md border border-line bg-panel px-2 py-1"
            >
              <span
                className="size-3.5 shrink-0 rounded-sm border border-line-strong"
                style={{ backgroundColor: stage.color.srgbHex }}
                aria-hidden
              />
              <span className="min-w-0 truncate text-xs text-fg-2">
                <span className="font-semibold text-fg">{label}</span>{" "}
                <span className="font-mono tabular-nums text-fg-3">
                  {stage.color.srgbHex}
                </span>
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* 3D 장면의 조명과 노출을 바꾸는 프리셋 */}
      <div className="mt-2.5">
        <p className="mb-1.5 flex items-center gap-1 text-xs font-semibold text-fg-2">
          <SunMedium size={13} className="shrink-0 text-accent" aria-hidden />
          <span>{copy("3D 조명 프리셋 5종", "5 lighting presets for the 3D scene")}</span>
        </p>
        <div
          role="group"
          aria-label={copy("3D 조명 프리셋 5종", "5 lighting presets for the 3D scene")}
          className="grid grid-cols-2 gap-1.5"
        >
          {STUDIO_BG3D_2D_LIGHT_SYNC_PRESETS.map((preset) => {
            const selected = activePreset?.id === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                disabled={disabled}
                aria-pressed={selected}
                aria-label={copy(
                  `${preset.labelKo} ${preset.kelvinLabel} 3D 조명 프리셋 고르기`,
                  `Use the ${preset.labelEn} ${preset.kelvinLabel} 3D lighting preset`,
                )}
                title={copy(preset.summaryKo, preset.summaryEn)}
                data-testid={`bg3d-2d-light-sync-preset-${preset.id}`}
                onClick={() => handleApplyPreset(preset)}
                className={`flex min-h-11 min-w-11 cursor-pointer flex-col items-stretch justify-between gap-1.5 rounded-lg border px-2.5 py-2 text-left text-xs transition-colors duration-150 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-45 motion-reduce:transition-none ${
                  selected
                    ? "border-accent bg-accent-soft text-fg"
                    : "border-line bg-card text-fg-2 hover:border-line-strong hover:bg-raised hover:text-fg"
                }`}
              >
                <span className="flex min-w-0 items-center justify-between gap-1">
                  <span className="truncate font-semibold text-fg">
                    {copy(preset.labelKo, preset.labelEn)}
                  </span>
                  <span className="inline-flex shrink-0 items-center gap-1 font-mono text-xs tabular-nums text-fg-3">
                    {preset.kelvinLabel}
                    {selected ? <Check size={12} className="text-accent" aria-hidden /> : null}
                  </span>
                </span>
                <span
                  className="h-2 w-full rounded-sm border border-line/70"
                  style={{ background: gradientBarBackground(preset.preview) }}
                  aria-hidden
                />
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
}
