import { useEffect, useRef, useState, type PointerEvent } from "react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { downloadTextFile } from "@/shared/components/contract-review/contract-review-export";
import { drawCreativeMaskLayer, type CreativeMaskStroke } from "../../generative/creative-tools/creative-mask-raster";
import { readComicImage } from "../comic-image-io";
import { fontFor, newLetter, originalFingerprint, readLetters, renderLetters, saveLetters, type Letter, type LetterPreset } from "./lettering";
import { applyTone, cells, clamp, edit, fitPhoto, renderCollage, step, timeline, type Photo, type Point, type Tone } from "./paint-model";
import { CollageControls, control, grid, LetterControls, Slider, ToneControls } from "./PaintControls";

type Props = {
  mode: "collage" | "tone" | "lettering";
  source: string;
  preset?: LetterPreset;
  disabled: boolean;
  onResult: (dataUrl: string) => void;
};

type Editor = {
  letters: Letter[]; photos: Photo[]; layout: number; gap: number;
  tone: Tone; strokes: CreativeMaskStroke[]; entire: boolean;
};
function initial(width: number, height: number, preset?: LetterPreset): Editor {
  return {
    letters: [newLetter(width, height, preset)], layout: 12, gap: 14,
    photos: Array.from({ length: 8 }, () => ({ index: 0, zoom: 1, x: 0, y: 0 })),
    tone: { pattern: "round", angle: 45, frequency: 48, density: 50 }, strokes: [], entire: false,
  };
}

async function loadImage(url: string) {
  if (!/^data:image\/(?:png|jpeg|webp);base64,/iu.test(url)) throw new Error("image");
  const image = new Image();
  image.src = url;
  await image.decode();
  if (!image.naturalWidth || !image.naturalHeight || image.naturalWidth * image.naturalHeight > 4_000_000
      || Math.max(image.naturalWidth, image.naturalHeight) > 2048) throw new Error("size");
  return image;
}

function redraw(canvas: HTMLCanvasElement, images: HTMLImageElement[], state: Editor, mode: Props["mode"]) {
  const ctx = canvas.getContext("2d", { willReadFrequently: mode === "tone" });
  if (!ctx) throw new Error("canvas");
  const { width, height } = canvas;
  ctx.clearRect(0, 0, width, height);
  if (mode === "collage") {
    renderCollage(ctx, state.layout, state.photos, images, state.gap);
    return true;
  }
  ctx.drawImage(images[0], 0, 0);
  if (mode === "lettering") return renderLetters(ctx, state.letters) > 0;
  if (!state.entire && !state.strokes.length) return false;
  const image = ctx.getImageData(0, 0, width, height);
  let mask: Uint8ClampedArray | null = null;
  if (!state.entire) {
    const layer = document.createElement("canvas"); layer.width = width; layer.height = height;
    const brush = layer.getContext("2d"); if (!brush) throw new Error("canvas");
    drawCreativeMaskLayer(brush, width, height, state.strokes);
    mask = brush.getImageData(0, 0, width, height).data;
    layer.width = 0;
  }
  const { pixels, marked } = applyTone(image.data, width, mask, state.tone);
  image.data.set(pixels); ctx.putImageData(image, 0, 0);
  return marked;
}

async function waitForFonts(letters: Letter[]) {
  if (!document.fonts) return;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      Promise.all(letters.filter(l => l.visible && l.text).map(l => document.fonts.load(fontFor(l), l.text))),
      new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error("fonts")), 10_000); }),
    ]);
  } finally { clearTimeout(timer); }
}

export default function ComicPaintEditor(props: Props) {
  return <ImageLoader key={props.mode + "/" + props.preset + "/" + props.source} {...props} />;
}

function ImageLoader(props: Props) {
  const t = useBilingual("comic.paint");
  const [attempt, setAttempt] = useState(0);
  const [image, setImage] = useState<HTMLImageElement | null>(null);
  const [failed, setFailed] = useState(false);
  const { source } = props;
  useEffect(() => {
    if (!source) return;
    let cancelled = false;
    void loadImage(source).then(loaded => { if (!cancelled) setImage(loaded); })
      .catch(() => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; };
  }, [source, attempt]);
  if (!source) return <p>{t("원본 이미지를 선택하세요.", "Choose a source image.")}</p>;
  if (failed) return <div role="alert">{t("이미지를 열 수 없어요.", "Could not open the image.")}
    <button type="button" className={control} onClick={() => { setFailed(false); setAttempt(n => n + 1); }}>{t("다시 시도", "Retry")}</button>
  </div>;
  if (!image) return <p role="status">{t("이미지를 여는 중…", "Opening image…")}</p>;
  return <EditorCanvas {...props} original={image} />;
}

