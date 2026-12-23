import { useCallback, useLayoutEffect, useId, useRef, useState, useSyncExternalStore, type PointerEvent } from "react";
import {
  isStudioSpatialCameraFollowEnabled,
  setStudioSpatialCameraFollowEnabled,
  subscribeStudioSpatialCameraFollow,
} from "../live/studio-live-spatial-pose-bridge";
import { StudioBg3dDollyZoomControls } from "./StudioBg3dDollyZoomControls";
import type { StudioBg3dDollyZoom } from "./useStudioBg3dDollyZoom";
import { moveStudioBg3dCameraOnMinimap, pointStudioBg3dCameraOnMinimap, turnStudioBg3dCameraOnMinimap, resolveStudioBg3dMinimapFrame, type StudioBg3dMinimapFrame } from "./studio-bg3d-minimap-geometry";
import { useStudioBg3dCameraNavigationText } from "./studio-bg3d-camera-navigation-i18n";
import type { StudioBg3dCameraNavigation } from "./useStudioBg3dCameraNavigation";
import type { StudioBg3dCameraSettings } from "./studio-bg3d-scene-document";

const button = "min-h-11 min-w-11 rounded-lg border border-line bg-card px-3 text-xs font-semibold text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-40";
const followButton = "min-h-11 min-w-11 rounded-lg border px-3 text-xs font-semibold [word-break:keep-all] transition-[background-color,border-color,color,transform] duration-150 enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-40";
const directions: Readonly<Record<string, readonly [number, number]>> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

