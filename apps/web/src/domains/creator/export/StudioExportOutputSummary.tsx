import { PaintBucket, Signature } from "lucide-react";
import type { Ref } from "react";

import { translateBilingualValueForActiveLocale } from "@/shared/lib/i18n-bilingual-copy";

import type { WatermarkSettings } from "../publishing/watermark";
import { exportFormatLabel, type ExportFormat } from "./studio-export";
import { exportMenuText } from "./studio-export-menu-i18n";
import { studioExportAppearanceSummary } from "./studio-export-summary";
import { planStudioLocalTileExport } from "./studio-local-tile-export-planner";

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("StudioExportOutputSummary", ko, en);

interface StudioExportOutputSummaryProps {
  readonly format: ExportFormat;
  readonly width: number;
  readonly height: number;
  readonly transparent: boolean;
  readonly watermark: WatermarkSettings;
  readonly summaryId: string;
  readonly summaryRef: Ref<HTMLElement>;
}

const isLargeImage = (width: number, height: number) => width > 1_600 || height > 20_000;

function megabytes(bytes: number): string {
  const mb = bytes / (1024 * 1024);
  if (mb < 0.1) return `${Math.max(1, Math.round(bytes / 1024))}KB`;
  return `${mb >= 10 ? Math.round(mb) : Math.round(mb * 10) / 10}MB`;
}

/** 접힌 설정도 내려받기 직전에 확인하며, 서명 문구와 별도 보호 옵션을 혼동하지 않는다. 수정은 바로 아래 "배경·서명 설정" 한 곳에서 한다. */
export function StudioExportOutputSummary({
  format, width, height, transparent, watermark, summaryId, summaryRef,
}: StudioExportOutputSummaryProps) {
  const appearance = studioExportAppearanceSummary(format, transparent, watermark);
  const background = appearance.background === "unsupported" ? exportMenuText("backgroundOpaque")
    : appearance.background === "transparent" ? exportMenuText("backgroundTransparent")
      : exportMenuText("backgroundPreserved");
  const signature = appearance.signature === "off" ? exportMenuText("signatureOff")
    : appearance.signature === "empty" ? exportMenuText("signatureEmpty")
      : appearance.signature === "invalid" ? exportMenuText("signatureInvalid")
        : appearance.signature === "invisible" ? exportMenuText("signatureInvisible")
        : exportMenuText("signatureOn");
  const largeImage = isLargeImage(width, height);
  const longestEdge = Math.max(1, width, height);
  const diagramWidth = 34 * width / longestEdge;
  const diagramHeight = 34 * height / longestEdge;

  return (
    <section
      id={summaryId}
      ref={summaryRef}
      tabIndex={-1}
      data-studio-export-output-summary="true"
      aria-labelledby={`${summaryId}-title`}
      className="studio-export-output-summary mt-2 min-w-0 rounded-xl bg-panel/65 px-3 py-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
    >
      <h3 id={`${summaryId}-title`} className="sr-only">{exportMenuText("outputSummary")}</h3>
      <dl id={`${summaryId}-values`} aria-live="polite" aria-atomic="true" className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-fg-2">
        <div className="flex w-full min-w-0 items-center gap-2">
          <dt className="sr-only">{exportMenuText("outputImage")}</dt>
          <dd className="m-0 flex min-w-0 items-center gap-2 break-words font-semibold tabular-nums text-fg">
            <svg data-studio-export-aspect="true" viewBox="0 0 40 40" width="32" height="32" className="shrink-0 text-accent" aria-hidden="true" focusable="false">
              <rect x={(40 - diagramWidth) / 2} y={(40 - diagramHeight) / 2} width={diagramWidth} height={diagramHeight} rx="1" fill="none" stroke="currentColor" strokeWidth="1.5" />
            </svg>
            <span>{exportFormatLabel(format)} · {width} × {height} px</span>
          </dd>
        </div>
        <div className="flex min-w-0 items-center gap-2">
          <dt className="sr-only">{exportMenuText("outputBackground")}</dt>
          <dd className="m-0 flex min-w-0 items-center gap-2 break-words text-fg">
            {appearance.background === "transparent"
              ? <span aria-hidden="true" className="studio-export-background-swatch" data-transparent="true" />
              : <PaintBucket size={16} className="shrink-0" aria-hidden="true" />}
            {background}
          </dd>
        </div>
        <div className="flex min-w-0 items-center gap-2">
          <dt className="sr-only">{exportMenuText("outputSignature")}</dt>
          <dd className="m-0 flex min-w-0 items-center gap-2 break-words text-fg">
            <Signature size={16} className="shrink-0" aria-hidden="true" />
            <span><span aria-hidden="true">{bi("서명", "Signature")} · </span>{signature}</span>
          </dd>
        </div>
      </dl>
      {largeImage ? (
        <p className="mt-2 text-xs leading-5 text-fg-2" data-studio-export-size-guidance="true">
          <span className="sr-only">{bi("이미지 크기 안내", "Image size guidance")} · </span>{bi("큰 이미지예요. 제출처의 가로·세로 제한을 확인하세요.", "Large image. Check the destination's width and height limits.")}
        </p>
      ) : null}
      {appearance.background === "unsupported" && transparent ? (
        <p className="mt-2 text-xs leading-5 text-fg-2">{exportMenuText("jpgTransparentHint")}</p>
      ) : null}
    </section>
  );
}

