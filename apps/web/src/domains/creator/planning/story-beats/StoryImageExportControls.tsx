import "./story-beats-i18n";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import type { StoryImageDisclosure } from "./story-image-disclosure";
import { useT } from "@/shared/lib/i18n";
import type { PlotrDocumentState } from "./story-beat-types";
import type { StoryImageExportFormat } from "./story-image-export";

export interface StoryImageExportControlsProps {
  readonly document: PlotrDocumentState;
  readonly disabled?: boolean;
}

const FORMATS: readonly { value: StoryImageExportFormat; label: string; key: string }[] = [
  { value: "long-png", label: "전체 컷 · 긴 PNG", key: "longPng" },
  { value: "long-jpg", label: "전체 컷 · 긴 JPG", key: "longJpg" },
  { value: "panels-png-zip", label: "개별 컷 PNG · ZIP", key: "panelsPng" },
  { value: "panels-jpg-zip", label: "개별 컷 JPG · ZIP", key: "panelsJpg" },
  { value: "square-zip", label: "정사각 여백 배치 · ZIP", key: "squares" },
  { value: "sheets-zip", label: "2×2 시트 전체 · ZIP", key: "sheets" },
  { value: "pdf", label: "컷별 페이지 · PDF", key: "pdf" },
  { value: "psd", label: "이미지·효과·식자 레이어 · PSD", key: "psd" },
];

interface ExportStatus {
  readonly document: PlotrDocumentState;
  readonly busy: boolean;
  readonly completed: number;
  readonly total: number;
  readonly message: string;
  readonly error: boolean;
  readonly disclosure?: StoryImageDisclosure;
}

