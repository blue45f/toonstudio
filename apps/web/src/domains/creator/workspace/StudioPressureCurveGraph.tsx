/**
 * Commercial pressure response graph — direct curve manipulation plus a live calibration pad.
 * Existing documents still persist one scalar exponent; this wrapper keeps that public contract
 * while the editor and stylus sampling panel evolve independently.
 */

import { Suspense, useState, type ReactElement } from "react";

import { StudioPressureCalibrationPanel } from "../StudioPressureCalibrationPanel";
import { StudioPressureCurveEditor } from "./StudioPressureCurveEditor";
import { StudioStylusPressurePanel } from "../hardware/StudioStylusPressurePanel";
import { StudioStylusTiltAndMouseSection } from "../brush/StudioStylusTiltAndMouseSection";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import { cn } from "@/shared/lib/utils";

const LazyStudioExtremeInputPipelineSection = lazyRetry(
  () => import("../drawing/offscreen-input-pipeline/StudioInputPipelineSection"),
  "StudioInputPipelineSection",
);

export interface StudioPressureCurveGraphProps {
  pressureCurve: number;
  onPressureCurveChange: (value: number) => void;
  pressureMinSize?: number;
  className?: string;
  density?: "compact" | "touch";
}

export function StudioPressureCurveGraph({
  pressureCurve,
  onPressureCurveChange,
  pressureMinSize = 0,
  className,
  density = "compact",
}: StudioPressureCurveGraphProps): ReactElement {
  const bt = useBilingual("studio.settings.input");
  const [testing, setTesting] = useState(false);
  return (
    <div
      data-studio-pressure-curve-graph="true"
      className={cn(
        "rounded-xl border border-line/70 bg-card/50 p-2.5",
        className
      )}
    >
      <StudioPressureCurveEditor
        pressureCurve={pressureCurve}
        onPressureCurveChange={onPressureCurveChange}
        density={density}
      />
      <StudioPressureCalibrationPanel
        pressureCurve={pressureCurve}
        onPressureCurveChange={onPressureCurveChange}
        pressureMinSize={pressureMinSize}
        density={density}
      />
      <StudioStylusTiltAndMouseSection density={density} />
      <StudioStylusPressurePanel density={density} />
      <p className="mt-1.5 text-xs leading-relaxed text-fg-3">
        {bt("가로는 입력 필압, 세로는 획의 굵기와 농도예요. 시험선은 원고에 남지 않아요.", "Across is pen pressure, up is stroke width and density. Test strokes are not added to your page.")}
      </p>
      {/* 엔진을 만드는 사람이 쓰는 시험판이다. 열 때만 불러와서 필압을 맞추는 동안 작업자와 저장소를 쓰지 않는다. */}
      <details className="mt-2 border-t border-line/45 pt-2" onToggle={(event) => setTesting(event.currentTarget.open)}>
        <summary className="flex min-h-11 cursor-pointer items-center text-xs font-semibold text-fg-3 hover:text-fg-2">
          {bt("개발자용 시험 캔버스", "Developer test canvas")}
        </summary>
        <p className="text-xs leading-relaxed text-fg-3">
          {bt("그리기 엔진을 원고와 따로 시험하는 곳이에요. 여기에 그은 선은 원고에는 남지 않아요.", "This tests the drawing engine separately from your page. Strokes made here are not added to your page.")}
        </p>
        {testing ? (
          <Suspense fallback={null}>
            <LazyStudioExtremeInputPipelineSection density={density} />
          </Suspense>
        ) : null}
      </details>
    </div>
  );
}
