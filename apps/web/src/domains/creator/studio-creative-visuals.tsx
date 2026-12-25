/**
 * Creative-feature visual glyphs — AutoDraw / CSP / Canva / Concepts style
 * mini illustrations for tools, not brand clones. Pure presentation.
 */
/* eslint-disable react-refresh/only-export-components -- shape kind maps + picker kinds shared with StudioPage / options bar */
import { r3c07StatusText } from "./studio-panel-extended-status-i18n";
import { STUDIO_DRAW_SHAPE_PICKER_KINDS as DRAW_SHAPE_PICKER_KINDS } from "./brush/studio-draw-hud";
import { StudioToolHintTarget } from "./inspector/StudioToolHint";

import type { StudioToolHintSpec } from "./studio-tool-hints";
import type { ReactElement } from "react";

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

/** Mini shape icons for smart-shape / shape tool pickers (Photopea/Canva). */
export function StudioShapeKindGlyph({
  kind,
  className,
  active = false,
  filled = false,
}: {
  kind: StudioShapeKindVisual;
  className?: string;
  active?: boolean;
  filled?: boolean;
}): ReactElement {
  const stroke = "currentColor";
  const fill = filled ? "currentColor" : "none";
  const fillOp = filled ? 0.22 : undefined;
  return (
    <svg
      aria-hidden
      width={18}
      height={18}
      viewBox="0 0 18 18"
      className={cn(active ? "text-accent" : "text-fg-2", className)}
      data-studio-shape-glyph={kind}
    >
      {kind === "line" && (
        <path d="M3 13 L15 5" fill="none" stroke={stroke} strokeWidth={1.75} strokeLinecap="round" />
      )}
      {kind === "rect" && (
        <rect
          x={3.5}
          y={4.5}
          width={11}
          height={9}
          rx={1.5}
          fill={fill}
          fillOpacity={fillOp}
          stroke={stroke}
          strokeWidth={1.6}
        />
      )}
      {kind === "circle" && (
        <circle
          cx={9}
          cy={9}
          r={5.2}
          fill={fill}
          fillOpacity={fillOp}
          stroke={stroke}
          strokeWidth={1.6}
        />
      )}
      {kind === "ellipse" && (
        <ellipse
          cx={9}
          cy={9}
          rx={6.2}
          ry={4.5}
          fill={fill}
          fillOpacity={fillOp}
          stroke={stroke}
          strokeWidth={1.6}
        />
      )}
      {kind === "triangle" && (
        <path
          d="M9 3.5 L14.5 14 H3.5 Z"
          fill={fill}
          fillOpacity={fillOp}
          stroke={stroke}
          strokeWidth={1.6}
          strokeLinejoin="round"
        />
      )}
      {kind === "poly" && (
        <path
          d="M9 2.8 L14.2 6.2 L12.8 12.5 H5.2 L3.8 6.2 Z"
          fill={fill}
          fillOpacity={fillOp}
          stroke={stroke}
          strokeWidth={1.5}
          strokeLinejoin="round"
        />
      )}
      {kind === "star" && (
        <path
          d="M9 2.5 L10.7 6.8 L15.3 7.1 L11.7 10 L12.9 14.5 L9 12.2 L5.1 14.5 L6.3 10 L2.7 7.1 L7.3 6.8 Z"
          fill={fill}
          fillOpacity={fillOp}
          stroke={stroke}
          strokeWidth={1.35}
          strokeLinejoin="round"
        />
      )}
      {kind === "arrow" && (
        <path
          d="M3 9 H12 M12 9 L8.5 5.5 M12 9 L8.5 12.5"
          fill="none"
          stroke={stroke}
          strokeWidth={1.65}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}
    </svg>
  );
}

/** Visual shape picker tile grid used in tool options / inspector. */
export function StudioShapePickerGrid({
  kinds = STUDIO_DRAW_SHAPE_PICKER_KINDS,
  activeKind,
  onSelect,
  filled = false,
  showLabels = false,
  className,
}: {
  kinds?: readonly StudioShapePickerItem[];
  activeKind: string;
  onSelect: (kind: string) => void;
  /** Preview glyphs with soft fill (when shape fill is on). */
  filled?: boolean;
  /** Prefer glyph-only; labels remain available through ARIA and the rich hint. */
  showLabels?: boolean;
  className?: string;
}): ReactElement {
  const bt = useBilingual("studio.shapePicker");
  return (
    <div
      data-studio-shape-picker="true"
      role="listbox"
      aria-label={bt("도형 종류", "Shapes")}
      className={cn(
        showLabels ? "grid grid-cols-4 gap-1.5" : "grid grid-cols-4 gap-1 sm:grid-cols-7",
        className
      )}
    >
      {kinds.map((item) => {
        const active = activeKind === item.kind;
        const glyph = studioDrawShapeToGlyph(item.kind);
        const canFill = item.kind !== "line" && item.kind !== "arrow";
        const hint = studioShapePickerHint(item);
        const unavailableReason = shapePickerUnavailableReason(item);
        return (
          <StudioToolHintTarget
            key={item.kind}
            hint={hint}
            preferredSide="left"
            unavailableReason={unavailableReason}
            className="w-full"
          >
            <button
              type="button"
              role="option"
              aria-selected={active}
              aria-label={shapeName(item)}
              aria-disabled={item.disabled || undefined}
              onClick={() => {
                if (!item.disabled) onSelect(item.kind);
              }}
              className={cn(
                "flex w-full flex-col items-center gap-1 rounded-xl border transition-[background,border-color,box-shadow,transform] duration-150",
                "hover:-translate-y-px hover:shadow-sm aria-disabled:cursor-not-allowed aria-disabled:opacity-45 aria-disabled:hover:translate-y-0 aria-disabled:hover:shadow-none",
                showLabels ? "px-1 py-1.5" : "aspect-square place-items-center p-1.5",
                active
                  ? "border-accent/55 bg-accent-soft/50 text-fg shadow-sm ring-1 ring-accent/20"
                  : "border-line/70 bg-card/90 text-fg-2 hover:border-line hover:bg-raised"
              )}
            >
              <span
                className={cn(
                  "grid place-items-center rounded-lg border",
                  showLabels ? "size-8" : "size-9",
                  active
                    ? "border-accent/40 bg-canvas/50 text-accent"
                    : "border-line/50 bg-canvas/40"
                )}
              >
                <StudioShapeKindGlyph kind={glyph} active={active} filled={filled && canFill} />
              </span>
              {showLabels ? (
                <span className="text-xs font-bold leading-none tracking-tight">{shapeName(item)}</span>
              ) : null}
            </button>
          </StudioToolHintTarget>
        );
      })}
    </div>
  );
}

/**
 * Compact horizontal shape chips for tool-options / mobile dock (CSP/Photopea).
 * Glyph-first, label optional — denser than the inspector grid.
 */
export function StudioShapePickerStrip({
  kinds = STUDIO_DRAW_SHAPE_PICKER_KINDS,
  activeKind,
  onSelect,
  filled = false,
  showLabels = false,
  className,
}: {
  kinds?: readonly StudioShapePickerItem[];
  activeKind: string;
  onSelect: (kind: string) => void;
  filled?: boolean;
  showLabels?: boolean;
  className?: string;
}): ReactElement {
  const bt = useBilingual("studio.shapePicker");
  return (
    <div
      data-studio-shape-strip="true"
      role="listbox"
      aria-label={bt("도형 모양", "Shapes")}
      className={cn(
        "flex max-w-full items-center gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden",
        className
      )}
    >
      {kinds.map((item) => {
        const active = activeKind === item.kind;
        const glyph = studioDrawShapeToGlyph(item.kind);
        const canFill = item.kind !== "line" && item.kind !== "arrow";
        const hint = studioShapePickerHint(item);
        const unavailableReason = shapePickerUnavailableReason(item);
        return (
          <StudioToolHintTarget
            key={item.kind}
            hint={hint}
            preferredSide="top"
            unavailableReason={unavailableReason}
            className="shrink-0"
          >
            <button
              type="button"
              role="option"
              aria-selected={active}
              aria-label={shapeName(item)}
              aria-disabled={item.disabled || undefined}
              onClick={() => {
                if (!item.disabled) onSelect(item.kind);
              }}
              className={cn(
                "inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border transition-[background,border-color,box-shadow,transform] duration-150",
                "hover:-translate-y-px aria-disabled:cursor-not-allowed aria-disabled:opacity-45 aria-disabled:hover:translate-y-0",
                showLabels ? "px-1.5 text-xs font-bold" : "w-8 justify-center px-0",
                active
                  ? "border-accent/55 bg-accent-soft/55 text-fg shadow-sm ring-1 ring-accent/20"
                  : "border-line/70 bg-card/90 text-fg-2 hover:border-line hover:bg-raised"
              )}
            >
              <span
                className={cn(
                  "grid size-6 place-items-center rounded-md",
                  active ? "bg-canvas/40 text-accent" : "text-current"
                )}
              >
                <StudioShapeKindGlyph kind={glyph} active={active} filled={filled && canFill} />
              </span>
              {showLabels ? <span className="pr-0.5">{shapeName(item)}</span> : null}
            </button>
          </StudioToolHintTarget>
        );
      })}
    </div>
  );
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
