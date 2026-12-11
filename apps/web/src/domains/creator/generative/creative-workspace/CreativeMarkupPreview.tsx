import { ArrowUpRight, MoveUpRight, Square } from "lucide-react";
import { useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { isValidMarkup, MARKUP_MAX_THICKNESS, markupSegments, type CreativeMarkup } from "./creative-markup";
import type { CreativeRaster } from "./creative-raster";

const BUTTON = "inline-flex min-h-11 min-w-11 items-center justify-center gap-1 rounded-xl border border-line bg-card px-3 py-2 text-sm font-semibold text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-50";
const FIELD = "min-h-11 min-w-0 w-full rounded-xl border border-line bg-panel px-2 text-sm text-fg focus-visible:outline-2 focus-visible:outline-accent";
type Size = Pick<CreativeRaster, "width" | "height">;

function startMarkup({ width, height }: Size): CreativeMarkup {
  return {
    type: "markup", shape: "arrow", color: "#e11d48",
    thickness: Math.max(1, Math.round(Math.min(width, height) / 64)),
    x1: Math.floor(width / 4), y1: Math.floor(height / 4),
    x2: Math.floor(width * 0.75), y2: Math.floor(height * 0.75),
  };
}

function imagePoint(event: PointerEvent<SVGSVGElement>, { width, height }: Size) {
  const box = event.currentTarget.getBoundingClientRect();
  const scale = Math.min(box.width / width, box.height / height);
  if (!Number.isFinite(scale) || scale <= 0) return null;
  const pixel = (offset: number, length: number) => Math.max(0, Math.min(length - 1, Math.floor(offset / scale + length / 2)));
  return {
    x: pixel(event.clientX - box.left - box.width / 2, width),
    y: pixel(event.clientY - box.top - box.height / 2, height),
  };
}

interface PreviewProps {
  readonly children: ReactNode;
  readonly size: Size;
  readonly disabled: boolean;
  readonly draft: CreativeMarkup | null;
  readonly onChange: (mark: CreativeMarkup | null) => void;
  readonly onApply: (mark: CreativeMarkup) => void;
}

export function CreativeMarkupPreview({ children, size, disabled, draft, onChange, onApply }: PreviewProps) {
  const bt = useBilingual("studio.creative.imageMarkup");
  const { width, height } = size;
  const toggle = useRef<HTMLButtonElement>(null);
  const [drag, setDrag] = useState<{ id: number; mark: CreativeMarkup } | null>(null);
  const preview = drag?.mark ?? draft;
  const valid = draft && isValidMarkup(size, draft);
  const cancel = () => { setDrag(null); onChange(null); toggle.current?.focus(); };
  const updateDrag = (event: PointerEvent<SVGSVGElement>, finish: boolean) => {
    if (!drag || drag.id !== event.pointerId || !draft || disabled) return;
    const point = imagePoint(event, size);
    const mark = point && { ...drag.mark, x2: point.x, y2: point.y };
    if (finish) {
      setDrag(null);
      if (mark && (mark.x1 !== mark.x2 || mark.y1 !== mark.y2)) onChange(mark);
    } else if (mark) setDrag({ id: drag.id, mark });
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (draft && !event.nativeEvent.isComposing && event.key === "Escape") { event.stopPropagation(); cancel(); }
  };
  return <div className="min-w-0 space-y-3">
    <div className="flex min-h-64 min-w-0 items-center justify-center overflow-hidden rounded-2xl border border-line p-3"
      style={{ backgroundImage: "conic-gradient(from 90deg,#cbd5e1 25%,#f8fafc 0 50%,#cbd5e1 0 75%,#f8fafc 0)", backgroundSize: "20px 20px" }}>
      <div className="relative min-w-0 max-w-full">
        {children}
        {draft && !disabled ? <svg aria-hidden="true" viewBox={`0 0 ${width} ${height}`} className="absolute inset-0 h-full w-full cursor-crosshair touch-none"
          onPointerDown={(event) => {
            if (drag || !event.isPrimary || event.button !== 0) return;
            const point = imagePoint(event, size);
            if (!point) return;
            toggle.current?.focus({ preventScroll: true });
            event.currentTarget.setPointerCapture(event.pointerId);
            setDrag({ id: event.pointerId, mark: { ...draft, x1: point.x, y1: point.y, x2: point.x, y2: point.y } });
          }}
          onPointerMove={(event) => updateDrag(event, false)}
          onPointerUp={(event) => updateDrag(event, true)}
          onPointerCancel={(event) => { if (event.pointerId === drag?.id) setDrag(null); }}
          onLostPointerCapture={(event) => { if (event.pointerId === drag?.id) setDrag(null); }}>
          {preview && isValidMarkup(size, preview) ? markupSegments(preview).map(([x1, y1, x2, y2], index) =>
            <line key={index} x1={x1 + 0.5} y1={y1 + 0.5} x2={x2 + 0.5} y2={y2 + 0.5}
              stroke={preview.color} strokeWidth={preview.thickness} strokeLinecap="round" />) : null}
        </svg> : null}
      </div>
    </div>
    <button ref={toggle} type="button" onKeyDown={onKeyDown} className={BUTTON} disabled={disabled || width * height === 1} aria-expanded={!!draft}
      onClick={() => draft ? cancel() : onChange(startMarkup(size))}><ArrowUpRight size={16} aria-hidden="true" />
      {draft ? bt("표시 취소", "Cancel annotation") : bt("화살표·테두리", "Arrows and outlines")}</button>
    {draft ? <fieldset disabled={disabled || !!drag} className="min-w-0 space-y-3 rounded-2xl border border-line p-3">
      <legend className="px-1 text-sm font-bold">{bt("이미지에 표시", "Annotate image")}</legend>
      <p className="text-sm leading-6 text-fg-2">{bt("이미지 위를 드래그하거나 좌표를 입력하세요. 표시를 적용하면 이미지에 합쳐집니다.", "Drag on the image or enter pixel coordinates. Apply to merge the annotation into the image.")}</p>
      <div className="flex flex-wrap gap-2">
        {([["arrow", bt("화살표", "Arrow"), ArrowUpRight], ["box", bt("사각형", "Rectangle"), Square], ["line", bt("직선", "Line"), MoveUpRight]] as const).map(([shape, label, Icon]) =>
          <button key={shape} type="button" onKeyDown={onKeyDown} aria-pressed={shape === draft.shape} className={BUTTON + " aria-pressed:border-accent aria-pressed:ring-1 aria-pressed:ring-accent"}
            onClick={() => onChange({ ...draft, shape })}><Icon size={16} aria-hidden="true" />{label}</button>)}
      </div>
      <div className="grid min-w-0 grid-cols-2 gap-2 sm:grid-cols-3">
        {([["x1", bt("시작 X", "Start X"), width - 1], ["y1", bt("시작 Y", "Start Y"), height - 1],
          ["x2", bt("끝 X", "End X"), width - 1], ["y2", bt("끝 Y", "End Y"), height - 1],
          ["thickness", bt("선 굵기(px)", "Stroke (px)"), MARKUP_MAX_THICKNESS]] as const).map(([key, label, max]) =>
          <label key={key} className="min-w-0 text-xs"><span className="mb-1 block">{label}</span>
            <input onKeyDown={onKeyDown} type="number" className={FIELD} min={key === "thickness" ? 1 : 0} max={max} step={1}
              value={Number.isFinite(draft[key]) ? draft[key] : ""}
              onChange={(event) => onChange({ ...draft, [key]: event.target.valueAsNumber })} />
          </label>)}
        <label className="min-w-0 text-xs"><span className="mb-1 block">{bt("선 색상", "Stroke color")}</span>
          <input onKeyDown={onKeyDown} type="color" className={FIELD + " h-11"} value={draft.color} onChange={(event) => onChange({ ...draft, color: event.target.value })} />
        </label>
      </div>
      {!valid ? <p role="status" className="text-sm">{bt("이미지 안에서 다른 두 점을 고르고 굵기는 1~64px로 지정하세요. 사각형은 폭과 높이가 모두 필요해요.", "Choose distinct points in the image and a stroke of 1–64 px. A rectangle needs both width and height.")}</p> : null}
      <button type="button" onKeyDown={onKeyDown} className={BUTTON + " w-full"} disabled={!valid} onClick={() => {
        if (valid) { onApply(draft); toggle.current?.focus(); }
      }}>{bt("표시 적용", "Apply annotation")}</button>
    </fieldset> : null}
  </div>;
}
