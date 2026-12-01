import { Download, FileText, FileType2 } from "lucide-react";
import { useState } from "react";

import { buttonClass } from "@/shared/components/ui/button-utils";

import type { DownloadDocument } from "./document-download";

/**
 * 소개 페이지 공용 문서 내려받기 구역.
 *
 * PDF·DOCX·Markdown 세 형식을 같은 DownloadDocument에서 만든다.
 * docx·pdf-lib·폰트킷은 내려받기를 누를 때만 동적 import로 불러와
 * 첫 화면 번들을 키우지 않는다 (BusinessPlanPage와 같은 계약).
 * Markdown은 파일만 만들면 되지만 같은 동적 import 경로를 쓴다.
 */
export function DocumentDownloadSection({
  document,
  locale,
  heading,
  description,
  testId,
}: {
  readonly document: DownloadDocument;
  readonly locale: "ko" | "en";
  readonly heading: string;
  readonly description: string;
  readonly testId: string;
}) {
  const [downloading, setDownloading] = useState<"pdf" | "docx" | "md" | null>(null);
  const [status, setStatus] = useState<string | null>(null);

  const copy =
    locale === "ko"
      ? {
          pdf: "PDF로 내려받기",
          docx: "DOCX로 내려받기",
          md: "Markdown으로 내려받기",
          makingPdf: "PDF를 만들고 있습니다…",
          makingDocx: "DOCX를 만들고 있습니다…",
          makingMd: "Markdown을 만들고 있습니다…",
          done: "내려받기를 시작했습니다.",
          failed: "파일을 만들지 못했습니다. 다시 시도해 주세요.",
          note: "화면에 보이는 내용과 같은 정리본입니다. 제출용 문서가 아닙니다.",
        }
      : {
          pdf: "Download as PDF",
          docx: "Download as DOCX",
          md: "Download as Markdown",
          makingPdf: "Creating the PDF…",
          makingDocx: "Creating the DOCX…",
          makingMd: "Creating the Markdown…",
          done: "Your download has started.",
          failed: "Could not create the file. Please try again.",
          note: "A summary of what this page shows. Not a submission document.",
        };

  async function handleDownload(kind: "pdf" | "docx" | "md"): Promise<void> {
    setDownloading(kind);
    setStatus(
      kind === "pdf" ? copy.makingPdf : kind === "docx" ? copy.makingDocx : copy.makingMd,
    );
    try {
      const downloads = await import("./document-download");
      const filename =
        kind === "pdf"
          ? await downloads.downloadDocumentPdf(document)
          : kind === "docx"
            ? await downloads.downloadDocumentDocx(document)
            : downloads.downloadDocumentMarkdown(document);
      setStatus(`${filename} ${copy.done}`);
    } catch {
      setStatus(copy.failed);
    } finally {
      setDownloading(null);
    }
  }

  return (
    <section
      data-testid={testId}
      aria-labelledby={`${testId}-title`}
      className="mt-12 rounded-3xl border border-line bg-panel p-5 sm:mt-16 sm:p-7"
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="max-w-2xl">
          <h2 id={`${testId}-title`} className="break-keep text-lg font-bold text-fg sm:text-xl">
            {heading}
          </h2>
          <p className="mt-1.5 break-keep text-sm leading-6 text-fg-2">{description}</p>
          <p className="mt-1 break-keep text-xs leading-5 text-fg-3">{copy.note}</p>
        </div>
        <FileText size={24} className="hidden text-accent sm:block" aria-hidden="true" />
      </div>
      <div className="mt-5 flex flex-wrap gap-2.5">
        <button
          type="button"
          disabled={downloading !== null}
          onClick={() => void handleDownload("pdf")}
          className={buttonClass({ size: "md", className: "min-h-11" })}
        >
          <Download size={15} aria-hidden="true" />
          {copy.pdf}
        </button>
        <button
          type="button"
          disabled={downloading !== null}
          onClick={() => void handleDownload("docx")}
          className={buttonClass({ variant: "outline", size: "md", className: "min-h-11" })}
        >
          <FileType2 size={15} aria-hidden="true" />
          {copy.docx}
        </button>
        <button
          type="button"
          disabled={downloading !== null}
          onClick={() => void handleDownload("md")}
          className={buttonClass({ variant: "outline", size: "md", className: "min-h-11" })}
        >
          <FileText size={15} aria-hidden="true" />
          {copy.md}
        </button>
      </div>
      {status !== null ? (
        <p role="status" className="mt-3 text-xs leading-5 text-fg-3">
          {status}
        </p>
      ) : null}
    </section>
  );
}
