import { X } from "lucide-react";

import { exportMenuText } from "./studio-export-menu-i18n";

/** 폰 시트와 데스크톱 팝오버가 같은 제목·같은 닫기 하나를 쓴다. 스크롤해도 위에 붙어 있다. */
export function StudioExportSheetHeader({ titleId, onClose }: {
  readonly titleId: string;
  readonly onClose?: () => void;
}) {
  return (
    <div
      data-studio-export-sheet-header="true"
      className="sticky -top-3 z-20 -mx-3 -mt-3 mb-2 flex min-h-14 items-center justify-between gap-2 border-b border-line bg-panel px-3 py-1.5"
    >
      <h2 id={titleId} className="text-base font-bold text-fg [word-break:keep-all]">{exportMenuText("title")}</h2>
      {onClose ? (
        <button
          type="button"
          onClick={onClose}
          aria-label={exportMenuText("close")}
          className="grid min-h-11 min-w-11 shrink-0 place-items-center rounded-lg text-fg-2 transition-colors hover:bg-raised hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent motion-reduce:transition-none"
        >
          <X size={18} aria-hidden />
        </button>
      ) : null}
    </div>
  );
}
