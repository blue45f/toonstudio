import { useEffect, useRef, useState } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import {
  STUDIO_COMIC_BLANK_PAGE,
  STUDIO_COMIC_BLANK_TEMPLATES,
  exportStudioComicBlankTemplate,
  getStudioComicBlankFrames,
  getStudioComicBlankTemplate,
} from "./studio-comic-blank-templates";
import type { StudioComicBlankExportReceipt, StudioComicBlankFormat, StudioComicBlankTemplateId } from "./studio-comic-blank-templates";

const BUTTON = "min-h-11 min-w-11 rounded-lg border border-line bg-card px-3 py-2 text-sm font-semibold text-fg focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-50";

export interface StudioComicBlankTemplatesProps {
  readonly disabled?: boolean;
}

/** 원고나 편집기 상태를 바꾸지 않는, 직접 그린 빈 컷 내려받기. */
export function StudioComicBlankTemplates({ disabled = false }: StudioComicBlankTemplatesProps) {
  const bt = useBilingual("StudioComicBlankTemplates");
  const [templateId, setTemplateId] = useState<StudioComicBlankTemplateId>("row-4");
  const [busy, setBusy] = useState<StudioComicBlankFormat | null>(null);
  const [error, setError] = useState(false);
  const [cancelled, setCancelled] = useState(false);
  const [receipt, setReceipt] = useState<StudioComicBlankExportReceipt | null>(null);
  const inFlight = useRef<AbortController | null>(null);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; inFlight.current?.abort(); };
  }, []);
  const template = getStudioComicBlankTemplate(templateId);
  const frames = getStudioComicBlankFrames(templateId);

  async function download(format: StudioComicBlankFormat) {
    if (disabled || inFlight.current) return;
    const controller = new AbortController();
    inFlight.current = controller;
    setBusy(format); setError(false); setCancelled(false); setReceipt(null);
    try {
      const result = await exportStudioComicBlankTemplate(templateId, format, controller.signal);
      if (mounted.current && !controller.signal.aborted) setReceipt(result);
    } catch {
      if (mounted.current) {
        if (controller.signal.aborted) setCancelled(true);
        else setError(true);
      }
    } finally {
      if (inFlight.current === controller) inFlight.current = null;
      if (mounted.current) setBusy(null);
    }
  }

  return <section aria-label={bt("빈 컷 템플릿", "Blank comic templates")} className="min-w-0 space-y-3 rounded-xl border border-line bg-panel p-4 text-fg [word-break:keep-all]">
    <div className="space-y-1">
      <h3 className="text-sm font-bold">{bt("빈 컷 템플릿", "Blank comic templates")}</h3>
      <p className="text-sm">{bt("흰 종이에 검은 프레임이 있는 3300×2550 이미지예요. 원하는 배열을 골라 PNG 또는 한 페이지 PDF로 받으세요.", "A 3300×2550 image with black frames on white paper. Choose a layout and download a PNG or a single-page PDF.")}</p>
    </div>
    <div role="group" aria-label={bt("빈 컷 배열", "Blank panel layout")} className="grid grid-cols-2 gap-2 sm:grid-cols-4">
      {STUDIO_COMIC_BLANK_TEMPLATES.map(item => <button
        key={item.id}
        type="button"
        aria-pressed={item.id === templateId}
        disabled={disabled || busy !== null}
        className={`${BUTTON} ${item.id === templateId ? "ring-2 ring-inset ring-accent" : ""}`}
        onClick={() => { setTemplateId(item.id); setError(false); setCancelled(false); setReceipt(null); }}
      >{bt(item.labelKo, item.labelEn)}</button>)}
    </div>
    <svg
      role="img"
      aria-label={bt(`${template.labelKo} 빈 컷 미리보기`, `${template.labelEn} blank panel preview`)}
      viewBox={`0 0 ${STUDIO_COMIC_BLANK_PAGE.width} ${STUDIO_COMIC_BLANK_PAGE.height}`}
      width={STUDIO_COMIC_BLANK_PAGE.width}
      height={STUDIO_COMIC_BLANK_PAGE.height}
      className="mx-auto block h-auto w-full max-w-xl rounded-lg border border-line"
    >
      <rect width={STUDIO_COMIC_BLANK_PAGE.width} height={STUDIO_COMIC_BLANK_PAGE.height} fill={STUDIO_COMIC_BLANK_PAGE.paperColor} />
      {frames.map((frame, index) => <rect key={index} {...frame} fill="none" stroke={STUDIO_COMIC_BLANK_PAGE.inkColor} strokeWidth={STUDIO_COMIC_BLANK_PAGE.lineWidth} />)}
    </svg>
    <div className="flex flex-wrap gap-2">
      <button type="button" className={BUTTON} disabled={disabled || busy !== null} onClick={() => void download("png")}>
        {busy === "png" ? bt("PNG 준비 중…", "Preparing PNG…") : bt("PNG 다운로드", "Download PNG")}
      </button>
      <button type="button" className={BUTTON} disabled={disabled || busy !== null} onClick={() => void download("pdf")}>
        {busy === "pdf" ? bt("PDF 준비 중…", "Preparing PDF…") : bt("PDF 다운로드", "Download PDF")}
      </button>
      {busy && <button type="button" className={BUTTON} onClick={() => {
        inFlight.current?.abort(); setCancelled(true);
      }}>{bt("내보내기 취소", "Cancel export")}</button>}
    </div>
    <div role="status" aria-live="polite" className="space-y-1 break-words text-sm">
      {busy && !cancelled && <p>{bt("파일을 만들고 있어요. 완료되면 다운로드를 시작해요.", "Preparing the file. The download will start when it is ready.")}</p>}
      {cancelled && <p>{bt("빈 컷 내보내기를 취소했어요.", "Blank template export cancelled.")}</p>}
      {receipt && <p>{bt("파일을 준비해 다운로드를 시작했어요.", "Your file is ready and the download has started.")} <span className="break-all">{receipt.fileName}</span> · {Math.ceil(receipt.bytes / 1_024).toLocaleString()} KB</p>}
    </div>
    {error && <p role="alert" className="break-words text-sm">{bt("빈 컷 파일을 준비하지 못했어요. 선택한 배열을 유지했으니 다시 시도해 주세요.", "Could not prepare the blank template file. Your layout is still selected; please try again.")}</p>}
  </section>;
}
