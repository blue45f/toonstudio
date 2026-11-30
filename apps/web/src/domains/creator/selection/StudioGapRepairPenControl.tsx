import { StudioSliderRow, StudioToggleChip } from "../studio-panel-ui";
import { SELECTION_BRUSH_RADIUS_RANGE } from "../studio-selection-tools";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

export function StudioGapRepairPenControl({ active, disabled, radius, onToggle, onRadiusChange }: {
  active: boolean; disabled: boolean; radius: number; onToggle: () => void; onRadiusChange: (px: number) => void;
}) {
  const t = useBilingual("studio.gapRepair");
  return <div className="space-y-1.5">
    <StudioToggleChip active={active} disabled={disabled} onClick={onToggle}
      title={t("선택한 원고의 작은 투명·흰 빈틈 위에 그어 주변색으로 보정합니다.", "Brush over a small transparent or white gap on the selected image to fill it with nearby colors.")}>
      {t("덜 칠한 부분 보정 펜", "Paint gap repair pen")}
    </StudioToggleChip>
    {active ? <StudioSliderRow label={t("보정 펜 반경", "Repair pen radius")}
      {...SELECTION_BRUSH_RADIUS_RANGE} value={radius} onChange={onRadiusChange} disabled={disabled} readout={`${radius}px`} /> : null}
  </div>;
}
