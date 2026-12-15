/**
 * Small DOM hosts for live drawing surfaces and the frame-local pressure HUD.
 * Loaded beside the canvas so their React wiring stays out of route bootstrap.
 */
import {
  memo,
  useLayoutEffect,
  useRef,
  useSyncExternalStore,
} from "react";

import { StudioPressureHudMeter } from "./StudioPressureHudMeter";
import { studioPressureHudRatio } from "../brush/studio-draw-hud";
import { StudioHudPill } from "../workspace/chrome-ui";

import type { StudioLiveDynamicBrushOverlayRenderer } from "./studio-live-dynamic-brush-overlay";
import type {
  StudioLiveInkOverlayRenderer,
  StudioLiveInkPredictionRenderer,
  StudioLiveInkSurface,
} from "./studio-live-ink-overlay";
import type { StudioLiveRetainedMediaOverlayRenderer } from "./studio-live-retained-media-overlay";
import type { StudioLiveStampOverlayRenderer } from "./studio-live-stamp-overlay";
import type { StudioLiveWetInkOverlayRenderer } from "./studio-live-wet-ink-overlay";

export interface StudioLivePressureStore {
  value: number | null;
  listeners: Set<() => void>;
}

export const StudioLiveInkOverlayHost = memo(function StudioLiveInkOverlayHost({
  renderer,
  left,
  top,
  width,
  height,
  documentScale,
  documentWidth,
  flipX,
}: StudioLiveInkSurface & { renderer: StudioLiveInkOverlayRenderer }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    renderer.attach(canvasRef.current);
    return () => renderer.attach(null);
  }, [renderer]);
  useLayoutEffect(() => {
    renderer.setSurface({ left, top, width, height, documentScale, documentWidth, flipX });
  });
  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      data-studio-live-ink-overlay="true"
      className="pointer-events-none absolute z-10"
      style={{ left, top, width, height }}
    />
  );
});

export const StudioLiveRetainedMediaOverlayHost = memo(
  function StudioLiveRetainedMediaOverlayHost({
    renderer,
    left,
    top,
    width,
    height,
    documentScale,
    documentWidth,
    flipX,
  }: StudioLiveInkSurface & { renderer: StudioLiveRetainedMediaOverlayRenderer }) {
    const activeCanvasRef = useRef<HTMLCanvasElement>(null);
    const settledCanvasRef = useRef<HTMLCanvasElement>(null);
    useLayoutEffect(() => {
      if (!activeCanvasRef.current || !settledCanvasRef.current) return undefined;
      renderer.attach({
        activeCanvas: activeCanvasRef.current,
        settledCanvas: settledCanvasRef.current,
      });
      return () => renderer.attach(null);
    }, [renderer]);
    useLayoutEffect(() => {
      renderer.setSurface({ left, top, width, height, documentScale, documentWidth, flipX });
    });
    return (
      <>
        <canvas
          ref={settledCanvasRef}
          aria-hidden="true"
          data-studio-live-retained-settled="true"
          className="pointer-events-none absolute z-10"
          style={{ left, top, width, height }}
        />
        <canvas
          ref={activeCanvasRef}
          aria-hidden="true"
          data-studio-live-retained-active="true"
          className="pointer-events-none absolute z-[11]"
          style={{ left, top, width, height }}
        />
      </>
    );
  },
);

export const StudioLiveStampOverlayHost = memo(function StudioLiveStampOverlayHost({
  renderer,
  left,
  top,
  width,
  height,
  documentScale,
  documentWidth,
  flipX,
}: StudioLiveInkSurface & { renderer: StudioLiveStampOverlayRenderer }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    renderer.attach(canvasRef.current);
    return () => renderer.attach(null);
  }, [renderer]);
  useLayoutEffect(() => {
    renderer.setSurface({ left, top, width, height, documentScale, documentWidth, flipX });
  });
  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      data-studio-live-stamp-overlay="true"
      className="pointer-events-none absolute z-10"
      style={{ left, top, width, height }}
    />
  );
});

