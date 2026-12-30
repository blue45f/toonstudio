import { Plus, RotateCcw, Trash2 } from "lucide-react";
import {
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactElement,
} from "react";

import {
  STUDIO_PRESSURE_CURVE_MAX_INTERIOR_POINTS,
  addStudioPressureCurvePoint,
  moveStudioPressureCurvePoint,
  normalizeStudioPressureCurvePoints,
  removeStudioPressureCurvePoint,
  toggleStudioPressureCurveCorner,
  studioPressureCurvePreset,
  studioPressureCurveToProfile,
  type StudioPressureCurvePoint as SplineControlPoint,
  type StudioPressureCurvePresetId as SplinePresetId,
} from "../brush/studio-pressure-curve-editor";
import {
  DEFAULT_STUDIO_STYLUS_PRESSURE_PROFILE,
  studioStylusPressureProfileMap,
} from "../brush/studio-stylus-pressure-profile";
import {
  getStudioStylusPressureProfileSnapshot,
  setStudioStylusPressureProfile,
  subscribeStudioStylusPressureProfile,
} from "../brush/studio-stylus-pressure-profile-store";
import {
  PRESSURE_CURVE_PRESETS,
  evaluateEffectivePressure,
  evaluatePressureCurve,
  type PressureCurvePresetId,
} from "../drawing/studio-pressure-curve-and-colordrop";
import {
  BRUSH_PRESSURE_CURVE_PRESETS,
  type BrushPressureCurvePresetId,
} from "../brush/brush";
import { StudioPressureCurveGlyph } from "../studio-creative-visuals";
import { STUDIO_FOCUS_RING } from "../studio-panel-ui";
import {
  studioPressureCurveExponentForPoint,
  studioPressureCurveHandlePoint,
  studioPressureCurveMap,
  studioPressureCurvePathD,
  studioPressureCurveSliderMeta,
} from "./pressure-curve-graph";

import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

const CHART_W = 160;
const CHART_H = 88;

const SPLINE_PRESET_BUTTONS: readonly {
  readonly id: SplinePresetId;
  readonly label: readonly [ko: string, en: string];
}[] = [
  { id: "s-curve", label: ["S-커브", "S curve"] },
  { id: "inking", label: ["웹툰 잉킹", "Webtoon inking"] },
] as const;

const BEZIER_OVERRIDE_BUTTONS: readonly {
  readonly id: PressureCurvePresetId;
  readonly label: readonly [ko: string, en: string];
}[] = [
  { id: "linear", label: ["선형", "Linear"] },
  { id: "soft-ink", label: ["부드러운 잉크", "Soft ink"] },
  { id: "firm-gpen", label: ["단단한 G펜", "Firm G-pen"] },
  { id: "expressive-brush", label: ["강약 붓", "Expressive brush"] },
] as const;

/** 브러시 필압 프리셋(brush.ts)의 영어 이름. */
const BRUSH_PRESET_EN: Readonly<Record<BrushPressureCurvePresetId, string>> = { soft: "Sensitive", linear: "Default", firm: "Firm" };

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}

function pressurePercent(value: number): string {
  return `${Math.round(clamp(value, 0, 1) * 100)}%`;
}

/** SVG가 가운데 맞춤으로 그려질 때 양옆이나 위아래 여백은 필압에 포함하지 않는다. */
function chartPoint(svg: SVGSVGElement, clientX: number, clientY: number) {
  const rect = svg.getBoundingClientRect();
  const scale = Math.min(rect.width / CHART_W, rect.height / CHART_H);
  if (!(scale > 0)) return null;
  const matrix = svg.getScreenCTM?.();
  const point = matrix
    ? new DOMPoint(clientX, clientY).matrixTransform(matrix.inverse())
    : {
        x: CHART_W / 2 + (clientX - rect.left - rect.width / 2) / scale,
        y: CHART_H / 2 + (clientY - rect.top - rect.height / 2) / scale,
      };
  if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) return null;
  return { input: clamp(point.x / CHART_W, 0, 1), output: 1 - clamp(point.y / CHART_H, 0, 1) };
}

