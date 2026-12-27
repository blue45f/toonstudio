import {
  Download,
  RotateCcw,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";

import {
  buildStudioDownloadPackage,
  type StudioDownloadPackageProgress,
} from "./studio-download-package";
import {
  canvasToBlob,
  downloadBlob,
  exportFormatLabel,
  exportMimeType,
  exportQuality,
} from "./studio-export";
import { exportScaleLabel } from "./export-scale-label";
import { drawWatermarkOnSlice } from "./studio-export-presets";
import {
  PublishSpecAutoOptimizeSection,
} from "../publishing/quick-publish/PublishSpecAutoOptimizeSection";
import {
  StudioExportMenuPanel,
  type StudioExportMenuPackageContext,
  type StudioExportMenuPanelProps,
} from "./StudioExportMenuPanel";
import { StudioPromoHandoffSection } from "./StudioPromoHandoffSection";
import { StudioExportSection } from "./StudioExportSection";
import { exportMenuText } from "./studio-export-menu-i18n";
import { subStatusText } from "../status-i18n/studio-sub-status-i18n";

type PackageRunTone = "info" | "good" | "warn";

interface PackageRunStatus {
  tone: PackageRunTone;
  text: string;
  percent?: number;
}

function clampQuality(value: number): number {
  if (!Number.isFinite(value)) return 0.92;
  return Math.min(1, Math.max(0.4, value));
}

function progressPercent(progress: StudioDownloadPackageProgress): number {
  if (progress.totalBytes > 0) {
    return Math.min(
      100,
      Math.max(0, Math.round((progress.processedBytes / progress.totalBytes) * 100)),
    );
  }
  if (progress.total > 0) {
    return Math.min(
      100,
      Math.max(0, Math.round((progress.completed / progress.total) * 100)),
    );
  }
  return 0;
}

function progressLabel(progress: StudioDownloadPackageProgress): string {
  if (progress.phase === "hashing") {
    return subStatusText("studio.subStatus.enhanced.hashing", { completed: progress.completed, total: progress.total }, "무결성 계산 {completed}/{total}");
  }
  return subStatusText("studio.subStatus.enhanced.zipAssembling", { completed: progress.completed, total: progress.total }, "ZIP 조립 {completed}/{total}");
}

function isAbortError(error: unknown): boolean {
  return (
    (error instanceof DOMException && error.name === "AbortError") ||
    (error instanceof Error &&
      (error.name === "AbortError" ||
        error.message.includes("취소")))
  );
}

export function StudioEnhancedExportMenuPanel(
  props: StudioExportMenuPanelProps,
) {
  const [qualityPercent, setQualityPercent] = useState(92);
  const [packageBusy, setPackageBusy] = useState(false);
  const [nanopixelBusy, setNanopixelBusy] = useState(false);
  const [nanopixelScale, setNanopixelScale] = useState<2 | 3>(2);
  // 홍보 쇼츠용 컷 묶음도 같은 페이지 캡처를 쓰므로, 만드는 동안 다른 내보내기를 함께 잠근다.
  const [promoHandoffBusy, setPromoHandoffBusy] = useState(false);
  const [packageStatus, setPackageStatus] =
    useState<PackageRunStatus | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const lossless = props.exportFormat === "png";
  const effectiveQuality = lossless ? undefined : clampQuality(qualityPercent / 100);

  useEffect(
    () => () => {
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
    },
    [],
  );

  const cancelPackage = () => {
    const controller = abortControllerRef.current;
    if (!controller || controller.signal.aborted) return;
    controller.abort();
    setPackageStatus({
      tone: "info",
      text: subStatusText("studio.subStatus.enhanced.stopping", "현재 단계를 마친 뒤 패키지 생성을 중단하고 있어요."),
    });
  };

  const downloadVerifiedPackage = async (context: StudioExportMenuPackageContext) => {
    if (packageBusy || context.busy || !context.canExport) return;
    const controller = new AbortController();
    abortControllerRef.current?.abort();
    abortControllerRef.current = controller;
    setPackageBusy(true);
    setPackageStatus({
      tone: "info",
      text: subStatusText("studio.subStatus.enhanced.capturePreparing", { total: context.pageIndices.length, range: context.rangeLabel }, "페이지 캡처 준비 0/{total} · {range}"),
      percent: 0,
    });

    try {
      const captured = await context.capturePages();
      const canvases = captured.pages;
      if (controller.signal.aborted) {
        throw new DOMException("다운로드 패키지 생성을 취소했어요.", "AbortError");
      }

      const encodedPages: Array<{
        index: number;
        label: string;
        width: number;
        height: number;
        image: Blob;
      }> = [];
      for (let index = 0; index < canvases.length; index += 1) {
        if (controller.signal.aborted) {
          throw new DOMException(
            "다운로드 패키지 생성을 취소했어요.",
            "AbortError",
          );
        }
        const canvas = canvases[index]!;
        const sourceIndex = captured.indices[index]!;
        drawWatermarkOnSlice(canvas, props.watermark);
        const image = await canvasToBlob(
          canvas,
          exportMimeType(props.exportFormat),
          effectiveQuality ?? exportQuality(props.exportFormat),
        );
        encodedPages.push({
          index: sourceIndex,
          label: props.pageLabels[sourceIndex] || `${sourceIndex + 1}페이지`,
          width: canvas.width,
          height: canvas.height,
          image,
        });
        setPackageStatus({
          tone: "info",
          text: subStatusText("studio.subStatus.enhanced.encoding", { current: index + 1, total: canvases.length }, "페이지 인코딩 {current}/{total}"),
          percent: Math.round(((index + 1) / canvases.length) * 100),
        });
      }

      const dialogueTxt = context.includeDialogueTxt
        ? await context.resolveDialogueTxt?.()
        : null;
      if (controller.signal.aborted) {
        throw new DOMException("다운로드 패키지 생성을 취소했어요.", "AbortError");
      }

      const result = await buildStudioDownloadPackage(
        {
          title: props.exportTitle,
          format: props.exportFormat,
          scale: props.exportScale,
          transparentRequested:
            props.exportTransparent && props.exportFormat !== "jpg",
          pages: encodedPages,
          ...(dialogueTxt ? { dialogueTxt } : {}),
        },
        {
          signal: controller.signal,
          onProgress: (progress) => {
            setPackageStatus({
              tone: "info",
              text: progressLabel(progress),
              percent: progressPercent(progress),
            });
          },
        },
      );
      if (controller.signal.aborted) {
        throw new DOMException("다운로드 패키지 생성을 취소했어요.", "AbortError");
      }
      downloadBlob(result.blob, result.fileName);
      setPackageStatus({
        tone: "good",
        text: subStatusText("studio.subStatus.enhanced.saved", { count: result.manifest.pageCount, range: captured.rangeLabel }, "{count}페이지와 파일 목록·출처 명세서를 ZIP으로 저장했어요. ({range})"),
        percent: 100,
      });
    } catch (error) {
      if (isAbortError(error)) {
        setPackageStatus({
          tone: "warn",
          text: subStatusText("studio.subStatus.enhanced.cancelled", "다운로드 패키지 생성을 취소했어요. 다시 시도할 수 있어요."),
        });
      } else {
        setPackageStatus({
          tone: "warn",
          text:
            error instanceof Error
              ? error.message
              : subStatusText("studio.subStatus.enhanced.createFailed", "검증 다운로드 패키지를 만들지 못했어요."),
        });
      }
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
      setPackageBusy(false);
    }
  };

  const downloadNanopixelPng = async (context: StudioExportMenuPackageContext) => {
    if (nanopixelBusy || packageBusy || promoHandoffBusy || context.busy || !context.canExport) return;
    setNanopixelBusy(true);
    setPackageStatus({
      tone: "info",
      text: `나노픽셀 ${nanopixelScale}× 인쇄 확대 이미지를 만들고 있어요…`,
      percent: 0,
    });
    try {
      const captured = await context.capturePages();
      const firstCanvas = captured.pages[0];
      if (!firstCanvas) throw new Error("확대할 캔버스 페이지를 찾지 못했어요.");
      drawWatermarkOnSlice(firstCanvas, props.watermark);
      const ctx = firstCanvas.getContext("2d");
      if (!ctx) throw new Error("2D 캔버스 픽셀을 읽지 못했어요.");
      const { data } = ctx.getImageData(0, 0, firstCanvas.width, firstCanvas.height);
      const { upscaleCanvasPixelsWithNanopixel } = await import("./studio-nanopixel-browser-runner");
      const result = await upscaleCanvasPixelsWithNanopixel(data, firstCanvas.width, firstCanvas.height, {
        scale: nanopixelScale,
        paperReliefStrength: 0.35,
        granulationStrength: 0.25,
        onProgress: (done, total) => {
          setPackageStatus({
            tone: "info",
            text: `나노픽셀 ${nanopixelScale}× 타일 처리 중 (${done}/${total})`,
            percent: total > 0 ? Math.round((done / total) * 100) : 50,
          });
        },
      });
      const safeTitle = (props.exportTitle || "toonstudio").replace(/[^\w가-힣-]+/gu, "_");
      downloadBlob(result.blob, `${safeTitle}-nanopixel-${nanopixelScale}x.png`);
      setPackageStatus({
        tone: "good",
        text: `나노픽셀 ${nanopixelScale}× 인쇄 PNG (${result.width}×${result.height}px)를 저장했어요.`,
        percent: 100,
      });
    } catch {
      setPackageStatus({
        tone: "warn",
        text: subStatusText("studio.subStatus.enhanced.createFailed", "검증 다운로드 패키지를 만들지 못했어요."),
      });
    } finally {
      setNanopixelBusy(false);
    }
  };

  const statusClass =
    packageStatus?.tone === "good"
      ? "border-good/30 bg-good/10 text-good"
      : packageStatus?.tone === "warn"
        ? "border-warn/30 bg-warn/10 text-warn"
        : "border-accent/25 bg-accent/10 text-fg-2";

  return (
    <StudioExportMenuPanel
      {...props}
      isExporting={props.isExporting || packageBusy || promoHandoffBusy}
      renderPrimaryExport={(context) => (
      <section
        data-studio-verified-download-package="true"
        aria-labelledby="studio-verified-download-package-title"
        className="mt-2.5 rounded-xl border border-line bg-card/40 p-2.5 [word-break:keep-all]"
      >
        <h3 id="studio-verified-download-package-title" className="text-xs font-semibold text-fg">
          {exportMenuText(context.pageIndices.length === props.pageCount ? "pagesAll" : "pagesSelected", { count: context.pageIndices.length })}{" "}
          <span className="ml-2 font-normal text-fg-2">{exportFormatLabel(props.exportFormat)} · ZIP</span>
        </h3>
        <p className="mt-1 text-xs leading-relaxed text-fg-2">{exportMenuText("pagesHelp")}</p>
        {packageStatus ? (
          <div
            className={`mt-2 rounded-lg border px-2 py-1.5 text-xs leading-relaxed ${statusClass}`}
            role={packageStatus.tone === "warn" ? "alert" : "status"}
          >
            <div className="flex items-center justify-between gap-2">
              <span>{packageStatus.text}</span>
              {typeof packageStatus.percent === "number" ? (
                <span className="shrink-0 tabular-nums">
                  {packageStatus.percent}%
                </span>
              ) : null}
            </div>
            {typeof packageStatus.percent === "number" ? (
              <div
                className="mt-1 h-1.5 overflow-hidden rounded-full bg-scrim/20"
                role="progressbar"
                aria-label="검증 다운로드 패키지 진행률"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={packageStatus.percent}
              >
                <div
                  className="h-full rounded-full bg-current transition-[width] motion-reduce:transition-none"
                  style={{ width: `${packageStatus.percent}%` }}
                />
              </div>
            ) : null}
          </div>
        ) : null}

        <div className="mt-2 flex gap-1.5">
          <button
            type="button"
            onClick={() => void downloadVerifiedPackage(context)}
            disabled={
              packageBusy ||
              context.busy ||
              !context.canExport
            }
            className="flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-lg border border-accent/30 bg-accent/15 px-2 text-xs font-bold text-accent transition-colors hover:bg-accent/25 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-45"
          >
            {packageStatus?.tone === "warn" && !packageBusy ? (
              <RotateCcw size={14} aria-hidden />
            ) : (
              <Download size={14} aria-hidden />
            )}
            {packageBusy
              ? subStatusText("studio.subStatus.enhanced.creating", "패키지 생성 중")
              : packageStatus?.tone === "warn"
                ? subStatusText("studio.subStatus.enhanced.retry", "다시 시도")
                : "페이지 ZIP 다운로드"}
          </button>
          {packageBusy ? (
            <button
              type="button"
              onClick={cancelPackage}
              className="grid min-h-11 min-w-11 place-items-center rounded-lg border border-line bg-panel text-fg-3 transition-colors hover:bg-raised hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
              aria-label="검증 다운로드 패키지 생성 취소"
              title="패키지 생성 취소"
            >
              <X size={15} aria-hidden />
            </button>
          ) : null}
        </div>
        <StudioExportSection id="zip-options" title={exportMenuText("zipOptions")} description={exportMenuText("zipOptionsHelp")}>
          <p className="text-xs leading-relaxed text-fg-2">
            페이지별 이미지와 순서, 크기, 위변조 확인 값을 기록한 파일 목록·출처 명세서를 하나의 ZIP으로 저장해요.
          </p>
          <details className="mt-1 text-xs text-fg-3">
            <summary className="flex min-h-11 cursor-pointer select-none items-center rounded focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent hover:underline">파일 규격 상세</summary>
            <span>ZIP 안에 SHA-256 무결성 정보가 포함된 manifest.json이 함께 저장돼요.</span>
          </details>
          <p className="mt-1 text-xs tabular-nums text-fg-2">
            {context.rangeLabel} · {exportFormatLabel(props.exportFormat)} · {exportScaleLabel(props.exportScale)}
          </p>
        <label className="mt-2 block rounded-lg border border-line/70 bg-panel/70 px-2 py-1.5">
          <span className="flex items-center justify-between gap-2 text-xs font-semibold text-fg-2">
            <span>손실 압축 품질</span>
            <span className="tabular-nums text-fg-3">
              {lossless ? "무손실" : `${qualityPercent}%`}
            </span>
          </span>
          <input
            type="range"
            min={40}
            max={100}
            step={1}
            value={qualityPercent}
            disabled={lossless || packageBusy}
            onChange={(event) =>
              setQualityPercent(Number(event.currentTarget.value))
            }
            aria-label="검증 패키지 이미지 품질"
            className="mt-1 h-7 w-full accent-accent pointer-coarse:h-11 disabled:opacity-40"
          />
        </label>

        </StudioExportSection>
      </section>
      )}
      renderAdditionalExports={(context) => (
      <>
      <section className="mt-2 rounded-xl border border-line bg-card/70 p-2.5 text-xs [word-break:keep-all]" aria-label="고해상도 프랙탈 인쇄 확대">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="font-bold text-fg">고해상도 인쇄 확대 (프랙탈 보간)</p>
            <p className="mt-0.5 text-fg-2">모델 다운로드 없이 종이 질감·선화를 유지해 2×/3× PNG로 저장해요.</p>
          </div>
          <div className="flex items-center gap-1.5">
            {([2, 3] as const).map((factor) => (
              <button
                key={factor}
                type="button"
                disabled={nanopixelBusy}
                aria-pressed={nanopixelScale === factor}
                onClick={() => setNanopixelScale(factor)}
                className={`min-h-11 min-w-11 rounded-lg border px-2 font-semibold tabular-nums transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${nanopixelScale === factor ? "border-accent bg-accent-soft text-fg" : "border-line bg-panel text-fg-2 hover:text-fg"}`}
              >
                {factor}×
              </button>
            ))}
            <button
              type="button"
              disabled={nanopixelBusy || packageBusy || promoHandoffBusy || context.busy || !context.canExport}
              onClick={() => void downloadNanopixelPng(context)}
              className="min-h-11 rounded-lg border border-accent/35 bg-accent/15 px-3 font-bold tabular-nums text-accent transition-colors hover:bg-accent/25 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-45"
            >
              {nanopixelBusy ? "확대 중…" : `나노픽셀 ${nanopixelScale}× PNG 저장`}
            </button>
          </div>
        </div>
      </section>
      <PublishSpecAutoOptimizeSection
        canvasWidth={props.canvasWidth}
        canvasHeight={props.canvasHeight}
        exportScale={props.exportScale}
        exportFormat={props.exportFormat}
        exportPresetId={props.exportPresetId}
        exportTitle={props.exportTitle}
        pageCount={props.pageCount}
        busy={props.isExporting || packageBusy || promoHandoffBusy || nanopixelBusy}
        canExport={context.canExport}
        pageIndices={context.pageIndices}
        capturePages={context.capturePages}
      />
      <StudioPromoHandoffSection
        context={context}
        pages={props.dialoguePages}
        canvasWidth={props.canvasWidth}
        exportScale={props.exportScale}
        exportTitle={props.exportTitle}
        watermark={props.watermark}
        sourceWorkId={props.sourceWorkId}
        onBusyChange={setPromoHandoffBusy}
      />
      </>
      )}
    />
  );
}
