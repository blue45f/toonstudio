import { X } from "lucide-react";
import { useEffect, useRef, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";

import { useT } from "@/shared/lib/i18n";

import { compactNumber } from "./search-explorer-utils";
import { installSearchFilterFocusTrap } from "./search-filter-focus-trap";

/** 폰의 거르기: 아래에서 올라오는 시트 하나. 열린 동안 뒤 화면은 멈춘다. */
export function SearchFilterSheet({ activeCount, total, triggerRef, onClose, onReset, children }: {
  readonly activeCount: number;
  readonly total: number;
  readonly triggerRef: RefObject<HTMLButtonElement | null>;
  /** 렌더마다 바뀌지 않아야 초점이 시트 안에 머문다. */
  readonly onClose: () => void;
  readonly onReset: () => void;
  readonly children: ReactNode;
}) {
  const t = useT();
  const portalRef = useRef<HTMLDivElement>(null);
  const sheetRef = useRef<HTMLElement>(null);

  useEffect(() => installSearchFilterFocusTrap({
    sheet: sheetRef.current,
    portalRoot: portalRef.current,
    focusReturnTarget: triggerRef.current,
    onClose,
  }), [onClose, triggerRef]);

  if (typeof document === "undefined") return null;
  return createPortal(
    <div ref={portalRef} data-search-filter-portal="true">
      <button
        type="button"
        aria-label={t("search.explorer.filterClose")}
        className="fixed inset-0 z-[70] bg-canvas/75"
        onClick={onClose}
      />
      <section
        ref={sheetRef}
        tabIndex={-1}
        id="search-filter-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby="search-filter-sheet-title"
        className="fixed inset-x-0 bottom-0 z-[71] flex max-h-[88dvh] flex-col overflow-hidden rounded-t-[1.75rem] border border-line bg-panel shadow-2xl"
      >
        <header className="flex items-center justify-between gap-3 border-b border-line px-4 py-3">
          <div>
            <h2 id="search-filter-sheet-title" className="text-base font-bold text-fg">{t("search.explorer.filter")}</h2>
            <p className="mt-0.5 text-xs text-fg-3">
              {activeCount > 0
                ? t("search.explorer.filterActiveCount").replace("{count}", String(activeCount))
                : t("search.explorer.filterPickHint")}
            </p>
          </div>
          <button
            type="button"
            aria-label={t("common.close")}
            onClick={onClose}
            className="grid size-11 shrink-0 place-items-center rounded-xl text-fg-3 transition-colors hover:bg-raised hover:text-fg"
          >
            <X size={18} />
          </button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-2">{children}</div>
        <footer className="grid grid-cols-[auto_1fr] gap-2 border-t border-line bg-panel p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
          <button
            type="button"
            onClick={onReset}
            disabled={activeCount === 0}
            className="min-h-12 rounded-xl border border-line bg-card px-4 text-sm font-semibold text-fg-2 disabled:opacity-40"
          >
            {t("search.explorer.filterReset")}
          </button>
          <button type="button" onClick={onClose} className="min-h-12 rounded-xl bg-accent px-4 text-sm font-bold text-on-accent">
            {total > 0
              ? t("search.explorer.filterShowResults").replace("{count}", compactNumber(total))
              : t("search.explorer.filterShow")}
          </button>
        </footer>
      </section>
    </div>,
    document.body,
  );
}
