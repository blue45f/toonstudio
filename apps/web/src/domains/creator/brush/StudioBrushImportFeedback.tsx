import { X } from "lucide-react";
import { useState, type ReactNode } from "react";

import { resolveStudioBrushPackWarning } from "../status-i18n/studio-producer-error-i18n-brush";
import { studioBrushImportSummary, type StudioBrushImportReport } from "./studio-brush-import-feedback";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

function ImportDetails({ report }: { readonly report: StudioBrushImportReport }) {
  const bt = useBilingual("StudioBrushImportFeedback");
  const { rights, warnings, unmapped, unsupported, preservation } = report;
  const fields = [
    [bt("제작자", "Author"), rights?.authors],
    [bt("라이선스", "License"), rights?.licenses],
    [bt("웹사이트", "Website"), rights?.websites],
    [bt("연락처", "Contact"), rights?.emails],
    [bt("태그", "Tags"), rights?.tags],
    [bt("옮기지 못한 설정", "Unconverted settings"), unmapped],
    [bt("미지원 항목", "Unsupported items"), unsupported?.map(({ path, message, code }) =>
      [path, message, `[${code}]`].filter(Boolean).join(" "))],
    [bt("변환 참고 사항", "Conversion notes"), warnings.map(resolveStudioBrushPackWarning)],
  ] as const;
  return (
    <>
      {!rights?.licenses.length && <p>{bt("파일에서 라이선스를 확인할 수 없어요.", "No license information was found in the file.")}</p>}
      <dl className="space-y-2">
        {fields.map(([label, entries]) => entries?.length ? (
          <div key={label}>
            <dt className="font-semibold text-fg">{label}</dt>
            <dd className="whitespace-pre-wrap">{entries.join("\n")}</dd>
          </div>
        ) : null)}
      </dl>
      {preservation?.originalBytesUnmodified && <p>{bt("원본 파일은 수정하지 않았어요.", "The original file was left unchanged.")}</p>}
    </>
  );
}

export function StudioBrushImportFeedback({ report, onDismiss, announced, children }: {
  readonly report: StudioBrushImportReport;
  readonly onDismiss: () => void;
  readonly announced?: boolean;
  readonly children?: ReactNode;
}) {
  const bt = useBilingual("StudioBrushImportFeedback");
  const [expanded, setExpanded] = useState(false);
  const format = report.format === "bundle" ? bt("Krita 번들", "Krita bundle") : report.format.toUpperCase();
  const close = bt("가져오기 결과 닫기", "Dismiss import results");
  return (
    <div className="min-w-0 text-xs leading-relaxed text-fg-2 [word-break:keep-all]">
      {!announced && <p role="status" className="text-good">{studioBrushImportSummary(report, bt)}</p>}
      <div className="flex items-start gap-1">
        <details className="min-w-0 flex-1" onToggle={(event) => setExpanded(event.currentTarget.open)}>
          <summary className="min-h-11 cursor-pointer rounded-lg py-3 font-semibold focus-visible:ring-2 focus-visible:ring-accent">
            {format} · {bt("권리·호환 정보", "Rights and compatibility")}
          </summary>
          {expanded && (
            <div className="max-h-56 space-y-2 overflow-y-auto overscroll-contain [overflow-wrap:anywhere]">
              {children}
              <ImportDetails report={report} />
            </div>
          )}
        </details>
        <button type="button" className="grid size-11 shrink-0 place-items-center rounded-lg hover:bg-raised focus-visible:ring-2 focus-visible:ring-accent"
          aria-label={close} title={close} onClick={onDismiss}>
          <X size={15} aria-hidden />
        </button>
      </div>
    </div>
  );
}
