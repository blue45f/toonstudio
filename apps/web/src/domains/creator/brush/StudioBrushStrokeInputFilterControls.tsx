/**
 * 브러시 "입력원별 반응" 묶음 위쪽의 입력 필터 슬라이더: 필압 평활(Krita Smooth Pressure)과 모션 필터링·표현 되살리기
 * (Procreate Motion Filtering·Expression). 표현 되살리기는 모션 필터링이 켜져 있을 때만 움직일 수 있다(Procreate 와 같다).
 */
import {
  updateStudioBrushDynamicsMotionFilter,
  updateStudioBrushDynamicsPressureSmoothing,
} from "./studio-brush-dynamics-editor";
import { STUDIO_BRUSH_MOTION_FILTER_I18N_KO } from "./studio-brush-motion-filter-i18n";
import { STUDIO_BRUSH_PRESSURE_SMOOTHING_I18N_KO } from "./studio-brush-pressure-smoothing-i18n";
import { CompactRange } from "./StudioBrushCompactRange";

import type { NormalizedStudioBrushDynamicsSettings } from "./studio-brush-dynamics";

import { useT } from "@/shared/lib/i18n";

const percent = (value: number | undefined) => `${Math.round((value ?? 0) * 100)}%`;

export function StudioBrushStrokeInputFilterControls({
  settings,
  onSettingsChange,
}: {
  settings: NormalizedStudioBrushDynamicsSettings;
  onSettingsChange: (settings: NormalizedStudioBrushDynamicsSettings) => void;
}) {
  const t = useT();
  const pressureCopy = STUDIO_BRUSH_PRESSURE_SMOOTHING_I18N_KO;
  const motionCopy = STUDIO_BRUSH_MOTION_FILTER_I18N_KO;
  const motionFilter = settings.motionFilter ?? 0;
  const expression = settings.motionFilterExpression ?? 0;
  return (
    <>
      <CompactRange
        label={t("studio.brushInput.pressureSmoothing", pressureCopy["studio.brushInput.pressureSmoothing"])}
        value={settings.pressureSmoothing ?? 0}
        min={0}
        max={1}
        step={0.01}
        display={percent(settings.pressureSmoothing)}
        onChange={(next) => onSettingsChange(updateStudioBrushDynamicsPressureSmoothing(settings, next))}
      />
      <p className="px-1 text-[0.6rem] leading-relaxed text-fg-3">
        {t("studio.brushInput.pressureSmoothingHint", pressureCopy["studio.brushInput.pressureSmoothingHint"])}
      </p>
      <div className="grid gap-1.5 sm:grid-cols-2">
        <CompactRange
          label={t("studio.brushInput.motionFilter", motionCopy["studio.brushInput.motionFilter"])}
          value={motionFilter}
          min={0}
          max={1}
          step={0.01}
          display={percent(motionFilter)}
          onChange={(next) => onSettingsChange(updateStudioBrushDynamicsMotionFilter(settings, {
            motionFilter: next,
            motionFilterExpression: expression,
          }))}
        />
        {motionFilter > 0 ? (
          <CompactRange
            label={t("studio.brushInput.motionFilterExpression", motionCopy["studio.brushInput.motionFilterExpression"])}
            value={expression}
            min={0}
            max={1}
            step={0.01}
            display={percent(expression)}
            onChange={(next) => onSettingsChange(updateStudioBrushDynamicsMotionFilter(settings, {
              motionFilter,
              motionFilterExpression: next,
            }))}
          />
        ) : null}
      </div>
      <p className="px-1 text-[0.6rem] leading-relaxed text-fg-3">
        {t("studio.brushInput.motionFilterHint", motionCopy["studio.brushInput.motionFilterHint"])}
      </p>
    </>
  );
}
