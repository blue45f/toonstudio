import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { useStudioModalSheet } from "../../workspace/useStudioModalSheet";

import { probeCharacterShaperWebGl, type CharacterShaperWebGlSupport } from "./character-sculpt-entry";
import { WebGlBlockedNotice } from "./CharacterWebGlNotice";

function UnsupportedGraphicsDialog({ onRetry, onClose }: { readonly onRetry: () => void; readonly onClose: () => void }) {
  const rootRef = useRef<HTMLElement | null>(typeof document === "undefined" ? null : document.body);
  const dialogRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const descriptionId = useId();
  useStudioModalSheet({ activeKey: "character-graphics-support", rootRef, dialogRef, onDismiss: onClose });
  if (typeof document === "undefined") return null;
  return createPortal(
    <div className="fixed inset-0 z-[130] grid overflow-y-auto overscroll-contain bg-scrim/85 p-4" data-studio-character-graphics-recovery="true">
      <div ref={dialogRef} role="alertdialog" aria-modal="true" aria-labelledby={titleId} aria-describedby={descriptionId}
        tabIndex={-1} className="m-auto w-full max-w-lg outline-none" data-studio-shortcut-boundary="true">
        <WebGlBlockedNotice titleId={titleId} descriptionId={descriptionId} onRetry={onRetry} onDismiss={onClose} />
      </div>
    </div>,
    document.body,
  );
}

/** 최초 3D 마운트만 검사한다. 닫힌 controller와 이미 열린 runtime의 소유권은 그대로 유지한다. */
export function CharacterGraphicsGate({ open, onClose, children }: {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly children: (admittedOpen: boolean) => ReactNode;
}) {
  const [support, setSupport] = useState<CharacterShaperWebGlSupport | null>(null);
  useEffect(() => {
    if (open && support === null) setSupport(probeCharacterShaperWebGl());
  }, [open, support]);
  return (
    <>
      {children(open && support === "supported")}
      {open && support === "unsupported" ? <UnsupportedGraphicsDialog onClose={onClose} onRetry={() => setSupport(probeCharacterShaperWebGl())} /> : null}
    </>
  );
}
