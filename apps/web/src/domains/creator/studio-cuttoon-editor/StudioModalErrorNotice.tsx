"use no memo";
import { useLayoutEffect, useState, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";

/** Keep the single dismissible error inside the active modal's accessible focus scope. */
export function StudioModalErrorNotice({ dialogRef, children }: {
  readonly dialogRef: RefObject<HTMLElement | null> | null;
  readonly children: ReactNode;
}) {
  const [target, setTarget] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => {
    if (!dialogRef) return;
    let active = true;
    const sync = () => {
      if (!active) return;
      const dialog = dialogRef.current;
      setTarget(dialog?.isConnected && dialog.getAttribute("aria-modal") === "true" ? dialog : null);
    };
    sync();
    // A sibling dialog ref can be assigned later in this same layout commit.
    queueMicrotask(sync);
    // The sheets are lazy-loaded; an error can arrive before their dialog ref is mounted.
    const observer = new MutationObserver(sync);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["aria-modal"] });
    return () => { active = false; observer.disconnect(); };
  }, [dialogRef]);
  if (!dialogRef || target !== dialogRef.current || !target?.isConnected) return children;
  return createPortal(
    <div data-studio-modal-error-notice="true" className="sticky top-0 z-20 order-first max-h-[30dvh] shrink-0 overflow-y-auto overscroll-contain bg-panel">
      {children}
    </div>,
    target,
  );
}
