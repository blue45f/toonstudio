import * as Dialog from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { useContext, useState } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { ProductionDeskNoticeContext } from "./production-desk-notice";
import "./production-desk.css";

type OutsideEvent = CustomEvent<{ readonly originalEvent: Event }>;

/** 바깥에서 그려 둔 내용(host)을 담아 보여 주는 판. 닫아도 host 안에 적던 내용은 남는다. */
export function ProductionDeskSheet({ title, host, wide = false, onClose }: {
  readonly title: string;
  readonly host: HTMLElement;
  readonly wide?: boolean;
  readonly onClose: () => void;
}) {
  const bt = useBilingual("ProductionDeskSheet");
  const [returnFocus] = useState(() => (document.activeElement instanceof HTMLElement ? document.activeElement : null));
  // 판을 열기 전의 알림은 화면에 남기고, 판 안에서 저장한 결과만 여기서 알린다.
  const notice = useContext(ProductionDeskNoticeContext);
  const [earlier, setEarlier] = useState(notice);
  if (earlier !== null && notice !== earlier) setEarlier(null);
  // 내용은 React 나무에서 이 판의 바깥에 있어, 안을 눌러도 바깥을 누른 것으로 전해진다.
  const keepOpenInside = (event: OutsideEvent) => {
    const target = event.detail.originalEvent.target;
    if (target instanceof Node && (host.contains(target) || !target.isConnected)) event.preventDefault();
  };
  return (
    <Dialog.Root open onOpenChange={(open) => { if (!open) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="production-desk-sheet__scrim" />
        <Dialog.Content
          aria-describedby={undefined}
          className="production-desk-sheet"
          data-wide={wide}
          onInteractOutside={keepOpenInside}
          onEscapeKeyDown={(event) => {
            // 판 안에 다른 창이 떠 있으면 그 창이 먼저 닫힌다.
            if (host.querySelector('[aria-modal="true"]')) event.preventDefault();
          }}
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
          <div role="status">
            {notice && notice !== earlier ? <p className="mb-3 rounded-xl bg-raised px-3 py-2 text-sm text-fg">{notice}</p> : null}
          </div>
          <div ref={(node) => { if (node && host.parentNode !== node) node.append(host); }} />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
