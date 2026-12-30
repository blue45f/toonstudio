import { X } from "lucide-react";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { StudioContextActionButton } from "./chrome-tool-buttons";

interface SelectionBarProps {
  readonly bottom: string;
  readonly selection: string;
  readonly children: ReactNode;
  readonly more: ReactNode;
  readonly onDeselect: () => void;
}

/** 선택 해제와 속성은 한 번에 누르게 두고 나머지 명령은 같은 자리에서 펼친다. */
export function StudioMobileSelectionBar({ bottom, selection, children, more, onDeselect }: SelectionBarProps) {
  const bt = useBilingual("studio.mobileDock");
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const panelId = useId();

  useEffect(() => {
    if (!open) return;
    const dismissOutside = (event: Event) => {
      if (event.target instanceof Node && !root.current?.contains(event.target)) setOpen(false);
    };
    const dismissOnEscape = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      toggle.current?.focus({ preventScroll: true });
    };
    document.addEventListener("pointerdown", dismissOutside, true);
    document.addEventListener("focusin", dismissOutside, true);
    document.addEventListener("keydown", dismissOnEscape, true);
    return () => {
      document.removeEventListener("pointerdown", dismissOutside, true);
      document.removeEventListener("focusin", dismissOutside, true);
      document.removeEventListener("keydown", dismissOnEscape, true);
    };
  }, [open]);

  return (
    <div
      ref={root}
      role="toolbar"
      aria-label={bt("선택 항목 빠른 작업", "Quick actions for the selection")}
      aria-describedby={`${panelId}-selection`}
      data-studio-mobile-selection-actions="true"
      data-studio-escape-scope={open || undefined}
      className="fixed left-[max(0.5rem,env(safe-area-inset-left))] right-[max(0.5rem,env(safe-area-inset-right))] z-[53] mx-auto max-w-[34rem] rounded-2xl border border-line bg-panel p-1 shadow-lg [word-break:keep-all] [overflow-wrap:anywhere] lg:hidden"
      style={{ bottom }}
    >
      <div className="grid auto-cols-fr grid-flow-col gap-0.5 [&>*]:min-w-11 [&>*]:px-0.5">
        {children}
        <button
          ref={toggle}
          type="button"
          data-studio-selection-more="true"
          aria-expanded={open}
          aria-controls={panelId}
          className="flex min-h-11 flex-col items-center justify-center gap-0.5 rounded-xl text-xs font-semibold text-fg-2 hover:bg-raised aria-expanded:bg-accent-soft aria-expanded:text-accent"
          onClick={() => setOpen((shown) => !shown)}
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === " ") event.stopPropagation();
          }}
        >
          <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24">
            <circle cx="4" cy="12" r="2.5" fill="var(--color-accent)" />
            <circle cx="12" cy="12" r="2.5" fill="var(--color-cool)" />
            <circle cx="20" cy="12" r="2.5" fill="currentColor" />
          </svg>
          {bt("더보기", "More")}
        </button>
        <StudioContextActionButton icon={X} label={bt("선택 해제", "Done selecting")} caption={bt("해제", "Done")} onClick={onDeselect} />
      </div>
      <div
        id={panelId}
        hidden={!open}
        className="absolute inset-x-0 bottom-[calc(100%+0.5rem)] max-h-[45dvh] overflow-y-auto overscroll-contain rounded-2xl border border-line-strong bg-panel p-2 shadow-lg"
      >
        <p id={`${panelId}-selection`} className="mb-1.5 px-1 text-xs font-semibold text-fg-2">{selection}</p>
        <div className="grid grid-cols-3 gap-1 sm:grid-cols-4">{more}</div>
      </div>
    </div>
  );
}
