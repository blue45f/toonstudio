import * as Dialog from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { useState, type MouseEvent, type ReactNode } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import "./production-frame.css";

/** 이름표나 도식 하나를 누르면 열리는 고르는 판. 폰은 아래에서, 넓은 화면은 가운데에 뜬다. 안의 링크를 고르면 닫힌다. */
export function ProductionPickerSheet({ title, trigger, triggerLabel, triggerClassName, named, children }: {
  readonly title: string;
  readonly trigger: ReactNode;
  readonly triggerLabel: string;
  readonly triggerClassName?: string;
  /** 이름이 보이는 단추 모양(MoreMenu 이름표와 같은 모양). */
  readonly named?: boolean;
  readonly children: ReactNode;
}) {
  const bt = useBilingual("ProductionPickerSheet");
  const [open, setOpen] = useState(false);
  const closeOnLink = (event: MouseEvent<HTMLDivElement>) => {
    if (event.target instanceof Element && event.target.closest("a[href]")) setOpen(false);
  };
  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger asChild>
        <button type="button" aria-label={triggerLabel} className={triggerClassName} data-named={named || undefined}>{trigger}</button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="production-picker__scrim" />
        <Dialog.Content aria-describedby={undefined} className="production-picker" onClick={closeOnLink}>
          <div className="mb-2 flex items-center justify-between gap-3">
            <Dialog.Title className="text-lg font-bold text-fg">{title}</Dialog.Title>
            <Dialog.Close className="grid size-11 place-items-center rounded-full text-fg-2 hover:bg-raised focus-visible:outline-2 focus-visible:outline-accent" aria-label={bt("닫기", "Close")}>
              <X className="size-5" aria-hidden="true" />
            </Dialog.Close>
          </div>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
