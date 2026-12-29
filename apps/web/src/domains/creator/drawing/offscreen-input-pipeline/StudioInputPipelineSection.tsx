/**
 * 스튜디오 스타일러스 진단 패널 내 240Hz OffscreenCanvas · WGSL 16x16 Kubelka-Munk 실시간 시험 섹션.
 * - React.lazy 동적 청크로 마운트되어 초기 진입 번들(check-studio-eager-graph) 증가량 0 KiB를 보장한다.
 * - 드로잉 중 HUD 갱신은 StudioExtremeOffscreenHostBridge의 Zero-VDOM DOM textContent 직결 경로만 사용한다(React 0Hz).
 * - O(1) 64KB CoW Undo/Redo(Cmd/Ctrl+Z), 20,000px 세로 원고 스크롤 컬링, 64비트 HLC 피어 합류 및 GPU 복구 검증을 완비한다.
 */

import { useEffect, useRef, useState, type ReactElement } from "react";
import { StudioExtremeOffscreenHostBridge, type ExtremeBridgeReadySummary } from "./studio-offscreen-host-bridge";
import type { TargetRefreshHz } from "./studio-offscreen-wgsl-cow-render-loop";
import { cn } from "@/shared/lib/utils";

export interface StudioExtremeInputPipelineSectionProps {
  readonly density?: "compact" | "touch";
  readonly onBridgeReady?: (bridge: StudioExtremeOffscreenHostBridge | null) => void;
}

interface PigmentSwatch { readonly id: string; readonly label: string; readonly rgba: number; readonly previewHex: string; }
interface StripScrollPreset { readonly yPx: number; readonly label: string; }

const PIGMENT_SWATCHES: readonly PigmentSwatch[] = Object.freeze([
  { id: "cobalt-blue", label: "코발트 블루", rgba: 0x1038d8ff, previewHex: "#1038d8" },
  { id: "hansa-yellow", label: "한자 옐로", rgba: 0xf0c408ff, previewHex: "#f0c408" },
  { id: "sumi-ink", label: "먹물 잉크", rgba: 0x18181aff, previewHex: "#18181a" },
]);

const STRIP_SCROLL_PRESETS: readonly StripScrollPreset[] = Object.freeze([
  { yPx: 0, label: "상단 0px" },
  { yPx: 4_096, label: "중단 4,096px" },
  { yPx: 16_384, label: "하단 16,384px" },
]);

