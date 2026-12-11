import { useEffect, useRef, useState, type PointerEvent } from "react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { decodeCreativeImage } from "../../generative/creative-tools/creative-input";
import { comicReference, validateComicImageSize } from "../comic-image-io";
import { DEFAULT_VIEW, dragPanorama, projectPanorama, type PanoramaViewpoint } from "./panorama";

interface Props {
  readonly source: string;
  readonly disabled: boolean;
  readonly onCapture: (dataUrl: string) => void;
}
type Pixels = Parameters<typeof projectPanorama>[0];
interface Drag {
  id: number; x: number; y: number; width: number; initial: PanoramaViewpoint;
}

const layouts = [
  { label: "16∶9", width: 1024, height: 576 },
  { label: "1∶1", width: 1024, height: 1024 },
  { label: "9∶16", width: 576, height: 1024 },
];
const control = "min-h-11 min-w-11 max-w-full rounded-lg border border-line bg-card px-3 py-2 text-sm text-fg focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-50";

async function decodePanorama(source: string, signal: AbortSignal): Promise<Pixels | null> {
  const image = await decodeCreativeImage(comicReference(source), signal);
  const canvas = document.createElement("canvas");
  try {
    signal.throwIfAborted();
    const { naturalWidth: width, naturalHeight: height } = image;
    validateComicImageSize(width, height);
    if (width !== height * 2) return null;
    canvas.width = width; canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw Error();
    ctx.drawImage(image, 0, 0);
    const { data } = ctx.getImageData(0, 0, width, height);
    if (!(data instanceof Uint8ClampedArray)) throw Error();
    return { width, height, data };
  } finally {
    canvas.width = 0; canvas.height = 0; image.removeAttribute("src");
  }
}

function paint(canvas: HTMLCanvasElement, pixels: Pixels, view: PanoramaViewpoint) {
  const ctx = canvas.getContext("2d");
  if (!ctx) throw Error();
  const { width, height } = canvas;
  const frame = ctx.createImageData(width, height);
  if (!(frame.data instanceof Uint8ClampedArray)) throw Error();
  projectPanorama(pixels, { width, height, data: frame.data }, view);
  ctx.putImageData(frame, 0, 0);
}

export default function PanoramaView({ source, disabled, onCapture }: Props) {
  const bt = useBilingual("studio.comic.panorama");
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState<{ source: string; attempt: number; pixels: Pixels | null | "error" }>();
  useEffect(() => {
    const controller = new AbortController();
    void decodePanorama(source, controller.signal).then(pixels => {
      if (!controller.signal.aborted) setLoaded({ source, attempt, pixels });
    }).catch(() => {
      if (!controller.signal.aborted) setLoaded({ source, attempt, pixels: "error" });
    });
    return () => controller.abort();
  }, [source, attempt]);
  if (!loaded || loaded.source !== source || loaded.attempt !== attempt) {
    return <p role="status">{bt("사진을 확인하는 중…", "Checking the photo…")}</p>;
  }
  if (loaded.pixels === "error") {
    return <div role="alert" className="text-sm">
      {bt("사진을 열지 못했어요.", "Could not open this photo.")}
      <button type="button" disabled={disabled} className={control} onClick={() => setAttempt(n => n + 1)}>
        {bt("다시 시도", "Retry")}
      </button>
    </div>;
  }
  if (!loaded.pixels) return <p className="text-sm text-fg-2">
    {bt("일반 사진은 그대로 변환하세요. 가로가 세로의 두 배인 360° 사진은 시야를 조절할 수 있어요.",
      "Use this photo as is. To adjust the viewpoint, select a 360° photo twice as wide as it is tall.")}
  </p>;
  return <Camera pixels={loaded.pixels} disabled={disabled} onCapture={onCapture} />;
}

