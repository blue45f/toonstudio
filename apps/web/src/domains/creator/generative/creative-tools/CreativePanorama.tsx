import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { useLocation } from "react-router-dom";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { CREATIVE_BUTTON, CREATIVE_FIELD } from "./CreativeToolOptions";
import { CREATIVE_INPUT_LIMITS } from "./creative-input";
import { exportPanoramaPng, loadPanoramaPlanes, type NamedPanoramaPlane } from "./creative-panorama-output";
import { createPanoramaProjection, PANORAMA_FACES, type PanoramaView } from "./creative-panorama-projection";
import type { CreativeArtifact, CreativeReference } from "./creative-provider-schema";

interface Props {
  readonly onLocalResult: (artifact: CreativeArtifact) => void;
  readonly initialReference?: CreativeReference | undefined;
}

const DEFAULT_VIEW: PanoramaView = { yaw: 0, pitch: 0, fov: 90 };
type Drag = { pointerId: number; x: number; y: number; view: PanoramaView };
type Process = { kind: "load" | "render"; progress: number };

function camera(view: PanoramaView, yaw: number, pitch: number, fov = view.fov): PanoramaView {
  return {
    yaw: ((Math.round(yaw) + 180) % 360 + 360) % 360 - 180,
    pitch: Math.max(-90, Math.min(90, Math.round(pitch))),
    fov: Math.max(20, Math.min(130, fov)),
  };
}

