import type {
  KeyboardEvent as ReactKeyboardEvent,
  MouseEvent as ReactMouseEvent,
  PointerEvent as ReactPointerEvent,
  ReactElement,
} from "react";

import type { StudioStylusPressureProfile } from "../brush/studio-stylus-pressure-profile";
import { CURVE_H, CURVE_PAD, CURVE_W, graphX, graphY, pressurePercent, profilePointRawInput } from "./stylus-pressure-curve-model";

import { cn } from "@/shared/lib/utils";

export interface StylusPressureCurvePreviewProps {
  readonly profile: StudioStylusPressureProfile;
  readonly curvePath: string;
  readonly selectedPointIndex: number | null;
  readonly touch: boolean;
  readonly ariaLabel: string;
  readonly onSelectPoint: (index: number) => void;
  readonly onAddCurvePoint: (event: ReactMouseEvent<SVGSVGElement>) => void;
  readonly onCurvePointPointerDown: (event: ReactPointerEvent<SVGGElement>, index: number) => void;
  readonly onCurvePointerMove: (event: ReactPointerEvent<SVGSVGElement>) => void;
  readonly onFinishCurvePointer: (event: ReactPointerEvent<SVGSVGElement>) => void;
  readonly onPointKeyDown: (event: ReactKeyboardEvent<SVGGElement>, index: number) => void;
  readonly say: (ko: string, en: string, values: Readonly<Record<string, string | number>>) => string;
}

export function StylusPressureCurvePreview({
  profile,
  curvePath,
  selectedPointIndex,
  touch,
  ariaLabel,
  onSelectPoint,
  onAddCurvePoint,
  onCurvePointPointerDown,
  onCurvePointerMove,
  onFinishCurvePointer,
  onPointKeyDown,
  say,
}: StylusPressureCurvePreviewProps): ReactElement {
  return (
    <svg
      role="group"
      aria-label={ariaLabel}
      viewBox={`0 0 ${CURVE_W} ${CURVE_H}`}
      data-studio-stylus-pressure-curve="true"
      className={cn(
        "mt-2 block w-full touch-none select-none rounded-md border border-line/45 bg-card/65 text-accent",
        touch ? "h-40" : "h-32",
      )}
      onDoubleClick={onAddCurvePoint}
      onPointerMove={onCurvePointerMove}
      onPointerUp={onFinishCurvePointer}
      onPointerCancel={onFinishCurvePointer}
    >
      {[0.25, 0.5, 0.75].map((ratio) => (
        <g key={ratio} aria-hidden="true" className="text-fg-3">
          <line
            x1={graphX(ratio)}
            x2={graphX(ratio)}
            y1={CURVE_PAD}
            y2={CURVE_H - CURVE_PAD}
            stroke="currentColor"
            strokeOpacity={0.13}
            strokeDasharray="3 4"
          />
          <line
            x1={CURVE_PAD}
            x2={CURVE_W - CURVE_PAD}
            y1={graphY(ratio)}
            y2={graphY(ratio)}
            stroke="currentColor"
            strokeOpacity={0.13}
            strokeDasharray="3 4"
          />
        </g>
      ))}
      <line
        x1={graphX(profile.deadZone)}
        x2={graphX(profile.deadZone)}
        y1={CURVE_PAD}
        y2={CURVE_H - CURVE_PAD}
        stroke="currentColor"
        strokeOpacity={0.32}
        strokeDasharray="2 3"
        aria-hidden="true"
      />
      <line
        x1={graphX(profile.saturation)}
        x2={graphX(profile.saturation)}
        y1={CURVE_PAD}
        y2={CURVE_H - CURVE_PAD}
        stroke="currentColor"
        strokeOpacity={0.32}
        strokeDasharray="2 3"
        aria-hidden="true"
      />
      <path
        d={curvePath}
        fill="none"
        stroke="currentColor"
        strokeWidth={2.4}
        strokeLinecap="round"
        aria-hidden="true"
      />
      {profile.points.map((point, index) => {
        const endpoint = index === 0 || index === profile.points.length - 1;
        const selected = selectedPointIndex === index;
        const rawInput = profilePointRawInput(profile, point);
        return (
          <g
            key={`${index}-${point.input.toFixed(4)}-${point.output.toFixed(4)}`}
            role={endpoint ? undefined : "slider"}
            tabIndex={endpoint ? -1 : 0}
            aria-label={endpoint ? undefined : say("장치 필압 제어점 {index}", "Device curve point {index}", { index })}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(point.output * 100)}
            aria-valuetext={say("입력 {input}, 출력 {output}", "Input {input}, output {output}", { input: pressurePercent(rawInput), output: pressurePercent(point.output) })}
            data-studio-stylus-pressure-point={endpoint ? "endpoint" : "control"}
            onFocus={() => !endpoint && onSelectPoint(index)}
            onPointerDown={(event) => onCurvePointPointerDown(event, index)}
            onKeyDown={(event) => onPointKeyDown(event, index)}
            className={endpoint ? "pointer-events-none" : "cursor-grab outline-none"}
          >
            <circle
              cx={graphX(rawInput)}
              cy={graphY(point.output)}
              r={selected ? 6 : endpoint ? 3.5 : 4.8}
              fill={selected ? "currentColor" : "var(--color-card, currentColor)"}
              stroke="currentColor"
              strokeWidth={selected ? 2.5 : 2}
            />
          </g>
        );
      })}
    </svg>
  );
}
