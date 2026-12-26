import { useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type ReactElement } from "react";
import { StylusPressureZonesSvg } from "../components/StudioWorkflowVisualDiagrams";
import { DEFAULT_STUDIO_PEN_BUTTON_POLICY } from "../brush/studio-pen-button-policy";
import { getStudioPenButtonPolicySnapshot, setStudioPenButtonPolicy, subscribeStudioPenButtonPolicy } from "../brush/studio-pen-button-policy-store";

import {
  DEFAULT_STUDIO_STYLUS_PRESSURE_PROFILE,
  STUDIO_STYLUS_PRESSURE_PROFILE_POINT_LIMIT,
  fitStudioStylusPressureProfile,
  normalizeStudioStylusPressureProfile,
  studioStylusPressurePreset,
} from "../brush/studio-stylus-pressure-profile";
import {
  getStudioStylusPressureProfileSnapshot,
  resetStudioStylusPressureProfile,
  setStudioStylusPressureProfile,
  subscribeStudioStylusPressureProfile,
} from "../brush/studio-stylus-pressure-profile-store";
import { StylusPressureCurvePreview } from "./StylusPressureCurvePreview";
import {
  EMPTY_INPUT_HEALTH,
  MIN_POINT_GAP,
  PRESETS,
  TEST_H,
  TEST_POINT_LIMIT,
  TEST_W,
  averageDeliveryDelay,
  clamp,
  clamp01,
  healthGrade,
  normalizedTestPoint,
  pressurePercent,
  profileCurvePath,
  profileWithPoint,
  removeProfilePoint,
  safeCoalescedPointerEvents,
  type InputHealth,
  type TestPoint,
} from "./stylus-pressure-curve-model";

import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

export interface StudioStylusPressurePanelProps {
  readonly density?: "compact" | "touch";
}

