/**
 * Creative-feature visual glyphs — AutoDraw / CSP / Canva / Concepts style
 * mini illustrations for tools, not brand clones. Pure presentation.
 */
/* eslint-disable react-refresh/only-export-components -- shape kind maps + picker kinds shared with StudioPage / options bar */
import { useEffect, useRef, useState } from "react";

import { r3c07StatusText } from "./studio-panel-extended-status-i18n";
import { STUDIO_DRAW_SHAPE_PICKER_KINDS as DRAW_SHAPE_PICKER_KINDS } from "./brush/studio-draw-hud";
import {
  DEFAULT_SHAPE_PARAMS,
  pathPointsToSvg,
  polygonPathPoints,
  starPathPoints,
} from "./brush/studio-stroke-shapes";
import { StudioToolHintTarget } from "./inspector/StudioToolHint";

import type { StudioToolHintSpec } from "./studio-tool-hints";
import type { KeyboardEvent, ReactElement } from "react";

import { formatI18nTemplate, translateBilingualPair, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

export { StudioStarterCardArt, type StudioStarterArtId } from "./workspace/creative-starter-art";
export { StudioPressureHudMeter } from "./live/StudioPressureHudMeter";

/** Re-export pure kind list for pickers (SSOT: studio-draw-hud). */
export const STUDIO_DRAW_SHAPE_PICKER_KINDS = DRAW_SHAPE_PICKER_KINDS;
export type StudioShapePickerKind = (typeof STUDIO_DRAW_SHAPE_PICKER_KINDS)[number]["kind"];

export type StudioShapeKindVisual =
  | "line"
  | "rect"
  | "circle"
  | "triangle"
  | "poly"
  | "star"
  | "arrow"
  | "ellipse";

export type StudioShapePickerItem = {
  readonly kind: StudioShapePickerKind;
  readonly label: string;
  readonly disabled?: boolean;
  readonly unavailableReason?: string;
};

/** 도형 이름의 영어 짝. 고르는 값은 `kind`이고 이름은 보여 줄 때만 옮긴다. */
const SHAPE_NAMES_EN: Readonly<Record<string, string>> = {
  line: "Line", rect: "Rectangle", ellipse: "Ellipse", star: "Star", arrow: "Arrow", triangle: "Triangle", polygon: "Polygon",
};
const shapeName = ({ kind, label }: Pick<StudioShapePickerItem, "kind" | "label">) =>
  translateBilingualPair("studio.shapePicker", label, SHAPE_NAMES_EN[kind] ?? label);

type ShapeCopy = Readonly<Record<string, readonly [ko: string, en: string]>>;

const SHAPE_PICKER_DESCRIPTION_BY_KIND: ShapeCopy = {
  line: ["시작점에서 끝점까지 드래그해 곧은 선을 그려요. Shift를 누르면 수평, 수직, 45° 방향으로 고정해요.", "Drag from start to end to draw a straight line. Hold Shift to keep it horizontal, vertical, or at 45°."],
  rect: ["한 모서리에서 반대 모서리까지 드래그해 사각형을 만들어요. Shift를 누르면 정사각형으로 고정해요.", "Drag from one corner to the opposite one to make a rectangle. Hold Shift for a square."],
  ellipse: ["바깥 영역을 드래그해 타원을 만들어요. Shift를 누르면 가로세로 비율이 같은 정원으로 고정해요.", "Drag around the area to make an ellipse. Hold Shift for a perfect circle."],
  star: ["대각선으로 드래그해 별의 위치와 크기를 정해요. 별 꼭짓점과 안쪽 반경은 도형 속성에서 다듬을 수 있어요.", "Drag diagonally to place and size a star. Set its points and inner radius in the shape properties."],
  arrow: ["시작점에서 가리킬 곳까지 드래그해 방향 화살표를 만들어요. 드래그한 방향이 화살촉의 방향이 돼요.", "Drag from the start to where it should point. The arrowhead follows your drag."],
  triangle: ["대각선으로 드래그해 삼각형의 바깥 영역을 정해요. Shift를 누르면 균형 잡힌 비율로 고정해요.", "Drag diagonally to set the triangle's area. Hold Shift to keep it even."],
  polygon: ["대각선으로 드래그해 정다각형의 위치와 크기를 정해요. 변의 수는 도형 속성에서 바꿀 수 있어요.", "Drag diagonally to place and size a polygon. Change its number of sides in the shape properties."],
};

const SHAPE_PICKER_TIP_BY_KIND: ShapeCopy = {
  line: ["투시자나 아이소메트릭 자가 켜져 있으면 선이 켜진 가이드에 맞춰져요.", "If a perspective or isometric ruler is on, the line snaps to it."],
  rect: ["채우기를 켜면 외곽선과 내부 색을 함께 만들 수 있어요.", "Turn on Fill to make the outline and the inside together."],
  ellipse: ["정원이 필요할 때는 드래그하는 동안 Shift를 유지하세요.", "For a circle, keep Shift held while you drag."],
  star: ["안쪽 반경 값을 낮출수록 별이 더 뾰족해져요.", "A smaller inner radius makes a sharper star."],
  arrow: ["화살표는 채우기 없이 선 색과 굵기를 그대로 써요.", "Arrows use the line color and width, with no fill."],
  triangle: ["채우기를 켠 뒤 드래그하면 안쪽이 닫힌 도형으로 만들어져요.", "With Fill on, dragging makes a filled shape."],
  polygon: ["변 수를 먼저 정하면 반복 배경과 소품 형태를 빠르게 만들 수 있어요.", "Set the sides first to make repeating backgrounds and props quickly."],
};

function shapePickerUnavailableReason(item: StudioShapePickerItem): string | undefined {
  if (!item.disabled) return undefined;
  return item.unavailableReason ?? r3c07StatusText("studio.panelStatus.r3c07.creativeVisuals.shapeUnavailable", "현재 작업 상태에서는 이 도형을 사용할 수 없어요.");
}

/** Shared semantic contract for both the inspector grid and compact shape strip. */
export function studioShapePickerHint(item: Pick<StudioShapePickerItem, "kind" | "label">): StudioToolHintSpec {
  const words = ([ko, en]: readonly [ko: string, en: string]) => translateBilingualPair("studio.shapePicker", ko, en);
  const shape = shapeName(item);
  const tip = SHAPE_PICKER_TIP_BY_KIND[item.kind];
  return {
    id: `shape-picker-${item.kind}`,
    title: formatI18nTemplate(words(["{shape} 도형", "{shape}"]), { shape }),
    description: formatI18nTemplate(
      words(SHAPE_PICKER_DESCRIPTION_BY_KIND[item.kind] ?? ["{shape} 도형을 고르고 캔버스에서 드래그해 위치와 크기를 정해요.", "Pick {shape}, then drag on the canvas to place and size it."]),
      { shape },
    ),
    preview: "shape",
    previewVariant: item.kind,
    tip: tip && words(tip),
  };
}

/** Map StudioPage DrawShapeKind → glyph id. */
export function studioDrawShapeToGlyph(
  kind: string
): StudioShapeKindVisual {
  if (kind === "ellipse") return "ellipse";
  if (kind === "polygon") return "poly";
  if (
    kind === "line" ||
    kind === "rect" ||
    kind === "triangle" ||
    kind === "star" ||
    kind === "arrow"
  ) {
    return kind;
  }
  return "rect";
}

/** 선과 화살표는 채우기를 켜도 그대로다. 별과 다각형은 캔버스의 기본 꼭짓점을 쓴다. */
export function StudioShapeKindGlyph({
  kind,
  className,
  active = false,
  filled = false,
  ink,
}: {
  kind: StudioShapeKindVisual;
  className?: string;
  active?: boolean;
  filled?: boolean;
  ink?: { readonly color: string; readonly opacity: number; readonly width: number };
}): ReactElement {
  return (
    <svg
      aria-hidden
      width={18}
      height={18}
      viewBox={ink ? "-4 -4 32 32" : "0 0 24 24"}
      style={ink && { color: ink.color, opacity: ink.opacity }}
      className={cn(active ? "text-accent" : "text-fg-2", className)}
      data-studio-shape-glyph={kind}
      fill={filled && kind !== "line" && kind !== "arrow" ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth={ink ? Math.max(0.75, Math.min(7, ink.width * 32 / 44)) : 2}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {kind === "line" && <path d="M3 19 21 5" />}
      {kind === "rect" && <rect x={3} y={5} width={18} height={14} rx={DEFAULT_SHAPE_PARAMS.cornerRadius} />}
      {kind === "circle" && <circle cx={12} cy={12} r={9} />}
      {kind === "ellipse" && <ellipse cx={12} cy={12} rx={10} ry={7} />}
      {kind === "triangle" && <path d="M12 3 22 20H2Z" />}
      {kind === "poly" && (
        <polygon points={pathPointsToSvg(polygonPathPoints(12, 12, 10, DEFAULT_SHAPE_PARAMS.polygonSides))} />
      )}
      {kind === "star" && (
        <polygon points={pathPointsToSvg(starPathPoints(12, 12.5, 10.5, DEFAULT_SHAPE_PARAMS))} />
      )}
      {kind === "arrow" && (
        <>
          <path d="M2 12H14" />
          <path d="M14 8 22 12 14 16Z" fill="currentColor" />
        </>
      )}
    </svg>
  );
}

type StudioShapePickerProps = {
  kinds?: readonly StudioShapePickerItem[];
  activeKind: string;
  onSelect: (kind: string) => void;
  filled?: boolean;
  showLabels?: boolean;
  className?: string;
};

/** 화살표는 설명을 살펴보는 이동만 담당한다. 선택은 버튼의 Enter·Space·클릭에 맡긴다. */
function moveShapeFocus(event: KeyboardEvent<HTMLButtonElement>, index: number) {
  const { key, currentTarget } = event;
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.nativeEvent.isComposing) return;
  if (!["ArrowLeft", "ArrowRight", "ArrowDown", "ArrowUp", "Home", "End"].includes(key)) return;
  const list = currentTarget.closest('[role="listbox"]');
  if (!list) return;

  event.preventDefault();
  event.stopPropagation();
  const options = list.querySelectorAll<HTMLButtonElement>('[role="option"]');
  const columns = key === "ArrowUp" || key === "ArrowDown"
    ? getComputedStyle(list).gridTemplateColumns.split(" ").length
    : 1;
  const step = columns < options.length ? columns : 1;
  let next: number;
  if (key === "Home") next = 0;
  else if (key === "End") next = options.length - 1;
  else if (key === "ArrowLeft" || key === "ArrowUp") next = index - step;
  else next = index + step;
  options[next]?.focus();
}

function StudioShapeOptions({
  kinds = STUDIO_DRAW_SHAPE_PICKER_KINDS,
  activeKind,
  onSelect,
  filled = false,
  showLabels = false,
  className,
  strip,
}: StudioShapePickerProps & { strip: boolean }): ReactElement {
  const bt = useBilingual("studio.shapePicker");
  const [focusedKind, setFocusedKind] = useState<StudioShapePickerKind | null>(null);
  const tabStop = Math.max(0, kinds.findIndex((item) => item.kind === (focusedKind ?? activeKind)));
  const listRef = useRef<HTMLDivElement>(null);

  // 좁은 도구 막대에서 다른 패널로 고른 도형도 보이게 한다. 캔버스나 페이지는 움직이지 않는다.
  useEffect(() => {
    const list = listRef.current;
    if (!strip || !list || list.scrollWidth <= list.clientWidth) return;
    const selected = list.querySelector('[aria-selected="true"]')?.getBoundingClientRect();
    if (!selected) return;
    const view = list.getBoundingClientRect();
    if (selected.left < view.left) list.scrollLeft += selected.left - view.left;
    else if (selected.right > view.right) list.scrollLeft += selected.right - view.right;
  }, [activeKind, strip, kinds, showLabels]);

  return (
    <div
      ref={listRef}
      data-studio-shape-picker={strip ? undefined : "true"}
      data-studio-shape-strip={strip ? "true" : undefined}
      role="listbox"
      aria-label={strip ? bt("도형 모양", "Shapes") : bt("도형 종류", "Shapes")}
      aria-orientation={strip ? "horizontal" : undefined}
      className={cn(
        className,
        "gap-[4px]",
        strip
          ? "flex min-w-[44px] max-w-full items-center overflow-x-auto overscroll-x-contain [scrollbar-width:none]"
          : showLabels
            ? "grid grid-cols-1 @[172px]:grid-cols-2 @[260px]:grid-cols-3 @[348px]:grid-cols-4"
            : "grid grid-cols-1 @[92px]:grid-cols-2 @[140px]:grid-cols-3 @[188px]:grid-cols-4 @[332px]:grid-cols-7",
      )}
    >
      {kinds.map((item, index) => {
        const active = activeKind === item.kind;
        const label = shapeName(item);
        return (
          <StudioToolHintTarget
            key={item.kind}
            hint={studioShapePickerHint(item)}
            preferredSide={strip ? "top" : "left"}
            unavailableReason={shapePickerUnavailableReason(item)}
            className={strip ? "shrink-0" : "min-w-0"}
          >
            <button
              type="button"
              role="option"
              aria-label={label}
              aria-selected={active}
              aria-disabled={item.disabled || undefined}
              tabIndex={index === tabStop ? 0 : -1}
              onFocus={() => setFocusedKind(item.kind)}
              onBlur={() => setFocusedKind(null)}
              onKeyDown={(event) => moveShapeFocus(event, index)}
              onClick={() => {
                if (!item.disabled) onSelect(item.kind);
              }}
              className={cn(
                "relative flex min-h-[44px] min-w-[44px] items-center justify-center gap-1 rounded-lg border",
                "focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-fg",
                "aria-disabled:cursor-not-allowed aria-disabled:opacity-50",
                strip ? "shrink-0" : "w-full flex-col",
                showLabels && "px-1.5 py-1 text-xs font-semibold [word-break:keep-all]",
                active
                  ? "border-accent bg-accent-soft text-fg"
                  : "border-line/60 bg-card text-fg-2 hover:border-fg-3 hover:bg-raised",
              )}
            >
              <StudioShapeKindGlyph
                kind={studioDrawShapeToGlyph(item.kind)}
                active={active}
                filled={filled}
                className="size-6 shrink-0"
              />
              {showLabels && <span>{label}</span>}
              {active && (
                <svg aria-hidden viewBox="0 0 10 10" className="absolute right-0.5 top-0.5 size-2.5 text-accent">
                  <path d="M1.5 5 4 7.5 8.5 2.5" fill="none" stroke="currentColor" strokeWidth="1.8" />
                </svg>
              )}
            </button>
          </StudioToolHintTarget>
        );
      })}
    </div>
  );
}

export function StudioShapePickerGrid(props: StudioShapePickerProps): ReactElement {
  return (
    <div className="@container min-w-0">
      <StudioShapeOptions {...props} strip={false} />
    </div>
  );
}

export function StudioShapePickerStrip(props: StudioShapePickerProps): ReactElement {
  return <StudioShapeOptions {...props} strip />;
}

/** Canva/Express size chip — disc radius encodes width (no XS/S/M text). */
export function StudioSizeChipGlyph({
  widthPx,
  className,
}: {
  widthPx: number;
  className?: string;
}): ReactElement {
  const r = Math.min(7.5, Math.max(1.4, widthPx * 0.32));
  return (
    <svg
      aria-hidden
      width={16}
      height={16}
      viewBox="0 0 16 16"
      className={cn("text-current", className)}
      data-studio-size-chip-glyph={widthPx}
    >
      <circle cx={8} cy={8} r={r} fill="currentColor" opacity={0.92} />
    </svg>
  );
}

/** Opacity well — checkerboard + fill level. */
export function StudioOpacityGlyph({
  opacity01,
  className,
}: {
  opacity01: number;
  className?: string;
}): ReactElement {
  const op = Math.min(1, Math.max(0, opacity01));
  return (
    <svg
      aria-hidden
      width={14}
      height={14}
      viewBox="0 0 14 14"
      className={cn("text-current", className)}
      data-studio-opacity-glyph="true"
    >
      <rect x={1} y={1} width={12} height={12} rx={2} fill="var(--color-line-strong)" fillOpacity={0.45} />
      <path d="M1 1 H7 V7 H1 Z M7 7 H13 V13 H7 Z" fill="var(--color-fg-2)" fillOpacity={0.35} />
      <rect
        x={1}
        y={1}
        width={12}
        height={12}
        rx={2}
        fill="currentColor"
        fillOpacity={0.25 + op * 0.7}
      />
      <rect x={1} y={1} width={12} height={12} rx={2} fill="none" stroke="currentColor" strokeWidth={1.2} />
    </svg>
  );
}

/** Stabilizer / stream-line wave mark. */
export function StudioStabilizerGlyph({ className }: { className?: string }): ReactElement {
  return (
    <svg
      aria-hidden
      width={14}
      height={14}
      viewBox="0 0 14 14"
      className={cn("text-current", className)}
      data-studio-stabilizer-glyph="true"
    >
      <path
        d="M2 9 C4 4, 6 10, 8 6 S12 5, 12 5"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.6}
        strokeLinecap="round"
      />
    </svg>
  );
}

