import { Pause, Play, Rotate3d, RotateCcw, SlidersHorizontal, X } from "lucide-react";
import { useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";

import {
  clampTurntablePitch, MARKET_TURNTABLE_START, normalizeTurntableYaw,
} from "../models/market-turntable-source";
import "./market-turntable.css";

import type { MarketTurntable } from "../models/market-turntable-renderer";
import type { MarketTurntableSource, MarketTurntableView } from "../models/market-turntable-source";

import { Switch } from "@/shared/components/ui/switch";
import { useMediaQuery } from "@/shared/hooks/use-media-query";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

type Backdrop = "studio" | "paper" | "grid";
type StageStatus = "poster" | "loading" | "ready" | "failed";

const ANGLES = [
  { yaw: 35, pitch: 18, ko: "비스듬히", en: "3/4" },
  { yaw: 0, pitch: 12, ko: "앞", en: "Front" },
  { yaw: 90, pitch: 14, ko: "옆", en: "Side" },
  { yaw: 180, pitch: 14, ko: "뒤", en: "Back" },
] as const;
const MODES = [
  { id: "solid", ko: "면", en: "Solid" },
  { id: "wireframe", ko: "뼈대", en: "Wire" },
  { id: "toon-line", ko: "먹선", en: "Ink" },
] as const;
const LIGHTS = [
  { id: "front", ko: "앞빛", en: "Front" },
  { id: "rim", ko: "뒷빛", en: "Rim" },
  { id: "dramatic", ko: "옆빛", en: "Side" },
] as const;
const BACKDROPS = [
  { id: "studio", ko: "기본", en: "Plain" },
  { id: "paper", ko: "종이", en: "Paper" },
  { id: "grid", ko: "모눈", en: "Grid" },
] as const;

interface PickRowProps<T extends string> {
  readonly label: string;
  readonly options: readonly { readonly id: T; readonly ko: string; readonly en: string }[];
  readonly value: T;
  readonly onPick: (next: T) => void;
  readonly testId?: string;
}

function PickRow<T extends string>({ label, options, value, onPick, testId }: PickRowProps<T>) {
  const bt = useBilingual("Market3dTurntablePreviewCard");
  return (
    <div className="market-turntable__row" role="group" aria-label={label}>
      <span aria-hidden="true">{label}</span>
      <div className="market-turntable__picks">
        {options.map((option) => (
          <button key={option.id} type="button" aria-pressed={value === option.id}
            {...(testId ? { "data-testid": `${testId}-${option.id}` } : {})} onClick={() => onPick(option.id)}>
            {bt(option.ko, option.en)}
          </button>
        ))}
      </div>
    </div>
  );
}

export interface Market3dTurntablePreviewCardProps {
  readonly name: string;
  readonly source: MarketTurntableSource;
  /** 3D를 그릴 수 없는 기기와 모델을 받기 전에 보이는 그림. */
  readonly fallback: ReactNode;
}

/** 소재를 손으로 끌어 돌려 보는 화면. 각도·확대·빛·선은 귀퉁이 단추 하나에 모여 있다. */
export function Market3dTurntablePreviewCard({ name, source, fallback }: Market3dTurntablePreviewCardProps) {
  const bt = useBilingual("Market3dTurntablePreviewCard");
  const reducedMotion = useMediaQuery("(prefers-reduced-motion: reduce)");
  const [view, setView] = useState<MarketTurntableView>(MARKET_TURNTABLE_START);
  const [backdrop, setBackdrop] = useState<Backdrop>("studio");
  const [autoSpin, setAutoSpin] = useState(false);
  const [open, setOpen] = useState(false);
  const [touched, setTouched] = useState(false);
  const [retryNonce, setRetryNonce] = useState(0);
  // 큰 모델 파일은 돌려 보려 할 때 받는다. 도형 세트는 바로 그린다.
  const [status, setStatus] = useState<StageStatus>(source.kind === "glb" ? "poster" : "loading");
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<MarketTurntable | null>(null);
  const viewRef = useRef(view);
  const drag = useRef<{ readonly x: number; readonly y: number; readonly yaw: number; readonly pitch: number } | null>(null);
  const adjustRef = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  const wanted = status !== "poster" && status !== "failed";

  const change = (patch: Partial<MarketTurntableView>) => setView((previous) => ({ ...previous, ...patch }));
  const clampZoom = (zoom: number) => Math.max(75, Math.min(180, Math.round(zoom)));
  const resetView = () => {
    setAutoSpin(false);
    setBackdrop("studio");
    setView(MARKET_TURNTABLE_START);
  };
  const retryLoad = () => {
    setStatus("loading");
    setRetryNonce((count) => count + 1);
  };

  useEffect(() => {
    viewRef.current = view;
    stageRef.current?.setView(view);
  }, [view]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!wanted || !canvas) return undefined;
    const controller = new AbortController();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => stageRef.current?.resize());
    void import("../models/market-turntable-renderer")
      .then(({ createMarketTurntable }) => {
        controller.signal.throwIfAborted();
        return createMarketTurntable(canvas, source, controller.signal);
      })
      .then((stage) => {
        if (controller.signal.aborted) return stage.dispose();
        stageRef.current = stage;
        stage.setView(viewRef.current);
        observer?.observe(canvas);
        setStatus("ready");
        return undefined;
      })
      .catch(() => { if (!controller.signal.aborted) setStatus("failed"); });
    return () => {
      controller.abort();
      observer?.disconnect();
      stageRef.current?.dispose();
      stageRef.current = null;
    };
  }, [source, wanted, retryNonce]);

  useEffect(() => {
    if (reducedMotion && autoSpin) setAutoSpin(false);
  }, [autoSpin, reducedMotion]);

  useEffect(() => {
    if (!autoSpin || reducedMotion) return undefined;
    const timer = window.setInterval(() => {
      setView((previous) => ({ ...previous, yaw: normalizeTurntableYaw(previous.yaw + 2) }));
    }, 50);
    return () => window.clearInterval(timer);
  }, [autoSpin, reducedMotion]);

  // 페이지 스크롤을 가로채지 않도록 핀치·보조키 조합 또는 뷰포트 포커스 상태에서만 휠 확대를 처리한다.
  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport || status === "failed") return undefined;
    const onWheel = (event: WheelEvent) => {
      const intentional = event.ctrlKey || event.metaKey || document.activeElement === viewport;
      if (!intentional || !Number.isFinite(event.deltaY) || event.deltaY === 0) return;
      event.preventDefault();
      if (status === "poster") setStatus("loading");
      setTouched(true);
      const delta = event.deltaY > 0 ? -5 : 5;
      setView((previous) => ({ ...previous, zoom: clampZoom(previous.zoom + delta) }));
    };
    viewport.addEventListener("wheel", onWheel, { passive: false });
    return () => viewport.removeEventListener("wheel", onWheel);
  }, [status]);

  const wake = () => {
    if (status === "poster") setStatus("loading");
    setTouched(true);
  };

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (status === "failed") return;
    wake();
    setAutoSpin(false);
    drag.current = { x: event.clientX, y: event.clientY, yaw: view.yaw, pitch: view.pitch };
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const from = drag.current;
    if (!from) return;
    change({
      yaw: normalizeTurntableYaw(from.yaw - (event.clientX - from.x) * 0.6),
      pitch: clampTurntablePitch(from.pitch + (event.clientY - from.y) * 0.35),
    });
  };
  const onPointerEnd = () => { drag.current = null; };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const moves: Readonly<Record<string, Partial<MarketTurntableView>>> = {
      ArrowLeft: { yaw: normalizeTurntableYaw(view.yaw - 15) },
      ArrowRight: { yaw: normalizeTurntableYaw(view.yaw + 15) },
      ArrowUp: { pitch: clampTurntablePitch(view.pitch + 5) },
      ArrowDown: { pitch: clampTurntablePitch(view.pitch - 5) },
      r: { yaw: MARKET_TURNTABLE_START.yaw, pitch: MARKET_TURNTABLE_START.pitch, zoom: 100 },
    };
    const move = moves[event.key.length === 1 ? event.key.toLowerCase() : event.key];
    if (!move || status === "failed") return;
    event.preventDefault();
    wake();
    change(move);
  };

  useEffect(() => {
    if (!open) return undefined;
    const close = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      setOpen(false);
      adjustRef.current?.focus();
    };
    document.addEventListener("keydown", close);
    return () => document.removeEventListener("keydown", close);
  }, [open]);

  return (
    <section
      aria-label={bt(`${name} 3D로 보기`, `${name} in 3D`)}
      data-testid="market-3d-turntable-card"
      data-preview-mode={view.mode}
      data-stage={status}
      className="market-turntable"
    >
      <div className="market-turntable__stage" data-backdrop={backdrop}>
        {status !== "ready" ? <div className="market-turntable__still" aria-hidden="true">{source.kind === "glb" || status === "failed" ? fallback : null}</div> : null}
        <canvas ref={canvasRef} className="market-turntable__canvas" aria-hidden="true" />
        {status !== "failed" ? (
          <div
            ref={viewportRef}
            role="slider"
            tabIndex={0}
            aria-valuemin={0}
            aria-valuemax={359}
            aria-valuenow={view.yaw}
            aria-valuetext={bt(`가로 ${view.yaw}도, 위아래 ${view.pitch}도, 확대 ${view.zoom}%`, `Yaw ${view.yaw}, pitch ${view.pitch} degrees, zoom ${view.zoom}%`)}
            aria-label={bt(`${name} 돌려 보기. 끌거나 화살표 키로 돌리고, 두 번 누르거나 R 키로 초기화해요`, `Turn ${name}. Drag or use arrow keys; double-click or press R to reset`)}
            data-testid="market-3d-turntable-viewport"
            className="market-turntable__grab"
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerEnd}
            onPointerCancel={onPointerEnd}
            onDoubleClick={() => { wake(); resetView(); }}
            onKeyDown={onKeyDown}
          />
        ) : (
          <div
            role="alert"
            className="absolute inset-x-3 bottom-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-card/95 px-3 py-2 text-xs text-fg shadow-sm [word-break:keep-all]"
          >
            <span>{bt("3D 미리보기를 불러오지 못했어요.", "Could not load the 3D preview.")}</span>
            <button
              type="button"
              data-testid="market-3d-retry-btn"
              onClick={retryLoad}
              className="inline-flex min-h-11 min-w-11 items-center gap-1.5 rounded-lg border border-line-strong bg-raised px-3 font-semibold text-fg hover:bg-panel focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <RotateCcw size={14} aria-hidden="true" />
              {bt("다시 시도", "Retry")}
            </button>
          </div>
        )}
        {status === "loading" ? <span role="status" className="market-turntable__busy"><span className="sr-only">{bt("3D를 불러오는 중", "Loading 3D")}</span></span> : null}
        {status === "poster" || (status === "ready" && !touched) ? (
          <span className="market-turntable__hint" aria-hidden="true"><Rotate3d size={26} /></span>
        ) : null}
        {status !== "failed" ? (
          <button ref={adjustRef} type="button" className="market-turntable__adjust" aria-expanded={open} aria-controls={panelId}
            aria-label={bt("각도·빛·선 조절", "Adjust angle, light, and lines")}
            onClick={() => { wake(); setOpen(!open); }}>
            {open ? <X size={20} aria-hidden="true" /> : <SlidersHorizontal size={20} aria-hidden="true" />}
          </button>
        ) : null}
      </div>

      <div id={panelId} hidden={!open} className="market-turntable__panel">
        {open ? (
          <>
            <PickRow label={bt("선", "Lines")} options={MODES} value={view.mode} onPick={(mode) => change({ mode })} testId="market-3d-mode" />
            <PickRow label={bt("빛", "Light")} options={LIGHTS} value={view.light} onPick={(light) => change({ light })} />
            <PickRow label={bt("바탕", "Back")} options={BACKDROPS} value={backdrop} onPick={setBackdrop} />
            <div className="market-turntable__row" role="group" aria-label={bt("각도", "Angle")}>
              <span aria-hidden="true">{bt("각도", "Angle")}</span>
              <div className="market-turntable__picks">
                {ANGLES.map((angle) => (
                  <button key={angle.yaw} type="button" aria-pressed={view.yaw === angle.yaw && view.pitch === angle.pitch}
                    onClick={() => { setAutoSpin(false); change({ yaw: angle.yaw, pitch: angle.pitch }); }}>
                    {bt(angle.ko, angle.en)}
                  </button>
                ))}
              </div>
            </div>
            <label className="market-turntable__row">
              <span>{bt("돌리기", "Turn")}</span>
              <input type="range" min={0} max={359} value={view.yaw} data-testid="market-3d-yaw-slider"
                aria-label={bt("360도 회전 각도", "360 degree yaw angle")}
                onChange={(event) => { setAutoSpin(false); change({ yaw: Number(event.target.value) }); }} />
            </label>
            <label className="market-turntable__row">
              <span>{bt("확대", "Zoom")}</span>
              <input type="range" min={75} max={180} value={view.zoom}
                aria-label={bt("카메라 확대 비율", "Camera zoom percentage")}
                onChange={(event) => change({ zoom: Number(event.target.value) })} />
            </label>
            {source.kind === "shapes" ? (
              <label className="market-turntable__row">
                <span>{bt("앞벽 걷기", "Open walls")}</span>
                <Switch checked={view.cutaway} onCheckedChange={(cutaway: boolean) => change({ cutaway })} aria-label={bt("가리는 벽 걷기", "Hide walls in the way")} />
              </label>
            ) : null}
            <div className="market-turntable__foot">
              <span data-testid="market-3d-angle-readout">
                {bt(`수평 ${view.yaw}° · 상하 ${view.pitch}° · ${view.zoom}%`, `Yaw ${view.yaw}° · Pitch ${view.pitch}° · ${view.zoom}%`)}
              </span>
              <button type="button" aria-pressed={autoSpin} disabled={reducedMotion} data-testid="market-3d-autospin-btn"
                aria-label={reducedMotion ? bt("움직임 줄이기가 켜져 자동 회전을 쓸 수 없어요", "Auto spin is off because reduced motion is on")
                  : autoSpin ? bt("자동 회전 멈춤", "Pause spin") : bt("자동 회전", "Auto spin")}
                onClick={() => setAutoSpin(!autoSpin)}>
                {autoSpin ? <Pause size={20} aria-hidden="true" /> : <Play size={20} aria-hidden="true" />}
              </button>
              <button type="button" data-testid="market-3d-reset-btn" aria-label={bt("각도 초기화", "Reset view")}
                onClick={resetView}>
                <RotateCcw size={20} aria-hidden="true" />
              </button>
            </div>
          </>
        ) : null}
      </div>
    </section>
  );
}

export default Market3dTurntablePreviewCard;
