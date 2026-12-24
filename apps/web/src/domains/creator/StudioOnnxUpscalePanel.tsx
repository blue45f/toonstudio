import { r3c07StatusText } from "./studio-panel-extended-status-i18n";
import { Loader2, Scaling, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { causeText } from "./workspace/cause-text";
import type { NanopixelScaleFactor } from "./export/studio-nanopixel-fractal-upscaler";
import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";

type UpscaleEngineMode = "onnx" | "nanopixel";

// AI 업스케일 패널 — Real-ESRGAN anime(4×)와 Rebelle 8 스타일 나노픽셀 프랙탈(2×/3×/4×)
// 업스케일러를 한 패널에서 선택해 기기 내에서 무료 실행한다.
export function StudioOnnxUpscalePanel({
  src,
  onResult,
}: {
  src: string;
  onResult: (dataUrl: string) => void;
}) {
  const bt = useBilingual("studio.upscale");
  const say = (ko: string, en: string, values: Readonly<Record<string, string | number>>) => formatI18nTemplate(bt(ko, en), values);
  const [engineMode, setEngineMode] = useState<UpscaleEngineMode>("onnx");
  const [nanopixelScale, setNanopixelScale] = useState<NanopixelScaleFactor>(2);
  const [paperRelief, setPaperRelief] = useState(0.35);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [previewSrc, setPreviewSrc] = useState<string | null>(null);
  const [resultSize, setResultSize] = useState<{ width: number; height: number } | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  useEffect(() => {
    setBusy(false);
    setPreviewSrc(null);
    setResultSize(null);
    setError(null);
    setProgress(null);
    return () => {
      const controller = abortRef.current;
      abortRef.current = null;
      controller?.abort();
    };
  }, [src]);

  const run = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    setProgress(null);
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const onProgress = (done: number, total: number) => {
        if (abortRef.current === controller && !controller.signal.aborted) setProgress({ done, total });
      };
      const result = engineMode === "nanopixel"
        ? await (await import("./export/studio-nanopixel-browser-runner")).upscaleImageUrlWithNanopixel(src, {
            scale: nanopixelScale,
            paperReliefStrength: paperRelief,
            granulationStrength: 0.25,
            signal: controller.signal,
            onProgress,
          })
        : await (await import("./wasm64/onnx-upscale")).upscaleImageOnDevice(src, {
            signal: controller.signal,
            onProgress,
          });
      if (abortRef.current !== controller || controller.signal.aborted) return;
      setPreviewSrc(result.dataUrl);
      setResultSize({ width: result.width, height: result.height });
      onResult(result.dataUrl);
    } catch (cause) {
      if (abortRef.current !== controller) return;
      setError(
        controller.signal.aborted || (cause instanceof Error && cause.name === "AbortError")
          ? bt("업스케일을 취소했어요.", "Upscaling canceled.")
          : causeText(cause, r3c07StatusText("studio.panelStatus.r3c07.onnxUpscale.upscaleFailed", "업스케일에 실패했어요.")),
      );
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
        setBusy(false);
        setProgress(null);
      }
    }
  };

  return (
    <div
      className="flex flex-col gap-2 rounded-xl border border-line bg-panel/50 p-3"
      data-studio-onnx-upscale-panel="true"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-sm font-medium text-fg">
          <Scaling size={14} className="text-accent" aria-hidden />
          {bt("AI 업스케일 (기기)", "AI upscale (on this device)")}
        </div>
        <div className="inline-flex rounded-lg border border-line bg-card p-0.5 text-xs" role="group" aria-label={bt("업스케일 엔진 선택", "Upscaling method")}>
          <button
            type="button"
            disabled={busy}
            aria-pressed={engineMode === "onnx"}
            onClick={() => setEngineMode("onnx")}
            className={`min-h-8 rounded-md px-2 font-semibold transition-colors ${engineMode === "onnx" ? "bg-accent text-on-accent" : "text-fg-2 hover:text-fg"}`}
          >
            AI 4×
          </button>
          <button
            type="button"
            disabled={busy}
            aria-pressed={engineMode === "nanopixel"}
            onClick={() => setEngineMode("nanopixel")}
            className={`min-h-8 rounded-md px-2 font-semibold transition-colors ${engineMode === "nanopixel" ? "bg-accent text-on-accent" : "text-fg-2 hover:text-fg"}`}
          >
            {bt("나노픽셀", "Nanopixel")}
          </button>
        </div>
      </div>

      {engineMode === "nanopixel" ? (
        <div className="space-y-2 rounded-lg border border-line bg-card p-2 text-xs">
          <div className="grid grid-cols-3 gap-1">
            {([2, 3, 4] as const).map((factor) => (
              <button
                key={factor}
                type="button"
                disabled={busy}
                aria-pressed={nanopixelScale === factor}
                onClick={() => setNanopixelScale(factor)}
                className={`min-h-9 rounded-md border px-2 font-semibold tabular-nums transition-colors ${nanopixelScale === factor ? "border-accent bg-accent-soft text-fg" : "border-line bg-panel text-fg-2 hover:text-fg"}`}
              >
                {factor}×
              </button>
            ))}
          </div>
          <label className="flex items-center justify-between gap-2 text-fg-2">
            <span>{say("종이 질감 보존 ({percent}%)", "Keep the paper texture ({percent}%)", { percent: Math.round(paperRelief * 100) })}</span>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={paperRelief}
              disabled={busy}
              onChange={(e) => setPaperRelief(Number(e.currentTarget.value))}
              className="w-28 accent-accent"
            />
          </label>
        </div>
      ) : null}

      {previewSrc && (
        <div className="overflow-hidden rounded-lg border border-line bg-card">
          <img
            src={previewSrc}
            alt={bt("업스케일 결과 미리보기", "Preview of the upscaled image")}
            className="max-h-32 w-full object-contain"
          />
        </div>
      )}
      {resultSize && (
        <p className="text-xs text-fg-3">
          {say("{width}×{height}px로 확대했어요.", "Enlarged to {width}×{height}px.", { width: resultSize.width.toLocaleString("ko-KR"), height: resultSize.height.toLocaleString("ko-KR") })}
        </p>
      )}

      <div className="flex gap-1.5">
        <button
          type="button"
          onClick={() => void run()}
          disabled={busy}
          className="inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-xl bg-accent px-3 py-2 text-sm font-bold text-on-accent transition-colors hover:bg-accent/90 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {busy
            ? <Loader2 size={14} className="animate-spin" aria-hidden />
            : <Scaling size={14} aria-hidden />}
          {busy
            ? progress
              ? say("확대하는 중… ({done}/{total} 타일)", "Enlarging… (tile {done} of {total})", { done: progress.done, total: progress.total })
              : bt("확대하는 중…", "Enlarging…")
            : engineMode === "nanopixel"
              ? say("나노픽셀 {scale}× 즉시 확대", "Enlarge {scale}× with Nanopixel", { scale: nanopixelScale })
              : bt("4배로 확대", "Enlarge 4×")}
        </button>
        {busy && (
          <button
            type="button"
            onClick={() => abortRef.current?.abort()}
            className="inline-flex min-h-11 items-center justify-center gap-1 rounded-xl border border-line bg-card px-3 py-2 text-sm font-semibold text-fg-2 transition-colors hover:text-fg"
          >
            <X size={14} aria-hidden />
            {bt("취소", "Cancel")}
          </button>
        )}
      </div>

      {error ? (
        <p role="alert" className="text-xs leading-relaxed text-bad">
          {error}
        </p>
      ) : (
        <p className="text-xs leading-relaxed text-fg-3">
          {engineMode === "nanopixel"
            ? bt("Rebelle 8 방식 해석적 종이 하이트맵과 경계 방향 보간으로 모델 다운로드(0MB) 없이 2×~4× 인쇄용 고해상도로 즉시 확대해요.", "Enlarges 2× to 4× for print right away, with nothing to download. It keeps edges clean by following their direction and the paper's texture.")
            : (
              <>
                {bt("일러스트 전용 확대 모델(Real-ESRGAN anime)로 선과 색면을 살리며 키워요. 모두 브라우저에서 무료로 실행해요. 큰 이미지는 타일로 나눠 처리하는데, 기기에 따라 타일 하나에 수 초에서 2분까지 걸릴 수 있어요(", "Enlarges with a model made for illustrations (Real-ESRGAN anime), so lines and flat colors stay clean. It runs in your browser for free. Large images are done in tiles, and each tile can take from a few seconds to 2 minutes (devices with ")}<abbr title={bt("WebGPU: 브라우저에서 그래픽카드(GPU)를 직접 쓰는 웹 표준 기술이에요. 지원 기기에서는 업스케일이 훨씬 빨라져요.", "WebGPU lets the browser use your graphics card directly. Upscaling is much faster on devices that support it.")}>WebGPU</abbr>{bt("를 지원하는 기기에서는 훨씬 빨라요). 처음 한 번은 모델(약 18MB)을 내려받아요. 한 변 2048px·약 420만 화소까지 지원해요.", " are much faster). The first time, it downloads a model (about 18 MB). Images can be up to 2048px on a side, about 4.2 megapixels.")}
              </>
            )}
        </p>
      )}
    </div>
  );
}
