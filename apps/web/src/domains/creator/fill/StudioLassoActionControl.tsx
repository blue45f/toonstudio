import { registerI18nLocaleEntries, useT } from "@/shared/lib/i18n";
import type { StudioAdvancedFillSettings } from "../studio-advanced-fill-settings";

registerI18nLocaleEntries("ko", {
  "studio.lassoEraser.action": "캔버스 동작",
  "studio.lassoEraser.tap": "탭 채우기",
  "studio.lassoEraser.fill": "올가미 채우기",
  "studio.lassoEraser.current": "올가미 지우개 · 현재 래스터",
  "studio.lassoEraser.visible": "올가미 지우개 · 편집 가능한 표시 래스터 전체",
  "studio.lassoEraser.stop": "올가미 지우개 종료",
  "studio.lassoEraser.arm": "올가미 지우개 켜기",
  "studio.lassoEraser.guide": "지울 영역을 둘러싸세요. 손을 떼면 적용되며 한 번에 되돌릴 수 있습니다.",
  "studio.lassoEraser.fillGuide": "도구를 켜고 채울 영역을 둘러싸세요.",
  "studio.lassoEraser.selectRaster": "편집할 래스터 레이어를 선택하세요.",
  "studio.lassoEraser.stale": "원고나 레이어가 바뀌어 지우기를 취소했습니다. 다시 둘러싸 주세요.",
  "studio.lassoEraser.noPixels": "둘러싼 영역에 지울 수 있는 래스터 픽셀이 없습니다.",
  "studio.lassoEraser.applied": "둘러싼 영역을 지웠습니다. 한 번에 실행 취소할 수 있습니다.",
  "studio.lassoEraser.failed": "올가미 지우기에 실패했습니다.",
});

registerI18nLocaleEntries("en", {
  "studio.lassoEraser.action": "Canvas action",
  "studio.lassoEraser.tap": "Tap to fill",
  "studio.lassoEraser.fill": "Lasso fill",
  "studio.lassoEraser.current": "Lasso eraser · Current raster",
  "studio.lassoEraser.visible": "Lasso eraser · All visible editable rasters",
  "studio.lassoEraser.stop": "Turn off lasso eraser",
  "studio.lassoEraser.arm": "Turn on lasso eraser",
  "studio.lassoEraser.guide": "Outline the area to erase. Release to apply and undo it in one step.",
  "studio.lassoEraser.fillGuide": "Turn on the tool and outline the area to fill.",
  "studio.lassoEraser.selectRaster": "Select a raster layer to edit.",
  "studio.lassoEraser.stale": "The document or layer has changed. Outline the area again.",
  "studio.lassoEraser.noPixels": "There are no editable raster pixels inside this outline.",
  "studio.lassoEraser.applied": "Erased the outlined area. Undo once to restore it.",
  "studio.lassoEraser.failed": "Lasso erasing failed.",
});

export function StudioLassoActionControl({ settings, disabled, onChange }: {
  settings: StudioAdvancedFillSettings;
  disabled: boolean;
  onChange: (settings: StudioAdvancedFillSettings) => void;
}) {
  const t = useT();
  const selected = settings.lassoFill;
  return (
    <label className="block text-xs font-semibold text-fg-2">
      {t("studio.lassoEraser.action", "캔버스 동작")}
      <select
        value={typeof selected === "boolean" ? (selected ? "fill" : "tap") : selected}
        disabled={disabled}
        className="mt-1 block min-h-11 w-full rounded border border-line bg-card px-2 text-fg focus-visible:outline-accent"
        onChange={(event) => {
          const action = event.currentTarget.value;
          onChange({ ...settings, lassoFill: action === "erase-current" || action === "erase-visible" ? action : action === "fill" });
        }}
      >
        <option value="tap">{t("studio.lassoEraser.tap", "탭 채우기")}</option>
        <option value="fill">{t("studio.lassoEraser.fill", "올가미 채우기")}</option>
        <option value="erase-current">{t("studio.lassoEraser.current", "올가미 지우개 · 현재 래스터")}</option>
        <option value="erase-visible">{t("studio.lassoEraser.visible", "올가미 지우개 · 편집 가능한 표시 래스터 전체")}</option>
      </select>
    </label>
  );
}
