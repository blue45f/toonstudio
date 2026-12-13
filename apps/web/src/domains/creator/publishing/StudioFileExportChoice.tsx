import { ChevronDown, FileDown } from "lucide-react";
import { Suspense, useEffect, useRef, useState } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { lazyRetry } from "@/shared/lib/lazy-retry";

const StudioExportProjectList = lazyRetry(
  () => import("./StudioExportProjectList"),
  "StudioExportProjectList",
);

/** 파일 받기를 펼치기 전에는 이 기기의 작품 제목을 읽지 않는다. */
export function StudioFileExportChoice() {
  const bt = useBilingual("StudioFileExportChoice");
  const [open, setOpen] = useState(false);
  const details = useRef<HTMLDetailsElement>(null);
  const summary = useRef<HTMLElement>(null);

  useEffect(() => {
    const panel = details.current;
    if (!panel || !open) return;
    const closePanel = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || event.isComposing || !panel.open) return;
      event.stopPropagation();
      panel.open = false;
      summary.current?.focus();
    };
    panel.addEventListener("keydown", closePanel);
    return () => panel.removeEventListener("keydown", closePanel);
  }, [open]);

  return (
    <details
      ref={details}
      className="group mx-auto max-w-screen-xl border-b border-line bg-panel px-4 text-fg sm:px-6"
      data-file-export-choice="true"
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary ref={summary} className="flex min-h-14 cursor-pointer list-none items-center gap-3 py-3 text-sm [&::-webkit-details-marker]:hidden">
        <FileDown aria-hidden="true" size={21} className="shrink-0 text-accent" />
        <span className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-4 gap-y-1 [word-break:keep-all]">
          <strong className="text-base">{bt("원고 파일로 받기", "Download artwork")}</strong>
          <span className="text-fg-2">{bt("작품과 규격을 골라 저장해요. 독자에게 공개되지 않아요.", "Choose a work and a format. Saving a file keeps it private.")}</span>
        </span>
        <ChevronDown aria-hidden="true" size={18} className="shrink-0 group-open:rotate-180 motion-safe:transition-transform" />
      </summary>
      {open && (
        <div className="pb-4 text-sm">
          <Suspense fallback={<p role="status">{bt("작품 목록을 여는 중…", "Opening your works…")}</p>}>
            <StudioExportProjectList />
          </Suspense>
        </div>
      )}
    </details>
  );
}
