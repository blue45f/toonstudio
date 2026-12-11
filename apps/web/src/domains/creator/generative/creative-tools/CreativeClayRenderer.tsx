import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from "react";
import { useLocation } from "react-router-dom";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { CREATIVE_BUTTON, CREATIVE_FIELD } from "./CreativeToolOptions";
import { exportClayRotation } from "./creative-clay-export";
import { checkClayFileSize } from "./creative-clay-model";
import { INITIAL_CLAY_VIEW, openClayScene, type ClayView } from "./creative-clay-scene";
import { creativeCanvasPng } from "./creative-input";
import type { CreativeArtifact } from "./creative-provider-schema";

type Drag = { readonly pointer: number; readonly x: number; readonly y: number; readonly start: ClayView };
type Props = { readonly onLocalResult: (artifact: CreativeArtifact) => void };

function readBinary(file: File, signal: AbortSignal) {
  checkClayFileSize(file.size);
  signal.throwIfAborted();
  return new Promise<Uint8Array>((resolve, reject) => {
    const reader = new FileReader();
    const stop = () => reader.abort();
    const done = () => signal.removeEventListener("abort", stop);
    reader.onabort = () => { done(); reject(new DOMException("Cancelled", "AbortError")); };
    reader.onerror = () => { done(); reject(reader.error); };
    reader.onload = () => {
      done();
      if (!(reader.result instanceof ArrayBuffer) || reader.result.byteLength !== file.size) {
        reject(new Error("GLB read failed"));
      } else resolve(new Uint8Array(reader.result));
    };
    signal.addEventListener("abort", stop, { once: true });
    try { reader.readAsArrayBuffer(file); }
    catch (cause) { done(); reject(cause); }
  });
}

