import { X } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { LAYOUT_UI_TYPE } from "@/shared/components/layout/layout-tokens";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

import { GestureHint } from "./GestureHint";
import {
  MOBILE_PANEL_DEFAULT_SNAP,
  markMobilePanelHintSeen,
  mobilePanelSizeStyle,
  mobilePanelSnapValue,
  type MobilePanelSnap,
} from "./mobile-panel-model";
import { useMobilePanelSwipe } from "./use-mobile-panel-swipe";

const SNAP_LABEL_KO: Readonly<Record<MobilePanelSnap, string>> = {
  compact: "작게",
  medium: "중간",
  full: "크게",
};

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** 시트가 겹쳐 열려도 본문 스크롤 잠금이 한 번만 걸리고 마지막에 풀리게 센다. */
let scrollLockCount = 0;
let previousBodyOverflow = "";

/**
 * 모바일 하단 시트 표준 컴포넌트.
 * - 손잡이 탭: 크기 순환 / 위로 밀기: 확대 / 아래로 밀기: 축소, compact에서는 닫기
 * - 배경 탭·X·Esc로도 닫힌다. 처음 한 번만 제스처 힌트를 보여 준다.
 * - 본문은 자체 스크롤 영역이며 손잡이 제스처와 섞이지 않는다.
 * 데스크톱에서는 호출자가 이 컴포넌트 대신 사이드 패널을 렌더링하는 것을 전제한다.
 */
export function MobileBottomSheet({
  panelId,
  title,
  open,
  onClose,
  initialSnap = MOBILE_PANEL_DEFAULT_SNAP,
  showHint = true,
  children,
  className,
}: {
  /** 힌트 기억과 data 속성에 쓰는 패널 식별자. */
  readonly panelId: string;
  readonly title: string;
  readonly open: boolean;
  readonly onClose: () => void;
  readonly initialSnap?: MobilePanelSnap;
  readonly showHint?: boolean;
  readonly children: ReactNode;
  readonly className?: string;
}) {
  const bt = useBilingual("MobileBottomSheet");
  const [snap, setSnap] = useState<MobilePanelSnap>(initialSnap);
  const sheetRef = useRef<HTMLElement | null>(null);
  const wasOpenRef = useRef(false);
  const previouslyFocusedRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (open && !wasOpenRef.current) {
      previouslyFocusedRef.current =
        document.activeElement instanceof HTMLElement ? document.activeElement : null;
      setSnap(initialSnap);
      sheetRef.current?.focus({ preventScroll: true });
    }
    wasOpenRef.current = open;
  }, [open, initialSnap]);

  useEffect(() => {
    if (!open) return;
    if (scrollLockCount === 0) {
      previousBodyOverflow = document.body.style.overflow;
      document.body.style.overflow = "hidden";
    }
    scrollLockCount += 1;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key !== "Tab" || !sheetRef.current) return;
      const focusable = [...sheetRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)];
      if (focusable.length === 0) {
        event.preventDefault();
        sheetRef.current.focus({ preventScroll: true });
        return;
      }
      const first = focusable[0]!;
      const last = focusable[focusable.length - 1]!;
      const active = document.activeElement;
      if (event.shiftKey && (active === first || !sheetRef.current.contains(active))) {
        event.preventDefault();
        last.focus({ preventScroll: true });
      } else if (!event.shiftKey && (active === last || !sheetRef.current.contains(active))) {
        event.preventDefault();
        first.focus({ preventScroll: true });
      }
    };
    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("keydown", onKeyDown, true);
      scrollLockCount = Math.max(0, scrollLockCount - 1);
      if (scrollLockCount === 0) document.body.style.overflow = previousBodyOverflow;
      previouslyFocusedRef.current?.focus({ preventScroll: true });
    };
  }, [open, onClose]);

  const swipe = useMobilePanelSwipe({
    snap,
    onSnapChange: setSnap,
    onDismiss: onClose,
    onGestureUsed: () => markMobilePanelHintSeen(panelId),
  });

  if (!open) return null;

  return (
    <div data-slot="mobile-bottom-sheet" data-panel-id={panelId} className="fixed inset-0 z-[110]">
      <div
        aria-hidden="true"
        data-mobile-panel-backdrop="true"
        onPointerDown={onClose}
        className="absolute inset-0 bg-canvas/75"
      />
      <section
        ref={sheetRef}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        data-mobile-panel-snap={snap}
        className={cn(
          "absolute inset-x-0 bottom-0 flex flex-col overflow-hidden rounded-t-3xl border border-line bg-panel shadow-2xl",
          "transition-[height] duration-200 ease-out motion-reduce:transition-none",
          className,
        )}
        style={{
          ...mobilePanelSizeStyle(snap),
          transform: swipe.dragOffset ? `translateY(${swipe.dragOffset}px)` : undefined,
          transitionProperty: swipe.dragging ? "none" : undefined,
        }}
      >
        <button
          type="button"
          {...swipe.handlers}
          role="slider"
          aria-orientation="vertical"
          aria-valuemin={0}
          aria-valuemax={2}
          aria-valuenow={mobilePanelSnapValue(snap)}
          aria-valuetext={bt(`시트 높이 ${SNAP_LABEL_KO[snap]}`, `Sheet height ${snap}`)}
          aria-label={bt(
            `${title} 크기 조절 — 현재 ${SNAP_LABEL_KO[snap]}. 위아래로 밀거나 눌러 크기 전환`,
            `Resize ${title} — currently ${snap}. Drag or tap to change size`,
          )}
          onKeyDown={(event) => {
            if (event.key === "ArrowUp") {
              event.preventDefault();
              setSnap(snap === "compact" ? "medium" : "full");
            } else if (event.key === "ArrowDown") {
              event.preventDefault();
              setSnap(snap === "full" ? "medium" : "compact");
            }
          }}
          className="group flex min-h-11 w-full shrink-0 cursor-grab touch-none select-none items-start justify-center pt-2 active:cursor-grabbing focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent"
        >
          <span
            aria-hidden="true"
            className="h-1 w-10 rounded-full bg-line-strong transition-[scale,background-color] duration-150 group-hover:scale-x-[1.2] group-focus-visible:bg-accent motion-reduce:transition-none"
          />
        </button>
        <div className="flex shrink-0 items-center gap-2 px-4 pb-2">
          <h2 className={cn("min-w-0 flex-1 text-base", LAYOUT_UI_TYPE.title)}>{title}</h2>
          {showHint ? <GestureHint panelId={panelId} className="hidden min-[400px]:flex" /> : null}
          <button
            type="button"
            onClick={onClose}
            aria-label={bt(`${title} 닫기`, `Close ${title}`)}
            className="grid min-h-11 min-w-11 shrink-0 place-items-center rounded-full text-fg-2 hover:bg-raised focus-visible:outline-2 focus-visible:outline-accent"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
          {children}
        </div>
      </section>
    </div>
  );
}

export default MobileBottomSheet;
