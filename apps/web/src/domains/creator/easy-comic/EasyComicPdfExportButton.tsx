import { FileDown } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { downloadBlob } from "../export/studio-export";
import type { EasyComicProject } from "./easy-comic-catalog";
import type { EasyComicLibraryController } from "./easy-comic-project-controller";

export function EasyComicPdfExportButton({ project, controller, onStatus, assetDataUrls, className, disabled = false }: {
  readonly project: EasyComicProject;
  readonly assetDataUrls?: Readonly<Record<string, string>>;
  readonly controller: EasyComicLibraryController;
  readonly onStatus: (message: string) => void;
  readonly className?: string;
  readonly disabled?: boolean;
}) {
  const bt = useBilingual("EasyComicPdfExportButton");
  const mounted = useRef(false);
  const operation = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; operation.current?.abort(); operation.current = null; };
  }, []);

  const exportPdf = async () => {
    if (disabled || operation.current || !controller.isActive()) return;
    const request = new AbortController();
    operation.current = request;
    const current = () => mounted.current && operation.current === request && controller.isActive();
    setBusy(true);
    try {
      const { renderEasyComicPdf } = await import("./easy-comic-pdf-export");
      if (!current()) return;
      const result = await renderEasyComicPdf(project, { canAccess: current, signal: request.signal, assetDataUrls });
      if (!current()) return;
      downloadBlob(result.blob, result.fileName);
      onStatus(bt(`전체 ${result.pageCount}컷을 한 컷씩 PDF ${result.pageCount}페이지에 저장했어요.`, `Saved all ${result.pageCount} panels as a ${result.pageCount}-page PDF, one panel per page.`));
    } catch {
      if (current()) onStatus(bt("PDF를 만들지 못했어요. 원고는 그대로이니 다시 시도하거나 JSON으로 보관해 주세요.", "Could not create the PDF. Your manuscript is unchanged; retry or export JSON to keep a copy."));
    } finally {
      if (operation.current === request) operation.current = null;
      if (mounted.current) setBusy(false);
    }
  };

  return <button type="button" disabled={busy || disabled} onClick={() => void exportPdf()}
    className={className ?? "inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-panel px-3.5 text-xs font-semibold text-fg hover:bg-raised focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none"}>
    <FileDown size={15} aria-hidden />{busy ? bt("PDF 준비 중…", "Preparing PDF…") : bt("PDF 저장", "Save PDF")}
  </button>;
}