export function CreativeClayRenderer({ onLocalResult }: Props) {
  const t = useBilingual("studio.creative.clay");
  const location = useLocation();
  const host = useRef<HTMLDivElement>(null);
  const scene = useRef<ReturnType<typeof openClayScene> | null>(null);
  const task = useRef<AbortController | null>(null);
  const drag = useRef<Drag | null>(null);
  const [view, setView] = useState(INITIAL_CLAY_VIEW);
  const [fileName, setFileName] = useState("");
  const [busy, setBusy] = useState<"load" | "image" | "video" | null>(null);
  const [seconds, setSeconds] = useState(5);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState("");

  useLayoutEffect(() => () => { task.current?.abort(); drag.current = null; }, [location]);
  useLayoutEffect(() => () => {
    scene.current?.close();
    scene.current = null;
  }, []);

  useEffect(() => {
    try { scene.current?.draw(view); }
    catch (cause) { setError(String(cause)); }
  }, [view]);

  const lost = () => {
    task.current?.abort();
    scene.current?.close();
    scene.current = null;
    setFileName("");
    setError(t("3D 미리보기 연결이 끊겼어요. 모델을 다시 열어 주세요.", "The 3D context was lost. Open the model again."));
  };
  async function run(type: NonNullable<typeof busy>, action: (signal: AbortSignal) => Promise<void>) {
    if (task.current) return;
    const controller = new AbortController();
    task.current = controller;
    drag.current = null;
    setBusy(type);
    setProgress(0);
    setError("");
    try { await action(controller.signal); }
    catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : t("처리하지 못했어요. 다시 시도해 주세요.", "Could not complete the operation. Please try again."));
    } finally {
      if (task.current === controller) {
        task.current = null;
        setBusy(null);
      }
    }
  }

  function open(file: File | null) {
    void run("load", async (signal) => {
      const bytes = file ? await readBinary(file, signal) : null;
      signal.throwIfAborted();
      if (!host.current) return;
      const next = openClayScene(bytes, lost);
      scene.current?.close();
      scene.current = next;
      host.current.replaceChildren(next.canvas);
      setView(INITIAL_CLAY_VIEW);
      setFileName(file?.name || t("예제 조형물", "Sample sculpture"));
    });
  }

  function exportView(type: "image" | "video") {
    const active = scene.current;
    if (!active) return;
    void run(type, async (signal) => {
      try {
        const result: CreativeArtifact = type === "image"
          ? { kind: "image", name: "clay-view.png", blob: await creativeCanvasPng(active.draw(view), signal) }
          : await exportClayRotation((angle) => active.draw(view, angle), seconds, signal, setProgress);
        signal.throwIfAborted();
        if (scene.current === active) onLocalResult(result);
      } finally {
        if (scene.current === active) active.draw(view);
      }
    });
  }

  function move(event: PointerEvent<HTMLDivElement>) {
    const start = drag.current;
    if (!start || start.pointer !== event.pointerId || busy) return;
    const scale = 180 / Math.max(1, event.currentTarget.clientWidth);
    const yaw = start.start.yaw + (event.clientX - start.x) * scale;
    const elevation = start.start.elevation + (event.clientY - start.y) * scale;
    setView({ ...start.start, yaw: Math.round(((yaw % 360) + 540) % 360 - 180), elevation: Math.round(Math.max(-70, Math.min(70, elevation))) });
  }

  return <section className="min-w-0 space-y-4 break-keep" aria-label={t("클레이 렌더", "Clay render")}>
    <p className="text-sm leading-6 text-fg-2">{t("정적 GLB를 이 기기에서 단색으로 렌더해요. 모델에 포즈가 있으면 변형을 먼저 구워 주세요. 단일 파일 · 최대 32 MiB", "Render a static GLB locally in one color. Bake any pose before export. One embedded file, up to 32 MiB.")}</p>
    <label className="block space-y-1 text-sm font-semibold">
      <span>{t("GLB 모델 열기", "Open GLB model")}</span>
      <input type="file" className={CREATIVE_FIELD} disabled={Boolean(busy)} accept=".glb,model/gltf-binary" onChange={(event) => {
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value = "";
        if (file) open(file);
      }} />
    </label>
    <button type="button" className={CREATIVE_BUTTON} disabled={Boolean(busy)} onClick={() => open(null)}>{t("예제 조형물 열기", "Open sample sculpture")}</button>
    {error ? <p role="alert" className="rounded-xl border border-bad p-3 text-sm [overflow-wrap:anywhere]">{error}</p> : null}
    <div ref={host} role="group" aria-label={t("클레이 미리보기 · 드래그 또는 아래 슬라이더로 조절", "Clay preview · drag or use the sliders below")}
      hidden={!fileName}
      className="aspect-square touch-none overflow-hidden rounded-xl border border-line bg-panel"
      onPointerDown={(event) => {
        if (busy || event.button !== 0 || !event.isPrimary) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = { pointer: event.pointerId, x: event.clientX, y: event.clientY, start: view };
      }}
      onPointerMove={move} onLostPointerCapture={() => { drag.current = null; }} />
    {fileName ? <>
      <p className="truncate text-sm text-fg-2">{fileName}</p>
      <fieldset disabled={Boolean(busy)} className="min-w-0 space-y-3">
        <legend className="mb-2 text-sm font-bold">{t("드래그해 돌리거나 아래에서 구도를 맞추세요.", "Drag to rotate or adjust the view below.")}</legend>
        <div className="grid grid-cols-3 gap-2">
          {(["chalk", "terracotta", "slate"] as const).map((tone, i) =>
            <button key={tone} type="button" className={CREATIVE_BUTTON + " aria-pressed:border-accent aria-pressed:bg-accent-soft"}
              aria-pressed={tone === view.tone} onClick={() => setView({ ...view, tone })}>
              {[t("석고", "Chalk"), t("황토", "Clay"), t("청회색", "Slate")][i]}
            </button>)}
        </div>
        {([
          ["yaw", t("회전", "Rotation"), -180, 180, "°"],
          ["elevation", t("고도", "Elevation"), -70, 70, "°"],
          ["zoom", t("확대", "Zoom"), 65, 180, "%"],
          ["light", t("조명 방향", "Light angle"), -125, 125, "°"],
        ] as const).map(([key, label, min, max, suffix]) =>
          <label key={key} className="block text-sm font-semibold">
            <span className="flex justify-between gap-2">{label}<span className="tabular-nums text-fg-2">{view[key]}{suffix}</span></span>
            <input aria-label={label} type="range" className="min-h-11 w-full accent-accent" min={min} max={max}
              value={view[key]} onChange={(event) => setView({ ...view, [key]: event.currentTarget.valueAsNumber })} />
          </label>)}
        <div className="flex flex-wrap gap-2">
          <button type="button" className={CREATIVE_BUTTON} onClick={() => setView(INITIAL_CLAY_VIEW)}>{t("초기 구도", "Reset view")}</button>
          <button type="button" className={CREATIVE_BUTTON} onClick={() => exportView("image")}>{t("현재 구도 PNG 만들기", "Create PNG of this view")}</button>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <label className="min-w-0 flex-1 space-y-1 text-sm font-semibold">
            <span>{t("한 바퀴", "One turn")}</span>
            <select className={CREATIVE_FIELD} value={seconds} onChange={(event) => setSeconds(Number(event.currentTarget.value))}>
              {[3, 5, 8].map((duration) => <option key={duration} value={duration}>{duration}{t("초", " s")}</option>)}
            </select>
          </label>
          <button type="button" className={CREATIVE_BUTTON} onClick={() => exportView("video")}>{t("회전 영상 만들기", "Create turntable video")}</button>
        </div>
        <p className="text-xs leading-5 text-fg-2">{t("768×768 · 무음 WebM · 초당 24프레임 · 영상 인코딩 지원 브라우저에서 사용 가능", "768×768 · Silent WebM · 24 fps · Requires a supported video encoder")}</p>
      </fieldset>
    </> : null}
    {busy ? <div className="flex flex-wrap items-center justify-between gap-2">
      <p role="status" className="text-sm text-fg-2">{busy === "video" ? t("회전 영상 만드는 중", "Rendering turntable") + " " + Math.round(progress * 100) + "%" : t("처리 중…", "Processing…")}</p>
      <button type="button" className={CREATIVE_BUTTON} onClick={() => task.current?.abort()}>{t("취소", "Cancel")}</button>
    </div> : null}
  </section>;
}
