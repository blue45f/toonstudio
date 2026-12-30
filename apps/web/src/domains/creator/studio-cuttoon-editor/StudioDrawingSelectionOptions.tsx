import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { MAGIC_WAND_TOLERANCE_DEFAULT, MAGIC_WAND_TOLERANCE_RANGE } from "../studio-magic-wand";
import { QUICK_SELECTION_TOLERANCE_DEFAULT, QUICK_SELECTION_TOLERANCE_RANGE } from "../studio-quick-selection";
import { SELECTION_BRUSH_RADIUS_DEFAULT, SELECTION_BRUSH_RADIUS_RANGE } from "../studio-selection-tools";
import type { StudioCuttoonEditorViewSession } from "./StudioCuttoonEditorViewSession";

function SelectionRange({ label, value, range, disabled, onChange, unit = "" }: {
  label: string;
  value: number;
  range: { min: number; max: number; step: number };
  disabled: boolean;
  onChange: (value: number) => void;
  unit?: string;
}) {
  return (
    <label className="inline-flex min-h-11 shrink-0 items-center gap-2 text-xs font-medium text-fg">
      {label}
      <input type="range" aria-label={label} aria-valuetext={value + unit}
        {...range} value={value} disabled={disabled}
        onChange={(event) => onChange(event.currentTarget.valueAsNumber)}
        className="h-11 w-28 cursor-pointer accent-[var(--color-accent)] disabled:cursor-wait" />
      <span aria-hidden className="min-w-8 tabular-nums">{value}{unit}</span>
    </label>
  );
}

/** 그림 자체를 바꾸는 명령과 그림 안의 일부를 고르는 도구를 동시에 보여 주지 않는다. */
export default function StudioDrawingSelectionOptions({ session: s }: { session: StudioCuttoonEditorViewSession }) {
  const bt = useBilingual("studio.selectionOptions");
  const wand = s.pixelTool === "wand";
  const quick = s.pixelTool === "quick-select";
  const hint = {
    wand: bt("색을 눌러 이어진 부분을 골라요", "Click a color to select a connected area"),
    "quick-select": bt("원하는 부분을 쓸면 경계를 따라 골라요", "Brush inside an area to follow its edges"),
    brush: bt("고를 부분을 칠하세요", "Paint the area to select"),
    "poly-lasso": bt("점으로 둘러싸고 첫 점을 눌러 닫으세요", "Place points and click the first to finish"),
    lasso: bt("고를 부분을 둘러 그리세요", "Draw around the area to select"),
    ellipse: bt("끌어서 둥글게 고르세요", "Drag to select a rounded area"),
    rect: bt("끌어서 사각형으로 고르세요", "Drag to select a rectangle"),
  };
  if (!s.pixelTool) return null;
  return (
    <div data-studio-selection-options={s.pixelTool} className="flex h-11 w-max min-w-full items-center gap-4 whitespace-nowrap px-2">
      {(wand || quick) && <SelectionRange
        label={bt("허용 오차", "Tolerance")}
        value={wand ? s.wandTolerance ?? MAGIC_WAND_TOLERANCE_DEFAULT : s.quickSelectTolerance ?? QUICK_SELECTION_TOLERANCE_DEFAULT}
        range={wand ? MAGIC_WAND_TOLERANCE_RANGE : QUICK_SELECTION_TOLERANCE_RANGE}
        onChange={wand ? s.setWandTolerance : s.setQuickSelectTolerance}
        disabled={s.pixelBusy}
      />}
      {(quick || s.pixelTool === "brush") && <SelectionRange
        label={bt("반경", "Radius")} value={s.pixelBrushRadius ?? SELECTION_BRUSH_RADIUS_DEFAULT}
        range={SELECTION_BRUSH_RADIUS_RANGE} unit="px" onChange={s.setPixelBrushRadius} disabled={s.pixelBusy}
      />}
      <span className="text-xs text-fg-2">{hint[s.pixelTool]}</span>
    </div>
  );
}