export const StudioLiveDynamicBrushOverlayHost = memo(
  function StudioLiveDynamicBrushOverlayHost({
    renderer,
    left,
    top,
    width,
    height,
    documentScale,
    documentWidth,
    flipX,
  }: StudioLiveInkSurface & { renderer: StudioLiveDynamicBrushOverlayRenderer }) {
    const coverageCanvasRef = useRef<HTMLCanvasElement>(null);
    const presentationCanvasRef = useRef<HTMLCanvasElement>(null);
    const settledCanvasRef = useRef<HTMLCanvasElement>(null);
    useLayoutEffect(() => {
      if (
        !coverageCanvasRef.current
        || !presentationCanvasRef.current
        || !settledCanvasRef.current
      ) return undefined;
      renderer.attach({
        activeCanvas: coverageCanvasRef.current,
        presentationCanvas: presentationCanvasRef.current,
        settledCanvas: settledCanvasRef.current,
      });
      return () => renderer.attach(null);
    }, [renderer]);
    useLayoutEffect(() => {
      renderer.setSurface({ left, top, width, height, documentScale, documentWidth, flipX });
    });
    return (
      <>
        <canvas
          ref={settledCanvasRef}
          aria-hidden="true"
          data-studio-live-dynamic-settled="true"
          className="pointer-events-none absolute z-10"
          style={{ left, top, width, height }}
        />
        <canvas
          ref={coverageCanvasRef}
          aria-hidden="true"
          data-studio-live-dynamic-coverage="true"
          className="hidden"
        />
        <canvas
          ref={presentationCanvasRef}
          aria-hidden="true"
          data-studio-live-dynamic-active="true"
          className="pointer-events-none absolute z-[11]"
          style={{ left, top, width, height }}
        />
      </>
    );
  },
);

export const StudioLiveWetInkOverlayHost = memo(
  function StudioLiveWetInkOverlayHost({
    renderer,
    left,
    top,
    width,
    height,
    documentScale,
    documentWidth,
    flipX,
  }: StudioLiveInkSurface & { renderer: StudioLiveWetInkOverlayRenderer }) {
    // InkWash pen/water run the CPU Stam wash on these canvases without a GPU receipt.
    // Generic watercolor still cannot begin() here — studioLiveWetInkOverlaySupportsElement
    // keeps it behind the async backend. Unmounting the host made InkWash reject every stroke
    // with "선택한 습식 표면을 시작하지 못했습니다."
    const activeCanvasRef = useRef<HTMLCanvasElement>(null);
    const settledCanvasRef = useRef<HTMLCanvasElement>(null);
    useLayoutEffect(() => {
      if (!activeCanvasRef.current || !settledCanvasRef.current) {
        renderer.attach(null);
        return undefined;
      }
      renderer.attach({
        activeCanvas: activeCanvasRef.current,
        settledCanvas: settledCanvasRef.current,
      });
      return () => renderer.attach(null);
    }, [renderer]);
    useLayoutEffect(() => {
      renderer.setSurface({ left, top, width, height, documentScale, documentWidth, flipX });
    }, [documentScale, documentWidth, flipX, height, left, renderer, top, width]);
    return (
      <>
        <canvas
          ref={settledCanvasRef}
          aria-hidden="true"
          data-studio-live-wet-ink-settled="true"
          className="pointer-events-none absolute z-10"
          style={{ left, top, width, height }}
        />
        <canvas
          ref={activeCanvasRef}
          aria-hidden="true"
          data-studio-live-wet-ink-active="true"
          className="pointer-events-none absolute z-[11]"
          style={{ left, top, width, height }}
        />
      </>
    );
  },
);

export const StudioLiveInkPredictionHost = memo(function StudioLiveInkPredictionHost({
  renderer,
  left,
  top,
  width,
  height,
  documentScale,
  documentWidth,
  flipX,
}: StudioLiveInkSurface & { renderer: StudioLiveInkPredictionRenderer }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    renderer.attach(canvasRef.current);
    return () => renderer.attach(null);
  }, [renderer]);
  useLayoutEffect(() => {
    renderer.setSurface({ left, top, width, height, documentScale, documentWidth, flipX });
  });
  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      data-studio-live-ink-prediction="true"
      className="pointer-events-none absolute z-[11]"
      style={{ left, top, width, height }}
    />
  );
});

export function StudioLivePressureHudPill({ store }: { store: StudioLivePressureStore }) {
  const pressure = useSyncExternalStore(
    (onStoreChange) => {
      store.listeners.add(onStoreChange);
      return () => store.listeners.delete(onStoreChange);
    },
    () => store.value
  );
  const ratio = studioPressureHudRatio(pressure);
  const active = ratio !== null;
  // 첫 접촉과 해제 때 DOM 자식 목록과 레이아웃 점유 폭을 고정해 상태 바가 획마다 튀거나
  // :has() 재계산을 일으키지 않게 한다. 유휴 상태는 보조기기에서 숨기고 시각적으로만 은은히 대기한다.
  return (
    <span
      aria-hidden={active ? undefined : true}
      data-studio-pressure-hud-state={active ? "active" : "idle"}
      className={
        active
          ? "inline-flex shrink-0 items-center opacity-100 transition-opacity duration-150 motion-reduce:transition-none"
          : "pointer-events-none inline-flex shrink-0 items-center opacity-40 transition-opacity duration-200 motion-reduce:transition-none"
      }
    >
      <StudioHudPill accent={active}>
        <StudioPressureHudMeter ratio={ratio ?? 0} />
      </StudioHudPill>
    </span>
  );
}
