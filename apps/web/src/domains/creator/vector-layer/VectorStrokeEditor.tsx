/**
 * 벡터 스트로크 편집기 (T2, 선택적 UI).
 *
 * 스트로크 목록·선택, 선 굵기 일괄 조정 슬라이더(0.1x~5x),
 * 브러시 모양 교체 버튼, SVG 미리보기를 제공한다.
 * 상태 변경은 모두 부모 콜백으로 위임하고, 이 컴포넌트는 상태를 소유하지 않는다.
 */

import { useMemo, useRef, useState } from "react";
import type { KeyboardEvent } from "react";

import { cn } from "@/shared/lib/utils";

import {
  VectorBrushRibbonGlyph,
  VectorIntersectionEraserGlyph,
  type VectorEraserVisualMode,
} from "../components/StudioVisualControlGlyphs";
import { creatorRestStatusText } from "../creator-rest-status-i18n";

import { exportVectorLayerToSvg } from "./vector-layer-svg-export";
import {
  VECTOR_BRUSH_SHAPES,
  VECTOR_WIDTH_SCALE_MAX,
  VECTOR_WIDTH_SCALE_MIN,
  type VectorBrushShapeId,
  type VectorLayer,
} from "./vector-layer-model";

export interface VectorStrokeEditorProps {
  readonly layer: VectorLayer;
  readonly selectedStrokeId: string | null;
  readonly onSelectStroke: (strokeId: string | null) => void;
  readonly onScaleStrokeWidths: (strokeId: string, scale: number) => void;
  readonly onReplaceBrushShape: (
    strokeId: string,
    shapeId: VectorBrushShapeId
  ) => void;
  readonly vectorEraserMode?: VectorEraserVisualMode;
  readonly onVectorEraserModeChange?: (mode: VectorEraserVisualMode) => void;
}

const VECTOR_ERASER_MODES: readonly {
  readonly id: VectorEraserVisualMode;
  readonly label: string;
}[] = [
  { id: "intersection", label: "교차점까지 지우기" },
  { id: "touched", label: "닿은 부분만 지우기" },
  { id: "whole", label: "획 전체 지우기" },
];

