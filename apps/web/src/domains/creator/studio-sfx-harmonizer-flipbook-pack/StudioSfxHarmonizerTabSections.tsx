/**
 * 비파괴 SFX · 3D↔2D 조화기 탭 패널 UI 섹션 (Calm Atelier 순수 OKLCH/시맨틱 토큰).
 */

import { AlertTriangle, Check, CheckCircle2, Layers } from "lucide-react";
import type { ReactElement } from "react";

import { Switch } from "@/shared/components/ui/switch";

import {
  CANONICAL_KOREAN_SFX_TOKENS,
  SFX_LOCALE_METADATA,
  SUPPORTED_SFX_LOCALES,
  type CanonicalKoreanSfxToken,
  type CleanPlateSfxLayer,
  type LocalizedSfxResult,
  type Rect2D,
  type SupportedSfxLocale,
} from "./clean-plate-sfx-localizer";
import {
  PANEL_BTN_ACTIVE,
  PANEL_BTN_IDLE,
  PANEL_BTN_SOLID,
  PANEL_FOCUS_RING,
  SHADOW_TINT_PRESETS,
  type ShadowTintPreset,
} from "./panel-style-tokens";
import {
  HarmonizerCompassSvg,
  SfxTrajectoryPreviewSvg,
} from "./StudioSfxHarmonizerFlipbookPreviews";
import {
  formatOklchTripletCss,
  type CelBandCount,
  type Harmonize3DTo2DResult,
} from "./three-d-to-two-d-harmonizer";

export interface SfxTabPanelProps {
  readonly panelId: string;
  readonly tabId: string;
  readonly hidden: boolean;
  readonly sfxSelectId: string;
  readonly sfxToken: CanonicalKoreanSfxToken;
  readonly onSfxTokenChange: (token: CanonicalKoreanSfxToken) => void;
  readonly sfxLocale: SupportedSfxLocale;
  readonly onSfxLocaleChange: (locale: SupportedSfxLocale) => void;
  readonly balloonGuardEnabled: boolean;
  readonly onBalloonGuardChange: (checked: boolean) => void;
  readonly sfxLayer: CleanPlateSfxLayer;
  readonly sfxLocalized: LocalizedSfxResult;
  readonly previewObstacle: Rect2D | null;
}