export type StudioStabilizerModeVisual = "standard" | "adaptive" | "precision" | "weighted";

/** Stabilizer mode glyphs — jagged → smooth. */
export function StudioStabilizerModeGlyph({
  mode,
  className,
}: {
  mode: StudioStabilizerModeVisual;
  className?: string;
}): ReactElement {
  const d =
    mode === "standard"
      ? "M2 9 L4 5 L6 10 L8 4 L10 9 L12 6"
      : mode === "adaptive"
        ? "M2 8 C4 4, 5 10, 7 6 S11 5, 12 7"
        : mode === "weighted"
          ? // 무게 추 — 가운데가 관성으로 처지는 곡선에 추(점)를 단 모습.
            "M2 4 C5 11, 9 11, 12 4 M7 9.4 L7 11"
          : "M2 7 C5 4, 9 4, 12 7";
  return (
    <svg
      aria-hidden
      width={14}
      height={14}
      viewBox="0 0 14 14"
      className={cn("text-current", className)}
      data-studio-stabilizer-mode={mode}
    >
      <path d={d} fill="none" stroke="currentColor" strokeWidth={1.55} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export type StudioPressureCurveVisual = "soft" | "linear" | "firm";

/** Pressure response curve mini-graph (Procreate/CSP cue). */
export function StudioPressureCurveGlyph({
  curve,
  className,
}: {
  curve: StudioPressureCurveVisual;
  className?: string;
}): ReactElement {
  const d =
    curve === "soft"
      ? "M2 11 C5 11, 6 3, 12 3"
      : curve === "firm"
        ? "M2 11 C8 11, 9 3, 12 3"
        : "M2 11 L12 3";
  return (
    <svg
      aria-hidden
      width={14}
      height={14}
      viewBox="0 0 14 14"
      className={cn("text-current", className)}
      data-studio-pressure-curve={curve}
    >
      <path d="M2 12 H12 M2 2 V12" stroke="currentColor" strokeWidth={1} opacity={0.35} />
      <path d={d} fill="none" stroke="currentColor" strokeWidth={1.55} strokeLinecap="round" />
    </svg>
  );
}

/** Post-stroke smooth / polish mark. */
export function StudioPostCorrectGlyph({ className }: { className?: string }): ReactElement {
  return (
    <svg
      aria-hidden
      width={14}
      height={14}
      viewBox="0 0 14 14"
      className={cn("text-current", className)}
      data-studio-post-correct-glyph="true"
    >
      <path
        d="M2 10 C4 6, 6 11, 8 7 S12 6, 12 6"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.4}
        strokeLinecap="round"
        opacity={0.45}
      />
      <path
        d="M2 9 C5 5, 7 9, 9 6 S12 5, 12 5"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.55}
        strokeLinecap="round"
      />
    </svg>
  );
}

