import * as Dialog from "@radix-ui/react-dialog";
import { ChevronLeft, ChevronRight, ExternalLink, ImageOff, X } from "lucide-react";
import { useEffect, useState } from "react";

import { buttonClass } from "@/shared/components/ui/button-utils";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

export interface MarketReviewLightboxItem {
  readonly id: string;
  readonly src: string;
  readonly label: string;
}

export interface MarketReviewPhotoLightboxDialogProps {
  readonly items: readonly MarketReviewLightboxItem[];
  readonly activeIndex: number | null;
  readonly onChangeIndex: (nextIndex: number) => void;
  readonly onClose: () => void;
}

export function MarketReviewPhotoLightboxDialog({
  items,
  activeIndex,
  onChangeIndex,
  onClose,
}: MarketReviewPhotoLightboxDialogProps) {
  const bt = useBilingual("MarketReviewPhotoLightboxDialog");
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const open = activeIndex !== null && activeIndex >= 0 && activeIndex < items.length;
  const current = open ? items[activeIndex]! : null;
  const hasMultiple = items.length > 1;

  useEffect(() => {
    if (!open || !hasMultiple || activeIndex === null) return undefined;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) {
        return;
      }
      if (event.key === "ArrowLeft") {
        event.preventDefault();
        onChangeIndex((activeIndex - 1 + items.length) % items.length);
      } else if (event.key === "ArrowRight") {
        event.preventDefault();
        onChangeIndex((activeIndex + 1) % items.length);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [activeIndex, hasMultiple, items.length, onChangeIndex, open]);

  return (
    <Dialog.Root open={open} onOpenChange={(nextOpen) => { if (!nextOpen) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[185] bg-[oklch(0.12_0.012_70/0.82)]" />
        <Dialog.Content
          aria-modal="true"
          data-testid="market-review-photo-lightbox"
          className="fixed left-1/2 top-1/2 z-[186] flex max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-4xl -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-2xl border border-line-strong bg-panel shadow-2xl focus:outline-none [word-break:keep-all]"
        >
          {current && activeIndex !== null ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
                <div className="min-w-0">
                  <Dialog.Title className="truncate text-sm font-bold text-fg">
                    {current.label}
                  </Dialog.Title>
                  <Dialog.Description className="mt-0.5 text-xs text-fg-3 tabular-nums">
                    <span role="status" aria-live="polite">
                      {activeIndex + 1} / {items.length}
                    </span>
                  </Dialog.Description>
                </div>
                <div className="flex items-center gap-2">
                  <a
                    href={current.src}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={buttonClass({
                      variant: "outline",
                      size: "sm",
                      className: "min-h-11 gap-1.5 [word-break:keep-all]",
                    })}
                  >
                    <ExternalLink className="size-3.5 shrink-0" aria-hidden="true" />
                    <span>{bt("원본 새 탭에서 열기", "Open original in new tab")}</span>
                  </a>
                  <Dialog.Close asChild>
                    <button
                      type="button"
                      aria-label={bt("사진 크게 보기 닫기", "Close photo viewer")}
                      className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl border border-line bg-card text-fg-2 transition-colors duration-150 hover:bg-raised hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70 motion-reduce:transition-none"
                    >
                      <X className="size-4" aria-hidden="true" />
                    </button>
                  </Dialog.Close>
                </div>
              </div>

              <div className="relative flex min-h-60 flex-1 items-center justify-center overflow-auto bg-canvas p-4">
                {failedSrc === current.src ? (
                  <p className="flex items-center gap-2 text-xs text-fg-2">
                    <ImageOff className="size-4 shrink-0" aria-hidden="true" />
                    <span>{bt("이미지를 불러오지 못했어요.", "Could not load the image.")}</span>
                  </p>
                ) : (
                  <img
                    key={current.src}
                    src={current.src}
                    alt={current.label}
                    onError={() => setFailedSrc(current.src)}
                    className="max-h-[70dvh] max-w-full rounded-lg object-contain"
                  />
                )}
              </div>

              {hasMultiple ? (
                <div className="flex items-center justify-between gap-2 border-t border-line bg-panel px-4 py-2.5">
                  <button
                    type="button"
                    aria-keyshortcuts="ArrowLeft"
                    onClick={() => onChangeIndex((activeIndex - 1 + items.length) % items.length)}
                    className={buttonClass({
                      variant: "outline",
                      size: "sm",
                      className: "min-h-11 min-w-11 gap-1.5 [word-break:keep-all]",
                    })}
                  >
                    <ChevronLeft className="size-4 shrink-0" aria-hidden="true" />
                    <span>{bt("이전 사진", "Previous photo")}</span>
                  </button>
                  <button
                    type="button"
                    aria-keyshortcuts="ArrowRight"
                    onClick={() => onChangeIndex((activeIndex + 1) % items.length)}
                    className={buttonClass({
                      variant: "outline",
                      size: "sm",
                      className: "min-h-11 min-w-11 gap-1.5 [word-break:keep-all]",
                    })}
                  >
                    <span>{bt("다음 사진", "Next photo")}</span>
                    <ChevronRight className="size-4 shrink-0" aria-hidden="true" />
                  </button>
                </div>
              ) : null}
            </>
          ) : null}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
