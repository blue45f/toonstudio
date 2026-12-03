import { X } from "lucide-react";

export function StudioPopoverStickyCloseHeader({
  label,
  closeAriaLabel,
  onClose,
  mobileOnly = false,
}: {
  readonly label: string;
  readonly closeAriaLabel: string;
  readonly onClose: () => void;
  readonly mobileOnly?: boolean;
}) {
  return (
    <div
      className={
        mobileOnly
          ? "sticky -top-3 z-20 -mx-3 mb-2 flex items-center justify-between gap-2 border-b border-line bg-panel px-3 py-1.5 sm:hidden"
          : "sticky top-0 z-20 flex items-center justify-between gap-2 border-b border-line bg-panel px-3 py-1.5"
      }
    >
      <span className="text-sm font-semibold text-fg [word-break:keep-all]">{label}</span>
      <button
        type="button"
        onClick={onClose}
        aria-label={closeAriaLabel}
        className="grid min-h-11 min-w-11 shrink-0 place-items-center rounded-lg text-fg-2 transition-colors hover:bg-raised hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent motion-reduce:transition-none"
      >
        <X size={18} aria-hidden />
      </button>
    </div>
  );
}
