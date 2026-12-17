import { useRef, type ReactNode } from "react";
import { useModalFocus } from "@/shared/lib/use-modal-focus";

export function StudioFxPanelDialog({
  onClose,
  children,
}: {
  readonly onClose: () => void;
  readonly children: ReactNode;
}) {
  const dialogRef = useRef<HTMLDivElement>(null);
  useModalFocus(dialogRef, true, { onEscape: onClose });
  return (
    <div
      ref={dialogRef}
      aria-modal="true"
      role="dialog"
      aria-labelledby="studio-fx-panel-title"
      className="fixed inset-0 z-[80] grid place-items-center bg-scrim/85 p-3"
      style={{
        paddingTop: "max(0.75rem, env(safe-area-inset-top))",
        paddingBottom: "max(0.75rem, env(safe-area-inset-bottom))",
      }}
    >
      {children}
    </div>
  );
}