/** 파일 용량 비교·압축 품질처럼 받기 전에 꼭 보지 않아도 되는 출력 정보. `자세히` 안에 둔다. */
export function StudioExportOutputDetails({ format, width, height, transparent, quality }: {
  readonly format: ExportFormat;
  readonly width: number;
  readonly height: number;
  readonly transparent: boolean;
  /** JPG·WebP 압축 품질(0–1). PNG처럼 무손실이면 비운다. */
  readonly quality?: number;
}) {
  const tilePlan = planStudioLocalTileExport({
    width,
    height,
    transparent,
    requestedFormat: format,
  });
  const compare = tilePlan.pngVsWebp;
  const compareText = bi(compare.summaryKo,
    `PNG about ${megabytes(compare.pngBytes)} vs WebP about ${megabytes(compare.webpLossyBytes)} (about ${Math.max(0, Math.round(compare.webpLossySavingsPercent))}% smaller · lossless WebP about ${megabytes(compare.webpLosslessBytes)})`);
  const tileBandwidthGuidance = tilePlan.requiresChunkedExport
    ? bi(`${tilePlan.tiles.length}개 로컬 타일 · 워커 ${tilePlan.workerConcurrency}개 · ${compareText}`, `${tilePlan.tiles.length} local tiles · ${tilePlan.workerConcurrency} workers · ${compareText}`)
    : compareText;

  return (
    <details className="mt-1 min-w-0" data-studio-export-output-details="true">
      <summary className="min-h-11 cursor-pointer py-3 text-xs text-fg-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent">
        {bi("출력 정보", "Output details")}
      </summary>
      {!isLargeImage(width, height) ? <p className="text-xs leading-5 text-fg-2" data-studio-export-size-guidance="true"><span className="sr-only">{bi("이미지 크기 안내", "Image size guidance")} · </span>{bi("선택한 이미지 크기예요.", "The image uses the selected dimensions.")}</p> : null}
      {quality !== undefined ? <p className="mt-1 text-xs leading-5 tabular-nums text-fg-2" data-studio-export-quality="true">{bi(`압축 품질 ${Math.round(quality * 100)}%`, `Compression quality ${Math.round(quality * 100)}%`)}</p> : null}
      <p className="mt-1 text-xs leading-5 text-fg-2" data-studio-export-tile-plan="true">
        <span className="font-semibold">{bi("로컬 타일·포맷 비교", "Local tile & format comparison")}</span><br />
        {tileBandwidthGuidance}
      </p>
    </details>
  );
}
