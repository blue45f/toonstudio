import { useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { CREATIVE_INPUT_LIMITS, creativeBlobDataUrl, creativeCanvasPng, decodeCreativeImage } from "./creative-input";
import type { CreativeReference } from "./creative-provider-schema";

type Point = { x: number; y: number };
type Stroke = { diameter: number; points: Point[] };
type Drawing = { pointerId: number; stroke: Stroke };
type Loaded = { source: CreativeReference; width: number; height: number };
const MAX_STROKES = 64;
const MAX_STROKE_POINTS = 4096;
const BUTTON = "min-h-11 min-w-11 rounded-xl border border-line bg-card px-3 py-2 text-sm font-semibold text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-50";

function paintStroke(context: CanvasRenderingContext2D, stroke: Stroke): void {
  const first = stroke.points[0]; if (!first) return;
  context.lineWidth = stroke.diameter; context.lineCap = "round"; context.lineJoin = "round";
  context.beginPath(); context.arc(first.x, first.y, stroke.diameter / 2, 0, Math.PI * 2); context.fill();
  if (stroke.points.length === 1) return;
  context.beginPath(); context.moveTo(first.x, first.y);
  for (const point of stroke.points.slice(1)) context.lineTo(point.x, point.y);
  context.stroke();
}

export function CreativeMaskEditor({ source, onMaskChange, disabled = false }: {
  readonly source: CreativeReference | null;
  readonly onMaskChange: (mask: CreativeReference | null) => void;
  readonly disabled?: boolean;
}) {
  const t = useBilingual("studio.generative.creativeMask"); const id = useId();
  const canvasRef = useRef<HTMLCanvasElement>(null); const imageRef = useRef<HTMLImageElement | null>(null);
  const strokes = useRef<Stroke[]>([]); const drawing = useRef<Drawing | null>(null); const cursor = useRef<Point>({ x: 0, y: 0 });
  const callback = useRef(onMaskChange); callback.current = onMaskChange;
  const currentSource = useRef(source); currentSource.current = source;
  const exportController = useRef<AbortController | null>(null); const generation = useRef(0); const revision = useRef(0);
  const [loaded, setLoaded] = useState<Loaded | null>(null); const [status, setStatus] = useState<"empty" | "loading" | "ready" | "error">("empty");
  const [brush, setBrush] = useState(48); const [strokeCount, setStrokeCount] = useState(0); const [encoding, setEncoding] = useState(false);
  const [error, setError] = useState<"load" | "encode" | "limit" | null>(null);
  const ready = status === "ready" && loaded?.source === source && source?.kind === "image";

  const redraw = (showCursor = false) => {
    const canvas = canvasRef.current; const image = imageRef.current;
    if (!canvas || !image) return;
    const context = canvas.getContext("2d"); if (!context) return;
    context.clearRect(0, 0, canvas.width, canvas.height); context.drawImage(image, 0, 0, canvas.width, canvas.height);
    context.save(); context.fillStyle = "#ffffff"; context.strokeStyle = "#ffffff"; context.globalAlpha = 0.6;
    for (const stroke of strokes.current) paintStroke(context, stroke);
    context.restore();
    if (showCursor) {
      context.save(); context.beginPath(); context.arc(cursor.current.x, cursor.current.y, brush / 2, 0, Math.PI * 2);
      context.strokeStyle = "#000000"; context.lineWidth = 3; context.stroke();
      context.strokeStyle = "#ffffff"; context.lineWidth = 1; context.stroke(); context.restore();
    }
  };
  const invalidateExport = () => {
    revision.current += 1; exportController.current?.abort(); exportController.current = null;
    setEncoding(false); callback.current(null);
  };

  useEffect(() => {
    const loadController = new AbortController(); const epoch = ++generation.current;
    revision.current += 1; exportController.current?.abort(); exportController.current = null;
    strokes.current = []; drawing.current = null; imageRef.current = null;
    setLoaded(null); setStrokeCount(0); setEncoding(false); setError(null); callback.current(null);
    const canvas = canvasRef.current;
    if (canvas) { canvas.width = 0; canvas.height = 0; }
    if (!source || source.kind !== "image") { setStatus("empty"); return () => loadController.abort(); }
    setStatus("loading");
    let ownedImage: HTMLImageElement | null = null;
    void decodeCreativeImage(source, loadController.signal).then((image) => {
      if (loadController.signal.aborted || epoch !== generation.current || currentSource.current !== source) { image.removeAttribute("src"); return; }
      ownedImage = image; imageRef.current = image;
      const target = canvasRef.current; const context = target?.getContext("2d");
      if (!target || !context) throw new Error("캔버스를 열 수 없어요.");
      target.width = image.naturalWidth; target.height = image.naturalHeight;
      context.drawImage(image, 0, 0, target.width, target.height);
      cursor.current = { x: target.width / 2, y: target.height / 2 };
      setLoaded({ source, width: target.width, height: target.height }); setStatus("ready");
    }).catch(() => {
      if (loadController.signal.aborted || epoch !== generation.current || currentSource.current !== source) return;
      ownedImage?.removeAttribute("src"); imageRef.current = null; setStatus("error"); setError("load");
    });
    return () => {
      loadController.abort(); exportController.current?.abort(); revision.current += 1; generation.current += 1;
      ownedImage?.removeAttribute("src"); imageRef.current = null; drawing.current = null;
      if (canvas) { canvas.width = 0; canvas.height = 0; }
    };
  }, [source]);

  const publishMask = () => {
    invalidateExport(); const target = canvasRef.current; const origin = currentSource.current;
    if (!target || !origin || !strokes.current.length || !ready) return;
    const controller = new AbortController(); exportController.current = controller;
    const exportRevision = revision.current; const epoch = generation.current;
    const mask = document.createElement("canvas"); mask.width = target.width; mask.height = target.height;
    const context = mask.getContext("2d");
    if (!context) { mask.width = 0; mask.height = 0; controller.abort(); exportController.current = null; setError("encode"); return; }
    context.fillStyle = "#000000"; context.fillRect(0, 0, mask.width, mask.height);
    context.fillStyle = "#ffffff"; context.strokeStyle = "#ffffff";
    for (const stroke of strokes.current) paintStroke(context, stroke);
    const width = mask.width; const height = mask.height; setEncoding(true); setError(null);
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
  };
  const position = (event: PointerEvent<HTMLCanvasElement>): Point | null => {
    const canvas = event.currentTarget; const box = canvas.getBoundingClientRect();
    if (!box.width || !box.height || !Number.isFinite(event.clientX) || !Number.isFinite(event.clientY)) return null;
    return { x: Math.max(0, Math.min(canvas.width, (event.clientX - box.left) * canvas.width / box.width)), y: Math.max(0, Math.min(canvas.height, (event.clientY - box.top) * canvas.height / box.height)) };
  };
  const start = (event: PointerEvent<HTMLCanvasElement>) => {
    if (!ready || disabled || drawing.current || event.button !== 0) return;
    const point = position(event); if (!point) return;
    if (strokes.current.length >= MAX_STROKES) { setError("limit"); return; }
    event.preventDefault(); event.currentTarget.focus(); event.currentTarget.setPointerCapture?.(event.pointerId);
    invalidateExport(); setError(null); cursor.current = point;
    const stroke: Stroke = { diameter: brush, points: [point] };
    strokes.current.push(stroke); drawing.current = { pointerId: event.pointerId, stroke }; setStrokeCount(strokes.current.length); redraw();
  };
  const move = (event: PointerEvent<HTMLCanvasElement>) => {
    const active = drawing.current;
    if (!active || active.pointerId !== event.pointerId || disabled) return;
    const point = position(event); if (!point) return;
    event.preventDefault(); cursor.current = point;
    if (active.stroke.points.length >= MAX_STROKE_POINTS) { setError("limit"); return; }
    const previous = active.stroke.points.at(-1);
    if (previous && Math.hypot(point.x - previous.x, point.y - previous.y) < 0.5) return;
    active.stroke.points.push(point); redraw();
  };
  const finish = (event: PointerEvent<HTMLCanvasElement>, cancelled = false) => {
    if (drawing.current?.pointerId !== event.pointerId) return;
    if (cancelled) strokes.current.pop();
    drawing.current = null;
    if (event.currentTarget.hasPointerCapture?.(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    setStrokeCount(strokes.current.length); redraw(); publishMask();
  };
  const clear = () => {
    if (disabled) return;
    drawing.current = null; strokes.current = []; setStrokeCount(0); setError(null); invalidateExport(); redraw();
  };
  const undo = () => {
    if (disabled || !strokes.current.length) return;
    drawing.current = null; strokes.current.pop(); setStrokeCount(strokes.current.length); setError(null); redraw(); publishMask();
  };
  const keyboard = (event: KeyboardEvent<HTMLCanvasElement>) => {
    if (!ready || disabled) return;
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z") { event.preventDefault(); undo(); return; }
    if (event.key === "Escape") { event.preventDefault(); clear(); return; }
    const step = event.shiftKey ? brush : Math.max(1, Math.round(brush / 4)); const canvas = event.currentTarget;
    const arrows: Readonly<Record<string, Point>> = { ArrowLeft: { x: -step, y: 0 }, ArrowRight: { x: step, y: 0 }, ArrowUp: { x: 0, y: -step }, ArrowDown: { x: 0, y: step } };
    const delta = arrows[event.key];
    if (delta) { event.preventDefault(); cursor.current = { x: Math.max(0, Math.min(canvas.width, cursor.current.x + delta.x)), y: Math.max(0, Math.min(canvas.height, cursor.current.y + delta.y)) }; redraw(true); return; }
    if (![" ", "Enter"].includes(event.key)) return;
    event.preventDefault(); if (strokes.current.length >= MAX_STROKES) { setError("limit"); return; }
    strokes.current.push({ diameter: brush, points: [{ ...cursor.current }] }); setStrokeCount(strokes.current.length); redraw(true); publishMask();
  };
  const errorCopy = error === "load" ? t("이미지를 열지 못했어요. 지원하는 이미지 원본을 다시 선택해 주세요.", "The image could not be opened. Select a supported source image again.")
    : error === "encode" ? t("마스크를 저장하지 못했어요. 선택 영역을 줄인 뒤 다시 그려 주세요.", "The mask could not be saved. Reduce the selection and try drawing again.")
      : error === "limit" ? t("그리기 한도에 도달했어요. 실행 취소하거나 선택을 지운 뒤 다시 그려 주세요.", "The drawing limit has been reached. Undo or clear the selection before drawing again.") : "";

  return <section aria-label={t("부분 편집 마스크", "Partial edit mask")} className="min-w-0 space-y-3 rounded-2xl border border-line bg-panel p-3 text-fg [word-break:keep-all]">
    <h3 className="text-base font-semibold">{t("수정할 영역 선택", "Select an area to edit")}</h3>
    <p id={`${id}-help`} className="text-sm leading-6 text-fg-2">{t("원본 위를 칠하면 해당 영역만 수정합니다. 마스크는 흰색이 수정, 검은색이 보호 영역이며 원본 크기를 유지합니다. 방향키로 위치를 옮기고 Space로 칠할 수도 있어요.", "Paint over the source to select an editable area. In the mask, white is editable and black is protected, at the original pixel size. You can also move with arrow keys and paint with Space.")}</p>
    <label htmlFor={`${id}-brush`} className="block text-sm text-fg-2">{t("브러시 크기 · 원본 픽셀", "Brush size · source pixels")}: {brush}
      <input id={`${id}-brush`} type="range" min="1" max="256" value={brush} disabled={!ready || disabled} onChange={(event) => setBrush(Number(event.target.value))} className="block min-h-11 w-full accent-accent" />
    </label>
    <div className="min-w-0 overflow-hidden rounded-xl border border-line bg-card">
      <canvas ref={canvasRef} role="img" aria-label={t("마스크 그리기 캔버스", "Mask drawing canvas")} aria-describedby={`${id}-help`} aria-disabled={!ready || disabled} tabIndex={ready && !disabled ? 0 : -1}
        className={`block h-auto w-full touch-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${ready ? "" : "hidden"}`} style={{ cursor: ready && !disabled ? "crosshair" : "default" }}
        onPointerDown={start} onPointerMove={move} onPointerUp={(event) => finish(event)} onPointerCancel={(event) => finish(event, true)} onLostPointerCapture={(event) => finish(event)} onKeyDown={keyboard} />
      {!ready && <p role="status" className="p-4 text-sm leading-6 text-fg-2">{status === "loading" ? t("원본 이미지의 실제 크기를 확인하고 있어요.", "Checking the source image's actual dimensions.") : t("이미지 원본을 선택하면 이곳에서 수정할 영역을 그릴 수 있어요.", "Select a source image to paint an editable area here.")}</p>}
    </div>
    <div className="flex flex-wrap gap-2">
      <button type="button" className={BUTTON} disabled={!ready || disabled || strokeCount === 0} onClick={undo} aria-keyshortcuts="Control+Z Meta+Z">{t("마스크 실행 취소", "Undo mask stroke")}</button>
      <button type="button" className={BUTTON} disabled={!ready || disabled || strokeCount === 0} onClick={clear}>{t("마스크 선택 지우기", "Clear mask selection")}</button>
    </div>
    <p role="status" aria-live="polite" className="min-h-6 text-sm leading-6 text-fg-2">{encoding ? t("원본 크기의 마스크를 만들고 있어요.", "Creating a mask at the original dimensions.") : ready && loaded ? t(`${loaded.width} × ${loaded.height}픽셀 · 선택 횟수 ${strokeCount}`, `${loaded.width} × ${loaded.height} pixels · ${strokeCount} strokes`) : ""}</p>
    {errorCopy && <p role="alert" className="text-sm leading-6 text-fg">{errorCopy}</p>}
  </section>;
}
