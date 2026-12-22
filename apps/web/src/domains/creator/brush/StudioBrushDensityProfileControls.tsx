import { STUDIO_BRUSH_DENSITY_PROFILE_I18N_KO } from "./studio-brush-density-profile-i18n";
import {
  STUDIO_BRUSH_DENSITY_PROFILE_DEFAULTS,
  STUDIO_BRUSH_DENSITY_PROFILE_LIMITS,
  type StudioBrushDensityProfileSettings,
} from "./studio-brush-density-profile";
import { updateStudioBrushDynamicsDensityProfile } from "./studio-brush-dynamics-editor";
import type { NormalizedStudioBrushDynamicsSettings } from "./studio-brush-dynamics-types";
import { CompactRange } from "./StudioBrushCompactRange";
import { ToggleRow } from "./StudioBrushSettingRows";

import { useT } from "@/shared/lib/i18n";

interface StudioBrushDensityProfileControlsProps {
  settings: NormalizedStudioBrushDynamicsSettings;
  onSettingsChange: (settings: NormalizedStudioBrushDynamicsSettings) => void;
}

const percent = (value: number) => `${Math.round(value * 100)}%`;

/** 획의 시작·중간·끝 농도를 거리로 잇는 곡선 조절. 끄면 스위치만 남고 값은 설정에 그대로 남는다. */
export function StudioBrushDensityProfileControls({
  settings,
  onSettingsChange,
}: StudioBrushDensityProfileControlsProps) {
  const t = useT();
  const text = (key: keyof typeof STUDIO_BRUSH_DENSITY_PROFILE_I18N_KO) =>
    t(key, STUDIO_BRUSH_DENSITY_PROFILE_I18N_KO[key]);
  const profile = settings.densityProfile ?? STUDIO_BRUSH_DENSITY_PROFILE_DEFAULTS;
  const limits = STUDIO_BRUSH_DENSITY_PROFILE_LIMITS;
  const patch = (next: StudioBrushDensityProfileSettings) =>
    onSettingsChange(updateStudioBrushDynamicsDensityProfile(settings, next));

  return (
    <div className="grid gap-1.5 sm:col-span-2">
      <ToggleRow
        label={text("studio.brushDensityProfile.toggleLabel")}
        description={text("studio.brushDensityProfile.toggleHint")}
        checked={profile.enabled}
        onChange={(enabled) => patch({ enabled })}
      />
      {profile.enabled ? (
        <>
          <div className="grid gap-1.5 sm:grid-cols-2">
            <CompactRange
              label={text("studio.brushDensityProfile.startLabel")}
              value={profile.start}
              {...limits.density}
              display={percent(profile.start)}
              onChange={(start) => patch({ start })}
            />
            <CompactRange
              label={text("studio.brushDensityProfile.middleLabel")}
              value={profile.middle}
              {...limits.density}
              display={percent(profile.middle)}
              onChange={(middle) => patch({ middle })}
            />
            <CompactRange
              label={text("studio.brushDensityProfile.endLabel")}
              value={profile.end}
              {...limits.density}
              display={percent(profile.end)}
              onChange={(end) => patch({ end })}
            />
            <CompactRange
              label={text("studio.brushDensityProfile.middlePositionLabel")}
              value={profile.middlePosition}
              {...limits.middlePosition}
              display={percent(profile.middlePosition)}
              onChange={(middlePosition) => patch({ middlePosition })}
            />
            <CompactRange
              label={text("studio.brushDensityProfile.endDistanceLabel")}
              value={profile.endDistance}
              {...limits.endDistance}
              display={`${Math.round(profile.endDistance)}×`}
              onChange={(endDistance) => patch({ endDistance })}
            />
            <CompactRange
              label={text("studio.brushDensityProfile.jitterLabel")}
              value={profile.jitter}
              {...limits.jitter}
              display={percent(profile.jitter)}
              onChange={(jitter) => patch({ jitter })}
            />
          </div>
          <p className="text-xs leading-relaxed text-fg-3">{text("studio.brushDensityProfile.unitHint")}</p>
          <p className="text-xs leading-relaxed text-fg-3">{text("studio.brushDensityProfile.jitterHint")}</p>
          {(settings.strokeFalloff ?? 0) > 0 ? (
            <p className="text-xs leading-relaxed text-fg-3">{text("studio.brushDensityProfile.falloffNote")}</p>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
