import { useEffect, type ReactNode } from "react";

import { cx } from "@/shared/lib/cx";

export interface StudioAssetModalBackdropProps {
  readonly titleId: string;
  readonly closeAriaLabel: string;
  readonly onClose: () => void;
  readonly panelClassName?: string;
  readonly children: ReactNode;
}

export function StudioAssetModalBackdrop({
  titleId,
  closeAriaLabel,
  onClose,
  panelClassName,
  children,
}: StudioAssetModalBackdropProps) {
  useEffect(() => {
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      onClose();
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-[120] grid place-items-center bg-scrim/55 p-4"
      role="presentation"
    >
      <button
        type="button"
        className="absolute inset-0 cursor-default"
        onClick={onClose}
        aria-label={closeAriaLabel}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={cx(
          "relative w-full rounded-2xl border border-line bg-panel p-4 shadow-2xl",
          panelClassName,
        )}
      >
        {children}
      </div>
    </div>
  );
}
