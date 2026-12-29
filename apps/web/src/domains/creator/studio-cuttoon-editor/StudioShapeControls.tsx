import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useLayoutEffect, useRef, type ComponentProps, type ComponentType, type Dispatch, type SetStateAction } from "react";
import type { DrawShapeKind } from "../workspace/editor-tool-model";
import { STUDIO_DRAW_SHAPE_PICKER_KINDS } from "../brush/studio-draw-hud";
import { StudioShapePickerGrid, StudioShapeKindGlyph, studioDrawShapeToGlyph } from "../studio-creative-visuals";
import { studioSwatchBackground } from "../brush/studio-swatch-background";
import { StudioToolArtwork } from "../tool-artwork/StudioToolArtwork";

interface Props {
  readonly drawShape: DrawShapeKind;
  readonly setDrawShape: (kind: DrawShapeKind) => void;
  readonly shapeFill: boolean;
  readonly setShapeFill: Dispatch<SetStateAction<boolean>>;
  readonly color: string;
  readonly brushOpacity: number;
  readonly strokeWidth: number;
  readonly viewScale?: number;
  readonly picker?: ComponentType<ComponentProps<typeof StudioShapePickerGrid>>;
  readonly focusSelection?: boolean;
}

/** 모양을 먼저 고르고, 닫힌 도형에만 채우기를 켠다. 앞서 고른 설정은 그대로 둔다. */
export function StudioShapeControls({
  picker: Picker = StudioShapePickerGrid, focusSelection, drawShape, shapeFill, setDrawShape, setShapeFill, color, brushOpacity, strokeWidth, viewScale = 1,
}: Props) {
  const bt = useBilingual("studio.drawingClarity");
  const root = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (focusSelection && (document.activeElement === document.body || !root.current?.contains(document.activeElement))) {
      root.current?.querySelector<HTMLButtonElement>('[role="option"][aria-selected="true"]')?.focus({ preventScroll: true });
    }
  }, [focusSelection]);
  const closed = drawShape !== "line" && drawShape !== "arrow";
  return (
    <div ref={root} className="@container grid gap-2" data-studio-shape-controls="true">
      <Picker activeKind={drawShape} filled={shapeFill} kinds={STUDIO_DRAW_SHAPE_PICKER_KINDS}
        onSelect={kind => {
          const selected = STUDIO_DRAW_SHAPE_PICKER_KINDS.find(item => item.kind === kind);
          if (selected) setDrawShape(selected.kind);
        }} />
      <div className="flex items-stretch gap-2">
        <div
          role="img"
          data-studio-shape-preview={drawShape}
          aria-label={bt(`도형 미리보기 · ${strokeWidth}px · ${Math.round(brushOpacity * 100)}%`, `Shape preview · ${strokeWidth}px · ${Math.round(brushOpacity * 100)}%`)}
          className="grid size-12 shrink-0 place-items-center overflow-hidden rounded-lg border border-line [forced-color-adjust:none]"
          style={studioSwatchBackground}
        >
          <StudioShapeKindGlyph kind={studioDrawShapeToGlyph(drawShape)} filled={shapeFill}
            ink={{ color, opacity: brushOpacity, width: strokeWidth * viewScale }} className="size-11" />
        </div>
        <button
          type="button"
          className="flex min-h-11 min-w-0 flex-1 items-center justify-center gap-2 rounded-lg border border-line bg-card px-1 [word-break:keep-all] text-xs font-semibold text-fg aria-pressed:border-accent aria-pressed:bg-accent-soft disabled:text-fg-2"
          aria-label={bt("도형 채우기", "Fill the shape")}
          aria-pressed={closed && shapeFill}
          disabled={!closed}
          onClick={() => setShapeFill(value => !value)}
        >
          <StudioToolArtwork tool="fill" />
          {closed
            ? shapeFill ? bt("도형 채우기 켜짐", "Fill the shape · On") : bt("도형 채우기 꺼짐", "Fill the shape · Off")
            : bt("선과 화살표는 채울 수 없어요", "Lines and arrows have no fill")}
        </button>
      </div>
    </div>
  );
}
