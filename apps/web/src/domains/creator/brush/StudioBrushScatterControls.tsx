import {
  updateStudioBrushDynamicsRatio,
  updateStudioBrushDynamicsScatterCount,
} from "./studio-brush-dynamics-editor";
import {
  STUDIO_BRUSH_SCATTER_COUNT_LIMITS,
  studioBrushScatterAxisOf,
  studioBrushScatterCountJitterOf,
  studioBrushScatterCountOf,
  studioBrushTipFlipChanceOf,
} from "./studio-brush-dynamics-scatter-count";
import { STUDIO_BRUSH_SCATTER_COUNT_I18N_KO } from "./studio-brush-scatter-count-i18n";
import { RangeRow } from "./StudioBrushSettingRows";

import type { NormalizedStudioBrushDynamicsSettings } from "./studio-brush-dynamics";

import { useT } from "@/shared/lib/i18n";

/**
 * 브러시 스튜디오 "도장 간격과 테이퍼" 탭의 산포 묶음: 산포 반경, 위치당 도장 개수, 개수 무작위, 옆·진행 방향 흩어짐,
 * 팁 좌우·상하 뒤집기.
 *
 * 개수와 무작위의 의미는 `studio-brush-scatter-count.ts`(공개 문서 근거 포함)가 정한다. 기본값(1개·0%)
 * 으로 되돌리면 정규화가 두 키를 다시 지워 기존 브러시와 같은 스냅샷이 된다.
 */
export function StudioBrushScatterControls({
  settings,
  onSettingsChange,
}: {
  settings: NormalizedStudioBrushDynamicsSettings;
  onSettingsChange: (settings: NormalizedStudioBrushDynamicsSettings) => void;
}) {
  const t = useT();
  const copy = STUDIO_BRUSH_SCATTER_COUNT_I18N_KO;
  const count = studioBrushScatterCountOf(settings);
  const jitter = studioBrushScatterCountJitterOf(settings);
  const lateral = studioBrushScatterAxisOf(settings, "scatterLateral"), linear = studioBrushScatterAxisOf(settings, "scatterLinear");
  const flipX = studioBrushTipFlipChanceOf(settings, "tipFlipX"), flipY = studioBrushTipFlipChanceOf(settings, "tipFlipY");
  return (
    <>
      <RangeRow
        label={t("studio.brushScatterCount.radiusLabel", copy["studio.brushScatterCount.radiusLabel"])}
        value={settings.scatterRatio ?? 0}
        min={0}
        max={1.2}
        step={0.01}
        display={`${Math.round((settings.scatterRatio ?? 0) * 100)}%`}
        hint={t("studio.brushScatterCount.radiusHint", copy["studio.brushScatterCount.radiusHint"])}
        onChange={(ratio) => onSettingsChange(updateStudioBrushDynamicsRatio(settings, "scatter", ratio))}
      />
      <RangeRow
        label={t("studio.brushScatterCount.countLabel", copy["studio.brushScatterCount.countLabel"])}
        value={count}
        min={STUDIO_BRUSH_SCATTER_COUNT_LIMITS.count.min}
        max={STUDIO_BRUSH_SCATTER_COUNT_LIMITS.count.max}
        step={1}
        display={String(count)}
        hint={t("studio.brushScatterCount.countHint", copy["studio.brushScatterCount.countHint"])}
        onChange={(next) => onSettingsChange(updateStudioBrushDynamicsScatterCount(settings, { count: next }))}
      />
      <RangeRow
        label={t("studio.brushScatterCount.jitterLabel", copy["studio.brushScatterCount.jitterLabel"])}
        value={jitter}
        min={STUDIO_BRUSH_SCATTER_COUNT_LIMITS.jitter.min}
        max={STUDIO_BRUSH_SCATTER_COUNT_LIMITS.jitter.max}
        step={0.01}
        display={`${Math.round(jitter * 100)}%`}
        hint={t("studio.brushScatterCount.jitterHint", copy["studio.brushScatterCount.jitterHint"])}
        onChange={(next) => onSettingsChange(updateStudioBrushDynamicsScatterCount(settings, { jitter: next }))}
      />
      {/* Procreate Stroke path › Jitter Lateral·Linear: 산포 원을 획 기준 옆·진행 방향 몫으로 나눈다. */}
      <RangeRow
        label={t("studio.brushScatterCount.lateralLabel", copy["studio.brushScatterCount.lateralLabel"])}
        value={lateral}
        min={0}
        max={1}
        step={0.01}
        display={`${Math.round(lateral * 100)}%`}
        hint={t("studio.brushScatterCount.lateralHint", copy["studio.brushScatterCount.lateralHint"])}
        onChange={(next) => onSettingsChange(updateStudioBrushDynamicsScatterCount(settings, { lateral: next }))}
      />
      <RangeRow
        label={t("studio.brushScatterCount.linearLabel", copy["studio.brushScatterCount.linearLabel"])}
        value={linear}
        min={0}
        max={1}
        step={0.01}
        display={`${Math.round(linear * 100)}%`}
        hint={t("studio.brushScatterCount.linearHint", copy["studio.brushScatterCount.linearHint"])}
        onChange={(next) => onSettingsChange(updateStudioBrushDynamicsScatterCount(settings, { linear: next }))}
      />
      {/* Procreate Shape › Flip X·Y(100%) / Photoshop Flip Jitter(50%): 도장마다 팁을 뒤집을 확률. */}
      {([["flipX", flipX], ["flipY", flipY]] as const).map(([axis, chance]) => (
        <RangeRow
          key={axis}
          label={t(`studio.brushScatterCount.${axis}Label`, copy[`studio.brushScatterCount.${axis}Label`])}
          value={chance}
          min={0}
          max={1}
          step={0.01}
          display={`${Math.round(chance * 100)}%`}
          hint={t(`studio.brushScatterCount.${axis}Hint`, copy[`studio.brushScatterCount.${axis}Hint`])}
          onChange={(next) => onSettingsChange(updateStudioBrushDynamicsScatterCount(settings, axis === "flipX" ? { flipX: next } : { flipY: next }))}
        />
      ))}
    </>
  );
}
