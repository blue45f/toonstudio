import type { ExportFormat } from "./studio-export";

/** 형식 그림: PNG는 비치는 격자, JPG는 꽉 찬 바탕, WebP는 브라우저 창. */
export function StudioExportFormatArt({ format }: { readonly format: ExportFormat }) {
  return (
    <span aria-hidden="true" className="studio-export-format-art" data-format={format}>
      <svg viewBox="0 0 64 42" focusable="false">
        <rect x="9" y="4" width="46" height="34" rx="4" fill="none" stroke="currentColor" strokeWidth="1.5" />
        <circle cx="42" cy="14" r="4" fill="currentColor" opacity="0.55" />
        <path d="m14 32 12-14 10 10 6-6 9 10" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        {format === "webp" ? <path d="M10 10h44" stroke="currentColor" strokeWidth="1.5" /> : null}
      </svg>
    </span>
  );
}