export type StudioSymmetryVisual = "none" | "vertical" | "horizontal" | "radial" | "kaleidoscope" | "silk" | "interval";

/** Symmetry mode glyphs for the options strip (CSP mirror tools). */
export function StudioSymmetryGlyph({
  mode,
  className,
}: {
  mode: StudioSymmetryVisual;
  className?: string;
}): ReactElement {
  return (
    <svg
      aria-hidden
      width={14}
      height={14}
      viewBox="0 0 14 14"
      className={cn("text-current", className)}
      data-studio-symmetry-glyph={mode}
    >
      {mode === "none" && (
        <path
          d="M3 7 H11 M7 3 V11"
          stroke="currentColor"
          strokeWidth={1.3}
          strokeLinecap="round"
          opacity={0.45}
        />
      )}
      {mode === "vertical" && (
        <>
          <path d="M7 2 V12" stroke="currentColor" strokeWidth={1.2} strokeDasharray="1.5 1.2" />
          <path
            d="M3 4 C5 5.5, 5 8.5, 3 10"
            fill="none"
            stroke="currentColor"
            strokeWidth={1.4}
            strokeLinecap="round"
          />
          <path
            d="M11 4 C9 5.5, 9 8.5, 11 10"
            fill="none"
            stroke="currentColor"
            strokeWidth={1.4}
            strokeLinecap="round"
          />
        </>
      )}
      {mode === "horizontal" && (
        <>
          <path d="M2 7 H12" stroke="currentColor" strokeWidth={1.2} strokeDasharray="1.5 1.2" />
          <path
            d="M4 3 C5.5 5, 8.5 5, 10 3"
            fill="none"
            stroke="currentColor"
            strokeWidth={1.4}
            strokeLinecap="round"
          />
          <path
            d="M4 11 C5.5 9, 8.5 9, 10 11"
            fill="none"
            stroke="currentColor"
            strokeWidth={1.4}
            strokeLinecap="round"
          />
        </>
      )}
      {mode === "radial" && (
        <>
          <circle cx={7} cy={7} r={2.2} fill="none" stroke="currentColor" strokeWidth={1.2} />
          {[0, 45, 90, 135].map((deg) => (
            <path
              key={deg}
              d="M7 7 L7 2.2"
              stroke="currentColor"
              strokeWidth={1.15}
              strokeLinecap="round"
              transform={`rotate(${deg} 7 7)`}
            />
          ))}
        </>
      )}
      {mode === "kaleidoscope" && (
        <>
          <circle cx={7} cy={7} r={1.45} fill="currentColor" opacity={0.85} />
          {[0, 60, 120].map((deg) => (
            <path
              key={deg}
              d="M7 7 6.05 2.15 7.95 2.15Z"
              fill="currentColor"
              opacity={deg === 0 ? 0.95 : 0.62}
              transform={`rotate(${deg} 7 7)`}
            />
          ))}
          <circle cx={7} cy={7} r={4.85} fill="none" stroke="currentColor" strokeWidth={0.75} opacity={0.45} />
        </>
      )}
      {mode === "silk" && (
        <>
          {/* Distinct from vertical/radial: spiral arms + open ring, no center cross. */}
          <circle cx={7} cy={7} r={4.6} fill="none" stroke="currentColor" strokeWidth={0.85} opacity={0.4} />
          <path
            d="M7 7 C8.4 6.2, 9.8 4.6, 10.6 3.1 C11.2 4.8, 10.4 6.6, 9.1 7.6 C10.6 7.9, 11.8 9.1, 12.1 10.5 C10.4 10.2, 8.7 9.2, 7.7 7.9 C7.4 9.4, 6.2 10.7, 4.7 11.1 C4.9 9.5, 5.8 8, 7 7 Z"
            fill="currentColor"
            opacity={0.88}
          />
          <circle cx={7} cy={7} r={0.85} fill="currentColor" opacity={0.95} />
        </>
      )}
      {mode === "interval" && (
        <>
          <path d="M2.2 7 H5.2" stroke="currentColor" strokeWidth={1.4} strokeLinecap="round" />
          <path d="M6.2 7 H9.2" stroke="currentColor" strokeWidth={1.4} strokeLinecap="round" />
          <path d="M10.2 7 H11.8" stroke="currentColor" strokeWidth={1.4} strokeLinecap="round" />
        </>
      )}
    </svg>
  );
}

