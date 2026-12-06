/**
 * 컷별 카메라 시작(A)·종료(B) 포커스 포인트 인터랙티브 지정기.
 *
 * - 원클릭 구도 프리셋(`중앙 기본` / `상단 표정 줌` / `표정 → 하단 대사` / `좌 → 우 시선 팬`)
 * - 컷 미리보기 썸네일 위 클릭·포인터 드래그로 시작점(A)·종료점(B) 좌표를 직접 지정하고
 *   SVG 점선 화살표로 카메라 시선 궤적을 실시간 시각화한다.
 */

import { ArrowLeftRight, Crosshair } from "lucide-react";
import type { JSX, PointerEvent as ReactPointerEvent } from "react";
import { useId, useRef, useState } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import {
  MOTION_CAMERA_FOCUS_PRESETS,
  clampCameraFocusPoint,
  detectActiveCameraFocusPreset,
  resolveCutFocusEndpoints,
  type MotionCameraFocusPreset,
} from "./motion-webtoon-camera-focus";
import type { CutDirection, MotionCut } from "./motion-webtoon-model";

export interface MotionWebtoonCameraFocusPickerProps {
  readonly cut: MotionCut;
  readonly onChangeDirection: (nextDirection: CutDirection) => void;
}

type ActiveEndpoint = "start" | "end";