export function VectorStrokeEditor({
  layer,
  selectedStrokeId,
  onSelectStroke,
  onScaleStrokeWidths,
  onReplaceBrushShape,
  vectorEraserMode,
  onVectorEraserModeChange,
}: VectorStrokeEditorProps): React.JSX.Element {
  const selectedStroke =
    layer.strokes.find((stroke) => stroke.id === selectedStrokeId) ?? null;

  const [focusedStrokeIdx, setFocusedStrokeIdx] = useState(0);
  const [scaleByStrokeId, setScaleByStrokeId] = useState<Record<string, number>>({});
  const [nibAngleDeg, setNibAngleDeg] = useState(45);
  const [localEraserMode, setLocalEraserMode] = useState<VectorEraserVisualMode>("intersection");
  const strokeBtnRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const shapeBtnRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const currentScale = selectedStroke ? (scaleByStrokeId[selectedStroke.id] ?? 1) : 1;
  const activeEraserMode = vectorEraserMode ?? localEraserMode;

  const handleSelectEraserMode = (mode: VectorEraserVisualMode): void => {
    if (vectorEraserMode === undefined) setLocalEraserMode(mode);
    onVectorEraserModeChange?.(mode);
  };

  const activeStrokeIdx = useMemo(() => {
    if (layer.strokes.length === 0) return 0;
    const selectedIdx = layer.strokes.findIndex((s) => s.id === selectedStrokeId);
    if (selectedIdx >= 0) return selectedIdx;
    return Math.min(focusedStrokeIdx, layer.strokes.length - 1);
  }, [layer.strokes, selectedStrokeId, focusedStrokeIdx]);

  const handleStrokeKeyDown = (
    event: KeyboardEvent<HTMLButtonElement>,
    index: number
  ): void => {
    const count = layer.strokes.length;
    if (count === 0) return;
    let nextIndex: number;
    switch (event.key) {
      case "ArrowDown":
        nextIndex = (index + 1) % count;
        break;
      case "ArrowUp":
        nextIndex = (index - 1 + count) % count;
        break;
      case "Home":
        nextIndex = 0;
        break;
      case "End":
        nextIndex = count - 1;
        break;
      default:
        return;
    }
    event.preventDefault();
    setFocusedStrokeIdx(nextIndex);
    const nextStroke = layer.strokes[nextIndex];
    if (nextStroke) {
      onSelectStroke(nextStroke.id);
    }
    strokeBtnRefs.current[nextIndex]?.focus();
  };

  const handleShapeKeyDown = (
    event: KeyboardEvent<HTMLButtonElement>,
    index: number
  ): void => {
    if (!selectedStroke) return;
    const count = VECTOR_BRUSH_SHAPES.length;
    let nextIndex: number;
    switch (event.key) {
      case "ArrowRight":
      case "ArrowDown":
        nextIndex = (index + 1) % count;
        break;
      case "ArrowLeft":
      case "ArrowUp":
        nextIndex = (index - 1 + count) % count;
        break;
      case "Home":
        nextIndex = 0;
        break;
      case "End":
        nextIndex = count - 1;
        break;
      default:
        return;
    }
    event.preventDefault();
    const targetShape = VECTOR_BRUSH_SHAPES[nextIndex];
    if (targetShape) {
      onReplaceBrushShape(selectedStroke.id, targetShape.id);
    }
    shapeBtnRefs.current[nextIndex]?.focus();
  };

  const preview = useMemo(
    () =>
      exportVectorLayerToSvg(layer, {
        width: 320,
        height: 200,
        background: "#ffffff",
      }),
    [layer]
  );

  const selectedPreview = useMemo(() => {
    const target =
      layer.strokes.find((stroke) => stroke.id === selectedStrokeId) ?? null;
    if (!target) return null;
    return exportVectorLayerToSvg(
      { ...layer, strokes: [target] },
      { width: 320, height: 120, background: "#fafafa" }
    );
  }, [layer, selectedStrokeId]);

  return (
    <section
      aria-label="벡터 스트로크 편집기"
      className="flex max-w-[360px] flex-col gap-3 rounded-xl border border-line bg-card/60 p-3 text-fg [word-break:keep-all]"
    >
      <h2 className="m-0 text-sm font-semibold text-fg">
        벡터 스트로크 편집기
        <span className="font-normal text-fg-3">
          {" "}
          · {layer.name} ({layer.strokes.length}획)
        </span>
      </h2>

      {layer.strokes.length === 0 ? (
        <p className="m-0 text-xs text-fg-3">
          {creatorRestStatusText(
            "creatorRest.status.vectorStroke.empty",
            "스트로크가 없어요. 먼저 벡터 레이어에 선을 그리세요."
          )}
        </p>
      ) : (
        <ul
          aria-label="스트로크 목록"
          className="m-0 flex list-none flex-col gap-1 p-0"
        >
          {layer.strokes.map((stroke, index) => {
            const selected = stroke.id === selectedStrokeId;
            return (
              <li key={stroke.id}>
                <button
                  ref={(el) => {
                    strokeBtnRefs.current[index] = el;
                  }}
                  type="button"
                  tabIndex={index === activeStrokeIdx ? 0 : -1}
                  aria-pressed={selected}
                  onClick={() => {
                    setFocusedStrokeIdx(index);
                    onSelectStroke(selected ? null : stroke.id);
                  }}
                  onKeyDown={(event) => handleStrokeKeyDown(event, index)}
                  className={cn(
                    "min-h-11 w-full cursor-pointer rounded-md border px-2 py-1.5 text-left text-xs tabular-nums transition-colors duration-150 motion-reduce:transition-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent",
                    selected
                      ? "border-2 border-accent bg-accent/15 font-semibold text-fg"
                      : "border-line bg-card text-fg-2 hover:bg-raised hover:text-fg"
                  )}
                >
                  획 {index + 1} · {stroke.color} · 평균{" "}
                  {(
                    stroke.widths.reduce((sum, width) => sum + width, 0) /
                    Math.max(stroke.widths.length, 1)
                  ).toFixed(1)}
                  px
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {selectedStroke ? (
        <div className="flex flex-col gap-3">
          <div className="space-y-2 rounded-lg border border-line bg-panel p-2.5">
            <div className="flex items-center justify-between gap-2 text-xs">
              <label
                htmlFor="vector-stroke-width-scale"
                className="font-medium text-fg-2"
              >
                선 굵기 일괄 조정 ({VECTOR_WIDTH_SCALE_MIN}x~
                {VECTOR_WIDTH_SCALE_MAX}x)
              </label>
              <span
                data-testid="vector-width-scale-readout"
                className="font-mono font-semibold tabular-nums text-fg"
              >
                {currentScale.toFixed(1)}x
              </span>
            </div>
            <VectorBrushRibbonGlyph
              shapeId={selectedStroke.brushShapeId}
              widthScale={currentScale}
              nibAngleDeg={nibAngleDeg}
              color={selectedStroke.color}
              className="h-10 w-full"
            />
            <div className="flex items-center gap-2">
              <input
                id="vector-stroke-width-scale"
                key={selectedStroke.id}
                type="range"
                min={VECTOR_WIDTH_SCALE_MIN}
                max={VECTOR_WIDTH_SCALE_MAX}
                step={0.1}
                value={currentScale}
                aria-label="선택 획 굵기 배율"
                onChange={(event) => {
                  const nextScale = Number(event.target.value);
                  setScaleByStrokeId((prev) => ({
                    ...prev,
                    [selectedStroke.id]: nextScale,
                  }));
                  onScaleStrokeWidths(selectedStroke.id, nextScale);
                }}
                className="h-9 flex-1 cursor-pointer accent-accent"
              />
            </div>
            <div className="flex items-center justify-between gap-2 text-xs">
              <label htmlFor="vector-nib-angle" className="font-medium text-fg-2">
                펜촉 각도 (캘리그래피 리본)
              </label>
              <span className="font-mono font-semibold tabular-nums text-fg">
                {nibAngleDeg}°
              </span>
            </div>
            <input
              id="vector-nib-angle"
              type="range"
              min={0}
              max={90}
              step={5}
              value={nibAngleDeg}
              aria-label="캘리그래피 펜촉 각도"
              data-testid="vector-nib-angle-slider"
              onChange={(event) => setNibAngleDeg(Number(event.target.value))}
              className="h-9 w-full cursor-pointer accent-accent"
            />
          </div>

          <fieldset className="m-0 rounded-md border border-line p-2">
            <legend className="px-1 text-xs font-medium text-fg-2">
              브러시 모양 교체
            </legend>
            <div className="grid grid-cols-3 gap-1.5">
              {VECTOR_BRUSH_SHAPES.map((shape, index) => {
                const active = selectedStroke.brushShapeId === shape.id;
                return (
                  <button
                    key={shape.id}
                    ref={(el) => {
                      shapeBtnRefs.current[index] = el;
                    }}
                    type="button"
                    tabIndex={active ? 0 : -1}
                    aria-pressed={active}
                    aria-label={shape.label}
                    data-testid={`vector-brush-shape-${shape.id}`}
                    title={shape.description}
                    onClick={() =>
                      onReplaceBrushShape(selectedStroke.id, shape.id)
                    }
                    onKeyDown={(event) => handleShapeKeyDown(event, index)}
                    className={cn(
                      "flex min-h-11 cursor-pointer flex-col items-center gap-1 rounded-md border p-1.5 text-xs transition-colors duration-150 motion-reduce:transition-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent",
                      active
                        ? "border-2 border-accent bg-accent/15 font-semibold text-fg"
                        : "border-line bg-card text-fg-2 hover:bg-raised hover:text-fg"
                    )}
                  >
                    <VectorBrushRibbonGlyph
                      shapeId={shape.id}
                      widthScale={currentScale}
                      nibAngleDeg={nibAngleDeg}
                      color={selectedStroke.color}
                    />
                    <span className="leading-tight">{shape.label}</span>
                  </button>
                );
              })}
            </div>
          </fieldset>

          {selectedPreview ? (
            <figure className="m-0">
              <figcaption className="mb-1 text-xs text-fg-3">
                선택 획 미리보기
              </figcaption>
              <div
                role="img"
                aria-label="선택한 벡터 스트로크의 SVG 미리보기"
                className="overflow-hidden rounded border border-line [forced-color-adjust:none]"
                // 미리보기는 이 모듈이 생성한 SVG이므로 안전하다.
                dangerouslySetInnerHTML={{ __html: selectedPreview.svg }}
              />
            </figure>
          ) : null}
        </div>
      ) : (
        <p className="m-0 text-xs text-fg-3">
          편집할 획을 목록에서 선택하세요.
        </p>
      )}

      <fieldset
        className="m-0 rounded-md border border-line p-2"
        data-testid="vector-editor-eraser-modes"
      >
        <legend className="px-1 text-xs font-medium text-fg-2">
          벡터 교차점 지우개 방식
        </legend>
        <div className="grid grid-cols-3 gap-1.5">
          {VECTOR_ERASER_MODES.map((mode) => {
            const active = activeEraserMode === mode.id;
            return (
              <button
                key={mode.id}
                type="button"
                aria-pressed={active}
                data-testid={`vector-eraser-mode-${mode.id}`}
                onClick={() => handleSelectEraserMode(mode.id)}
                className={cn(
                  "flex min-h-11 cursor-pointer flex-col items-stretch gap-1 rounded-md border p-1.5 text-left text-[11px] font-semibold transition-colors duration-150 motion-reduce:transition-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent",
                  active
                    ? "border-2 border-accent bg-accent/15 text-fg"
                    : "border-line bg-card text-fg-2 hover:bg-raised hover:text-fg"
                )}
              >
                <VectorIntersectionEraserGlyph mode={mode.id} />
                <span className="leading-tight">{mode.label}</span>
              </button>
            );
          })}
        </div>
      </fieldset>

      <figure className="m-0">
        <figcaption className="mb-1 text-xs text-fg-3">
          레이어 SVG 미리보기
        </figcaption>
        <div
          role="img"
          aria-label="벡터 레이어 전체의 SVG 미리보기"
          className="overflow-hidden rounded border border-line [forced-color-adjust:none]"
          dangerouslySetInnerHTML={{ __html: preview.svg }}
        />
      </figure>
    </section>
  );
}