function Camera({ pixels, disabled, onCapture }: Pick<Props, "disabled" | "onCapture"> & { pixels: Pixels }) {
  const bt = useBilingual("studio.comic.panorama");
  const [view, setView] = useState(DEFAULT_VIEW);
  const [layout, setLayout] = useState(0);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const preview = useRef<HTMLCanvasElement>(null);
  const drag = useRef<Drag | null>(null);
  const size = layouts[layout];
  useEffect(() => {
    if (disabled) drag.current = null;
  }, [disabled]);
  useEffect(() => {
    const id = requestAnimationFrame(() => {
      if (!preview.current) return;
      try { paint(preview.current, pixels, view); setFailed(false); }
      catch { setFailed(true); }
    });
    return () => cancelAnimationFrame(id);
  }, [view, pixels, layout, retry]);

  function move(event: PointerEvent<HTMLCanvasElement>) {
    const start = drag.current;
    if (disabled || !start || start.id !== event.pointerId) return;
    setView(dragPanorama(start.initial, event.clientX - start.x, event.clientY - start.y, start.width));
  }
  function end(event: PointerEvent<HTMLCanvasElement>) {
    if (drag.current?.id === event.pointerId) drag.current = null;
  }
  function capture() {
    if (disabled || failed || drag.current) return;
    const canvas = document.createElement("canvas");
    let png: string;
    try {
      canvas.width = size.width; canvas.height = size.height;
      paint(canvas, pixels, view);
      png = canvas.toDataURL("image/png");
      if (!png.startsWith("data:image/png;base64,") || png.length > 8 * 1024 * 1024) throw Error();
    } catch {
      setFailed(true); return;
    } finally { canvas.width = 0; canvas.height = 0; }
    onCapture(png);
  }
  const sliders: [keyof PanoramaViewpoint, string, number, number][] = [
    ["yaw", bt("방향", "Heading"), -180, 180],
    ["pitch", bt("상하 각도", "Pitch"), -90, 90],
    ["fov", bt("수평 화각", "Horizontal field of view"), 30, 120],
  ];
  return <fieldset className="grid min-w-0 gap-3 rounded-xl border border-line p-3 text-sm text-fg [word-break:keep-all]" disabled={disabled}>
    <legend className="font-semibold">{bt("360° 사진 구도", "360° photo framing")}</legend>
    <p className="text-fg-2">{bt("사진을 끌거나 슬라이더로 시야를 맞추세요.", "Drag the photo or use the sliders to frame your shot.")}</p>
    <canvas ref={preview} width={size.width / 2} height={size.height / 2}
      className="mx-auto block h-auto max-w-full rounded-lg"
      style={{ touchAction: disabled ? "auto" : "none", cursor: disabled ? "default" : "grab" }}
      aria-label={bt("파노라마 구도 미리보기", "Panorama framing preview")}
      onPointerDown={event => {
        if (disabled || event.button !== 0 || drag.current) return;
        event.currentTarget.setPointerCapture?.(event.pointerId);
        drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY, initial: view,
          width: event.currentTarget.getBoundingClientRect().width };
      }}
      onPointerMove={move} onPointerUp={end} onPointerCancel={end} onLostPointerCapture={end} />
    {sliders.map(([field, label, min, max]) => <label key={field} className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)_4ch] items-center gap-2">
      {label}
      <input className="min-h-11 w-full min-w-0" type="range" min={min} max={max} value={view[field]}
        onChange={event => setView({ ...view, [field]: event.target.valueAsNumber })} />
      <span className="text-right tabular-nums">{view[field]}°</span>
    </label>)}
    <div className="flex min-w-0 flex-wrap items-center gap-2">
      <select className={control} value={layout} aria-label={bt("캡처 비율", "Capture aspect ratio")}
        onChange={event => setLayout(event.target.selectedIndex)}>
        {layouts.map((item, i) => <option key={item.label} value={i}>{item.label}</option>)}
      </select>
      <button type="button" className={control} onClick={() => { setView(DEFAULT_VIEW); setLayout(0); }}>{bt("초기화", "Reset")}</button>
      <button type="button" className={control} onClick={capture} disabled={failed}>
        {bt("구도 캡처", "Capture view")} · {size.width} × {size.height}
      </button>
    </div>
    {failed && <div role="alert">
      {bt("구도를 그리지 못했어요.", "Unable to render this view.")}
      <button className={control} type="button" onClick={() => setRetry(n => n + 1)}>{bt("다시 시도", "Retry")}</button>
    </div>}
  </fieldset>;
}
