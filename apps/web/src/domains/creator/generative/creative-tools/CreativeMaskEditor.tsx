import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { CREATIVE_INPUT_LIMITS, creativeBlobDataUrl, creativeCanvasPng, decodeCreativeImage } from "./creative-input";
import { copyCreativeMaskToOutput, drawCreativeMaskLayer, type CreativeMaskMode, type CreativeMaskPoint as Point, type CreativeMaskStroke as Stroke } from "./creative-mask-raster";
import type { CreativeReference } from "./creative-provider-schema";

type Drawing = { pointerId: number | null; stroke: Stroke; source: CreativeReference | null };
type Loaded = { source: CreativeReference; width: number; height: number };
const MAX_STROKES = 64;
const MAX_STROKE_POINTS = 4096;
const BUTTON = "min-h-11 min-w-11 rounded-xl border border-line bg-card px-3 py-2 text-sm font-semibold text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-50";

function appendPoint(stroke: Stroke, point: Point): boolean {
  const previous = stroke.points.at(-1);
  if (previous && Math.hypot(point.x - previous.x, point.y - previous.y) < 0.5) return true;
  if (stroke.points.length >= MAX_STROKE_POINTS) return false;
  stroke.points.push(point); return true;
}

export function CreativeMaskEditor({ source, onMaskChange, disabled = false, allowRectangle = false }: {
  readonly source: CreativeReference | null;
  readonly onMaskChange: (mask: CreativeReference | null) => void;
  readonly disabled?: boolean;
  readonly allowRectangle?: boolean;
}) {
  const t = useBilingual("studio.generative.creativeMask"); const id = useId();
  const canvasRef = useRef<HTMLCanvasElement>(null); const maskLayerRef = useRef<HTMLCanvasElement | null>(null);
  const imageRef = useRef<HTMLImageElement | null>(null);
  const strokes = useRef<Stroke[]>([]); const undone = useRef<Stroke[]>([]);
  const drawing = useRef<Drawing | null>(null); const cursor = useRef<Point>({ x: 0, y: 0 });
  const callback = useRef(onMaskChange); callback.current = onMaskChange;
  const currentSource = useRef(source); currentSource.current = source;
  const exportController = useRef<AbortController | null>(null); const generation = useRef(0); const revision = useRef(0);
  const [loaded, setLoaded] = useState<Loaded | null>(null); const [status, setStatus] = useState<"empty" | "loading" | "ready" | "error">("empty");
  const [brush, setBrush] = useState(48); const [strokeCount, setStrokeCount] = useState(0); const [encoding, setEncoding] = useState(false);
  const [mode, setMode] = useState<CreativeMaskMode>("paint"); const [redoCount, setRedoCount] = useState(0);
  const [rectangle, setRectangle] = useState(false);
  const [emptyMask, setEmptyMask] = useState(true);
  const [error, setError] = useState<"load" | "encode" | "limit" | null>(null);
  const ready = status === "ready" && loaded?.source === source && source?.kind === "image";

  const cancelDrawing = useCallback(() => {
    const active = drawing.current; if (!active) return;
    drawing.current = null;
    const canvas = canvasRef.current;
    if (active.pointerId !== null && canvas?.hasPointerCapture?.(active.pointerId)) canvas.releasePointerCapture(active.pointerId);
  }, []);
  const redraw = useCallback((showCursor = false) => {
    const canvas = canvasRef.current; const image = imageRef.current; const layer = maskLayerRef.current;
    if (!canvas || !image || !layer) return;
    const context = canvas.getContext("2d"); const selection = layer.getContext("2d"); if (!context || !selection) return;
    drawCreativeMaskLayer(selection, layer.width, layer.height, strokes.current, drawing.current?.stroke);
    context.clearRect(0, 0, canvas.width, canvas.height); context.drawImage(image, 0, 0, canvas.width, canvas.height);
    context.save(); context.globalAlpha = 0.6; context.drawImage(layer, 0, 0);
    context.restore();
    if (showCursor) {
      context.save(); context.beginPath(); context.arc(cursor.current.x, cursor.current.y, brush / 2, 0, Math.PI * 2);
      context.strokeStyle = "#000000"; context.lineWidth = 3; context.stroke();
      context.strokeStyle = "#ffffff"; context.lineWidth = 1; context.stroke(); context.restore();
    }
  }, [brush]);
  const invalidateExport = useCallback(() => {
    revision.current += 1; exportController.current?.abort(); exportController.current = null;
    setEncoding(false); setEmptyMask(true); callback.current(null);
  }, []);

  useEffect(() => {
    const loadController = new AbortController(); const epoch = ++generation.current;
    revision.current += 1; exportController.current?.abort(); exportController.current = null;
    strokes.current = []; undone.current = []; cancelDrawing(); imageRef.current = null;
    setLoaded(null); setStrokeCount(0); setRedoCount(0); setMode("paint"); setRectangle(false); setEncoding(false); setEmptyMask(true); setError(null); callback.current(null);
    const canvas = canvasRef.current;
    const layer = document.createElement("canvas"); layer.width = 0; layer.height = 0; maskLayerRef.current = layer;
    if (canvas) { canvas.width = 0; canvas.height = 0; }
    if (!source || source.kind !== "image") {
      setStatus("empty"); return () => { loadController.abort(); if (maskLayerRef.current === layer) maskLayerRef.current = null; };
    }
    setStatus("loading");
    let ownedImage: HTMLImageElement | null = null;
    void decodeCreativeImage(source, loadController.signal).then((image) => {
      if (loadController.signal.aborted || epoch !== generation.current || currentSource.current !== source) { image.removeAttribute("src"); return; }
      ownedImage = image; imageRef.current = image;
      const target = canvasRef.current; const context = target?.getContext("2d");
      // 선택 레이어는 매 내보내기마다 픽셀을 읽는다. 최초 컨텍스트부터 읽기용으로 열어
      // 반복 readback 뒤 렌더러가 바뀌면서 같은 획의 마스크 경계가 달라지는 일을 막는다.
      if (!target || !context || !layer.getContext("2d", { willReadFrequently: true })) throw new Error("캔버스를 열 수 없어요.");
      target.width = image.naturalWidth; target.height = image.naturalHeight;
      layer.width = target.width; layer.height = target.height;
      context.drawImage(image, 0, 0, target.width, target.height);
      cursor.current = { x: target.width / 2, y: target.height / 2 };
      setLoaded({ source, width: target.width, height: target.height }); setStatus("ready");
    }).catch(() => {
      if (loadController.signal.aborted || epoch !== generation.current || currentSource.current !== source) return;
      ownedImage?.removeAttribute("src"); imageRef.current = null; setStatus("error"); setError("load");
    });
    return () => {
      loadController.abort(); exportController.current?.abort(); revision.current += 1; generation.current += 1;
      ownedImage?.removeAttribute("src"); imageRef.current = null; cancelDrawing();
      if (canvas) { canvas.width = 0; canvas.height = 0; }
      layer.width = 0; layer.height = 0; if (maskLayerRef.current === layer) maskLayerRef.current = null;
    };
  }, [source, cancelDrawing]);

  const publishMask = useCallback(() => {
    invalidateExport(); const target = canvasRef.current; const origin = currentSource.current;
    if (!target || !origin || !strokes.current.length || !ready) return;
    const controller = new AbortController(); exportController.current = controller;
    const exportRevision = revision.current; const epoch = generation.current;
    const mask = document.createElement("canvas"); mask.width = target.width; mask.height = target.height;
    const context = mask.getContext("2d"); const selection = maskLayerRef.current?.getContext("2d");
    try {
      if (!context || !selection) throw new Error("마스크 캔버스를 열 수 없어요.");
      if (!copyCreativeMaskToOutput(selection, context, mask.width, mask.height)) {
        mask.width = 0; mask.height = 0; controller.abort(); exportController.current = null; setError(null); return;
      }
    } catch {
      mask.width = 0; mask.height = 0; controller.abort(); exportController.current = null; setError("encode"); return;
    }
    const width = mask.width; const height = mask.height; setEmptyMask(false); setEncoding(true); setError(null);
    void creativeCanvasPng(mask, controller.signal).then(async (blob) => {
      if (blob.size > CREATIVE_INPUT_LIMITS.imageBytes) throw new Error("마스크 용량을 줄여 주세요.");
      const dataUrl = await creativeBlobDataUrl(blob, controller.signal);
      if (controller.signal.aborted || revision.current !== exportRevision || generation.current !== epoch || currentSource.current !== origin) return;
      callback.current({ id: crypto.randomUUID(), name: `${origin.name.replace(/\.[^.]+$/, "")}-mask.png`, kind: "image", role: "mask", dataUrl, width, height });
    }).catch(() => {
      if (!controller.signal.aborted && revision.current === exportRevision && generation.current === epoch) setError("encode");
    }).finally(() => {
      mask.width = 0; mask.height = 0;
      if (revision.current === exportRevision && generation.current === epoch) { setEncoding(false); exportController.current = null; }
    });
  }, [invalidateExport, ready]);
  // 잠금·원본 전환을 거친 포인터는 다시 활성화돼도 이전 획을 확정할 수 없다.
  useLayoutEffect(() => {
    const active = drawing.current;
    if (!active || (!disabled && active.source === source && (allowRectangle || active.stroke.shape !== "rectangle"))) return;
    cancelDrawing(); redraw(); publishMask();
  }, [disabled, source, allowRectangle, cancelDrawing, redraw, publishMask]);
  const selectTool = (nextMode: CreativeMaskMode, nextRectangle: boolean) => {
    if (drawing.current) { cancelDrawing(); redraw(); publishMask(); }
    setMode(nextMode); setRectangle(nextRectangle);
  };
  const position = (event: PointerEvent<HTMLCanvasElement>): Point | null => {
    const canvas = event.currentTarget; const box = canvas.getBoundingClientRect();
    if (!box.width || !box.height || !Number.isFinite(event.clientX) || !Number.isFinite(event.clientY)) return null;
    return { x: Math.max(0, Math.min(canvas.width, (event.clientX - box.left) * canvas.width / box.width)), y: Math.max(0, Math.min(canvas.height, (event.clientY - box.top) * canvas.height / box.height)) };
  };
  const start = (event: PointerEvent<HTMLCanvasElement>) => {
    if (!ready || disabled || (drawing.current && drawing.current.pointerId !== null) || event.button !== 0) return;
    const point = position(event); if (!point) return;
    if (strokes.current.length >= MAX_STROKES) { setError("limit"); return; }
    event.preventDefault(); event.currentTarget.focus(); event.currentTarget.setPointerCapture?.(event.pointerId);
    invalidateExport(); setError(null); cursor.current = point;
    const stroke: Stroke = { mode, diameter: brush, points: [point] };
    if (allowRectangle && rectangle) stroke.shape = "rectangle";
    drawing.current = { pointerId: event.pointerId, stroke, source }; redraw();
  };
  const move = (event: PointerEvent<HTMLCanvasElement>) => {
    const active = drawing.current;
    if (!active || active.pointerId !== event.pointerId || disabled) return;
    const point = position(event); if (!point) return;
    event.preventDefault(); cursor.current = point;
    if (active.stroke.shape === "rectangle") { active.stroke.points[1] = point; redraw(); return; }
    const previousCount = active.stroke.points.length;
    if (!appendPoint(active.stroke, point)) { setError("limit"); return; }
    if (active.stroke.points.length !== previousCount) redraw();
  };
  const finish = (event: PointerEvent<HTMLCanvasElement>, cancelled = false) => {
    const active = drawing.current; if (!active || active.pointerId !== event.pointerId) return;
    let limited = false;
    if (!cancelled && !disabled && ready && active.source === source) {
      const point = position(event);
      if (point) {
        cursor.current = point;
        if (active.stroke.shape === "rectangle") {
          const first = active.stroke.points[0];
          if (first && first.x !== point.x && first.y !== point.y) {
            active.stroke.points[1] = point; strokes.current.push(active.stroke); undone.current = [];
          }
        } else if (appendPoint(active.stroke, point)) { strokes.current.push(active.stroke); undone.current = []; }
        else limited = true;
      }
    }
    cancelDrawing();
    setStrokeCount(strokes.current.length); setRedoCount(undone.current.length); redraw(); publishMask();
    if (limited) setError("limit");
  };
  const clear = () => {
    if (disabled) return;
    cancelDrawing(); strokes.current = []; undone.current = []; setStrokeCount(0); setRedoCount(0); setError(null); invalidateExport(); redraw();
  };
  const undo = () => {
    if (disabled) return;
    if (drawing.current) { cancelDrawing(); redraw(); publishMask(); return; }
    const stroke = strokes.current.pop(); if (!stroke) return;
    undone.current.push(stroke); setStrokeCount(strokes.current.length); setRedoCount(undone.current.length); setError(null); redraw(); publishMask();
  };
  const redo = () => {
    if (disabled) return;
    if (drawing.current) { cancelDrawing(); redraw(); publishMask(); return; }
    const stroke = undone.current.pop(); if (!stroke) return;
    strokes.current.push(stroke); setStrokeCount(strokes.current.length); setRedoCount(undone.current.length); setError(null); redraw(); publishMask();
  };
  const keyboard = (event: KeyboardEvent<HTMLCanvasElement>) => {
    if (!ready || disabled) return;
    if (event.ctrlKey || event.metaKey) {
      const key = event.key.toLowerCase();
      if (key === "z") { event.preventDefault(); if (event.shiftKey) redo(); else undo(); return; }
      if (key === "y") { event.preventDefault(); redo(); return; }
    }
    if (event.key === "Escape") { event.preventDefault(); clear(); return; }
    const step = event.shiftKey ? brush : Math.max(1, Math.round(brush / 4)); const canvas = event.currentTarget;
    const arrows: Readonly<Record<string, Point>> = { ArrowLeft: { x: -step, y: 0 }, ArrowRight: { x: step, y: 0 }, ArrowUp: { x: 0, y: -step }, ArrowDown: { x: 0, y: step } };
    const delta = arrows[event.key];
    if (delta) {
      event.preventDefault();
      cursor.current = { x: Math.max(0, Math.min(canvas.width, cursor.current.x + delta.x)), y: Math.max(0, Math.min(canvas.height, cursor.current.y + delta.y)) };
      if (drawing.current?.pointerId === null) drawing.current.stroke.points[1] = { ...cursor.current };
      redraw(true); return;
    }
    if (![" ", "Enter"].includes(event.key)) return;
    event.preventDefault(); if (strokes.current.length >= MAX_STROKES) { setError("limit"); return; }
    if (drawing.current && drawing.current.pointerId !== null) return;
    if (allowRectangle && rectangle) {
      if (!drawing.current) {
        drawing.current = { pointerId: null, source, stroke: { mode, diameter: brush, shape: "rectangle", points: [{ ...cursor.current }] } };
        invalidateExport(); redraw(true); return;
      }
      const first = drawing.current.stroke.points[0];
      if (!first || first.x === cursor.current.x || first.y === cursor.current.y) return;
      strokes.current.push(drawing.current.stroke); cancelDrawing();
    } else strokes.current.push({ mode, diameter: brush, points: [{ ...cursor.current }] });
    undone.current = [];
    setStrokeCount(strokes.current.length); setRedoCount(0); setError(null); redraw(true); publishMask();
  };
  const errorCopy = error === "load" ? t("이미지를 열지 못했어요. 지원하는 이미지 원본을 다시 선택해 주세요.", "The image could not be opened. Select a supported source image again.")
    : error === "encode" ? t("마스크를 저장하지 못했어요. 선택 영역을 줄인 뒤 다시 그려 주세요.", "The mask could not be saved. Reduce the selection and try drawing again.")
      : error === "limit" ? t("그리기 한도에 도달했어요. 실행 취소하거나 선택을 지운 뒤 다시 그려 주세요.", "The drawing limit has been reached. Undo or clear the selection before drawing again.") : "";

  return <section aria-label={t("부분 편집 마스크", "Partial edit mask")} className="min-w-0 space-y-3 rounded-2xl border border-line bg-panel p-3 text-fg [word-break:keep-all]">
    <h3 className="text-base font-semibold">{t("수정할 영역 선택", "Select an area to edit")}</h3>
    <p id={`${id}-help`} className="text-sm leading-6 text-fg-2">{t("칠한 영역을 수정하고 지우개로 선택을 줄입니다. 원본 크기의 흑백 마스크에서 흰색은 수정, 검은색은 보호 영역입니다. 방향키로 이동하고 Space로 선택한 도구를 사용할 수도 있어요.", "Paint an area to edit or reduce the selection with the eraser. The source-sized mask uses white for edits and black for protection. Move with arrow keys and use the selected tool with Space.")}</p>
    <div role="group" aria-label={t("마스크 도구", "Mask tools")} className="flex flex-wrap gap-2">
      <button type="button" className={`${BUTTON} ${mode === "paint" ? "border-accent" : ""}`} aria-pressed={mode === "paint"} disabled={!ready || disabled} onClick={() => selectTool("paint", rectangle)}>{t("마스크 칠하기", "Paint mask")}</button>
      <button type="button" className={`${BUTTON} ${mode === "erase" ? "border-accent" : ""}`} aria-pressed={mode === "erase"} disabled={!ready || disabled} onClick={() => selectTool("erase", rectangle)}>{t("마스크 지우개", "Mask eraser")}</button>
    </div>
    {allowRectangle ? <>
      <div className="flex flex-wrap gap-2" role="group" aria-label={t("마스크 그리기 도구", "Mask drawing tool")}>
        <button type="button" className={BUTTON} disabled={!ready || disabled} aria-pressed={!rectangle} onClick={() => selectTool(mode, false)}>{t("브러시", "Brush")}</button>
        <button type="button" className={BUTTON} disabled={!ready || disabled} aria-pressed={rectangle} onClick={() => selectTool(mode, true)}>{t("사각형", "Rectangle")}</button>
      </div>
      <p className="text-xs leading-5 text-fg-3">{t("사각형은 드래그하거나, 방향키로 첫 모서리에 이동한 뒤 Space를 누르고 반대 모서리에서 다시 Space를 눌러 완성해요.", "Drag a rectangle, or use arrow keys and Space to choose its first corner, then press Space at the opposite corner.")}</p>
    </> : null}
    <label htmlFor={`${id}-brush`} className="block text-sm text-fg-2">{t("브러시 크기 · 원본 픽셀", "Brush size · source pixels")}: {brush}
      <input id={`${id}-brush`} type="range" min="1" max="256" value={brush} disabled={!ready || disabled} onChange={(event) => setBrush(Number(event.target.value))} className="block min-h-11 w-full accent-accent" />
    </label>
    <div className="min-w-0 overflow-hidden rounded-xl border border-line bg-card">
      <canvas ref={canvasRef} role="img" aria-label={t("마스크 그리기 캔버스", "Mask drawing canvas")} aria-describedby={`${id}-help`} tabIndex={ready && !disabled ? 0 : -1}
        className={`block h-auto w-full touch-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${ready ? "" : "hidden"}`} style={{ cursor: ready && !disabled ? "crosshair" : "default" }}
        onPointerDown={start} onPointerMove={move} onPointerUp={(event) => finish(event)} onPointerCancel={(event) => finish(event, true)} onLostPointerCapture={(event) => finish(event, true)} onKeyDown={keyboard} />
      {!ready && <p role="status" className="p-4 text-sm leading-6 text-fg-2">{status === "loading" ? t("원본 이미지의 실제 크기를 확인하고 있어요.", "Checking the source image's actual dimensions.") : t("이미지 원본을 선택하면 이곳에서 수정할 영역을 그릴 수 있어요.", "Select a source image to paint an editable area here.")}</p>}
    </div>
    <div className="flex flex-wrap gap-2">
      <button type="button" className={BUTTON} disabled={!ready || disabled || strokeCount === 0} onClick={undo} aria-keyshortcuts="Control+Z Meta+Z">{t("마스크 실행 취소", "Undo mask stroke")}</button>
      <button type="button" className={BUTTON} disabled={!ready || disabled || redoCount === 0} onClick={redo} aria-keyshortcuts="Control+Shift+Z Meta+Shift+Z Control+Y Meta+Y">{t("마스크 다시 실행", "Redo mask stroke")}</button>
      <button type="button" className={BUTTON} disabled={!ready || disabled || strokeCount + redoCount === 0} onClick={clear}>{t("마스크 선택 지우기", "Clear mask selection")}</button>
    </div>
    <p role="status" aria-live="polite" className="min-h-6 text-sm leading-6 text-fg-2">{encoding ? t("원본 크기의 마스크를 만들고 있어요.", "Creating a mask at the original dimensions.") : ready && loaded ? t(`${loaded.width} × ${loaded.height}픽셀 · 선택 횟수 ${strokeCount}`, `${loaded.width} × ${loaded.height} pixels · ${strokeCount} strokes`) : ""}</p>
    {ready && strokeCount > 0 && emptyMask && !encoding && !error && <p role="status" className="text-sm leading-6 text-fg-2">{t("선택한 수정 영역이 없어요. 칠하기 도구로 영역을 다시 선택해 주세요.", "No editable area is selected. Use the paint tool to select an area again.")}</p>}
    {errorCopy && <p role="alert" className="text-sm leading-6 text-fg">{errorCopy}</p>}
  </section>;
}
