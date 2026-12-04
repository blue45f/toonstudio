"use no memo";
import { EyeOff, PenTool, Sparkles, SunMedium } from "lucide-react";

import { STUDIO_3D_ACTION_LABELS } from "../studio-3d-ui/studio-3d-terminology";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

import { STUDIO_BG3D_COMPOSITION_LENSES } from "./studio-bg3d-lens-composition";
import {
  STUDIO_BG3D_WEBTOON_ATMOSPHERE_PRESETS,
  type StudioBg3dWebtoonAtmospherePreset,
  type StudioBg3dWebtoonAtmospherePresetId,
} from "./studio-bg3d-lighting-studio";
import { QUICK_CAMERA_ANGLES, type StudioUnifiedStageHostLike } from "./studio-unified-stage-inspector-types";

import type { Bg3dWallCutawayConfig } from "./studio-bg3d-wall-cutaway-runtime";

interface StageCameraSectionProps {
  readonly h: StudioUnifiedStageHostLike;
  readonly busy: boolean;
  readonly currentFov: number;
  readonly twoPointActive: boolean;
  readonly wallCutawayConfig?: Bg3dWallCutawayConfig;
  readonly onToggleWallCutaway?: () => void;
  readonly activeAtmosphereId?: StudioBg3dWebtoonAtmospherePresetId | null;
  readonly onApplyAtmosphere?: (preset: StudioBg3dWebtoonAtmospherePreset) => void;
}

