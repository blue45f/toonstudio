import * as Dialog from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { useState } from "react";
import type { ReactNode } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

export interface WorkbenchSheetProps {
  readonly title: string;
  readonly open: boolean;
  readonly onClose: () => void;
  readonly children: ReactNode;
  readonly wide?: boolean;
}

/** 작업대의 둘째 줄 이하 할 일을 담는 판. 폰에서는 아래에서, 넓은 화면에서는 가운데에 뜬다. */
export function WorkbenchSheet({ title, open, onClose, children, wide = false }: WorkbenchSheetProps) {
  return (
    <Dialog.Root open={open} onOpenChange={(next) => { if (!next) onClose(); }}>
      {open ? <SheetBody title={title} wide={wide}>{children}</SheetBody> : null}
    </Dialog.Root>
  );
}

function SheetBody({ title, wide, children }: Pick<WorkbenchSheetProps, "title" | "wide" | "children">) {
  const bt = useBilingual("WorkbenchSheet");
  const [returnFocus] = useState(() => (document.activeElement instanceof HTMLElement && document.activeElement !== document.body
    ? document.activeElement : null));
  return (
    <Dialog.Portal>
      <Dialog.Overlay className="more-menu__scrim" />
      <Dialog.Content
        aria-describedby={undefined}
        className={cn(
          "fixed inset-x-0 bottom-0 z-[185] max-h-[88dvh] overflow-y-auto overscroll-contain rounded-t-3xl border border-line bg-card px-4 pb-[calc(1.5rem+env(safe-area-inset-bottom))] text-fg outline-none [word-break:keep-all]",
          "sm:inset-x-auto sm:bottom-auto sm:left-1/2 sm:top-1/2 sm:max-h-[84dvh] sm:w-[calc(100vw-3rem)] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-3xl sm:px-6",
          wide ? "sm:max-w-4xl" : "sm:max-w-xl",
        )}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          // 더보기에서 열었으면 메뉴 항목은 이미 사라졌다. 그때는 머리의 더보기 단추로 돌아간다.
          const target = returnFocus?.isConnected ? returnFocus : document.querySelector<HTMLElement>(".scene-head__more");
          target?.focus();
        }}
      >
        <div className="sticky top-0 z-10 -mx-4 flex min-h-14 items-center justify-between gap-3 bg-card px-4 sm:-mx-6 sm:px-6">
          <Dialog.Title className="m-0 min-w-0 truncate text-lg font-bold text-fg">{title}</Dialog.Title>
          <Dialog.Close
            className="-mr-2 grid size-11 shrink-0 place-items-center rounded-full text-fg-2 hover:bg-raised focus-visible:outline-2 focus-visible:outline-accent"
            aria-label={bt("닫기", "Close")}
          >
            <X className="size-5" aria-hidden="true" />
          </Dialog.Close>
        </div>
        {children}
      </Dialog.Content>
    </Dialog.Portal>
  );
}
