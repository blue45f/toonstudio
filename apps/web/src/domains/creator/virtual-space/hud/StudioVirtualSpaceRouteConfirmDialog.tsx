import { useEffect, useId, useRef } from "react";

import {
  describeStudioRouteDestination,
  type StudioPendingRouteNavigation,
} from "./studio-route-destination-copy";

export function StudioVirtualSpaceRouteConfirmDialog({
  pending,
  language,
  onConfirm,
  onCancel,
}: {
  pending: StudioPendingRouteNavigation | null;
  language: "ko" | "en";
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const titleId = useId();
  const stayButtonRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!pending) return;
    stayButtonRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        onCancel();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [onCancel, pending]);

  if (!pending) return null;
  const copy = describeStudioRouteDestination(pending, language);

  return (
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center bg-[#18221D]/45 px-4 py-6 backdrop-blur-sm [-webkit-backdrop-filter:blur(4px)]"
      role="presentation"
      data-testid="virtual-space-route-confirm-backdrop"
      data-space-interactive="true"
      onClick={(event) => {
        if (event.target === event.currentTarget) onCancel();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        data-testid="virtual-space-route-confirm-dialog"
        data-space-interactive="true"
        className="w-full max-w-md rounded-2xl border border-[#223E30]/15 bg-[#FAF8F3] p-5 text-[#1B2B23] shadow-2xl"
      >
        <div className="flex flex-col gap-2">
          <span className="inline-flex w-fit items-center rounded-full border border-[#223E30]/12 bg-[#F3F0E8] px-2.5 py-1 text-[11px] font-semibold text-[#1F4435]">
            {language === "ko" ? "작업 공간 이동 확인" : "Confirm Navigation"}
          </span>
          <h2
            id={titleId}
            className="text-base font-bold leading-snug text-[#18261F] [text-wrap:balance] [word-break:keep-all]"
          >
            {copy.title}
          </h2>
          <p className="text-[13px] leading-relaxed text-[#43554B] [word-break:keep-all]">
            {copy.description}
          </p>
          {pending.label ? (
            <div className="mt-1 flex items-center justify-between rounded-lg border border-[#223E30]/10 bg-[#FFFFFF] px-3 py-2 text-xs text-[#31443B]">
              <span className="font-semibold [word-break:keep-all]">{pending.label}</span>
              <span className="truncate pl-3 font-mono text-[11px] text-[#5B6E64]">{pending.href}</span>
            </div>
          ) : null}
        </div>
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <button
            ref={stayButtonRef}
            type="button"
            data-testid="virtual-space-route-cancel-btn"
            onClick={onCancel}
            className="min-h-11 min-w-11 rounded-lg border border-[#223E30]/18 bg-[#FFFFFF] px-4 py-2.5 text-[13px] font-semibold text-[#23372D] transition-[background-color,border-color,transform] duration-150 hover:bg-[#F3F0E8] enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none [word-break:keep-all]"
          >
            {copy.stayLabel}
          </button>
          <button
            type="button"
            data-testid="virtual-space-route-confirm-btn"
            onClick={onConfirm}
            className="min-h-11 min-w-11 rounded-lg bg-[#1F4435] px-4 py-2.5 text-[13px] font-semibold text-[#FAF8F3] shadow-sm transition-[background-color,transform] duration-150 hover:bg-[#173629] enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none [word-break:keep-all]"
          >
            {copy.confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