function EditorCanvas({ mode, source, preset, disabled, onResult, original }: Props & { original: HTMLImageElement }) {
  const t = useBilingual("comic.paint");
  const canvas = useRef<HTMLCanvasElement>(null);
  const active = useRef<{ id: number; start: Point; stroke: CreativeMaskStroke } | null>(null);
  const controller = useRef<AbortController | null>(null);
  const w = original.naturalWidth, h = original.naturalHeight;
  const [images, setImages] = useState([original]);
  const [history, setHistory] = useState(() => timeline(initial(w, h, preset)));
  const [index, setIndex] = useState(0);
  const [brush, setBrush] = useState(52);
  const [erase, setErase] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [preview, setPreview] = useState<{ state: Editor; ready: boolean; error: boolean } | null>(null);
  const [cursor, setCursor] = useState<Point>({ x: Math.round(w / 2), y: Math.round(h / 2) });
  const state = history.present;
  const { letters, photos, layout, strokes, entire, tone } = state;
  const current = Math.min(index, mode === "collage" ? cells(layout).length - 1 : letters.length - 1);
  const letter = letters[current], photo = photos[current];
  const canRender = preview?.state === state && preview.ready;
  const change = (patch: Partial<Editor>) => {
    setError(""); setHistory(previous => edit(previous, { ...previous.present, ...patch }));
  };
  const changeLetter = (patch: Partial<Letter>) => change({ letters: letters.map((l, i) => i === current ? { ...l, ...patch } : l) });
  const changePhoto = (patch: Partial<Photo>) => change({ photos: photos.map((p, i) => i === current ? { ...p, ...patch } : p) });
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      if (!canvas.current) return;
      try {
        const ready = redraw(canvas.current, images, state, mode);
        setPreview({ state, ready, error: false });
      } catch { setPreview({ state, ready: false, error: true }); }
    });
    return () => cancelAnimationFrame(frame);
  }, [images, state, mode]);

  useEffect(() => () => { controller.current?.abort(); controller.current = null; active.current = null; }, []);
  useEffect(() => {
    if (disabled) { controller.current?.abort(); active.current = null; }
  }, [disabled]);
  const run = async (operation: (signal: AbortSignal) => Promise<void>, why: string) => {
    if (disabled || controller.current) return;
    const task = new AbortController(); controller.current = task; setBusy(true); setError("");
    try { await operation(task.signal); }
    catch { if (!task.signal.aborted) setError(why); }
    finally {
      if (controller.current === task) { controller.current = null; setBusy(false); }
    }
  };

  const addPhoto = (file: File) => run(async signal => {
    if (images.length >= 8) throw new RangeError("photos");
    const image = await loadImage(await readComicImage(file));
    if (signal.aborted) return;
    setImages([...images, image]);
    changePhoto({ index: images.length, zoom: 1, x: 0, y: 0 });
  }, t("사진을 열지 못했어요. 다른 파일을 선택하세요.", "Choose a different photo."));
  const save = () => run(async signal => {
    const digest = await originalFingerprint(source);
    if (signal.aborted) return;
    if (!downloadTextFile("toonstudio-letters.json", saveLetters(letters, w, h, digest), "application/json")) throw new Error("download");
  }, t("문자 레이어 저장에 실패했어요.", "Could not save text layers."));
  const read = (file: File) => run(async signal => {
    if (file.size > 65536) throw new RangeError("size");
    const restored = readLetters(await file.text(), w, h, await originalFingerprint(source));
    if (signal.aborted) return;
    setIndex(0); change({ letters: restored });
  }, t("같은 원본에서 저장한 문자 레이어 문서를 선택하세요.", "Open a text document saved for this original."));
  const commit = (download: boolean) => run(async signal => {
    if (mode === "lettering") await waitForFonts(letters);
    if (signal.aborted) return;
    const output = canvas.current;
    if (!output || !redraw(output, images, state, mode)) throw new Error("render");
    const png = output.toDataURL("image/png");
    if (!png.startsWith("data:image/png;base64,")) throw new Error("png");
    if (download) {
      const anchor = document.createElement("a"); anchor.href = png; anchor.download = mode + ".png"; anchor.click();
    } else onResult(png);
  }, t("PNG를 만들 수 없어요. 이미지와 문자 범위를 확인하세요.", "Check the image and text bounds and try again."));

  const point = (event: PointerEvent<HTMLCanvasElement>) => {
    const target = event.currentTarget, rect = target.getBoundingClientRect();
    return { x: clamp(Math.round((event.clientX - rect.left) * target.width / rect.width), 0, target.width),
      y: clamp(Math.round((event.clientY - rect.top) * target.height / rect.height), 0, target.height) };
  };
  const mark = (stroke: CreativeMaskStroke) => {
    if (strokes.length >= 160) { setError(t("마스크를 비우거나 이전 획을 취소하세요.", "Clear the mask or undo a stroke.")); return; }
    change({ strokes: [...strokes, stroke] });
  };
  const strokeAt = (start: Point): CreativeMaskStroke => ({ diameter: brush, mode: erase ? "erase" : "paint", points: [start] });
  const startDrag = (event: PointerEvent<HTMLCanvasElement>) => {
    if (active.current || disabled || busy || event.button !== 0 || (mode === "tone" && entire)) return;
    if (mode === "tone" && strokes.length >= 160) {
      setError(t("마스크를 비우거나 이전 획을 취소하세요.", "Clear the mask or undo a stroke.")); return;
    }
    const start = point(event);
    active.current = { id: event.pointerId, start, stroke: strokeAt(start) };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const moveDrag = (event: PointerEvent<HTMLCanvasElement>) => {
    const drag = active.current;
    if (!drag || drag.id !== event.pointerId || disabled || busy || mode !== "tone") return;
    const points = drag.stroke.points, p = point(event), last = points[points.length - 1];
    if (Math.hypot(last.x - p.x, last.y - p.y) < 1) return;
    if (points.length >= 2048) {
      active.current = null;
      setHistory(previous => ({ ...previous, present: { ...previous.present } }));
      setError(t("한 획이 너무 길어 취소했어요. 나눠 그리세요.", "Stroke cancelled. Use shorter strokes.")); return;
    }
    points.push(p);
    const ctx = event.currentTarget.getContext("2d");
    if (ctx) {
      ctx.save(); ctx.strokeStyle = erase ? "white" : "black"; ctx.globalAlpha = 0.4;
      ctx.lineCap = "round"; ctx.lineWidth = brush; ctx.beginPath(); ctx.moveTo(last.x, last.y); ctx.lineTo(p.x, p.y); ctx.stroke(); ctx.restore();
    }
  };
  const endDrag = (event: PointerEvent<HTMLCanvasElement>) => {
    const drag = active.current;
    if (!drag || drag.id !== event.pointerId || disabled || busy) return;
    active.current = null;
    const p = point(event);
    if (mode === "tone") { mark(drag.stroke); setCursor(p); }
    if (mode === "lettering") changeLetter(p);
    if (mode === "collage") {
      const cell = cells(layout)[current], box = fitPhoto(cell, images[photo.index], photo);
      const offset = (n: number, px: number, overflow: number) => overflow > 0.01 ? clamp(n + px / overflow, -1, 1) : n;
      changePhoto({ x: offset(photo.x, p.x - drag.start.x, box.width - cell.width),
        y: offset(photo.y, p.y - drag.start.y, box.height - cell.height) });
    }
  };
  const cancelDrag = (event: PointerEvent<HTMLCanvasElement>) => {
    if (active.current?.id !== event.pointerId) return;
    active.current = null;
    setHistory(previous => ({ ...previous, present: { ...previous.present } }));
  };

  return <fieldset disabled={disabled || busy} className="grid min-w-0 gap-3 text-sm text-fg [word-break:keep-all]">
    <legend className="pb-2 font-semibold">{mode === "collage" ? t("컷 배치", "Collage") : mode === "tone" ? t("수동 스크린톤", "Manual tones") : t("문자 편집", "Lettering")}</legend>
    <div className="flex flex-wrap gap-2">
      <button className={control} type="button" disabled={!history.past.length} onClick={() => { setError(""); setHistory(old => step(old, true)); }}>{t("되돌리기", "Undo")}</button>
      <button className={control} type="button" disabled={!history.future.length} onClick={() => { setError(""); setHistory(old => step(old, false)); }}>{t("다시 실행", "Redo")}</button>
      <button className={control} type="button" onClick={() => { setIndex(0); change(initial(w, h, preset)); }}>{t("편집 초기화", "Reset edits")}</button>
    </div>
    <canvas ref={canvas} className="mx-auto block h-auto max-h-[60dvh] max-w-full touch-none rounded-lg border border-line"
      width={mode === "collage" ? 1600 : w} height={mode === "collage" ? 2000 : h}
      role="img" aria-label={t("편집 미리보기", "Edit preview")}
      onPointerDown={startDrag} onPointerMove={moveDrag} onPointerUp={endDrag} onPointerCancel={cancelDrag} onLostPointerCapture={cancelDrag} />
    {preview?.state === state && preview.error && <p role="alert">{mode === "lettering"
      ? t("문구나 꼬리가 영역을 벗어났어요. 크기와 위치를 조절하세요.", "Adjust the text or tail so it fits.")
      : t("미리보기를 만들 수 없어요. 편집을 되돌리세요.", "Could not render preview. Undo your edit.")}</p>}
    {mode === "collage" && <>
      <p>{t("편집할 칸을 고르고 확대 후 드래그하세요.", "Choose a panel, zoom, then drag.")}</p>
      <CollageControls layout={layout} current={current} gap={state.gap} photo={photo} count={images.length}
        onLayout={n => { setIndex(0); change({ layout: n }); }} onSelect={setIndex} onGap={gap => change({ gap })} onPhoto={changePhoto} onUpload={addPhoto} />
    </>}
    {mode === "tone" && <>
      <div className="flex flex-wrap gap-2">
        <button className={control} type="button" aria-pressed={entire} onClick={() => change({ entire: !entire })}>{entire ? t("마스크로 돌아가기", "Use mask") : t("전체 적용", "Apply to all")}</button>
        <button className={control} type="button" onClick={() => change({ strokes: [], entire: false })}>{t("마스크 지우기", "Clear mask")}</button>
        {!entire && <button className={control} type="button" aria-pressed={erase} onClick={() => setErase(!erase)}>{erase ? t("지우개 사용 중", "Erasing") : t("브러시 사용 중", "Painting")}</button>}
      </div>
      {!entire && <>
        <p>{t("원하는 곳을 칠하거나 좌표를 선택해 점을 찍으세요.", "Paint a region or place a dot by coordinates.")} {strokes.length}/160</p>
        <div className={grid}>
          <Slider label={t("브러시 크기", "Brush size")} value={brush} min={1} max={400} onValue={setBrush} />
          <button className={control} type="button" onClick={() => mark(strokeAt(cursor))}>{t("지정 위치에 찍기", "Place dot")}</button>
          <Slider label="X" value={cursor.x} max={w} onValue={x => setCursor({ ...cursor, x })} />
          <Slider label="Y" value={cursor.y} max={h} onValue={y => setCursor({ ...cursor, y })} />
        </div>
      </>}
      <ToneControls tone={tone} onEdit={patch => change({ tone: { ...tone, ...patch } })} />
    </>}
    {mode === "lettering" && <>
      <LetterControls letters={letters} current={current} onSelect={setIndex}
        onEdit={(next, i) => { setIndex(i); change({ letters: next }); }} onSave={save} onRead={read}
        onAdd={() => { setIndex(letters.length); change({ letters: [...letters, newLetter(w, h, preset)] }); }} />
      <div className={grid}>
        <Slider label={t("글자 크기", "Font size")} value={letter.size} min={8} max={160} onValue={size => changeLetter({ size })} />
        <Slider label={t("문자 영역 너비", "Text width")} value={letter.width} min={1} max={w} onValue={width => changeLetter({ width })} />
        <Slider label="X" value={letter.x} max={w} onValue={x => changeLetter({ x })} />
        <Slider label="Y" value={letter.y} max={h} onValue={y => changeLetter({ y })} />
        {(letter.kind === "speech" || letter.kind === "thought") && <>
          <Slider label={t("꼬리 X", "Tail X")} value={letter.tailX} max={w} onValue={tailX => changeLetter({ tailX })} />
          <Slider label={t("꼬리 Y", "Tail Y")} value={letter.tailY} max={h} onValue={tailY => changeLetter({ tailY })} />
        </>}
      </div>
    </>}
    <div className="flex flex-wrap gap-2">
      <button type="button" className={control} disabled={!canRender} onClick={() => void commit(true)}>{t("PNG 다운로드", "Download PNG")}</button>
      <button type="button" className={control} disabled={!canRender} onClick={() => void commit(false)}>{t("결과로 보내기", "Use result")}</button>
    </div>
    {busy && <p role="status">{t("처리 중…", "Working…")}</p>}
    {error && <p role="alert">{error}</p>}
  </fieldset>;
}
