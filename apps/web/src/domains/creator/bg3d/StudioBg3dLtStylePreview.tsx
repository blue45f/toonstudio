import { useEffect, useEffectEvent, useRef, useState } from "react";
import { copyStudioBg3dNavigationView, isStillStudioBg3dNavigationView } from "./studio-bg3d-camera-navigation-history";
import { useStudioBg3dDistanceStyleText } from "./studio-bg3d-distance-style-i18n";
import { paintStudioBg3dLtPreview } from "./studio-bg3d-lt-style-preview-canvas";
import type { StudioBg3dLtStylePreviewHost } from "./studio-bg3d-lt-style-preview";
import type { StudioBg3dSceneDocument } from "./studio-bg3d-scene-document-types";

/** 200ms에 한 번 카메라를 확인하고 500ms 정지 후 갱신한다. 구세대 캡처 결과는 표시하지 않는다. */
export function StudioBg3dLtStylePreview({ scene, host, hidden }: {
  readonly scene: StudioBg3dSceneDocument; readonly host: StudioBg3dLtStylePreviewHost; readonly hidden: boolean;
}) {
  const panelText = useStudioBg3dDistanceStyleText();
  const canvas = useRef<HTMLCanvasElement>(null);
  const sequence = useRef(0);
  const consumedRefresh = useRef(0);
  const [automatic, setAutomatic] = useState(true);
  const [refresh, setRefresh] = useState(0);
  const [status, setStatus] = useState<"empty" | "pending" | "ready" | "stale">("empty");
  const [error, setError] = useState("");
  const [size, setSize] = useState("");
  const readView = useEffectEvent(() => host.readView());
  const render = useEffectEvent((signal: AbortSignal) => host.render(scene, signal));
  useEffect(() => {
    if (hidden) return;
    let latestView = copyStudioBg3dNavigationView(readView());
    let changedAt = performance.now();
    let manualPending = refresh > consumedRefresh.current;
    consumedRefresh.current = refresh;
    let needsRender = automatic || manualPending;
    let running = false;
    let controller: AbortController | null = null;
    let active = true;
    const generation = ++sequence.current;
    setStatus((previous) => previous === "empty" ? "empty" : "stale");
    // 정지 구도를 기준으로 작은 이동이 누적되는 경우까지 감지한다.
    const viewChanged = () => {
      const view = readView();
      if (isStillStudioBg3dNavigationView(latestView, view)) return false;
      latestView = copyStudioBg3dNavigationView(view);
      changedAt = performance.now(); needsRender = automatic || manualPending;
      controller?.abort(); setStatus((previous) => previous === "empty" ? "empty" : "stale");
      return true;
    };
    const tick = () => {
      if (viewChanged()) return;
      if (!needsRender || running || performance.now() - changedAt < 500) return;
      running = true; needsRender = false; controller = new AbortController();
      const request = controller;
      setError(""); setStatus("pending");
      void render(controller.signal).then((result) => {
        if (!active || request.signal.aborted || sequence.current !== generation || viewChanged() || !canvas.current) return;
        paintStudioBg3dLtPreview(canvas.current, result); manualPending = false; setSize(`${result.width} × ${result.height}`); setStatus("ready");
      }).catch((cause: unknown) => {
        if (!active || request.signal.aborted || sequence.current !== generation || (cause instanceof Error && cause.name === "AbortError")) return;
        setError(cause instanceof Error ? cause.message : String(cause)); setStatus("stale");
      }).finally(() => { running = false; });
    };
    const timer = setInterval(tick, 200);
    return () => { active = false; sequence.current += 1; clearInterval(timer); controller?.abort(); };
  }, [scene, hidden, automatic, refresh]);
  return <section className="mt-4 rounded-xl border border-line p-3 [word-break:keep-all]" aria-label={panelText("preview")}>
    <h4 className="text-xs font-bold text-fg">{panelText("preview")}</h4>
    <p className="mt-1 text-xs leading-relaxed text-fg-2">{panelText("previewNote")}</p>
    <label className="mt-2 flex min-h-11 items-center justify-between gap-3 text-xs text-fg">{panelText("auto")}
      <input type="checkbox" checked={automatic} onChange={(event) => setAutomatic(event.target.checked)} className="size-5 accent-accent" /></label>
    <canvas ref={canvas} aria-label={panelText("preview")} className="mt-2 h-auto w-full rounded-lg border border-line bg-white" />
    <div className="mt-2 flex items-center justify-between gap-2 text-xs text-fg-2"><span>{size}</span>
      <button type="button" className="min-h-11 rounded-lg border border-line bg-card px-3 text-fg" onClick={() => setRefresh((value) => value + 1)}>{panelText("refresh")}</button></div>
    <p role="status" className="mt-1 text-xs leading-relaxed text-fg-2">{error || (status === "ready" ? "" : panelText(status))}</p>
  </section>;
}