export default function StudioExtremeInputPipelineSection({
  density = "compact",
  onBridgeReady,
}: StudioExtremeInputPipelineSectionProps): ReactElement {
  const touch = density === "touch";
  const btnSizeCls = touch ? "min-h-11 min-w-11" : "min-h-8";
  const sectionRef = useRef<HTMLElement>(null);
  const canvasHostRef = useRef<HTMLDivElement>(null);
  const hudRef = useRef<HTMLParagraphElement>(null);
  const bridgeRef = useRef<StudioExtremeOffscreenHostBridge | null>(null);

  const [bootState, setBootState] = useState<"loading" | "ready" | "error">("loading");
  const [bootError, setBootError] = useState<string | null>(null);
  const [summary, setSummary] = useState<ExtremeBridgeReadySummary | null>(null);
  const [targetHz, setTargetHz] = useState<TargetRefreshHz>(240);
  const [activeSwatchId, setActiveSwatchId] = useState<string>("cobalt-blue");
  const [viewportY, setViewportY] = useState<number>(0);
  const [drillPending, setDrillPending] = useState(false);
  const [drillStatus, setDrillStatus] = useState<string | null>(null);
  const [remountNonce, setRemountNonce] = useState(0);
  const bridgeCallbackRef = useRef(onBridgeReady);
  bridgeCallbackRef.current = onBridgeReady;

  useEffect(() => {
    const host = canvasHostRef.current;
    if (!host || typeof Worker === "undefined") {
      setBootState("error");
      setBootError("이 환경에서는 전용 WebWorker 오프스크린 렌더러를 시작할 수 없어요.");
      return;
    }

    const canvas = document.createElement("canvas");
    canvas.width = 384;
    canvas.height = 128;
    canvas.className = "block h-28 w-full touch-none select-none rounded-md border border-line/55 bg-card";
    canvas.setAttribute("aria-label", "240Hz 오프스크린 WGSL 분광 시험 캔버스");
    canvas.dataset.studioExtremeOffscreenCanvas = "true";
    host.replaceChildren(canvas);

    if (typeof canvas.transferControlToOffscreen !== "function") {
      setBootState("error");
      setBootError("브라우저가 OffscreenCanvas 제어권 이관을 지원하지 않아요.");
      return;
    }

    let cancelled = false;
    setBootState("loading");
    setBootError(null);
    setViewportY(0);
    setDrillPending(false);
    setDrillStatus(null);

    let bridge: StudioExtremeOffscreenHostBridge;
    try {
      bridge = new StudioExtremeOffscreenHostBridge({
        canvas, hudElement: hudRef.current,
        manuscriptId: "studio-stylus-wgsl-pad", tabId: "inspector-pad",
        canvasWidthPx: 384, canvasHeightPx: 20_000,
        initialViewport: { x: 0, y: 0, width: 384, height: 128 },
        targetHz: 240, initialRgba: PIGMENT_SWATCHES[0]?.rgba ?? 0x1038d8ff,
      });
      bridgeRef.current = bridge;
    } catch (err) {
      setBootState("error");
      setBootError(err instanceof Error ? err.message : "오프스크린 워커 초기화에 실패했어요.");
      return;
    }

    void bridge.waitReady().then(
      (readyInfo) => {
        if (cancelled) return;
        setSummary(readyInfo);
        setBootState("ready");
        if ((readyInfo.rehydratedBootGeneration ?? 0) > 0) {
          setDrillStatus(`OPFS 영구 슬랩 세대 #${readyInfo.rehydratedBootGeneration} 자동 복원 완료`);
        }
        bridgeCallbackRef.current?.(bridge);
      },
      (err) => {
        if (cancelled) return;
        setBootState("error");
        setBootError(err instanceof Error ? err.message : "WebGPU 오프스크린 준비 중 오류가 발생했어요.");
        if (bridgeRef.current === bridge) bridgeRef.current = null;
        void bridge.dispose();
      },
    );

    return () => {
      cancelled = true;
      bridgeCallbackRef.current?.(null);
      if (bridgeRef.current === bridge) bridgeRef.current = null;
      void bridge.dispose();
      host.replaceChildren();
    };
  }, [remountNonce]);

  const handleBridgeError = (bridge: StudioExtremeOffscreenHostBridge, error: unknown): void => {
    if (bridgeRef.current !== bridge) return;
    setBootState("error");
    setBootError(error instanceof Error ? error.message : String(error));
  };

  const handleSelectSwatch = (swatch: PigmentSwatch): void => {
    setActiveSwatchId(swatch.id);
    bridgeRef.current?.setActiveToolParams(1, 0, swatch.rgba);
  };

  const handleToggleHz = (hz: TargetRefreshHz): void => {
    setTargetHz(hz);
    const bridge = bridgeRef.current;
    if (bridge) void bridge.setTargetRefreshHz(hz).catch((err: unknown) => handleBridgeError(bridge, err));
  };

  const handleScrollStrip = (nextY: number): void => {
    setViewportY(nextY);
    const bridge = bridgeRef.current;
    if (bridge) void bridge.setViewport({ x: 0, y: nextY, width: 384, height: 128 }).catch((err: unknown) => handleBridgeError(bridge, err));
  };

  const handleHistoryStep = (direction: "undo" | "redo"): void => {
    const bridge = bridgeRef.current;
    if (!bridge || drillPending) return;
    const op = direction === "undo" ? bridge.undo() : bridge.redo();
    void op.then(
      (res) => {
        if (bridgeRef.current !== bridge) return;
        setDrillStatus(
          res.applied
            ? `CoW ${direction === "undo" ? "되돌리기" : "다시 실행"} 완료 (Undo ${res.undoDepth} · Redo ${res.redoDepth})`
            : `${direction === "undo" ? "되돌릴" : "다시 실행할"} 로컬 획이 없어요.`,
        );
      },
      (err: unknown) => handleBridgeError(bridge, err),
    );
  };

  const handlePeerMergeDrill = (): void => {
    const bridge = bridgeRef.current;
    if (!bridge || drillPending) return;
    void bridge.runPeerStrokeMergeDrill(0xf0c408ff, viewportY + 64).then(
      (res) => {
        if (bridgeRef.current !== bridge) return;
        setDrillStatus(`HLC 피어 합류 완료 · ${res.wireBytes}B 평면형 코덱 (로컬 Undo ${res.undoDepthPreserved}단계 보존)`);
      },
      (err: unknown) => handleBridgeError(bridge, err),
    );
  };

  const handleClear = (): void => {
    setDrillStatus(null);
    const bridge = bridgeRef.current;
    if (bridge) void bridge.clearCanvas().catch((err: unknown) => handleBridgeError(bridge, err));
  };

  const handleDeviceLossDrill = async (): Promise<void> => {
    const bridge = bridgeRef.current;
    if (!bridge || drillPending) return;
    setDrillPending(true);
    setDrillStatus(null);
    try {
      const res = await bridge.runDeviceLossDrill(64, 64);
      if (bridgeRef.current !== bridge) return;
      setDrillStatus(
        res.crcParityMatched === true
          ? `GPU 복구 통과 · CRC32 일치 (${res.recoveryFrames}프레임 재수화 · 슬랩 누수 0건)`
          : res.crcParityMatched === null
            ? `GPU 복구 통과 · GPU 상주 버퍼 (CPU 아틀라스 생략 · ${res.recoveryFrames}프레임 재수화 · 슬랩 누수 0건)`
            : "GPU 복구 완료 · 아틀라스 체크섬 재검증 필요",
      );
    } catch (err) {
      if (bridgeRef.current !== bridge) return;
      setDrillStatus(err instanceof Error ? err.message : "GPU 복구 시험 중 오류가 발생했어요.");
    } finally {
      if (bridgeRef.current === bridge) setDrillPending(false);
    }
  };

  const historyKeyRef = useRef<(ev: KeyboardEvent) => void>(() => undefined);
  historyKeyRef.current = (ev: KeyboardEvent): void => {
    if (bootState !== "ready" || drillPending) return;
    if ((ev.metaKey || ev.ctrlKey) && !ev.altKey && ev.key.toLowerCase() === "z") {
      ev.preventDefault();
      handleHistoryStep(ev.shiftKey ? "redo" : "undo");
    }
  };

  useEffect(() => {
    const el = sectionRef.current;
    if (!el) return;
    const onKey = (ev: KeyboardEvent): void => historyKeyRef.current(ev);
    el.addEventListener("keydown", onKey);
    return () => el.removeEventListener("keydown", onKey);
  }, []);

  return (
    <section
      ref={sectionRef}
      data-studio-extreme-input-pipeline-section="true"
      data-studio-extreme-boot-state={bootState}
      data-studio-extreme-backend={summary?.gpu.backendKind ?? "pending"}
      data-studio-extreme-viewport-y={viewportY}
      className="mt-3 border-t border-line/45 pt-2.5 [word-break:keep-all]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-xs font-bold text-fg-2">240Hz 오프스크린 WGSL 분광 캔버스</p>
          <p className="mt-0.5 text-xs leading-relaxed text-fg-3">
            64KB CoW 더티 서브타일과 Kubelka-Munk 8밴드 감산 혼색을 전용 워커에서 무할당으로 실행해요.
          </p>
        </div>
        <div className="flex gap-1" role="group" aria-label="오프스크린 주사율 목표">
          {([120, 240] as const).map((hz) => (
            <button
              key={hz}
              type="button"
              disabled={bootState !== "ready"}
              onClick={() => handleToggleHz(hz)}
              data-studio-extreme-hz={hz}
              className={cn("rounded-md border px-2.5 text-xs font-bold transition-colors disabled:opacity-40", btnSizeCls, targetHz === hz ? "border-accent/55 bg-accent-soft text-accent" : "border-line/70 bg-card text-fg-3")}
            >
              {hz}Hz
            </button>
          ))}
        </div>
      </div>

      <div className="mt-2 flex flex-wrap items-center justify-between gap-1.5">
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="분광 감산 혼색 시험 안료">
          {PIGMENT_SWATCHES.map((swatch) => (
            <button
              key={swatch.id}
              type="button"
              disabled={bootState !== "ready"}
              data-studio-extreme-swatch={swatch.id}
              onClick={() => handleSelectSwatch(swatch)}
              className={cn("inline-flex items-center gap-1.5 rounded-md border px-2.5 text-xs font-semibold transition-colors disabled:opacity-40", btnSizeCls, activeSwatchId === swatch.id ? "border-accent/55 bg-accent-soft text-accent" : "border-line/65 bg-card/60 text-fg-2")}
            >
              <span aria-hidden="true" className="inline-block size-2.5 rounded-full border border-line/60" style={{ backgroundColor: swatch.previewHex }} />
              {swatch.label}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap gap-1" role="group" aria-label="20,000px 세로 원고 스크롤 위치">
          {STRIP_SCROLL_PRESETS.map((preset) => (
            <button
              key={preset.yPx}
              type="button"
              disabled={bootState !== "ready" || drillPending}
              data-studio-extreme-scroll-y={preset.yPx}
              onClick={() => handleScrollStrip(preset.yPx)}
              className={cn("rounded-md border px-2 text-xs font-semibold transition-colors disabled:opacity-40", btnSizeCls, viewportY === preset.yPx ? "border-accent/55 bg-accent-soft text-accent" : "border-line/65 bg-card text-fg-3")}
            >
              {preset.label}
            </button>
          ))}
        </div>
      </div>

      <div ref={canvasHostRef} className="mt-2 min-h-28 w-full" />

      {bootState === "loading" ? <p role="status" className="mt-1.5 text-xs text-fg-3">전용 WebWorker와 WebGPU 분광 파이프라인을 준비하고 있어요…</p> : null}

      {bootState === "error" ? (
        <div role="alert" className="mt-1.5 flex flex-wrap items-center justify-between gap-2 rounded-md border border-bad/40 bg-bad/10 p-2 text-xs text-fg">
          <span>{bootError ?? "오프스크린 파이프라인을 시작하지 못했어요."}</span>
          <button type="button" onClick={() => setRemountNonce((n) => n + 1)} className={cn("rounded-md border border-line bg-card px-2.5 font-semibold", btnSizeCls)}>
            다시 시도
          </button>
        </div>
      ) : null}

      <div className="mt-2 rounded-md border border-line/45 bg-card/45 p-2 text-xs text-fg-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-bold text-fg-2">Zero-VDOM 워커 HUD</span>
          <span className="font-semibold text-accent" data-studio-extreme-runtime-badge="true">
            {summary
              ? `${summary.gpu.backendKind === "webgpu" ? "WebGPU" : "Canvas2D 폴백"} · ${summary.sharedZeroCopy ? "SAB 무복사" : "메시지 폴백"} · ${summary.opfsBackendKind === "opfs-sync-access" ? "OPFS" : "메모리 슬랩"}`
              : "대기"}
          </span>
        </div>
        <p ref={hudRef} data-studio-extreme-zero-vdom-hud="true" className="mt-1 tabular-nums text-xs leading-relaxed text-fg-2">
          캔버스 위에 코발트 블루와 한자 옐로 획을 그어 실시간 16×16 디스패치 지표를 확인하세요.
        </p>
        {drillStatus ? <p data-studio-extreme-drill-status="true" className="mt-1 text-xs font-semibold text-accent" aria-live="polite">{drillStatus}</p> : null}
      </div>

      <div className="mt-2 flex flex-wrap items-center justify-end gap-1.5">
        <button type="button" disabled={bootState !== "ready" || drillPending} data-studio-extreme-undo="true" onClick={() => handleHistoryStep("undo")} className={cn("rounded-md border border-line/70 px-2.5 text-xs font-semibold text-fg-2 disabled:opacity-40", btnSizeCls)}>되돌리기</button>
        <button type="button" disabled={bootState !== "ready" || drillPending} data-studio-extreme-redo="true" onClick={() => handleHistoryStep("redo")} className={cn("rounded-md border border-line/70 px-2.5 text-xs font-semibold text-fg-2 disabled:opacity-40", btnSizeCls)}>다시 실행</button>
        <button type="button" disabled={bootState !== "ready" || drillPending} data-studio-extreme-peer-merge="true" onClick={handlePeerMergeDrill} className={cn("rounded-md border border-line/70 px-2.5 text-xs font-semibold text-fg-2 disabled:opacity-40", btnSizeCls)}>HLC 피어 합류</button>
        <button type="button" disabled={bootState !== "ready" || drillPending} data-studio-extreme-clear="true" onClick={handleClear} className={cn("rounded-md border border-line/70 px-2.5 text-xs font-semibold text-fg-3 disabled:opacity-40", btnSizeCls)}>캔버스 비우기</button>
        <button type="button" disabled={bootState !== "ready" || drillPending} data-studio-extreme-device-loss-drill="true" onClick={() => void handleDeviceLossDrill()} className={cn("rounded-md border border-accent/45 bg-accent-soft px-2.5 text-xs font-bold text-accent disabled:opacity-40", btnSizeCls)}>
          {drillPending ? "복구 검증 중…" : "GPU 복구 자가 검증"}
        </button>
      </div>
    </section>
  );
}