export function MotionWebtoonCameraFocusPicker(
  props: MotionWebtoonCameraFocusPickerProps,
): JSX.Element {
  const { cut, onChangeDirection } = props;
  const t = useBilingual("motion-webtoon");
  const markerId = useId();
  const stageRef = useRef<HTMLDivElement | null>(null);
  const draggingRef = useRef(false);
  const [activeEndpoint, setActiveEndpoint] = useState<ActiveEndpoint>("end");

  const { start, end } = resolveCutFocusEndpoints(cut.direction);
  const activePresetId = detectActiveCameraFocusPreset(cut.direction);

  const applyPreset = (preset: MotionCameraFocusPreset) => {
    if (preset.id === "center") {
      const { focusStart: _fs, focusEnd: _fe, ...rest } = cut.direction;
      onChangeDirection(rest);
      return;
    }
    onChangeDirection({
      ...cut.direction,
      focusStart: preset.focusStart,
      focusEnd: preset.focusEnd,
    });
  };

  const swapEndpoints = () => {
    onChangeDirection({
      ...cut.direction,
      focusStart: end,
      focusEnd: start,
    });
  };

  const updateFromClientPoint = (clientX: number, clientY: number) => {
    const el = stageRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const normX = rect.width > 0 ? (clientX - rect.left) / rect.width : 0.5;
    const normY = rect.height > 0 ? (clientY - rect.top) / rect.height : 0.5;
    const nextPoint = clampCameraFocusPoint({ x: normX, y: normY });

    if (activeEndpoint === "start") {
      onChangeDirection({
        ...cut.direction,
        focusStart: nextPoint,
        focusEnd: end,
      });
    } else {
      onChangeDirection({
        ...cut.direction,
        focusStart: start,
        focusEnd: nextPoint,
      });
    }
  };

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    draggingRef.current = true;
    event.currentTarget.setPointerCapture?.(event.pointerId);
    updateFromClientPoint(event.clientX, event.clientY);
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    updateFromClientPoint(event.clientX, event.clientY);
  };

  const handlePointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    event.currentTarget.releasePointerCapture?.(event.pointerId);
  };

  const startPctX = Math.round(start.x * 100);
  const startPctY = Math.round(start.y * 100);
  const endPctX = Math.round(end.x * 100);
  const endPctY = Math.round(end.y * 100);

  return (
    <div
      data-testid="mw-camera-focus-picker"
      className="flex flex-col gap-2 rounded-lg border border-line bg-panel p-2.5 [word-break:keep-all]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-fg-2">
          <Crosshair size={14} aria-hidden="true" />
          {t("카메라 시선 포커스 (A → B)", "Camera focus trajectory (A → B)")}
        </span>
        <span
          data-testid="mw-camera-focus-readout"
          className="font-mono text-xs font-semibold tabular-nums text-accent"
        >
          {`A(${startPctX}%,${startPctY}%) → B(${endPctX}%,${endPctY}%)`}
        </span>
      </div>

      {/* 원클릭 구도 프리셋 */}
      <div
        role="group"
        aria-label={t("포커스 구도 프리셋", "Focus trajectory presets")}
        className="grid grid-cols-2 gap-1.5 sm:grid-cols-4"
      >
        {MOTION_CAMERA_FOCUS_PRESETS.map((preset) => {
          const active = activePresetId === preset.id;
          return (
            <button
              key={preset.id}
              type="button"
              data-testid={`mw-focus-preset-${preset.id}`}
              aria-pressed={active}
              onClick={() => applyPreset(preset)}
              className={`mw-btn min-h-11! px-2 py-1.5 text-xs font-semibold ${
                active ? "border-accent bg-accent-soft text-accent" : "text-fg-2"
              }`}
            >
              {t(preset.titleKo, preset.titleEn)}
            </button>
          );
        })}
      </div>

      {/* 시작점 A / 종료점 B 타깃 선택 및 반전 */}
      <div className="grid grid-cols-3 gap-1.5">
        <button
          type="button"
          data-testid="mw-focus-target-start-btn"
          aria-pressed={activeEndpoint === "start"}
          onClick={() => setActiveEndpoint("start")}
          className={`mw-btn min-h-11! px-2 py-1 text-xs font-semibold ${
            activeEndpoint === "start" ? "border-accent bg-accent-soft text-accent" : "text-fg-2"
          }`}
        >
          {t(`시작 A (${startPctX},${startPctY})`, `Start A (${startPctX},${startPctY})`)}
        </button>
        <button
          type="button"
          data-testid="mw-focus-target-end-btn"
          aria-pressed={activeEndpoint === "end"}
          onClick={() => setActiveEndpoint("end")}
          className={`mw-btn min-h-11! px-2 py-1 text-xs font-semibold ${
            activeEndpoint === "end" ? "border-accent bg-accent-soft text-accent" : "text-fg-2"
          }`}
        >
          {t(`종료 B (${endPctX},${endPctY})`, `End B (${endPctX},${endPctY})`)}
        </button>
        <button
          type="button"
          data-testid="mw-focus-swap-btn"
          onClick={swapEndpoints}
          className="mw-btn min-h-11! inline-flex items-center justify-center gap-1 px-2 py-1 text-xs font-semibold text-fg-2"
        >
          <ArrowLeftRight size={13} aria-hidden="true" />
          <span>{t("A↔B 반전", "Swap A↔B")}</span>
        </button>
      </div>

      {/* 컷 썸네일 인터랙티브 클릭·드래그 무대 */}
      <div
        ref={stageRef}
        data-testid="mw-camera-focus-stage"
        role="application"
        aria-label={t(
          "컷 이미지 위를 클릭하거나 드래그해 포커스 좌표를 지정하세요",
          "Click or drag on the cut preview to place focus target",
        )}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        className="relative aspect-[3/4] w-full max-w-[16rem] cursor-crosshair self-center overflow-hidden rounded-lg border border-line bg-raised select-none touch-none"
      >
        {cut.imageUrl ? (
          <img
            src={cut.imageUrl}
            alt={t(cut.altKo, cut.altEn)}
            draggable={false}
            className="pointer-events-none h-full w-full object-cover"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center px-3 text-center text-xs text-fg-3">
            {t(
              "컷 이미지가 없어도 시선 궤적(A→B)을 미리 지정할 수 있어요.",
              "You can pre-place the A→B focus trajectory before adding a cut image.",
            )}
          </div>
        )}

        {/* A → B 궤적 벡터 화살표 */}
        <svg
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 h-full w-full"
        >
          <defs>
            <marker
              id={markerId}
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="5"
              markerHeight="5"
              orient="auto-start-reverse"
            >
              <path d="M 0 1 L 10 5 L 0 9 z" fill="var(--color-accent)" />
            </marker>
          </defs>
          <line
            x1={start.x * 100}
            y1={start.y * 100}
            x2={end.x * 100}
            y2={end.y * 100}
            stroke="var(--color-accent)"
            strokeWidth="1.4"
            strokeDasharray="3 2"
            markerEnd={`url(#${markerId})`}
          />
        </svg>

        {/* 시작점 A 핀 */}
        <span
          data-testid="mw-focus-pin-start"
          style={{ left: `${start.x * 100}%`, top: `${start.y * 100}%` }}
          className="mw-safezone-pill pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 rounded-full px-1.5 py-0.5 font-mono text-[10px] font-bold"
        >
          A
        </span>

        {/* 종료점 B 핀 */}
        <span
          data-testid="mw-focus-pin-end"
          style={{ left: `${end.x * 100}%`, top: `${end.y * 100}%` }}
          className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 rounded-full border border-on-accent bg-accent px-1.5 py-0.5 font-mono text-[10px] font-bold text-on-accent"
        >
          B
        </span>
      </div>
    </div>
  );
}
