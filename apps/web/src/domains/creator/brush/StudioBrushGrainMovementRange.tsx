/**
 * 브러시 스튜디오 그레인 묶음의 "그레인 움직임" 슬라이더(Procreate Brush Studio › Grain › Movement).
 *
 * 0% 는 결이 캔버스에 붙어 있는 질감 고정, 100% 는 결이 dab 마다 붓과 함께 움직이는 굴리기다. 값 표시에 양 끝 이름을 붙인다.
 */
import { updateStudioBrushDynamicsGrain } from "./studio-brush-dynamics-editor";
import { STUDIO_BRUSH_GRAIN_MOVEMENT_I18N_KO } from "./studio-brush-grain-movement-i18n";
import { CompactRange } from "./StudioBrushCompactRange";

import type { NormalizedStudioBrushDynamicsSettings } from "./studio-brush-dynamics";

import { useT } from "@/shared/lib/i18n";

export function StudioBrushGrainMovementRange({
  settings,
  onSettingsChange,
}: {
  settings: NormalizedStudioBrushDynamicsSettings;
  onSettingsChange: (settings: NormalizedStudioBrushDynamicsSettings) => void;
}) {
  const t = useT();
  const copy = STUDIO_BRUSH_GRAIN_MOVEMENT_I18N_KO;
  const movement = settings.grain.movement ?? 0;
  const percent = Math.round(movement * 100);
  const end = percent <= 0
    ? t("studio.brushGrain.movementTexturized", copy["studio.brushGrain.movementTexturized"])
    : percent >= 100
      ? t("studio.brushGrain.movementRolling", copy["studio.brushGrain.movementRolling"])
      : null;
  return (
    <CompactRange
      label={t("studio.brushGrain.movement", copy["studio.brushGrain.movement"])}
      value={movement}
      min={0}
      max={1}
      step={0.01}
      display={end ? `${percent}% · ${end}` : `${percent}%`}
      onChange={(next) => onSettingsChange(updateStudioBrushDynamicsGrain(settings, { movement: next }))}
    />
  );
}
