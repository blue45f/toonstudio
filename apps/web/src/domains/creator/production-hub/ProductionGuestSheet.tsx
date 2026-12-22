import * as Dialog from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { useState, type ReactNode } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import "./production-desk.css";

/** 손님 화면에서 폼과 자세한 내용을 담는 판. 적던 값은 부르는 쪽이 들고 있어 닫아도 남는다. */
export function ProductionGuestSheet({ title, onClose, children }: {
  readonly title: string;
  readonly onClose: () => void;
  readonly children: ReactNode;
}) {
  const bt = useBilingual("ProductionGuestSheet");
  const [returnFocus] = useState(() => (
    document.activeElement instanceof HTMLElement && document.activeElement !== document.body
      ? document.activeElement
      : document.querySelector<HTMLElement>(".more-menu__trigger")
  ));
  return (
    <Dialog.Root open onOpenChange={(open) => { if (!open) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="production-desk-sheet__scrim" />
        <Dialog.Content
          aria-describedby={undefined}
          className="production-desk-sheet"
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            if (returnFocus?.isConnected) returnFocus.focus();
          }}
        >
          <div className="production-desk-sheet__head">
            <Dialog.Title className="min-w-0 text-lg font-bold text-fg">{title}</Dialog.Title>
            <Dialog.Close className="grid size-11 shrink-0 place-items-center rounded-full text-fg-2 hover:bg-raised focus-visible:outline-2 focus-visible:outline-accent" aria-label={bt("닫기", "Close")}>
              <X className="size-5" aria-hidden="true" />
            </Dialog.Close>
          </div>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