export function CreativePanorama({ onLocalResult, initialReference }: Props) {
  const t = useBilingual("studio.creative.panorama");
  const id = useId();
  const location = useLocation();
  const [planes, setPlanes] = useState<readonly NamedPanoramaPlane[]>([]);
  const [view, setView] = useState(DEFAULT_VIEW);
  const [dimensions, setDimensions] = useState({ width: "1920", height: "1080" });
  const [fullWidth, setFullWidth] = useState("4096");
  const [process, setProcess] = useState<Process | null>(null);
  const [error, setError] = useState("");
  const [previewError, setPreviewError] = useState("");
  const preview = useRef<HTMLCanvasElement>(null);
  const drag = useRef<Drag | null>(null);
  const work = useRef<AbortController | null>(null);
  const busy = process !== null;
  const width = Number(dimensions.width), height = Number(dimensions.height);
  const sphereWidth = Number(fullWidth);
  const validSize = [width, height].every((value) => Number.isSafeInteger(value) && value >= 1 && value <= CREATIVE_INPUT_LIMITS.maxEdge)
    && width * height <= CREATIVE_INPUT_LIMITS.maxPixels;
  const validSphere = Number.isSafeInteger(sphereWidth) && sphereWidth >= 2 && sphereWidth % 2 === 0
    && sphereWidth <= CREATIVE_INPUT_LIMITS.maxEdge && sphereWidth * sphereWidth / 2 <= CREATIVE_INPUT_LIMITS.maxPixels;
  const ratio = validSize ? width / height : 16 / 9;
  const previewWidth = Math.max(1, Math.min(480, Math.round(320 * ratio)));
  const previewHeight = Math.max(1, Math.min(320, Math.round(480 / ratio)));
  const names = [
    t("앞", "Front"), t("오른쪽", "Right"), t("뒤", "Back"),
    t("왼쪽", "Left"), t("위", "Top"), t("아래", "Bottom"),
  ];

  useLayoutEffect(() => () => {
    work.current?.abort();
    drag.current = null;
  }, [location]);

  useEffect(() => {
    const canvas = preview.current;
    if (!canvas || !planes.length) return;
    const frame = requestAnimationFrame(() => {
      try {
        const context = canvas.getContext("2d");
        if (!context) throw new Error(t("미리보기를 열 수 없어요.", "Preview unavailable."));
        const result = context.createImageData(previewWidth, previewHeight);
        createPanoramaProjection(planes, previewWidth, previewHeight, view)(result.data);
        context.putImageData(result, 0, 0);
        setPreviewError("");
      } catch (cause) {
        setPreviewError(cause instanceof Error ? cause.message : String(cause));
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [planes, previewWidth, previewHeight, view, t]);

  async function run(kind: Process["kind"], operation: (signal: AbortSignal) => Promise<void>) {
    if (work.current) return;
    const controller = new AbortController();
    work.current = controller;
    drag.current = null;
    setError("");
    setProcess({ kind, progress: 0 });
    try {
      await operation(controller.signal);
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      if (work.current === controller) {
        work.current = null;
        setProcess(null);
      }
    }
  }

  function load(inputs: readonly (File | CreativeReference)[]) {
    if (inputs.length === 0) return;
    void run("load", async (signal) => {
      const next = await loadPanoramaPlanes(inputs, signal);
      signal.throwIfAborted();
      setPlanes(next);
      setView(DEFAULT_VIEW);
      setFullWidth(String(next.length === 6 ? Math.min(4096, (next[0]?.width ?? 1024) * 4) : next[0]?.width ?? 4096));
      setPreviewError("");
    });
  }

  function render(full: boolean) {
    if (full ? !validSphere : !validSize) return;
    void run("render", async (signal) => {
      const result = await exportPanoramaPng(planes, full ? sphereWidth : width, full ? sphereWidth / 2 : height,
        full ? null : view, signal, (progress) => {
          if (!signal.aborted) setProcess({ kind: "render", progress });
        });
      signal.throwIfAborted();
      onLocalResult(result);
    });
  }

  function swapFace(index: number, target: number) {
    setPlanes((previous) => {
      const next = [...previous];
      const left = next[index], right = next[target];
      if (!left || !right) return previous;
      next[target] = left;
      next[index] = right;
      return next;
    });
  }

  function start(event: PointerEvent<HTMLCanvasElement>) {
    if (busy || event.button !== 0 || drag.current) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, view };
  }
  function move(event: PointerEvent<HTMLCanvasElement>) {
    const gesture = drag.current;
    if (busy || gesture?.pointerId !== event.pointerId) return;
    const degrees = gesture.view.fov / Math.max(1, event.currentTarget.getBoundingClientRect().width);
    setView(camera(gesture.view, gesture.view.yaw + (gesture.x - event.clientX) * degrees,
      gesture.view.pitch + (event.clientY - gesture.y) * degrees));
  }
  function end(event: PointerEvent<HTMLCanvasElement>) {
    if (drag.current?.pointerId === event.pointerId) drag.current = null;
  }
  function keyboard(event: KeyboardEvent<HTMLCanvasElement>) {
    if (busy || event.altKey || event.ctrlKey || event.metaKey) return;
    const step = event.shiftKey ? 15 : 2;
    const { yaw, pitch, fov } = view;
    switch (event.key) {
      case "ArrowLeft": setView(camera(view, yaw - step, pitch)); break;
      case "ArrowRight": setView(camera(view, yaw + step, pitch)); break;
      case "ArrowDown": setView(camera(view, yaw, pitch - step)); break;
      case "ArrowUp": setView(camera(view, yaw, pitch + step)); break;
      case "+": case "=": setView(camera(view, yaw, pitch, fov - step)); break;
      case "-": setView(camera(view, yaw, pitch, fov + step)); break;
      case "Home": setView(DEFAULT_VIEW); break;
      default: return;
    }
    event.preventDefault();
  }

  return <div className="grid min-w-0 gap-4 break-keep">
    <div className="grid gap-2">
      <p className="text-sm leading-6 text-fg-2">{t("2:1 전방위 사진 한 장을 열거나, 같은 자리에서 화각 90°로 촬영한 정사각형 여섯 장을 조합해요. 사진은 이 기기에서 처리해요.", "Open one 2:1 equirectangular image or six square 90° views taken from a single point. Processing stays on this device.")}</p>
      <label className="grid min-w-0 gap-1 text-xs text-fg-2">
        {t("사진 선택 · PNG, JPEG, WebP · 각 8MiB 이하", "Choose images · PNG, JPEG, WebP · 8 MiB each")}
        <input type="file" accept="image/png,image/jpeg,image/webp" multiple disabled={busy} className={CREATIVE_FIELD}
          onChange={(event) => { load(Array.from(event.currentTarget.files ?? [])); event.currentTarget.value = ""; }} />
      </label>
      {initialReference?.kind === "image" && <button type="button" disabled={busy} className={CREATIVE_BUTTON}
        onClick={() => load([initialReference])}>{t("연결한 2:1 사진 열기", "Open linked 2:1 image")}</button>}
    </div>
    {planes.length > 0 && <>
      <fieldset disabled={busy} className="grid min-w-0 gap-3">
        {planes.length === 6 ? <div className="grid min-w-0 gap-2">
          <p className="text-xs leading-5 text-fg-2">{t("각 방향의 파일을 고르면 두 위치가 서로 바뀌어요. 위 사진의 아래쪽과 아래 사진의 위쪽은 정면을 향해야 해요.", "Selecting a file swaps two faces. The bottom of the top image and the top of the bottom image must face front.")}</p>
          <div className="grid min-w-0 grid-cols-2 gap-2">
            {PANORAMA_FACES.map((face, index) => <label key={face} className="grid min-w-0 gap-1 text-xs text-fg-2">{names[index]}
              <select className={CREATIVE_FIELD} value={index} onChange={(event) => swapFace(index, Number(event.target.value))}>
                {planes.map((plane, sourceIndex) => <option key={plane.id} value={sourceIndex}>{plane.name}</option>)}
              </select>
            </label>)}
          </div>
        </div> : <p className="truncate text-xs text-fg-2">{planes[0]?.name} · {planes[0]?.width} × {planes[0]?.height}</p>}
        <div className="grid min-w-0 place-items-center overflow-hidden rounded-xl border border-line bg-panel">
          <canvas ref={preview} width={previewWidth} height={previewHeight} tabIndex={busy ? -1 : 0} role="img"
            aria-label={t("파노라마 시점 미리보기", "Panorama view preview")} aria-describedby={id}
            className="block h-auto max-h-80 w-full touch-none cursor-grab object-contain focus-visible:outline-2 focus-visible:outline-accent active:cursor-grabbing"
            onPointerDown={start} onPointerMove={move} onPointerUp={end} onPointerCancel={end} onLostPointerCapture={end} onKeyDown={keyboard} />
        </div>
        <p id={id} className="text-xs leading-5 text-fg-2">{t("드래그하거나 방향키로 둘러보세요. +와 −로 확대·축소하고 Home으로 정면에 돌아와요.", "Drag or use arrow keys to look around. Use + and − to zoom and Home to reset.")}</p>
        {(["yaw", "pitch", "fov"] as const).map((key) => <label key={key} className="grid gap-1 text-xs font-semibold text-fg">
          <span>{key === "yaw" ? t("좌우", "Yaw") : key === "pitch" ? t("상하", "Pitch") : t("수평 화각", "Horizontal field of view")} · {view[key]}°</span>
          <input type="range" className="min-h-11 w-full accent-accent" min={key === "yaw" ? -180 : key === "pitch" ? -90 : 20}
            max={key === "yaw" ? 180 : key === "pitch" ? 90 : 130} value={view[key]} step={1}
            onChange={(event) => setView({ ...view, [key]: Number(event.target.value) })} />
        </label>)}
        <div className="flex flex-wrap gap-2">
          <button type="button" className={CREATIVE_BUTTON} onClick={() => setView(DEFAULT_VIEW)}>{t("정면으로", "Reset view")}</button>
          <button type="button" className={CREATIVE_BUTTON} onClick={() => { setPlanes([]); setError(""); setPreviewError(""); }}>{t("원본 비우기", "Clear source")}</button>
        </div>
        <div className="grid grid-cols-2 gap-2">
          {(["width", "height"] as const).map((key) => <label key={key} className="grid gap-1 text-xs text-fg-2">
            {key === "width" ? t("장면 가로 · px", "View width · px") : t("장면 세로 · px", "View height · px")}
            <input type="number" step={1} min={1} max={CREATIVE_INPUT_LIMITS.maxEdge} className={CREATIVE_FIELD}
              value={dimensions[key]} onChange={(event) => setDimensions({ ...dimensions, [key]: event.target.value })} />
          </label>)}
        </div>
        {!validSize && <p role="alert" className="text-xs text-fg">{t("한 변 1~8,192px, 전체 16,777,216픽셀 이내로 입력해 주세요.", "Enter integer dimensions from 1 to 8,192 px, up to 16,777,216 pixels total.")}</p>}
        <button type="button" disabled={!validSize || Boolean(previewError)} className={CREATIVE_BUTTON} onClick={() => render(false)}>{t("현재 장면을 PNG로 만들기", "Create view PNG")}</button>
        <label className="grid gap-1 border-t border-line pt-3 text-xs text-fg-2">{t("전방위 가로 · px (세로는 절반)", "Panorama width · px (half-height)")}
          <input type="number" step={2} min={2} max={5792} className={CREATIVE_FIELD} value={fullWidth} onChange={(event) => setFullWidth(event.target.value)} />
        </label>
        {!validSphere && <p role="alert" className="text-xs text-fg">{t("가로는 2부터 5,792까지 짝수로 입력해 주세요.", "Enter an even width from 2 to 5,792.")}</p>}
        <button type="button" disabled={!validSphere} className={CREATIVE_BUTTON} onClick={() => render(true)}>{t("전체 파노라마를 2:1 PNG로 만들기", "Create full 2:1 panorama PNG")}</button>
      </fieldset>
    </>}
    {process && <div className="flex flex-wrap items-center justify-between gap-2">
      <span role="status" className="text-sm text-fg-2">{process.kind === "load" ? t("사진을 여는 중…", "Opening images…") :
        process.progress >= 95 ? t("PNG로 변환 중…", "Encoding PNG…") : t(`장면을 만드는 중 · ${process.progress}%`, `Rendering · ${process.progress}%`)}</span>
      <button type="button" className={CREATIVE_BUTTON} onClick={() => work.current?.abort()}>{t("작업 취소", "Cancel")}</button>
    </div>}
    {(error || previewError) && <p role="alert" className="rounded-xl border border-bad/40 p-3 text-sm text-fg [overflow-wrap:anywhere]">{error || previewError}</p>}
  </div>;
}