export function SfxLocalizerTabPanel(props: SfxTabPanelProps): ReactElement {
  return (
    <div
      role="tabpanel"
      id={props.panelId}
      aria-labelledby={props.tabId}
      tabIndex={0}
      hidden={props.hidden}
      className="mt-4 space-y-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <label htmlFor={props.sfxSelectId} className="text-xs font-medium text-fg-2 [word-break:keep-all]">
            기준 효과음
          </label>
          <select
            id={props.sfxSelectId}
            value={props.sfxToken}
            onChange={(event) => props.onSfxTokenChange(event.target.value as CanonicalKoreanSfxToken)}
            className={`min-h-11 rounded-lg border border-line bg-card px-3 text-xs font-semibold text-fg ${PANEL_FOCUS_RING}`}
          >
            {CANONICAL_KOREAN_SFX_TOKENS.map((token) => (
              <option key={token} value={token}>
                {token}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-2">
          <span className="text-xs text-fg-2 [word-break:keep-all]">말풍선 자동 회피</span>
          <Switch
            aria-label="말풍선 장애물 자동 회피 켜기"
            checked={props.balloonGuardEnabled}
            onCheckedChange={props.onBalloonGuardChange}
          />
        </div>
      </div>

      <div className="flex flex-wrap gap-1.5" role="group" aria-label="효과음 언어 선택">
        {SUPPORTED_SFX_LOCALES.map((loc) => {
          const meta = SFX_LOCALE_METADATA[loc];
          const isSelected = props.sfxLocale === loc;
          return (
            <button
              key={loc}
              type="button"
              aria-pressed={isSelected}
              onClick={() => props.onSfxLocaleChange(loc)}
              className={isSelected ? PANEL_BTN_SOLID : PANEL_BTN_IDLE}
            >
              {isSelected && <Check className="size-3.5 shrink-0" aria-hidden="true" />}
              {meta.nativeLabel}
            </button>
          );
        })}
      </div>

      <SfxTrajectoryPreviewSvg
        layer={props.sfxLayer}
        localized={props.sfxLocalized}
        localeKey={props.sfxLocale}
        balloonObstacle={props.previewObstacle}
      />

      {props.sfxLocalized.ok ? (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line/60 pt-2.5 text-xs text-fg-2">
          <span data-testid="sfx-result-summary" className="[word-break:keep-all]">
            <strong className="text-fg">{props.sfxLocalized.localizedText}</strong> · 방향{" "}
            {props.sfxLocalized.orientation === "vertical" ? "세로쓰기" : "가로쓰기"} · 호장{" "}
            <span className="tabular-nums">{props.sfxLocalized.totalArcLengthPx}px</span>
          </span>
          <span
            data-testid="sfx-success-status"
            className="inline-flex items-center gap-1 font-medium text-good tabular-nums"
          >
            <CheckCircle2 className="size-3.5 shrink-0" aria-hidden="true" />
            충돌 {props.sfxLocalized.obstacleOverlapsRemaining}건 · 원본 그림 손상{" "}
            {props.sfxLocalized.artworkPixelsMutated}px
          </span>
        </div>
      ) : (
        <div
          role="status"
          data-testid="sfx-error-banner"
          className="flex flex-wrap items-center gap-2 rounded-lg border border-bad/40 bg-raised px-3 py-2 text-xs font-medium text-bad [word-break:keep-all]"
        >
          <AlertTriangle className="size-4 shrink-0" aria-hidden="true" />
          <span>{props.sfxLocalized.messageKo}</span>
        </div>
      )}
    </div>
  );
}

export interface HarmonizerTabPanelProps {
  readonly panelId: string;
  readonly tabId: string;
  readonly hidden: boolean;
  readonly azimuthSliderId: string;
  readonly inkSliderId: string;
  readonly charAzimuthDeg: number;
  readonly onCharAzimuthChange: (value: number) => void;
  readonly charInkWidthPx: number;
  readonly onCharInkWidthChange: (value: number) => void;
  readonly celBandCount: CelBandCount;
  readonly onToggleCelBandCount: () => void;
  readonly shadowPresetId: ShadowTintPreset["id"];
  readonly onShadowPresetChange: (id: ShadowTintPreset["id"]) => void;
  readonly bgBeforeAzimuthDeg: number;
  readonly harmonization: Harmonize3DTo2DResult;
}

export function HarmonizerTabPanel(props: HarmonizerTabPanelProps): ReactElement {
  return (
    <div
      role="tabpanel"
      id={props.panelId}
      aria-labelledby={props.tabId}
      tabIndex={0}
      hidden={props.hidden}
      className="mt-4 space-y-3"
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-3 rounded-xl bg-card p-3">
          <div className="space-y-1">
            <div className="flex items-center justify-between text-xs">
              <label htmlFor={props.azimuthSliderId} className="font-medium text-fg [word-break:keep-all]">
                2D 캐릭터 주광 방위각
              </label>
              <span data-testid="harmonizer-azimuth-readout" className="font-semibold text-accent tabular-nums">
                {props.charAzimuthDeg}°
              </span>
            </div>
            <input
              id={props.azimuthSliderId}
              type="range"
              min={0}
              max={359}
              step={1}
              value={props.charAzimuthDeg}
              onChange={(event) => props.onCharAzimuthChange(Number(event.target.value))}
              className="min-h-11 w-full accent-accent"
            />
          </div>

          <div className="space-y-1">
            <div className="flex items-center justify-between text-xs">
              <label htmlFor={props.inkSliderId} className="font-medium text-fg [word-break:keep-all]">
                2D 평균 펜선 굵기
              </label>
              <span className="font-semibold text-fg tabular-nums">
                {props.charInkWidthPx.toFixed(1)}px
              </span>
            </div>
            <input
              id={props.inkSliderId}
              type="range"
              min={0.8}
              max={5.0}
              step={0.1}
              value={props.charInkWidthPx}
              onChange={(event) => props.onCharInkWidthChange(Number(event.target.value))}
              className="min-h-11 w-full accent-accent"
            />
          </div>

          <div className="flex flex-wrap gap-1.5">
            {SHADOW_TINT_PRESETS.map((preset) => {
              const selected = props.shadowPresetId === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => props.onShadowPresetChange(preset.id)}
                  className={selected ? PANEL_BTN_ACTIVE : PANEL_BTN_IDLE}
                >
                  <span
                    aria-hidden="true"
                    className="size-3 rounded-full border border-line-strong"
                    style={{ backgroundColor: formatOklchTripletCss(preset.color) }}
                  />
                  {preset.labelKo}
                </button>
              );
            })}
            <button type="button" onClick={props.onToggleCelBandCount} className={PANEL_BTN_IDLE}>
              <Layers className="size-3.5 shrink-0" aria-hidden="true" />
              {props.celBandCount}단 셀 음영
            </button>
          </div>
        </div>

        <div className="flex flex-col justify-between gap-2 rounded-xl bg-card p-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-fg-2 [word-break:keep-all]">이질감 점수 변화</span>
            <span data-testid="harmonizer-score-drop" className="text-sm font-bold text-good tabular-nums">
              {props.harmonization.harmonizationMismatchScoreBefore} →{" "}
              {props.harmonization.harmonizationMismatchScoreAfter}
            </span>
          </div>

          <HarmonizerCompassSvg
            charAzimuthDeg={props.charAzimuthDeg}
            bgBeforeAzimuthDeg={props.bgBeforeAzimuthDeg}
            harmonization={props.harmonization}
          />

          <dl className="grid grid-cols-2 gap-x-3 gap-y-1 border-t border-line/60 pt-2 text-xs tabular-nums">
            <div>
              <dt className="text-fg-3">근/원경 외곽선</dt>
              <dd className="font-semibold text-fg">
                {props.harmonization.uniforms.outlineWidthNearPx.toFixed(2)} /{" "}
                {props.harmonization.uniforms.outlineWidthFarPx.toFixed(2)}px
              </dd>
            </div>
            <div>
              <dt className="text-fg-3">림라이트 · 흔들림</dt>
              <dd className="font-semibold text-fg">
                {props.harmonization.uniforms.rimLightStrength.toFixed(2)} ·{" "}
                {props.harmonization.uniforms.handJitterAmplitudePx.toFixed(2)}px
              </dd>
            </div>
          </dl>
        </div>
      </div>
    </div>
  );
}