export function StoryImageExportControls({ document, disabled = false }: StoryImageExportControlsProps) {
  const t = useT();
  const bt = useBilingual("studio.storyExport.disclosure");
  const selectId = useId();
  const widthId = useId();
  const [format, setFormat] = useState<StoryImageExportFormat>("long-png");
  const [width, setWidth] = useState("640");
  const [status, setStatus] = useState<ExportStatus | null>(null);
  const controller = useRef<AbortController | null>(null);
  const latestDocument = useRef<PlotrDocumentState | null>(document);
  useLayoutEffect(() => { latestDocument.current = document; return () => { latestDocument.current = null; }; }, [document]);
  const active = status?.document === document ? status : null;
  const busy = active?.busy === true;
  const missingImages = document.cuts.filter((cut) => !cut.generatedImage).length;
  const hasSources = document.cuts.some((cut) => cut.generatedImage || cut.sourceImages?.length) ||
    document.assets.some((asset) => asset.generatedImage || asset.referenceImageDataUrl || asset.originalVisualSnapshot?.referenceImageDataUrl) ||
    [document.artStyle, ...document.customStylePresets].some((style) => style.referenceImages?.length);

  // 문서 교체·프로젝트 이동·패널 닫기 뒤의 늦은 파일 다운로드를 막는다.
  useEffect(() => () => {
    controller.current?.abort();
    controller.current = null;
  }, [document]);

  const run = async (requestedFormat: StoryImageExportFormat) => {
    controller.current?.abort();
    const pending = new AbortController();
    controller.current = pending;
    setStatus({ document, busy: true, completed: 0, total: document.cuts.length, message: "", error: false });
    try {
      const { downloadStoryImages } = await import("./story-image-export");
      if (controller.current !== pending || pending.signal.aborted) return;
      const result = await downloadStoryImages(document, {
        format: requestedFormat,
        widthPx: Number(width),
        signal: pending.signal,
        onProgress: (completed, total) => {
          if (controller.current === pending && !pending.signal.aborted) setStatus({ document, busy: true, completed, total, message: "", error: false });
        },
      });
      if (controller.current !== pending || pending.signal.aborted) return;
      const detail = requestedFormat === "source-zip"
        ? `${result.sourceImageCount ?? 0}${t("studio.storyExport.sourceCount", "개 원본 참조")}`
        : `${result.renderedCutCount}${t("studio.storyExport.cutCount", "컷")}`;
      setStatus({ document, busy: false, completed: result.renderedCutCount, total: result.renderedCutCount,
        message: `${detail} · ${t("studio.storyExport.downloadStarted", "파일 다운로드를 시작했어요.")}`, error: false, disclosure: result.disclosure });
    } catch (error) {
      if (controller.current !== pending) return;
      const canceled = pending.signal.aborted || (error instanceof Error && error.name === "AbortError");
      setStatus({ document, busy: false, completed: 0, total: 0,
        message: canceled ? t("studio.storyExport.canceled", "내보내기를 취소했어요.") : error instanceof Error ? error.message : t("studio.storyExport.failed", "내보내지 못했어요. 다시 시도해 주세요."), error: !canceled });
    } finally {
      if (controller.current === pending) controller.current = null;
    }
  };

  const downloadDisclosure = async () => {
    const completed = active; if (!completed?.disclosure) return;
    try {
      const { downloadStoryImageDisclosure } = await import("./story-image-disclosure");
      if (controller.current === null && latestDocument.current === document) downloadStoryImageDisclosure(document, completed.disclosure);
    } catch (cause) {
      if (latestDocument.current === document) setStatus((current) => current === completed
        ? { ...completed, error: true, message: cause instanceof Error ? cause.message : bt("출처 JSON을 다운로드하지 못했어요.", "The disclosure JSON could not be downloaded.") } : current);
    }
  };

  const fieldClass = "min-h-11 min-w-0 w-full rounded-lg border border-line bg-card px-3 py-2 text-sm text-fg outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";
  const buttonClass = "min-h-11 min-w-11 rounded-lg border border-line bg-card px-4 py-2 text-sm font-semibold text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50";
  return (
    <section data-testid="story-image-export-controls" aria-label={t("studio.storyExport.title", "이미지 파일 내보내기")} className="min-w-0 space-y-3 rounded-xl border border-line bg-surface-2 p-3 text-fg [word-break:keep-all]">
      <h3 className="text-sm font-semibold">{t("studio.storyExport.title", "이미지 파일 내보내기")}</h3>
      <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_8rem]">
        <div className="min-w-0 space-y-1 text-sm text-fg-2">
          <label htmlFor={selectId} className="block">{t("studio.storyExport.format", "파일 형식")}</label>
          <select id={selectId} className={fieldClass} value={format} disabled={busy || disabled} onChange={(event) => {
            const selected = FORMATS.find((entry) => entry.value === event.target.value);
            if (selected) setFormat(selected.value);
          }}>
            {FORMATS.map((entry) => <option key={entry.value} value={entry.value}>{t(`studio.storyExport.format.${entry.key}`, entry.label)}</option>)}
          </select>
        </div>
        <div className="min-w-0 space-y-1 text-sm text-fg-2">
          <label htmlFor={widthId} className="block">{t("studio.storyExport.width", "컷 너비 (px)")}</label>
          <input id={widthId} className={fieldClass} type="number" min={128} max={4096} step={1} inputMode="numeric" value={width} onChange={(event) => setWidth(event.target.value)} disabled={busy || disabled} />
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={buttonClass} disabled={busy || disabled} onClick={() => setWidth("3840")}>{bt("4K 너비 선택 · 3840px", "Choose 4K width · 3840px")}</button>
        <p className="min-w-0 flex-1 text-sm text-fg-2">{bt("4K는 출력 너비입니다. 작은 원본은 확대되며 새로운 AI 세부를 생성하지 않습니다. 3840px 정사각형은 현재 메모리 한도를 넘어요. 긴 원고·PSD도 한도에 따라 너비를 줄여야 할 수 있어요.", "4K specifies the output width. Small sources are enlarged without generating new AI detail. 3840px squares exceed the current memory limit. Long pages and PSDs may also require a smaller width.")}</p>
      </div>
      {missingImages > 0 && <p className="text-sm text-fg-2">{missingImages}{t("studio.storyExport.previewNotice", "컷에는 생성 이미지가 없어 구도 미리보기가 포함됩니다.")}</p>}
      <p className="text-sm text-fg-2">{t("studio.storyExport.layerNotice", "PSD는 이미지·효과·래스터 식자 레이어를 담습니다. 긴 이미지가 크기 한도를 넘으면 개별 컷 ZIP을 이용해 주세요.")}</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={buttonClass} disabled={busy || disabled || !document.cuts.length} onClick={() => void run(format)}>{t("studio.storyExport.download", "이미지 파일 다운로드")}</button>
        <button type="button" className={buttonClass} disabled={busy || disabled || !hasSources} onClick={() => void run("source-zip")}>{t("studio.storyExport.sourceDownload", "원본 출처 ZIP 다운로드")}</button>
        {busy && <button type="button" className={buttonClass} onClick={() => controller.current?.abort()}>{t("studio.storyExport.cancel", "내보내기 취소")}</button>}
      </div>
      <p className="text-sm text-fg-2">{bt("알려진 생성 이미지에는 파생 출력의 제목에 AI GENERATED 표시를 넣습니다. 원본 출처 ZIP은 원본 바이트를 그대로 보관합니다.", "Known generated images carry AI GENERATED in derived output titles. The source archive preserves the original bytes.")}</p>
      {active?.disclosure && <button type="button" className={buttonClass} disabled={busy || disabled} onClick={() => void downloadDisclosure()}>{bt("생성·원본 출처 JSON 다운로드", "Download generation and source disclosure JSON")}</button>}
      <p className="text-sm text-fg-2">{t("studio.storyExport.sourceNotice", "출처 ZIP은 원본 바이트·SHA-256 목록과 생성 프롬프트를 담습니다. C2PA 서명과 SynthID는 검증하지 않으며 파생 파일에서 보존을 보장하지 않습니다.")}</p>
      <div aria-live="polite" role="status" className="min-h-5 text-sm text-fg-2">
        {busy ? `${t("studio.storyExport.progress", "파일 준비 중")} ${active?.completed ?? 0}/${active?.total ?? 0}` : active?.message}
      </div>
      {active?.error && <p role="alert" className="text-sm font-medium text-fg">{t("studio.storyExport.retryNotice", "설정을 확인한 뒤 다운로드 버튼으로 다시 시도해 주세요. 원본은 변경되지 않았어요.")}</p>}
    </section>
  );
}