const SMART_SHAPE_KIND_LABELS: Record<
  Extract<StudioShapeKindVisual, "line" | "rect" | "circle" | "triangle" | "poly">,
  readonly [ko: string, en: string]
> = {
  line: ["선", "Line"],
  rect: ["네모", "Box"],
  circle: ["원", "Circle"],
  triangle: ["삼각", "Triangle"],
  poly: ["다각", "Polygon"],
};

/** 스마트 도형을 켰을 때 알아보는 도형 이름 줄. */
export function StudioSmartShapeKindRow({
  className,
  highlightKind = null,
}: {
  className?: string;
  /** Currently recognized kind — AutoDraw-class match cue. */
  highlightKind?: StudioShapeKindVisual | null;
}): ReactElement {
  const bt = useBilingual("studio.shapePicker");
  const kinds: Array<keyof typeof SMART_SHAPE_KIND_LABELS> = [
    "line",
    "rect",
    "circle",
    "triangle",
    "poly",
  ];
  return (
    <div
      data-studio-smart-shape-kinds="true"
      data-studio-smart-shape-match={highlightKind ?? undefined}
      role="list"
      aria-label={bt("인식 가능한 도형", "Shapes it recognizes")}
      className={cn(
        "grid grid-cols-5 gap-1 rounded-xl border border-line/45 bg-canvas/35 p-1.5",
        className
      )}
    >
      {kinds.map((kind) => {
        const active = highlightKind === kind;
        const label = SMART_SHAPE_KIND_LABELS[kind];
        return (
          <span
            key={kind}
            role="listitem"
            data-studio-smart-shape-kind={kind}
            data-active={active ? "true" : undefined}
            className={cn(
              "flex flex-col items-center gap-0.5 rounded-lg px-0.5 py-1.5 ring-1 transition-[background,box-shadow,transform,color] duration-200 ease-out",
              active
                ? "scale-[1.03] bg-accent-soft text-accent shadow-[0_1px_0_oklch(0.95_0.02_85_/_0.08)] ring-accent/40"
                : "bg-card/70 text-fg-2 ring-line/40"
            )}
          >
            <StudioShapeKindGlyph kind={kind} active={active} className="size-4" />
            <span
              className={cn(
                "text-xs font-semibold leading-none tracking-tight",
                active ? "text-accent" : "text-fg-3"
              )}
            >
              {bt(label[0], label[1])}
            </span>
          </span>
        );
      })}
    </div>
  );
}