function curvePathD(samples: number, mapPressure: (x: number) => number): string {
  const parts: string[] = [];
  for (let index = 0; index < samples; index += 1) {
    const x = index / (samples - 1);
    const y = mapPressure(x);
    const sx = x * CHART_W;
    const sy = (1 - y) * CHART_H;
    parts.push(`${index === 0 ? "M" : "L"}${sx.toFixed(2)} ${sy.toFixed(2)}`);
  }
  return parts.join(" ");
}

const EXTRA_PRESETS = [
  ...SPLINE_PRESET_BUTTONS.map((preset) => {
    const points = studioPressureCurvePreset(preset.id);
    const mid = studioStylusPressureProfileMap(0.5, studioPressureCurveToProfile(points));
    return { ...preset, kind: "spline", points, exponent: studioPressureCurveExponentForPoint(0.5, mid) } as const;
  }),
  ...BEZIER_OVERRIDE_BUTTONS.map((preset) => {
    const curve = PRESSURE_CURVE_PRESETS[preset.id];
    const points = normalizeStudioPressureCurvePoints([0.25, 0.5, 0.75].map((input) => ({
      input, output: evaluatePressureCurve(input, curve),
    })));
    const exponent = studioPressureCurveExponentForPoint(0.5, evaluatePressureCurve(0.5, curve));
    return { ...preset, kind: "bezier", points, exponent } as const;
  }),
];

export interface StudioPressureCurveEditorProps {
  readonly pressureCurve: number;
  readonly onPressureCurveChange: (value: number) => void;
  readonly density: "compact" | "touch";
}

