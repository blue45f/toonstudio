import { ChevronDown } from "lucide-react";

import { cx } from "@/shared/lib/cx";
import { translateBilingualValueForActiveLocale } from "@/shared/lib/i18n-bilingual-copy";

import { studioChosenSizeScale, useStudioWorkWidth } from "./chosen-export-size";
import { exportScaleLabel } from "./export-scale-label";
import { EXPORT_SCALES } from "./studio-export";
import { exportMenuText } from "./studio-export-menu-i18n";

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("StudioExportScaleOptions", ko, en);

/** 그림 크기. 작품을 만들 때나 편집기에서 고른 크기를 먼저 보여 주고, 1×·2×·3× 가운데 하나와 같으면 그 단추를 대신한다. */
export function StudioExportScaleOptions({
  canvasWidth, canvasHeight, exportScale, setExportScale, setExportPresetId, locked, describedBy, embedded = false,
}: {
  readonly canvasWidth: number;
  readonly canvasHeight: number;
  readonly exportScale: number;
  readonly setExportScale: (scale: number | null) => void;
  readonly setExportPresetId: (presetId: string | null) => void;
  readonly locked: boolean;
  readonly describedBy?: string;
  readonly embedded?: boolean;
}) {
  const chosenScale = studioChosenSizeScale(useStudioWorkWidth(), canvasWidth);
  const scales = chosenScale === null ? EXPORT_SCALES : [chosenScale, ...EXPORT_SCALES.filter((scale) => scale !== chosenScale)];
  const controls = (
    <fieldset
      className={embedded ? "min-w-0" : "min-w-0 px-2 pb-2"}
      data-studio-export-resolution={embedded ? "true" : undefined}
      disabled={locked}
      aria-describedby={describedBy}
    >
      <legend className={embedded ? "mb-1.5 text-xs font-semibold text-fg-2" : "sr-only"}>
        {exportMenuText("scale")}
      </legend>
      <div className="grid min-w-0 grid-cols-6 gap-1.5">
        {scales.map((scale) => (
          <button
            key={scale}
            type="button"
            disabled={locked}
            onClick={() => { if (!locked) { setExportScale(scale === chosenScale ? null : scale); setExportPresetId(null); } }}
            aria-pressed={exportScale === scale}
            className={cx(
              "min-h-11 min-w-11 rounded-lg border px-2.5 text-xs font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50",
              scale === chosenScale ? "col-span-6 tabular-nums" : scales.length === 3 && chosenScale !== null ? "col-span-3" : "col-span-2",
              exportScale === scale ? "border-accent bg-accent-soft text-fg" : "border-line bg-card text-fg-2 hover:bg-raised",
            )}
          >
            {scale === chosenScale
              ? <>{bi("고른 크기", "Chosen size")} {Math.max(1, Math.round(canvasWidth * scale))}×{Math.max(1, Math.round(canvasHeight * scale))}px</>
              : exportScaleLabel(scale)}
          </button>
        ))}
      </div>
    </fieldset>
  );
  if (embedded) return controls;
  return (
    <details className="studio-export-resolution group mt-2 min-w-0 rounded-lg border border-line" data-studio-export-resolution="true">
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 px-3 py-3 text-xs text-fg-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent [&::-webkit-details-marker]:hidden">
        <span>{bi("이미지 크기 변경", "Change image size")}</span>
        <span className="flex shrink-0 items-center gap-2 font-semibold tabular-nums text-fg">
          {exportScale === chosenScale ? bi("고른 크기", "Chosen size") : exportScaleLabel(exportScale)}
          <ChevronDown size={16} aria-hidden="true" className="group-open:rotate-180 motion-reduce:transition-none" />
        </span>
      </summary>
      {controls}
    </details>
  );
}
