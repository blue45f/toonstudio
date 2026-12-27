import { Hand, X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

import { triggerTactileTick } from "./studio-tactile-feedback";

const GESTURE_GUIDE_ITEMS = [
  { id: "two-finger-tap", gestureKo: "두 손가락 탭", gestureEn: "Two-finger tap", actionKo: "실행취소", actionEn: "Undo" },
  { id: "three-finger-tap", gestureKo: "세 손가락 탭", gestureEn: "Three-finger tap", actionKo: "재실행", actionEn: "Redo" },
  { id: "pinch", gestureKo: "핀치", gestureEn: "Pinch", actionKo: "확대·회전", actionEn: "Zoom & rotate" },
  { id: "long-press", gestureKo: "길게 누르기", gestureEn: "Long press", actionKo: "색 추출", actionEn: "Pick color" },
] as const;

export interface StudioCanvasGestureGuidePopoverProps {
  /** 다른 모바일 시트나 안내가 열려 있을 때 도크 위 공간을 비켜 준다. */
  readonly hidden?: boolean;
  /** 제스처 안내를 열 때 열려 있는 다른 시트를 정리할 콜백. */
  readonly onOpen?: () => void;
}

/**
 * 모바일 도크 우측 위 1탭 버튼으로 열고 ESC·바깥 클릭으로 닫는 1장 터치 제스처 가이드.
 * 캔버스 가시 영역(>=82%)을 해치지 않도록 작은 44px 버튼과 비모달 팝오버로만 표시한다.
 */
export function StudioCanvasGestureGuidePopover({
  hidden = false,
  onOpen,
}: StudioCanvasGestureGuidePopoverProps) {
  const bt = useBilingual("studio.gestureGuide");
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (hidden && open) setOpen(false);
  }, [hidden, open]);

  useEffect(() => {
    if (!open) return;
    closeRef.current?.focus({ preventScroll: true });
    const onOutside = (event: Event) => {
      if (event.target instanceof Node && rootRef.current?.contains(event.target)) return;
      if (event.target instanceof Element && event.target.closest("[data-studio-canvas-viewport]")) {
        event.preventDefault();
        event.stopPropagation();
      }
      setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      triggerRef.current?.focus({ preventScroll: true });
    };
    document.addEventListener("pointerdown", onOutside, true);
    document.addEventListener("mousedown", onOutside, true);
    document.addEventListener("click", onOutside, true);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onOutside, true);
      document.removeEventListener("mousedown", onOutside, true);
      document.removeEventListener("click", onOutside, true);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  if (hidden) return null;

  const title = bt("터치 제스처 안내", "Touch gesture guide");
  const closeLabel = bt("제스처 안내 닫기", "Close gesture guide");

  return (
    <div
      ref={rootRef}
      data-studio-gesture-guide-root="true"
      className="pointer-events-none absolute right-[max(0.5rem,env(safe-area-inset-right))] bottom-[calc(100%_+_0.5rem)] z-[56] flex flex-col items-end"
    >
      {open ? (
        <section
          id={panelId}
          role="dialog"
          aria-modal="false"
          aria-label={title}
          data-studio-gesture-guide-popover="true"
          data-studio-shortcut-boundary="true"
          className="pointer-events-auto mb-2 w-[min(17.5rem,calc(100vw-1rem))] rounded-2xl border border-line bg-panel p-3 shadow-xl [word-break:keep-all]"
        >
          <div className="mb-1 flex items-center justify-between gap-2 border-b border-line pb-1.5">
            <h2 className="text-xs font-bold text-fg [word-break:keep-all]">{title}</h2>
            <button
              ref={closeRef}
              type="button"
              onClick={() => {
                triggerTactileTick();
                setOpen(false);
                triggerRef.current?.focus({ preventScroll: true });
              }}
              aria-label={closeLabel}
              className="grid size-11 min-h-11 min-w-11 shrink-0 place-items-center rounded-xl text-fg-2 transition-[background-color,color] duration-150 hover:bg-raised hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent motion-reduce:transition-none"
            >
              <X size={16} aria-hidden />
            </button>
          </div>
          <ul className="divide-y divide-line/60">
            {GESTURE_GUIDE_ITEMS.map((item) => (
              <li
                key={item.id}
                className="flex min-h-11 items-center justify-between gap-3 py-1.5 text-xs [word-break:keep-all]"
              >
                <span className="font-semibold text-fg">
                  {bt(item.gestureKo, item.gestureEn)}
                  <span className="sr-only">: </span>
                </span>
                <span className="text-right font-medium text-fg-2">
                  {bt(item.actionKo, item.actionEn)}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <button
        ref={triggerRef}
        type="button"
        data-studio-gesture-guide-trigger="true"
        aria-label={title}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        title={title}
        onClick={() => {
          triggerTactileTick();
          setOpen((current) => {
            const next = !current;
            if (next) onOpen?.();
            return next;
          });
        }}
        className={cn(
          "pointer-events-auto grid size-11 min-h-11 min-w-11 place-items-center rounded-full border shadow-md transition-[background-color,border-color,color] duration-150 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent motion-reduce:transition-none",
          open ? "border-accent bg-accent text-on-accent" : "border-line bg-panel text-fg-2 hover:bg-raised hover:text-fg",
        )}
      >
        <Hand size={18} aria-hidden />
      </button>
    </div>
  );
}