export function StudioStylusPressurePanel({
  density = "compact",
}: StudioStylusPressurePanelProps): ReactElement {
  const bt = useBilingual("studio.pressureSettings");
  const say = (ko: string, en: string, values: Readonly<Record<string, string | number>>) => formatI18nTemplate(bt(ko, en), values);
  const touch = density === "touch";
  const profile = useSyncExternalStore(
    subscribeStudioStylusPressureProfile,
    getStudioStylusPressureProfileSnapshot,
    () => DEFAULT_STUDIO_STYLUS_PRESSURE_PROFILE,
  );
  const penButtonPolicy = useSyncExternalStore(
    subscribeStudioPenButtonPolicy,
    getStudioPenButtonPolicySnapshot,
    () => DEFAULT_STUDIO_PEN_BUTTON_POLICY,
  );
  const [selectedPointIndex, setSelectedPointIndex] = useState<number | null>(null);
  const [testPoints, setTestPoints] = useState<readonly TestPoint[]>([]);
  const [inputHealth, setInputHealth] = useState<InputHealth>(EMPTY_INPUT_HEALTH);
  const curvePointerIdRef = useRef<number | null>(null);
  const curvePointIndexRef = useRef<number | null>(null);
  const testPointerIdRef = useRef<number | null>(null);
  const latestTestPointRef = useRef<TestPoint | null>(null);
  const curvePath = useMemo(() => profileCurvePath(profile), [profile]);
  const rawSamples = useMemo(
    () => testPoints.map((point) => point.rawPressure),
    [testPoints],
  );
  const fittedProfile = useMemo(
    () => fitStudioStylusPressureProfile(rawSamples),
    [rawSamples],
  );
  const latest = testPoints.at(-1) ?? null;
  const grade = healthGrade(inputHealth);
  const averageCoalesced = inputHealth.deliveries > 0
    ? inputHealth.coalescedSampleCount / inputHealth.deliveries
    : 0;
  const averageDelay = averageDeliveryDelay(inputHealth);

  const updateProfile = (next: unknown): void => {
    const normalized = setStudioStylusPressureProfile(next);
    if (
      selectedPointIndex !== null
      && selectedPointIndex >= normalized.points.length
    ) {
      setSelectedPointIndex(normalized.points.length - 2);
    }
  };

  const updatePointFromClient = (
    pointIndex: number,
    clientX: number,
    clientY: number,
    svg: SVGSVGElement,
  ): void => {
    if (pointIndex <= 0 || pointIndex >= profile.points.length - 1) return;
    const rect = svg.getBoundingClientRect();
    if (!(rect.width > 0) || !(rect.height > 0)) return;
    const rawInput = clamp01((clientX - rect.left) / rect.width);
    const output = clamp01(1 - (clientY - rect.top) / rect.height);
    const normalizedInput = clamp01(
      (rawInput - profile.deadZone) /
        Math.max(0.08, profile.saturation - profile.deadZone),
    );
    const previous = profile.points[pointIndex - 1]!;
    const next = profile.points[pointIndex + 1]!;
    updateProfile(profileWithPoint(profile, pointIndex, {
      input: clamp(
        normalizedInput,
        previous.input + MIN_POINT_GAP,
        next.input - MIN_POINT_GAP,
      ),
      output: clamp(output, previous.output, next.output),
    }));
  };

  const onCurvePointPointerDown = (
    event: ReactPointerEvent<SVGGElement>,
    pointIndex: number,
  ): void => {
    if (event.button !== 0 && event.button !== -1) return;
    if (pointIndex <= 0 || pointIndex >= profile.points.length - 1) return;
    event.preventDefault();
    event.stopPropagation();
    curvePointerIdRef.current = event.pointerId;
    curvePointIndexRef.current = pointIndex;
    setSelectedPointIndex(pointIndex);
    try {
      event.currentTarget.ownerSVGElement?.setPointerCapture(event.pointerId);
    } catch {
      // Window-level Pointer Events remain available if capture is unsupported.
    }
    const svg = event.currentTarget.ownerSVGElement;
    if (svg) updatePointFromClient(pointIndex, event.clientX, event.clientY, svg);
  };

  const onCurvePointerMove = (event: ReactPointerEvent<SVGSVGElement>): void => {
    if (curvePointerIdRef.current !== event.pointerId) return;
    const pointIndex = curvePointIndexRef.current;
    if (pointIndex === null) return;
    event.preventDefault();
    updatePointFromClient(pointIndex, event.clientX, event.clientY, event.currentTarget);
  };

  const finishCurvePointer = (event: ReactPointerEvent<SVGSVGElement>): void => {
    if (curvePointerIdRef.current !== event.pointerId) return;
    curvePointerIdRef.current = null;
    curvePointIndexRef.current = null;
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      // Capture may already have been released by the browser.
    }
  };

  const addCurvePoint = (event: ReactMouseEvent<SVGSVGElement>): void => {
    if (profile.points.length >= STUDIO_STYLUS_PRESSURE_PROFILE_POINT_LIMIT) return;
    const rect = event.currentTarget.getBoundingClientRect();
    if (!(rect.width > 0) || !(rect.height > 0)) return;
    const rawInput = clamp01((event.clientX - rect.left) / rect.width);
    const input = clamp01(
      (rawInput - profile.deadZone) /
        Math.max(0.08, profile.saturation - profile.deadZone),
    );
    if (input <= MIN_POINT_GAP || input >= 1 - MIN_POINT_GAP) return;
    const output = clamp01(1 - (event.clientY - rect.top) / rect.height);
    const points = [...profile.points, { input, output }]
      .sort((left, right) => left.input - right.input);
    const next = normalizeStudioStylusPressureProfile({ ...profile, points });
    updateProfile(next);
    const insertedIndex = next.points.reduce((closest, point, index) => (
      Math.abs(point.input - input) < Math.abs(next.points[closest]!.input - input)
        ? index
        : closest
    ), 0);
    setSelectedPointIndex(insertedIndex);
  };

  const onPointKeyDown = (
    event: ReactKeyboardEvent<SVGGElement>,
    pointIndex: number,
  ): void => {
    const point = profile.points[pointIndex];
    if (!point || pointIndex <= 0 || pointIndex >= profile.points.length - 1) return;
    if (event.key === "Delete" || event.key === "Backspace") {
      event.preventDefault();
      updateProfile(removeProfilePoint(profile, pointIndex));
      setSelectedPointIndex(null);
      return;
    }
    const previous = profile.points[pointIndex - 1]!;
    const next = profile.points[pointIndex + 1]!;
    const step = event.shiftKey ? 0.05 : 0.015;
    let input = point.input;
    let output = point.output;
    if (event.key === "ArrowLeft") input -= step;
    else if (event.key === "ArrowRight") input += step;
    else if (event.key === "ArrowUp") output += step;
    else if (event.key === "ArrowDown") output -= step;
    else if (event.key === "Home") output = previous.output;
    else if (event.key === "End") output = next.output;
    else return;
    event.preventDefault();
    setSelectedPointIndex(pointIndex);
    updateProfile(profileWithPoint(profile, pointIndex, {
      input: clamp(input, previous.input + MIN_POINT_GAP, next.input - MIN_POINT_GAP),
      output: clamp(output, previous.output, next.output),
    }));
  };

  const appendTestPoints = (
    event: ReactPointerEvent<SVGSVGElement>,
    replace: boolean,
  ): void => {
    const rect = event.currentTarget.getBoundingClientRect();
    const nativeSamples = safeCoalescedPointerEvents(event.nativeEvent);
    const points = nativeSamples
      .map((sample) => normalizedTestPoint(sample, rect, profile))
      .filter((sample): sample is TestPoint => sample !== null);
    if (points.length === 0) return;

    const processingTime = globalThis.performance?.now?.() ?? event.timeStamp;
    // 갱신 함수는 나중에 돌 수 있다. 그때는 ref가 이미 새 점이라 앞 점을 여기서 붙잡아 둔다.
    const lastPoint = replace ? null : latestTestPointRef.current;
    setInputHealth((current) => {
      const base = replace ? EMPTY_INPUT_HEALTH : current;
      let previous = lastPoint;
      let duplicateCount = base.duplicateCount;
      let timeRegressionCount = base.timeRegressionCount;
      let maximumGapPx = base.maximumGapPx;
      let totalDeliveryDelayMs = base.totalDeliveryDelayMs;
      let delayedSampleCount = base.delayedSampleCount;
      for (const point of points) {
        if (previous) {
          const gap = Math.hypot(
            point.clientX - previous.clientX,
            point.clientY - previous.clientY,
          );
          maximumGapPx = Math.max(maximumGapPx, gap);
          if (
            point.clientX === previous.clientX
            && point.clientY === previous.clientY
            && point.rawPressure === previous.rawPressure
            && point.timeStamp === previous.timeStamp
          ) duplicateCount += 1;
          if (point.timeStamp < previous.timeStamp) timeRegressionCount += 1;
        }
        const delay = processingTime - point.timeStamp;
        if (Number.isFinite(delay) && delay >= 0 && delay <= 10_000) {
          totalDeliveryDelayMs += delay;
          delayedSampleCount += 1;
        }
        previous = point;
      }
      return {
        deliveries: base.deliveries + 1,
        sampleCount: base.sampleCount + points.length,
        coalescedSampleCount: base.coalescedSampleCount + Math.max(0, points.length - 1),
        duplicateCount,
        timeRegressionCount,
        maximumGapPx,
        totalDeliveryDelayMs,
        delayedSampleCount,
        pointerType: event.pointerType || "unknown",
      };
    });
    latestTestPointRef.current = points.at(-1) ?? latestTestPointRef.current;
    setTestPoints((current) => {
      const next = replace ? points : [...current, ...points];
      return next.length > TEST_POINT_LIMIT
        ? next.slice(next.length - TEST_POINT_LIMIT)
        : next;
    });
  };

  const onTestPointerDown = (event: ReactPointerEvent<SVGSVGElement>): void => {
    if (event.button !== 0 && event.button !== -1) return;
    event.preventDefault();
    testPointerIdRef.current = event.pointerId;
    latestTestPointRef.current = null;
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // The normal pointer stream is still sufficient for the calibration lane.
    }
    appendTestPoints(event, true);
  };

  const onTestPointerMove = (event: ReactPointerEvent<SVGSVGElement>): void => {
    if (testPointerIdRef.current !== event.pointerId) return;
    event.preventDefault();
    appendTestPoints(event, false);
  };

  const finishTestPointer = (event: ReactPointerEvent<SVGSVGElement>): void => {
    if (testPointerIdRef.current !== event.pointerId) return;
    testPointerIdRef.current = null;
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      // Capture may already be released.
    }
  };

  const clearTest = (): void => {
    latestTestPointRef.current = null;
    setTestPoints([]);
    setInputHealth(EMPTY_INPUT_HEALTH);
  };

  return (
    <details
      data-studio-stylus-pressure-panel="true"
      className="group mt-2.5 rounded-lg border border-line/55 bg-canvas/45 p-2"
    >
      <summary className={cn("flex cursor-pointer list-none items-center justify-between gap-2 rounded-md text-xs font-bold text-fg-2 outline-none focus-visible:ring-2 focus-visible:ring-accent/45 [&::-webkit-details-marker]:hidden", touch ? "min-h-11" : "min-h-9")}>
        <span>{bt("장치 필압 프로필 · 입력 진단", "Device pressure · input check")}</span>
        <span className="text-xs font-semibold text-fg-3 group-open:hidden">{bt("약한 터치 무시 · 부드러운 필압 · 최대 굵기", "Light touches · smooth pressure · full width")}</span>
        <span className="hidden text-xs font-semibold text-fg-3 group-open:inline">{bt("접기", "Close")}</span>
      </summary>

      <div className="mt-2 space-y-2 border-t border-line/45 pt-2">
        <StylusPressureZonesSvg />
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-xs font-bold text-fg-2">{bt("장치 전처리", "Adjust device pressure")}</p>
            <p className="mt-0.5 text-xs leading-relaxed text-fg-3">{bt("브러시별 감마보다 먼저 적용하고, 작품에는 보정된 샘플만 기록해요.", "Applied before each brush's own curve. Your art keeps only the adjusted strokes.")}</p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={profile.enabled}
            onClick={() => updateProfile({ ...profile, enabled: !profile.enabled })}
            className={cn(
              "rounded-full border px-2.5 text-xs font-bold transition-colors",
              touch ? "min-h-11" : "min-h-8",
              profile.enabled
                ? "border-accent/55 bg-accent-soft text-accent"
                : "border-line/70 bg-raised text-fg-3",
            )}
          >
            {profile.enabled ? bt("사용 중", "On") : bt("사용 안 함", "Off")}
          </button>
        </div>

        <div className="mt-2 grid grid-cols-2 gap-1.5" aria-label={bt("장치 필압 프리셋", "Device pressure presets")}>
          {PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              data-studio-stylus-pressure-preset={preset.id}
              title={bt(preset.description[0], preset.description[1])}
              onClick={() => {
                updateProfile(studioStylusPressurePreset(preset.id));
                setSelectedPointIndex(null);
              }}
              className={cn(
                "rounded-md border border-line/65 bg-card/55 px-2 text-left text-xs font-semibold text-fg-2 hover:border-accent/45 hover:bg-accent-soft/45",
                touch ? "min-h-11" : "min-h-8",
              )}
            >
              {bt(preset.label[0], preset.label[1])}
            </button>
          ))}
        </div>

        <StylusPressureCurvePreview
          profile={profile}
          curvePath={curvePath}
          selectedPointIndex={selectedPointIndex}
          touch={touch}
          ariaLabel={bt("장치 필압 다중 제어점 곡선", "Device pressure curve")}
          onSelectPoint={setSelectedPointIndex}
          onAddCurvePoint={addCurvePoint}
          onCurvePointPointerDown={onCurvePointPointerDown}
          onCurvePointerMove={onCurvePointerMove}
          onFinishCurvePointer={finishCurvePointer}
          onPointKeyDown={onPointKeyDown}
          say={say}
        />
        <p className="mt-1 text-xs leading-relaxed text-fg-3">{bt("점을 끌어 조정 · 빈 곡선을 더블클릭해 추가 · Delete로 삭제 · 화살표로 미세 조정", "Drag a point to adjust · double-click to add · Delete to remove · arrow keys for small steps")}</p>

        <div className="mt-2 grid grid-cols-2 gap-2">
          <label className="text-xs font-semibold text-fg-3">
            <span className="mb-1 flex justify-between gap-2"><span>{bt("약한 터치 무시", "Ignore light touches")}</span><span className="tabular-nums">{pressurePercent(profile.deadZone)}</span></span>
            <input type="range" aria-label={bt("장치 필압 약한 터치 무시 범위", "Ignore light touches below this pressure")} min={0} max={20} step={0.5} value={profile.deadZone * 100} onChange={(event) => updateProfile({ ...profile, deadZone: Number(event.currentTarget.value) / 100 })} className="w-full accent-accent" />
          </label>
          <label className="text-xs font-semibold text-fg-3">
            <span className="mb-1 flex justify-between gap-2"><span>{bt("최대 굵기", "Full width")}</span><span className="tabular-nums">{pressurePercent(profile.saturation)}</span></span>
            <input type="range" aria-label={bt("장치 필압 최대 굵기 도달점", "Full width at this pressure")} min={70} max={100} step={0.5} value={profile.saturation * 100} onChange={(event) => updateProfile({ ...profile, saturation: Number(event.currentTarget.value) / 100 })} className="w-full accent-accent" />
          </label>
        </div>

        <div className="mt-2 flex items-center justify-between gap-2">
          <p className="text-xs leading-relaxed text-fg-3">
            {say("내부 제어점 {count}개 / 최대 {max}개", "Curve points: {count} of {max}", { count: Math.max(0, profile.points.length - 2), max: STUDIO_STYLUS_PRESSURE_PROFILE_POINT_LIMIT - 2 })}
          </p>
          <div className="flex gap-1">
            <button
              type="button"
              disabled={selectedPointIndex === null}
              onClick={() => {
                if (selectedPointIndex === null) return;
                updateProfile(removeProfilePoint(profile, selectedPointIndex));
                setSelectedPointIndex(null);
              }}
              className={cn(
                "rounded-md border border-line/70 px-2 text-xs font-semibold text-fg-3 disabled:cursor-not-allowed disabled:opacity-40",
                touch ? "min-h-11" : "min-h-8",
              )}
            >
              {bt("선택 점 삭제", "Delete point")}
            </button>
            <button
              type="button"
              onClick={() => {
                resetStudioStylusPressureProfile();
                setSelectedPointIndex(null);
              }}
              className={cn(
                "rounded-md border border-line/70 px-2 text-xs font-semibold text-fg-3",
                touch ? "min-h-11" : "min-h-8",
              )}
            >
              {bt("초기화", "Reset")}
            </button>
          </div>
        </div>

        <div
          data-studio-pen-button-policy="true"
          className="mt-3 border-t border-line/45 pt-2"
        >
          <div className="flex items-center justify-between gap-2">
            <div>
              <p className="text-xs font-bold text-fg-2">{bt("펜 뒤집기 · 배럴 버튼", "Pen eraser · side button")}</p>
              <p className="mt-0.5 text-xs leading-relaxed text-fg-3">{bt("획을 시작할 때 도구를 고정해서, 획 중간에 버튼이 바뀌어도 잉크가 섞이지 않아요.", "The tool is set when a stroke starts, so pressing a button midway doesn't change the ink.")}</p>
            </div>
            <button
              type="button"
              role="switch"
              aria-label={bt("펜 뒤집기 지우개", "Flip to erase")}
              aria-checked={penButtonPolicy.eraserTipEnabled}
              onClick={() => setStudioPenButtonPolicy({
                ...penButtonPolicy,
                eraserTipEnabled: !penButtonPolicy.eraserTipEnabled,
              })}
              className={cn(
                "rounded-full border px-2.5 text-xs font-bold",
                touch ? "min-h-11" : "min-h-8",
                penButtonPolicy.eraserTipEnabled
                  ? "border-accent/55 bg-accent-soft text-accent"
                  : "border-line/70 bg-raised text-fg-3",
              )}
            >
              {penButtonPolicy.eraserTipEnabled ? bt("뒤집기 지우개", "Flip to erase: on") : bt("뒤집기 끔", "Flip to erase: off")}
            </button>
          </div>
          <div className="mt-2 grid grid-cols-2 gap-2">
            <label className="text-xs font-semibold text-fg-3">
              <span className="mb-1 block">{bt("배럴 버튼", "Side button")}</span>
              <select
                aria-label={bt("펜 배럴 버튼 동작", "Side button action")}
                value={penButtonPolicy.barrelAction}
                onChange={(event) => setStudioPenButtonPolicy({
                  ...penButtonPolicy,
                  barrelAction: event.currentTarget.value,
                })}
                className={cn(
                  "w-full rounded-md border border-line/70 bg-card px-2 text-xs font-semibold text-fg-2",
                  touch ? "min-h-11" : "h-8",
                )}
              >
                <option value="context-menu">{bt("컨텍스트 메뉴 유지", "Open the menu")}</option>
                <option value="eraser">{bt("누르는 동안 지우개", "Erase while held")}</option>
              </select>
            </label>
            <label className="text-xs font-semibold text-fg-3">
              <span className="mb-1 flex justify-between gap-2">
                <span>{bt("순간 지우개 크기", "Quick eraser size")}</span>
                <span className="tabular-nums">{penButtonPolicy.eraserWidthScale.toFixed(1)}×</span>
              </span>
              <input
                type="range"
                aria-label={bt("순간 지우개 크기 배율", "Quick eraser size")}
                min={1}
                max={4}
                step={0.25}
                value={penButtonPolicy.eraserWidthScale}
                onChange={(event) => setStudioPenButtonPolicy({
                  ...penButtonPolicy,
                  eraserWidthScale: Number(event.currentTarget.value),
                })}
                className="w-full accent-accent"
              />
            </label>
          </div>
          <p className="mt-1.5 text-xs leading-relaxed text-fg-3">{bt("Pointer Events 표준의 배럴(button 2)과 지우개 팁(button 5)을 써요. 배럴 기본값은 우클릭과 호환되도록 컨텍스트 메뉴예요.", "For pens with a side button and an eraser tip. The side button opens the menu by default, like a right-click.")}</p>
        </div>

        <div className="mt-3 border-t border-line/45 pt-2">
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <div>
              <p className="text-xs font-bold text-fg-2">{bt("실제 펜 시험선", "Pen test stroke")}</p>
              <p className="mt-0.5 text-xs text-fg-3">
                {bt("약하게 시작해 강하게 한 번에 그리면 다중점 프로필을 자동으로 맞춰요.", "Draw one stroke from light to hard, then fit the curve to it.")}
              </p>
            </div>
            <span className="tabular-nums text-xs font-semibold text-fg-3">
              {say("입력 {input} → 장치 {output}", "Pen {input} → result {output}", { input: pressurePercent(latest?.rawPressure ?? 0), output: pressurePercent(latest?.mappedPressure ?? 0) })}
            </span>
          </div>
          <svg
            role="group"
            aria-label={bt("장치 필압 시험선 입력 영역", "Area for pen test strokes")}
            viewBox={`0 0 ${TEST_W} ${TEST_H}`}
            data-studio-stylus-pressure-test-pad="true"
            className={cn(
              "block w-full touch-none select-none rounded-md border border-line/45 bg-card/60",
              touch ? "h-24" : "h-20",
            )}
            onPointerDown={onTestPointerDown}
            onPointerMove={onTestPointerMove}
            onPointerUp={finishTestPointer}
            onPointerCancel={finishTestPointer}
          >
            <path
              d={`M0 ${TEST_H / 2} H${TEST_W}`}
              stroke="currentColor"
              strokeOpacity={0.1}
              strokeDasharray="4 4"
              aria-hidden="true"
            />
            {testPoints.length === 0 ? (
              <text
                x={TEST_W / 2}
                y={TEST_H / 2 + 3}
                textAnchor="middle"
                fill="currentColor"
                className="text-fg-3 text-xs"
                aria-hidden="true"
              >
                {bt("펜을 약하게→강하게 눌러 한 획을 그리세요", "Draw one stroke, pressing light to hard")}
              </text>
            ) : null}
            <g className="text-fg-3" aria-hidden="true">
              {testPoints.slice(1).map((point, index) => {
                const previous = testPoints[index] ?? point;
                const pressure = (previous.rawPressure + point.rawPressure) / 2;
                return (
                  <line
                    key={`raw-${index}-${point.x.toFixed(2)}-${point.y.toFixed(2)}`}
                    x1={previous.x}
                    y1={previous.y}
                    x2={point.x}
                    y2={point.y}
                    stroke="currentColor"
                    strokeOpacity={0.28}
                    strokeWidth={1 + pressure * 8}
                    strokeLinecap="round"
                  />
                );
              })}
            </g>
            <g className="text-accent" aria-hidden="true">
              {testPoints.slice(1).map((point, index) => {
                const previous = testPoints[index] ?? point;
                const pressure = (previous.mappedPressure + point.mappedPressure) / 2;
                return (
                  <line
                    key={`mapped-${index}-${point.x.toFixed(2)}-${point.y.toFixed(2)}`}
                    x1={previous.x}
                    y1={previous.y}
                    x2={point.x}
                    y2={point.y}
                    stroke="currentColor"
                    strokeOpacity={0.5 + pressure * 0.5}
                    strokeWidth={1 + pressure * 16}
                    strokeLinecap="round"
                  />
                );
              })}
            </g>
          </svg>

          <div
            data-studio-stylus-input-health="true"
            className="mt-2 rounded-md border border-line/45 bg-card/45 p-2"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-fg-2">{bt("입력 건강도", "Input check")}</span>
              <span className="text-xs font-extrabold text-accent" aria-live="polite">
                {bt(grade.label[0], grade.label[1])}
              </span>
            </div>
            <div className="mt-1.5 grid grid-cols-2 gap-x-3 gap-y-1 text-xs text-fg-3">
              <span>{bt("포인터", "Pointer")} <b className="text-fg-2">{inputHealth.sampleCount === 0 ? bt("대기", "waiting") : inputHealth.pointerType}</b></span>
              <span>{bt("샘플", "Samples")} <b className="tabular-nums text-fg-2">{inputHealth.sampleCount}</b></span>
              <span>{bt("전달당 코얼레싱", "Extra samples per update")} <b className="tabular-nums text-fg-2">{averageCoalesced.toFixed(1)}</b></span>
              <span>{bt("최대 간격", "Widest gap")} <b className="tabular-nums text-fg-2">{inputHealth.maximumGapPx.toFixed(1)}px</b></span>
              <span>{bt("평균 이벤트 지연", "Average delay")} <b className="tabular-nums text-fg-2">{averageDelay.toFixed(1)}ms</b></span>
              <span>{bt("중복/시간 역행", "Repeats/out of order")} <b className="tabular-nums text-fg-2">{inputHealth.duplicateCount}/{inputHealth.timeRegressionCount}</b></span>
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-fg-3">{bt(grade.detail[0], grade.detail[1])}</p>
          </div>

          <div className="mt-2 flex flex-wrap items-center justify-between gap-1.5">
            <p className="min-w-0 flex-1 text-xs leading-relaxed text-fg-3">
              {bt("원시 입력은 회색, 실제 장치 프로필 출력은 강조선으로 겹쳐 보여 줘요.", "Gray is the raw pen input. The colored line is the result.")}
            </p>
            <div className="flex shrink-0 gap-1">
              <button
                type="button"
                onClick={clearTest}
                disabled={testPoints.length === 0}
                className={cn(
                  "rounded-md border border-line/70 px-2 text-xs font-semibold text-fg-3 disabled:cursor-not-allowed disabled:opacity-40",
                  touch ? "min-h-11" : "min-h-8",
                )}
              >
                {bt("지우기", "Clear")}
              </button>
              <button
                type="button"
                disabled={fittedProfile === null}
                title={fittedProfile ? bt("시험선 분포로 다중 제어점 프로필 적용", "Fit the curve to your test stroke") : bt("서로 다른 필압 샘플이 12개 이상 필요해요", "Needs at least 12 different pressure samples")}
                onClick={() => {
                  if (fittedProfile) updateProfile(fittedProfile);
                }}
                className={cn(
                  "rounded-md border border-accent/45 bg-accent-soft px-2 text-xs font-bold text-accent disabled:cursor-not-allowed disabled:opacity-40",
                  touch ? "min-h-11" : "min-h-8",
                )}
              >
                {bt("다중점 자동 맞춤", "Fit curve")}
              </button>
            </div>
          </div>
        </div>
      </div>
    </details>
  );
}