export function StudioBg3dCameraNavigationPanel({ navigation, dollyZoom }: { readonly navigation: StudioBg3dCameraNavigation; readonly dollyZoom?: StudioBg3dDollyZoom }) {
  const panelText = useStudioBg3dCameraNavigationText(), id = useId();
  const cameraFollowEnabled = useSyncExternalStore(subscribeStudioSpatialCameraFollow, isStudioSpatialCameraFollowEnabled, () => false);
  const { controller, state } = navigation;
  const [mode, setMode] = useState<"top" | "height">("top"), [notice, setNotice] = useState("");
  const drag = useRef<{ element: HTMLButtonElement; id: number; frame: StudioBg3dMinimapFrame; placed: StudioBg3dCameraSettings; x: number; y: number } | null>(null);
  const blocked = navigation.busy || navigation.unavailableReason !== null || !state.ready || state.restoring;
  const finishDrag = useCallback((cancel: boolean) => {
    const current = drag.current;
    if (!current) return;
    drag.current = null;
    if (current.element.hasPointerCapture?.(current.id)) current.element.releasePointerCapture(current.id);
    controller.endPan(cancel);
  }, [controller]);
  useLayoutEffect(() => {
    const cancel = () => finishDrag(true);
    const hide = () => { if (document.hidden) cancel(); };
    window.addEventListener("blur", cancel);
    document.addEventListener("visibilitychange", hide);
    return () => {
      window.removeEventListener("blur", cancel);
      document.removeEventListener("visibilitychange", hide);
      cancel();
    };
  }, [finishDrag]);
  useLayoutEffect(() => {
    if (blocked || !state.mapOpen || !controller.isPanning()) finishDrag(true);
  }, [blocked, controller, finishDrag, state]);
  const view = state.view, frame = view ? drag.current?.frame ?? resolveStudioBg3dMinimapFrame(state.map, view) : null;
  const height = state.mapHeight ?? view?.position[1] ?? 0;
  const footprints = (state.map?.footprints ?? []).filter(item => mode === "top" || (item.min[1] <= height && item.max[1] >= height));
  const pointerPoint = (event: PointerEvent<HTMLButtonElement>, currentFrame: StudioBg3dMinimapFrame) => {
    const rect = event.currentTarget.getBoundingClientRect(); if (rect.width <= 0 || rect.height <= 0) return null;
    return { x: currentFrame.minX + Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width)) * currentFrame.span,
      z: currentFrame.minZ + Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height)) * currentFrame.span };
  };
  const movePointer = (event: PointerEvent<HTMLButtonElement>) => {
    const current = drag.current; if (!current || current.id !== event.pointerId || blocked) return;
    if (Math.hypot(event.clientX - current.x, event.clientY - current.y) < 3) return;
    const point = pointerPoint(event, current.frame); if (!point) return;
    const next = pointStudioBg3dCameraOnMinimap(current.placed, point.x, point.z);
    if (!next || !controller.previewPan(next)) setNotice(panelText("range")); else setNotice("");
  };
  const endPointer = (event: PointerEvent<HTMLButtonElement>, cancel: boolean) => {
    if (drag.current?.id !== event.pointerId) return;
    if (!cancel) movePointer(event);
    finishDrag(cancel || blocked);
  };
  const position = (x: number, z: number) => frame ? [(x - frame.minX) / frame.span * 200, (z - frame.minZ) / frame.span * 200] : [0, 0];
  const eye = view ? position(view.position[0], view.position[2]) : [0, 0], target = view ? position(view.target[0], view.target[2]) : [0, 0];
  return <section aria-label={panelText("title")} data-bg3d-viewport-control="true" data-bg3d-camera-navigation="true" className="min-w-0 rounded-xl border border-line bg-panel p-2 text-fg">
    <div className="flex flex-wrap items-center gap-1.5">
      <button type="button" className={button} aria-label={panelText("back")} title={panelText("back")} disabled={blocked || !state.canBack} onClick={() => controller.step(-1)}>←</button>
      <button type="button" className={button} aria-label={panelText("forward")} title={panelText("forward")} disabled={blocked || !state.canForward} onClick={() => controller.step(1)}>→</button>
      <span className="px-1 text-xs tabular-nums text-fg-2">{Math.max(0, state.index + 1)}/{state.count} · 64</span>
      <div className="ml-auto flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          data-bg3d-camera-follow-toggle="true"
          className={`${followButton} ${cameraFollowEnabled ? "border-accent bg-accent-soft text-fg" : "border-line bg-card text-fg"}`}
          aria-pressed={cameraFollowEnabled}
          disabled={!cameraFollowEnabled && navigation.unavailableReason !== null}
          onClick={() => setStudioSpatialCameraFollowEnabled(!cameraFollowEnabled)}
        >{panelText("followView")}</button>
        <button type="button" className={button} aria-expanded={state.mapOpen} aria-controls={`${id}-map`} disabled={navigation.unavailableReason !== null} onClick={() => controller.setMapOpen(!state.mapOpen)}>{panelText("map")}</button>
      </div>
    </div>
    {navigation.unavailableReason ? <p className="mt-2 text-xs leading-relaxed text-fg-2">{panelText(navigation.unavailableReason)}</p>
      : !state.ready || state.restoring ? <p role="status" className="mt-2 text-xs leading-relaxed text-fg-2">{panelText(state.restoring ? "restoring" : "waiting")}</p> : null}
    {dollyZoom ? <div className="mt-2"><StudioBg3dDollyZoomControls dollyZoom={dollyZoom} /></div> : null}
    {state.mapOpen && view && frame ? <div id={`${id}-map`} className="mt-2 flex flex-wrap items-start gap-3">
      <button type="button" aria-label={panelText("mapLabel")} disabled={blocked}
        className="aspect-square w-48 max-w-full touch-none overflow-hidden rounded-lg border border-line bg-card p-0 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
        onClick={event => {
          if (event.detail !== 0 || blocked || drag.current) return;
          const current = navigation.readLiveView(), x = frame.minX + frame.span / 2, z = frame.minZ + frame.span / 2;
          const next = current && moveStudioBg3dCameraOnMinimap(current, x, z);
          if (next && controller.beginPan()) { controller.previewPan(next); controller.endPan(); }
        }}
        onPointerDown={event => {
          if (event.button !== 0 || drag.current || blocked || !controller.beginPan()) return;
          const before = navigation.readLiveView(), point = pointerPoint(event, frame);
          const placed = before && point && moveStudioBg3dCameraOnMinimap(before, point.x, point.z);
          if (!placed || !controller.previewPan(placed)) { controller.endPan(true); setNotice(panelText("range")); return; }
          event.preventDefault(); event.stopPropagation(); event.currentTarget.focus();
          drag.current = { element: event.currentTarget, id: event.pointerId, frame, placed, x: event.clientX, y: event.clientY };
          try { event.currentTarget.setPointerCapture?.(event.pointerId); }
          catch { finishDrag(true); setNotice(panelText("range")); return; }
          setNotice("");
        }} onPointerMove={movePointer} onPointerUp={event => endPointer(event, false)} onPointerCancel={event => endPointer(event, true)} onLostPointerCapture={event => endPointer(event, true)}
        onBlur={() => finishDrag(true)}
        onKeyDown={event => {
          if (event.key === "Escape" && drag.current) { event.preventDefault(); event.stopPropagation(); finishDrag(true); return; }
          if (blocked || drag.current || event.altKey || event.ctrlKey || event.metaKey) return;
          const direction = directions[event.key], turn = event.key.toLowerCase() === "q" ? -1 : event.key.toLowerCase() === "e" ? 1 : 0;
          const current = navigation.readLiveView(); if ((!direction && !turn) || !current) return;
          const step = frame.span / (event.shiftKey ? 200 : 20), next = turn ? turnStudioBg3dCameraOnMinimap(current, turn * Math.PI / (event.shiftKey ? 180 : 12))
            : direction && moveStudioBg3dCameraOnMinimap(current, current.position[0] + direction[0] * step, current.position[2] + direction[1] * step);
          if (!next || !controller.beginPan()) return;
          event.preventDefault(); event.stopPropagation(); controller.previewPan(next); controller.endPan();
        }}>
        <svg viewBox="0 0 200 200" className="size-full" aria-hidden="true">
          <path d="M100 0V200M0 100H200" className="stroke-line" strokeWidth="1" />
          {footprints.map(item => { const min = position(item.min[0], item.min[2]), max = position(item.max[0], item.max[2]);
            return <rect key={item.id} x={min[0]} y={min[1]} width={Math.max(1, max[0] - min[0])} height={Math.max(1, max[1] - min[1])} className="fill-accent-soft stroke-fg-2" strokeWidth="1" />; })}
          <path d={`M${eye[0]} ${eye[1]}L${target[0]} ${target[1]}`} className="stroke-fg" strokeWidth="2" />
          <circle cx={eye[0]} cy={eye[1]} r="5" className="fill-accent stroke-fg" strokeWidth="2" />
          <circle cx={target[0]} cy={target[1]} r="3" className="fill-card stroke-fg" strokeWidth="1" />
        </svg>
      </button>
      <div className="min-w-0 flex-1 basis-44 space-y-2">
        <label htmlFor={`${id}-mode`} className="block text-xs text-fg-2">{panelText("plane")}</label>
        <select id={`${id}-mode`} className={`${button} w-full`} value={mode} disabled={blocked} onChange={event => { finishDrag(true); setMode(event.target.value === "height" ? "height" : "top"); }}>
          <option value="top">{panelText("top")}</option><option value="height">{panelText("height")} · {height.toFixed(2)}m</option>
        </select>
        {mode === "height" ? <button type="button" className={`${button} w-full`} aria-pressed={state.mapHeight !== null} disabled={blocked}
          onClick={() => { finishDrag(true); controller.setMapHeight(state.mapHeight === null ? navigation.readLiveView()?.position[1] ?? null : null); }}>{panelText(state.mapHeight === null ? "lockHeight" : "unlockHeight")} · {height.toFixed(2)}m</button> : null}
        <p className="text-xs leading-relaxed text-fg-2">{panelText("help")}</p>
        <p className="text-xs leading-relaxed text-fg-2">{panelText("outline")}</p>
        {state.map?.truncated ? <p className="text-xs text-fg-2">{panelText("limit")}</p> : null}
        {mode === "height" && footprints.length === 0 ? <p className="text-xs text-fg-2">{panelText("empty")}</p> : null}
        {notice ? <p role="status" className="text-xs text-fg-2">{notice}</p> : null}
      </div>
    </div> : null}
  </section>;
}