export function StudioPressureCurveEditor({
  pressureCurve,
  onPressureCurveChange,
  density,
}: StudioPressureCurveEditorProps): ReactElement {
  const bt = useBilingual("studio.pressureSettings");
  const say = (ko: string, en: string, values: Readonly<Record<string, string | number>>) => formatI18nTemplate(bt(ko, en), values);
  const stylusProfile = useSyncExternalStore(
    subscribeStudioStylusPressureProfile,
    getStudioStylusPressureProfileSnapshot,
    () => DEFAULT_STUDIO_STYLUS_PRESSURE_PROFILE,
  );
  const [selectedPoint, setSelectedPoint] = useState<SplineControlPoint | null>(null);
  const scalarPathD = studioPressureCurvePathD(pressureCurve, CHART_W, CHART_H, 28);
  const slider = studioPressureCurveSliderMeta(pressureCurve);
  const handle = studioPressureCurveHandlePoint(pressureCurve);
  const handleOutputMinimum = studioPressureCurveMap(handle.x, slider.max);
  const handleOutputMaximum = studioPressureCurveMap(handle.x, slider.min);
  const touch = density === "touch";

  const curvePointerIdRef = useRef<number | null>(null);
  const splinePointerIdRef = useRef<number | null>(null);
  const splineDragIndexRef = useRef<number | null>(null);

  const activePoints = stylusProfile.points;
  const interiorCount = activePoints.length - 2;
  // 다른 필압 패널이 곡선을 교체해도 같은 번호의 새 점을 잘못 편집하지 않는다.
  const index = selectedPoint ? activePoints.indexOf(selectedPoint) : -1;
  const selectedSplineIndex = index > 0 && index <= interiorCount ? index : null;
  const matchesPreset = (points: readonly SplineControlPoint[], exponent: number) =>
    stylusProfile.enabled && pressureCurve === exponent && points.length === activePoints.length &&
    points.every(({ input, output, corner }, i) => {
      const point = activePoints[i];
      return point?.input === input && point.output === output && point.corner === corner;
    });
  const activePreset = EXTRA_PRESETS.find(({ points, exponent }) => matchesPreset(points, exponent));
  const guide = activePreset?.kind === "bezier" && activePreset.id !== "linear" ? activePreset.id : null;
  const activePathD = useMemo(() => {
    if (interiorCount === 0) return scalarPathD;
    const profile = studioPressureCurveToProfile(activePoints);
    return curvePathD(36, (x) => studioStylusPressureProfileMap(x, profile));
  }, [activePoints, scalarPathD, interiorCount]);
  const bezierGuidePathD = useMemo(
    () => guide ? curvePathD(32, (x) => evaluateEffectivePressure(x, PRESSURE_CURVE_PRESETS.linear, PRESSURE_CURVE_PRESETS[guide])) : null,
    [guide],
  );

  /** 고친 점을 이 기기의 필압에 바로 쓴다. 획에는 필압이 한 줄만 남으므로 곡선도 하나다. */
  const commitPoints = (nextPoints: readonly SplineControlPoint[], selectedIndex?: number): void => {
    const profile = setStudioStylusPressureProfile(studioPressureCurveToProfile(nextPoints, stylusProfile));
    setSelectedPoint(selectedIndex === undefined ? null : profile.points[selectedIndex] ?? null);
  };

  const setCurveFromPointer = (event: ReactPointerEvent<SVGCircleElement>): void => {
    const svg = event.currentTarget.ownerSVGElement;
    if (!svg) return;
    const point = chartPoint(svg, event.clientX, event.clientY);
    if (point) onPressureCurveChange(studioPressureCurveExponentForPoint(handle.x, point.output));
  };

  const onCurvePointerDown = (event: ReactPointerEvent<SVGCircleElement>): void => {
    if (event.button !== 0 && event.button !== -1) return;
    event.preventDefault();
    event.stopPropagation();
    curvePointerIdRef.current = event.pointerId;
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Embedded webviews can expose pointer capture methods that still throw.
    }
    setCurveFromPointer(event);
  };

  const onCurvePointerMove = (event: ReactPointerEvent<SVGCircleElement>): void => {
    if (curvePointerIdRef.current !== event.pointerId) return;
    event.preventDefault();
    setCurveFromPointer(event);
  };

  const finishCurvePointer = (event: ReactPointerEvent<SVGCircleElement>): void => {
    if (curvePointerIdRef.current !== event.pointerId) return;
    setCurveFromPointer(event);
    curvePointerIdRef.current = null;
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      // Capture may already have been released by the browser.
    }
  };

  const cancelCurvePointer = (event: ReactPointerEvent<SVGCircleElement>): void => {
    if (curvePointerIdRef.current !== event.pointerId) return;
    curvePointerIdRef.current = null;
  };

  const onCurveKeyDown = (event: KeyboardEvent<SVGCircleElement>): void => {
    let nextExponent: number | null = null;
    // The direct handle represents output, not gamma: Up/Right increases visible output and
    // therefore lowers the exponent. Home/End retain standard slider min/max semantics.
    if (event.key === "ArrowLeft" || event.key === "ArrowDown") {
      nextExponent = slider.value + slider.step;
    } else if (event.key === "ArrowRight" || event.key === "ArrowUp") {
      nextExponent = slider.value - slider.step;
    } else if (event.key === "Home") {
      nextExponent = slider.max;
    } else if (event.key === "End") {
      nextExponent = slider.min;
    }
    if (nextExponent === null) return;
    event.preventDefault();
    onPressureCurveChange(clamp(nextExponent, slider.min, slider.max));
  };

  const addPoint = (input: number, output: number): void => {
    const result = addStudioPressureCurvePoint(activePoints, input, output);
    if (!result.applied) return;
    const inserted = result.points.findIndex((point) => point.input === input);
    commitPoints(result.points, inserted);
  };

  const handleSvgDoubleClick = (event: ReactMouseEvent<SVGSVGElement>): void => {
    const point = chartPoint(event.currentTarget, event.clientX, event.clientY);
    if (point) addPoint(point.input, point.output);
  };

  const handleAddInteriorPoint = (): void => {
    if (interiorCount >= STUDIO_PRESSURE_CURVE_MAX_INTERIOR_POINTS) return;
    // 이웃한 점 사이가 가장 넓은 곳에 새 점을 넣는다.
    let bestGap = 0;
    let bestInput = 0.5;
    let bestOutput = studioPressureCurveMap(0.5, pressureCurve);
    for (let index = 0; index < activePoints.length - 1; index += 1) {
      const left = activePoints[index];
      const right = activePoints[index + 1];
      if (!left || !right) continue;
      const gap = right.input - left.input;
      if (gap > bestGap) {
        bestGap = gap;
        bestInput = (left.input + right.input) * 0.5;
        bestOutput = (left.output + right.output) * 0.5;
      }
    }
    addPoint(bestInput, bestOutput);
  };

  const handleToggleSelectedCorner = (): void => {
    if (selectedSplineIndex === null) return;
    const result = toggleStudioPressureCurveCorner(activePoints, selectedSplineIndex);
    if (result.applied) commitPoints(result.points, selectedSplineIndex);
  };

  const removePoint = (pointIndex: number | null): void => {
    if (pointIndex === null) return;
    const result = removeStudioPressureCurvePoint(activePoints, pointIndex);
    if (result.applied) commitPoints(result.points);
  };

  const moveSplineFromPointer = (
    pointIndex: number,
    clientX: number,
    clientY: number,
    svg: SVGSVGElement,
  ): void => {
    const point = chartPoint(svg, clientX, clientY);
    if (!point) return;
    const moved = moveStudioPressureCurvePoint(activePoints, pointIndex, point.input, point.output);
    if (moved.applied) commitPoints(moved.points, pointIndex);
  };

  const onSplinePointPointerDown = (
    event: ReactPointerEvent<SVGCircleElement>,
    pointIndex: number,
  ): void => {
    if (event.button !== 0 && event.button !== -1) return;
    event.preventDefault();
    event.stopPropagation();
    splinePointerIdRef.current = event.pointerId;
    splineDragIndexRef.current = pointIndex;
    setSelectedPoint(activePoints[pointIndex] ?? null);
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // jsdom / webview fallback
    }
  };

  const onSplinePointPointerMove = (event: ReactPointerEvent<SVGCircleElement>): void => {
    if (splinePointerIdRef.current !== event.pointerId) return;
    const idx = splineDragIndexRef.current;
    const svg = event.currentTarget.ownerSVGElement;
    if (idx === null || idx !== selectedSplineIndex || !svg) return;
    event.preventDefault();
    moveSplineFromPointer(idx, event.clientX, event.clientY, svg);
  };

  const finishSplinePointPointer = (event: ReactPointerEvent<SVGCircleElement>): void => {
    if (splinePointerIdRef.current !== event.pointerId) return;
    splinePointerIdRef.current = null;
    splineDragIndexRef.current = null;
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      // ignore
    }
  };

  const onSplinePointKeyDown = (
    event: KeyboardEvent<SVGCircleElement>,
    pointIndex: number,
  ): void => {
    const point = activePoints[pointIndex];
    if (!point) return;
    if (event.key === "Delete" || event.key === "Backspace") {
      event.preventDefault();
      removePoint(pointIndex);
      return;
    }
    const step = event.shiftKey ? 0.05 : 0.02;
    let nextInput = point.input;
    let nextOutput = point.output;
    if (event.key === "ArrowLeft") nextInput -= step;
    else if (event.key === "ArrowRight") nextInput += step;
    else if (event.key === "ArrowUp") nextOutput += step;
    else if (event.key === "ArrowDown") nextOutput -= step;
    else return;
    event.preventDefault();
    const moved = moveStudioPressureCurvePoint(activePoints, pointIndex, nextInput, nextOutput);
    if (moved.applied) commitPoints(moved.points, pointIndex);
  };

  const applyPreset = (points: readonly SplineControlPoint[], exponent: number): void => {
    curvePointerIdRef.current = null;
    splinePointerIdRef.current = null;
    splineDragIndexRef.current = null;
    commitPoints(points);
    onPressureCurveChange(exponent);
  };

  return (
    <>
      <div className="mb-2 flex items-center justify-between gap-2">
        <p className="text-sm font-bold text-fg">{bt("필압 곡선", "Pressure curve")}</p>
        <span className="tabular-nums text-xs font-semibold text-fg-3">
          {say("점 {count}/{max}", "Points {count}/{max}", { count: interiorCount, max: STUDIO_PRESSURE_CURVE_MAX_INTERIOR_POINTS })}
        </span>
      </div>

      <svg
        aria-label={bt("필압 곡선 직접 편집", "Edit the pressure curve")}
        width="100%"
        viewBox={`0 0 ${CHART_W} ${CHART_H}`}
        className="mb-2 block h-auto max-h-32 w-full touch-none select-none rounded-lg border border-line/60 bg-canvas/70"
        data-studio-pressure-curve-chart="true"
        onDoubleClick={handleSvgDoubleClick}
      >
        <path
          d={`M0 ${CHART_H} H${CHART_W} M0 0 V${CHART_H}`}
          fill="none"
          stroke="var(--color-line)"
          strokeOpacity={0.75}
          strokeWidth={1}
        />
        <path
          d={`M0 ${CHART_H / 2} H${CHART_W} M${CHART_W / 2} 0 V${CHART_H}`}
          fill="none"
          stroke="var(--color-line)"
          strokeOpacity={0.45}
          strokeWidth={0.75}
          strokeDasharray="3 3"
        />
        <path
          d={`M0 ${CHART_H} L${CHART_W} 0`}
          fill="none"
          stroke="var(--color-fg-3)"
          strokeOpacity={0.35}
          strokeWidth={1}
          strokeDasharray="2 3"
        />
        {bezierGuidePathD ? (
          <path
            data-studio-pressure-bezier-guide={guide}
            d={bezierGuidePathD}
            fill="none"
            stroke="var(--color-cool)"
            strokeOpacity={0.65}
            strokeWidth={1.3}
            strokeDasharray="3 2"
            pointerEvents="none"
          />
        ) : null}
        <path
          d={activePathD}
          fill="none"
          stroke="var(--color-accent)"
          strokeWidth={2.2}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <line
          x1={handle.x * CHART_W}
          y1={CHART_H}
          x2={handle.x * CHART_W}
          y2={(1 - handle.y) * CHART_H}
          stroke="var(--color-accent)"
          strokeOpacity={0.35}
          strokeWidth={0.8}
          strokeDasharray="2 2"
          pointerEvents="none"
        />
        {/* 기존 스칼라 감마 직접 조작 핸들 (하위 호환 계약 유지) */}
        <circle
          cx={handle.x * CHART_W}
          cy={(1 - handle.y) * CHART_H}
          r={touch ? 18 : 14}
          fill="transparent"
          stroke="transparent"
          role="slider"
          tabIndex={0}
          aria-label={bt("필압 곡선 제어점", "Pressure curve handle")}
          aria-orientation="vertical"
          aria-valuemin={Math.round(handleOutputMinimum * 100)}
          aria-valuemax={Math.round(handleOutputMaximum * 100)}
          aria-valuenow={Math.round(handle.y * 100)}
          aria-valuetext={say("중간 필압 출력 {output} · 감마 {gamma}", "Middle pressure gives {output} · gamma {gamma}", { output: pressurePercent(handle.y), gamma: slider.value.toFixed(2) })}
          aria-keyshortcuts="ArrowLeft ArrowRight ArrowUp ArrowDown Home End"
          data-studio-pressure-curve-handle="true"
          className="cursor-ns-resize outline-none focus-visible:stroke-2 focus-visible:stroke-accent"
          onPointerDown={onCurvePointerDown}
          onPointerMove={onCurvePointerMove}
          onPointerUp={finishCurvePointer}
          onPointerCancel={cancelCurvePointer}
          onKeyDown={onCurveKeyDown}
        />
        <circle
          cx={handle.x * CHART_W}
          cy={(1 - handle.y) * CHART_H}
          r={4.5}
          fill="var(--color-accent)"
          stroke="var(--color-card)"
          strokeWidth={1.5}
          pointerEvents="none"
          aria-hidden="true"
        />
        {/* 6점 단조 스플라인 내부 제어점 핸들 */}
        {activePoints.slice(1, -1).map((point, offset) => {
          const pointIndex = offset + 1;
          const selected = selectedSplineIndex === pointIndex;
          const cx = point.input * CHART_W;
          const cy = (1 - point.output) * CHART_H;
          return (
            <g key={`spline-${pointIndex}`}>
              <circle
                cx={cx}
                cy={cy}
                r={touch ? 14 : 11}
                fill="transparent"
                stroke="transparent"
                role="slider"
                tabIndex={0}
                aria-label={say("스플라인 제어점 {index}", "Curve point {index}", { index: pointIndex })}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(point.output * 100)}
                aria-valuetext={say("입력 {input}, 출력 {output}", "Input {input}, output {output}", { input: pressurePercent(point.input), output: pressurePercent(point.output) })}
                data-studio-spline-point-index={pointIndex}
                className="cursor-grab outline-none focus-visible:stroke-2 focus-visible:stroke-accent"
                onFocus={() => setSelectedPoint(point)}
                onPointerDown={(event) => onSplinePointPointerDown(event, pointIndex)}
                onPointerMove={onSplinePointPointerMove}
                onPointerUp={finishSplinePointPointer}
                onPointerCancel={finishSplinePointPointer}
                onKeyDown={(event) => onSplinePointKeyDown(event, pointIndex)}
              />
              <circle
                cx={cx}
                cy={cy}
                r={selected ? 5 : 3.8}
                fill={selected ? "var(--color-accent)" : "var(--color-card)"}
                stroke="var(--color-accent)"
                strokeWidth={selected ? 2 : 1.5}
                pointerEvents="none"
                aria-hidden="true"
              />
            </g>
          );
        })}
      </svg>

      <p className="mb-2 select-none text-xs leading-relaxed text-fg-2">
        {touch ? bt("점을 끌어 필압을 바꿔요. 두 번 탭하면 점이 생겨요.", "Drag to adjust pressure. Double-tap to add a point.")
          : bt("두 번 클릭해 점을 추가하고 끌어서 조절하세요. Delete 키로 점을 지워요.", "Double-click to add a point, drag to adjust, or press Delete to remove it.")}
      </p>

      {/* 멀티포인트 스플라인 제어 액션 바 */}
      <div className="mb-2 grid grid-cols-2 gap-1 sm:grid-cols-4">
        <button
          type="button"
          data-testid="studio-pressure-add-point"
          aria-label={bt("스플라인 제어점 추가", "Add point to the curve")}
          disabled={interiorCount >= STUDIO_PRESSURE_CURVE_MAX_INTERIOR_POINTS}
          onClick={handleAddInteriorPoint}
          className={cn(
            "inline-flex min-h-11 flex-1 items-center justify-center gap-1 rounded-lg border border-line bg-card px-2.5 text-xs font-semibold text-fg-2 transition-colors hover:bg-raised disabled:cursor-not-allowed disabled:opacity-45",
            STUDIO_FOCUS_RING,
          )}
        >
          <Plus size={13} aria-hidden />
          {bt("점 추가", "Add point")}
        </button>
        <button
          type="button"
          data-testid="studio-pressure-remove-point"
          aria-label={bt("선택한 스플라인 제어점 삭제", "Delete selected point")}
          disabled={selectedSplineIndex === null}
          onClick={() => removePoint(selectedSplineIndex)}
          className={cn(
            "inline-flex min-h-11 items-center justify-center gap-1 rounded-lg border border-line bg-card px-2.5 text-xs font-semibold text-fg-2 transition-colors hover:bg-raised disabled:cursor-not-allowed disabled:opacity-45",
            STUDIO_FOCUS_RING,
          )}
        >
          <Trash2 size={13} aria-hidden />
          {bt("점 삭제", "Delete")}
        </button>
        <button
          type="button"
          data-testid="studio-pressure-corner-point"
          aria-label={bt("선택한 점을 각지게", "Corner at the selected point")}
          aria-pressed={selectedSplineIndex !== null && activePoints[selectedSplineIndex]?.corner === true}
          disabled={selectedSplineIndex === null}
          onClick={handleToggleSelectedCorner}
          className={cn(
            "inline-flex min-h-11 items-center justify-center gap-1 rounded-lg border border-line bg-card px-2.5 text-xs font-semibold text-fg-2 transition-colors hover:bg-raised disabled:cursor-not-allowed disabled:opacity-45",
            "aria-pressed:border-accent aria-pressed:bg-accent-soft aria-pressed:text-fg",
            STUDIO_FOCUS_RING,
          )}
        >
          {bt("각진 점", "Corner")}
        </button>
        <button
          type="button"
          data-testid="studio-pressure-reset-curve"
          aria-label={bt("필압 곡선 초기화", "Reset this curve")}
          onClick={() => applyPreset(studioPressureCurvePreset("linear"), 1)}
          className={cn(
            "inline-flex min-h-11 items-center justify-center gap-1 rounded-lg border border-line bg-card px-2.5 text-xs font-semibold text-fg-2 transition-colors hover:bg-raised",
            STUDIO_FOCUS_RING,
          )}
        >
          <RotateCcw size={13} aria-hidden />
          {bt("초기화", "Reset")}
        </button>
      </div>

      {/* 기존 3종 필압 프리셋 (soft / linear / firm) */}
      <div className="mb-2 flex items-center gap-1" role="group" aria-label={bt("필압 프리셋", "Pressure presets")}>
        {BRUSH_PRESSURE_CURVE_PRESETS.map((preset) => {
          const points = studioPressureCurvePreset(preset.id);
          const active = matchesPreset(points, preset.exponent);
          const name = bt(preset.label, BRUSH_PRESET_EN[preset.id]);
          return (
            <button
              key={preset.id}
              type="button"
              title={name}
              aria-label={name}
              aria-pressed={active}
              onClick={() => applyPreset(points, preset.exponent)}
              className={cn(
                "inline-flex min-h-11 flex-1 items-center justify-center gap-1 rounded-lg border px-2 text-xs font-bold transition-colors",
                STUDIO_FOCUS_RING,
                active
                  ? "border-accent/55 bg-accent-soft text-accent"
                  : "border-line/70 bg-canvas/40 text-fg-3 hover:bg-raised hover:text-fg",
              )}
            >
              <StudioPressureCurveGlyph curve={preset.id} />
              <span>{name}</span>
            </button>
          );
        })}
      </div>

      {/* 단조 스플라인 & 베지어 웹툰 프리셋 */}
      <div className="mb-2 grid grid-cols-3 gap-1 break-keep" role="group" aria-label={bt("스플라인 및 웹툰 필압 프리셋", "More pressure presets")}>
        {EXTRA_PRESETS.map((preset) => {
          const active = activePreset === preset;
          return (
            <button
              key={preset.id}
              type="button"
              data-spline-preset={preset.kind === "spline" ? preset.id : undefined}
              data-bezier-preset={preset.kind === "bezier" ? preset.id : undefined}
              aria-pressed={active}
              onClick={() => applyPreset(preset.points, preset.exponent)}
              className={cn(
                "min-h-11 flex-1 rounded-lg border px-2 text-xs font-semibold transition-colors",
                STUDIO_FOCUS_RING,
                active
                  ? "border-accent bg-accent-soft text-accent"
                  : "border-line bg-card/60 text-fg-2 hover:border-accent/45 hover:bg-raised",
              )}
            >
              {bt(preset.label[0], preset.label[1])}
            </button>
          );
        })}
      </div>

      <label className="flex min-h-11 items-center gap-2 text-fg-3">
        <span className="shrink-0 text-xs font-medium text-fg-2">{bt("필압 강도", "Pressure")}</span>
        <input
          type="range"
          min={slider.min}
          max={slider.max}
          step={slider.step}
          value={slider.value}
          onChange={(event) => onPressureCurveChange(Number(event.target.value))}
          aria-valuetext={say("감마 {gamma}", "Gamma {gamma}", { gamma: slider.value.toFixed(2) })}
          aria-label={bt("필압 반응 강도", "Pressure response")}
          className={cn("min-h-11 min-w-0 flex-1 cursor-pointer accent-accent", STUDIO_FOCUS_RING)}
        />
        <span className="text-xs font-semibold tabular-nums text-fg">{slider.value.toFixed(2)}</span>
      </label>
    </>
  );
}