/** 통합 3D 스테이지 3단계: 카메라·렌즈·분위기 조명 섹션. */
export function StudioUnifiedStageShotSection({
  h,
  busy,
  currentFov,
  twoPointActive,
  wallCutawayConfig,
  onToggleWallCutaway,
  activeAtmosphereId,
  onApplyAtmosphere,
}: StageCameraSectionProps) {
  const bt = useBilingual("StudioUnifiedStageInspector");

  return (
    <div className="divide-y divide-line">
      <section className="px-3.5 py-3.5" aria-labelledby="unified-stage-lens-heading">
        <div className="mb-2 flex items-center justify-between gap-2">
          <h3 id="unified-stage-lens-heading" className="text-xs font-bold text-fg [word-break:keep-all]">
            {bt("웹툰 카메라 렌즈 (화각)", "Webtoon Camera Lens")}
          </h3>
          <span className="text-xs font-semibold tabular-nums text-fg-2">{currentFov.toFixed(0)}°</span>
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          {STUDIO_BG3D_COMPOSITION_LENSES.map((lens) => {
            const active = Math.abs(currentFov - lens.fov) < 1.5;
            return (
              <button
                key={lens.fov}
                type="button"
                aria-pressed={active}
                disabled={busy}
                onClick={() => {
                  h.updateCameraLens?.((prev) => ({ ...prev, fovDegrees: lens.fov }));
                }}
                className={cn(
                  "flex min-h-11 flex-col items-start justify-center rounded-lg border px-2.5 py-1.5 text-left transition-colors [word-break:keep-all]",
                  active
                    ? "border-accent bg-accent-soft text-accent"
                    : "border-line bg-card text-fg-2 hover:bg-raised hover:text-fg",
                )}
              >
                <span className="text-xs font-semibold">
                  {lens.label} <span className="tabular-nums">{lens.fov}°</span>
                </span>
              </button>
            );
          })}
        </div>

        <div className="mt-2.5 grid grid-cols-2 gap-1.5">
          <button
            type="button"
            aria-pressed={twoPointActive}
            disabled={busy}
            onClick={() => {
              if (twoPointActive) h.resetTwoPointPerspective?.();
              else h.applyTwoPointPerspective?.();
            }}
            className={cn(
              "inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold transition-colors [word-break:keep-all]",
              twoPointActive
                ? "border-accent bg-accent-soft text-accent"
                : "border-line bg-card text-fg-2 hover:bg-raised hover:text-fg",
            )}
          >
            {bt("2점 투시 수직 고정", "2-Point Vertical Lock")}
          </button>
          {onToggleWallCutaway ? (
            <button
              type="button"
              aria-pressed={Boolean(wallCutawayConfig?.enabled)}
              onClick={onToggleWallCutaway}
              className={cn(
                "inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold transition-colors [word-break:keep-all]",
                wallCutawayConfig?.enabled
                  ? "border-accent bg-accent-soft text-accent"
                  : "border-line bg-card text-fg-2 hover:bg-raised hover:text-fg",
              )}
            >
              <EyeOff size={13} aria-hidden />
              {bt(STUDIO_3D_ACTION_LABELS.autoHideWalls, "Auto Wall Cutaway")}
            </button>
          ) : null}
        </div>
      </section>

      <section className="px-3.5 py-3.5" aria-labelledby="unified-stage-angles-heading">
        <div className="mb-2 flex items-center justify-between gap-2">
          <h3 id="unified-stage-angles-heading" className="text-xs font-bold text-fg [word-break:keep-all]">
            {bt("구도 프리셋 · 컷 북마크", "Camera Angles & Saved Shots")}
          </h3>
          <button
            type="button"
            disabled={busy}
            onClick={() => h.captureCurrentShot?.()}
            className="inline-flex min-h-8 items-center gap-1 rounded-md border border-accent/50 bg-accent-soft px-2.5 text-[11px] font-semibold text-accent hover:bg-accent hover:text-on-accent"
          >
            {bt("+ 현재 구도 저장", "+ Save Shot")}
          </button>
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          {QUICK_CAMERA_ANGLES.map((angle) => (
            <button
              key={angle.id}
              type="button"
              disabled={busy}
              onClick={() => h.applyCameraPreset?.(angle.id)}
              className="min-h-10 rounded-lg border border-line bg-card px-2.5 text-xs font-semibold text-fg-2 hover:bg-raised hover:text-fg [word-break:keep-all]"
            >
              {bt(angle.ko, angle.en)}
            </button>
          ))}
        </div>
        {Array.isArray(h.savedShots) && h.savedShots.length > 0 ? (
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {h.savedShots.map((shot, idx: number) => (
              <button
                key={shot.id}
                type="button"
                onClick={() => h.applySavedShot?.(shot.id)}
                className="min-h-8 rounded-md border border-line bg-card px-2.5 text-[11px] font-semibold tabular-nums text-fg-2 hover:border-accent hover:text-accent"
              >
                {shot.name || `${bt("저장 컷", "Shot")} #${idx + 1}`}
              </button>
            ))}
          </div>
        ) : null}
      </section>

      <section className="px-3.5 py-3.5" aria-labelledby="unified-stage-lighting-heading">
        <div className="mb-2 flex items-center gap-1.5">
          <SunMedium size={14} className="text-accent" aria-hidden />
          <h3 id="unified-stage-lighting-heading" className="text-xs font-bold text-fg [word-break:keep-all]">
            {bt("웹툰 시간대·분위기 조명", "Webtoon Atmosphere & Lighting")}
          </h3>
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          {STUDIO_BG3D_WEBTOON_ATMOSPHERE_PRESETS.map((preset) => {
            const active = activeAtmosphereId === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                aria-pressed={active}
                disabled={busy}
                onClick={() => {
                  if (onApplyAtmosphere) onApplyAtmosphere(preset);
                  else h.applyWebtoonAtmospherePreset?.(preset);
                }}
                className={cn(
                  "flex min-h-11 flex-col items-start justify-center rounded-lg border px-2.5 py-1.5 text-left transition-colors [word-break:keep-all]",
                  active
                    ? "border-accent bg-accent-soft text-accent"
                    : "border-line bg-card text-fg-2 hover:bg-raised hover:text-fg",
                )}
              >
                <span className="text-xs font-bold">{bt(preset.labelKo, preset.labelEn)}</span>
                <span className="text-[10px] text-fg-3">{bt(preset.weather.badgeKo, preset.weather.badgeEn)}</span>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}

interface StageInkSectionProps {
  readonly h: StudioUnifiedStageHostLike;
  readonly busy: boolean;
  readonly lineWidthPx: number;
  readonly controlIdPrefix: string;
  readonly onBakeToManuscriptCut?: () => void;
}

/** 통합 3D 스테이지 4단계: 실시간 선화·원고 굽기 섹션. */
export function StudioUnifiedStageInkSection({
  h,
  busy,
  lineWidthPx,
  controlIdPrefix,
  onBakeToManuscriptCut,
}: StageInkSectionProps) {
  const bt = useBilingual("StudioUnifiedStageInspector");

  return (
    <div className="divide-y divide-line">
      <section className="px-3.5 py-3.5" aria-labelledby="unified-stage-ink-style-heading">
        <div className="mb-2 flex items-center gap-1.5">
          <Sparkles size={14} className="text-accent" aria-hidden />
          <h3 id="unified-stage-ink-style-heading" className="text-xs font-bold text-fg [word-break:keep-all]">
            {bt("원고 컷 작화 출력 스타일", "Manuscript Output Style")}
          </h3>
        </div>

        <div className="grid grid-cols-3 gap-1.5">
          <button
            type="button"
            aria-pressed={!h.lineArtPreview && h.ltToneSettings?.type === "color"}
            onClick={() => {
              h.setLineArtPreview?.(false);
              h.updateLtToneSettings?.({ mode: "flat", type: "color", opacity: 1 });
            }}
            className="min-h-11 rounded-lg border border-line bg-card px-2 text-xs font-semibold text-fg-2 hover:bg-raised aria-pressed:border-accent aria-pressed:bg-accent-soft aria-pressed:text-accent [word-break:keep-all]"
          >
            {bt("컬러+음영", "Color")}
          </button>
          <button
            type="button"
            aria-pressed={Boolean(h.lineArtPreview) && h.ltToneSettings?.mode !== "none"}
            onClick={() => {
              h.setLineArtPreview?.(true);
              h.updateLtToneSettings?.({ mode: "cel", type: "grayscale", opacity: 0.92 });
              h.updateLtLineSettings?.({ enabled: true, depthEnabled: true, textureLineEnabled: false });
            }}
            className="min-h-11 rounded-lg border border-line bg-card px-2 text-xs font-semibold text-fg-2 hover:bg-raised aria-pressed:border-accent aria-pressed:bg-accent-soft aria-pressed:text-accent [word-break:keep-all]"
          >
            {bt("선화+톤", "Line + Tone")}
          </button>
          <button
            type="button"
            aria-pressed={Boolean(h.lineArtPreview) && h.ltToneSettings?.mode === "none"}
            onClick={() => {
              h.setLineArtPreview?.(true);
              h.updateLtToneSettings?.({ mode: "none" });
              h.updateLtLineSettings?.({ enabled: true, depthEnabled: true, textureLineEnabled: false });
            }}
            className="min-h-11 rounded-lg border border-line bg-card px-2 text-xs font-semibold text-fg-2 hover:bg-raised aria-pressed:border-accent aria-pressed:bg-accent-soft aria-pressed:text-accent [word-break:keep-all]"
          >
            {bt("깨끗한 선화만", "Line Only")}
          </button>
        </div>

        <div className="mt-3">
          <label htmlFor={`${controlIdPrefix}-line-weight`} className="flex items-center justify-between text-xs text-fg-2">
            <span>{bt("외곽선 펜 두께", "Contour Line Weight")}</span>
            <span className="font-semibold tabular-nums text-fg">{lineWidthPx.toFixed(1)}px</span>
          </label>
          <input
            id={`${controlIdPrefix}-line-weight`}
            type="range"
            min={0.6}
            max={4.0}
            step={0.1}
            value={lineWidthPx}
            onChange={(event) =>
              h.updateLtLineSettings?.({
                enabled: true,
                widthPx: Number(event.currentTarget.value),
              })
            }
            className="mt-1 w-full accent-accent"
          />
        </div>

        {onBakeToManuscriptCut ? (
          <button
            type="button"
            disabled={busy}
            onClick={onBakeToManuscriptCut}
            className="mt-3 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-accent px-4 text-xs font-bold text-on-accent transition-colors hover:bg-accent-2 disabled:opacity-45 [word-break:keep-all]"
          >
            <PenTool size={14} aria-hidden />
            {bt("배경+캐릭터 통합 컷 바로 굽기", "Bake Combined Stage to Cut")}
          </button>
        ) : null}
      </section>
    </div>
  );
}
