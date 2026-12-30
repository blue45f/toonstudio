import { ChevronDown } from "lucide-react";
import { useEffect, useId, useRef, useState, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { StudioPhoneGuideButton } from "../reader-preview/StudioPhoneGuideButton";
import { studioRowPopoverAnchor, useStudioRowPopoverDismiss, type StudioRowPopoverAnchor } from "./use-studio-row-popover";

/**
 * 행2와 그 조상은 backdrop-filter·container-type 때문에 fixed 자손의 기준 상자가 되고 넘침을 자른다.
 * 그래서 팝오버는 편집기 셸(#studio-app-shell) 맨 끝으로 옮겨 그린다. 열리면 첫 조작에 초점을 준다.
 */
export function StudioRowPopoverPortal({ panelRef, children }: { readonly panelRef: RefObject<HTMLDivElement | null>; readonly children: ReactNode }) {
  useEffect(() => {
    const frame = requestAnimationFrame(() => panelRef.current?.querySelector<HTMLElement>("button:not(:disabled):not([tabindex='-1']),input:not(:disabled)")?.focus({ preventScroll: true }));
    return () => cancelAnimationFrame(frame);
  }, [panelRef]);
  if (typeof document === "undefined") return null;
  return createPortal(children, document.getElementById("studio-app-shell") ?? document.body);
}

export interface StudioDrawingZoomMenuProps {
  readonly zoomPercent: number;
  readonly disabled: boolean;
  readonly disabledReason?: string;
  readonly disabledReasonId?: string;
  readonly onFit: () => void;
  readonly onActualSize: () => void;
  readonly onZoomIn: () => void;
  readonly onZoomOut: () => void;
  /** 사용자가 바꾼 키를 반영한 표기(studio-drawing-command-shortcut). 키가 없으면 표시하지 않는다. */
  readonly fitKeycap?: string;
  readonly actualKeycap?: string;
}

/** 행2 `배율 N% ⌄`: 원고 전체 보기 · 100% · 확대 · 축소. 떠 있는 배율 조작을 한 곳으로 모은다. */
export function StudioDrawingZoomMenu({
  zoomPercent,
  disabled,
  disabledReason,
  disabledReasonId,
  onFit,
  onActualSize,
  onZoomIn,
  onZoomOut,
  fitKeycap,
  actualKeycap,
}: StudioDrawingZoomMenuProps) {
  const bt = useBilingual("studio.drawingClarity");
  const [anchor, setAnchor] = useState<StudioRowPopoverAnchor | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const panelId = useId();
  const open = anchor !== null && !disabled;
  useStudioRowPopoverDismiss(open, () => setAnchor(null), [triggerRef, panelRef], () => triggerRef.current);
  const closeMenu = () => {
    setAnchor(null);
    triggerRef.current?.focus({ preventScroll: true });
  };
  const run = (action: () => void) => () => {
    action();
    closeMenu();
  };
  const items: readonly { id: string; label: string; keycap?: string; run: () => void }[] = [
    { id: "fit", label: bt("원고 전체 보기", "Fit draft"), keycap: fitKeycap, run: onFit },
    { id: "actual", label: bt("실제 크기 100%", "Actual size 100%"), keycap: actualKeycap, run: onActualSize },
    { id: "in", label: bt("확대", "Zoom in"), run: onZoomIn },
    { id: "out", label: bt("축소", "Zoom out"), run: onZoomOut },
  ];
  const visible = `${bt("배율", "Zoom")} ${zoomPercent}%`;
  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className="studio-drawing-ergonomics-chip studio-drawing-ergonomics-chip--zoom"
        data-studio-zoom-menu-trigger="true"
        disabled={disabled}
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        aria-describedby={disabled && disabledReason ? disabledReasonId : undefined}
        data-studio-disabled-reason={disabled && disabledReason ? disabledReason : undefined}
        aria-label={`${visible} · ${bt("캔버스 배율", "Canvas zoom")} ${zoomPercent}% · ${bt("배율 메뉴", "Zoom menu")}`}
        data-tooltip={bt("배율", "Zoom")}
        data-tooltip-description={disabled ? undefined : bt("원고 전체 보기·100%·확대·축소", "Fit draft, 100%, zoom in or out")}
        onClick={(event) => {
          const trigger = event.currentTarget;
          setAnchor((current) => (current ? null : studioRowPopoverAnchor(trigger)));
        }}
      >
        <span>{visible}</span>
        <ChevronDown size={14} aria-hidden />
      </button>
      {open ? (
        <StudioRowPopoverPortal panelRef={panelRef}><div
          ref={panelRef}
          id={panelId}
          role="group"
          aria-label={bt("배율", "Zoom")}
          className="studio-drawing-row-popover studio-drawing-zoom-menu"
          data-studio-zoom-menu="true"
          style={{ left: anchor.left, top: anchor.top }}
        >
          {items.map((item) => (
            <button key={item.id} type="button" className="studio-drawing-row-popover-item" data-studio-zoom-menu-item={item.id} onClick={run(item.run)}>
              <span>{item.label}</span>
              {item.keycap ? <kbd aria-hidden="true">{item.keycap}</kbd> : null}
            </button>
          ))}
          <StudioPhoneGuideButton inZoomMenu onDone={closeMenu} />
        </div></StudioRowPopoverPortal>
      ) : null}
    </>
  );
}

/** `옵션 · N개 켜짐` 팝오버 틀. 안쪽 토글은 옵션 줄의 같은 버튼을 그대로 쓴다(검색·시험 계약 유지). */
export function StudioDrawingOptionsPopoverFrame({
  id,
  anchor,
  panelRef,
  children,
}: {
  readonly id: string;
  readonly anchor: StudioRowPopoverAnchor;
  readonly panelRef: RefObject<HTMLDivElement | null>;
  readonly children: ReactNode;
}) {
  const bt = useBilingual("studio.drawingClarity");
  return (
    <StudioRowPopoverPortal panelRef={panelRef}><div
      ref={panelRef}
      id={id}
      role="group"
      aria-label={bt("그리기 옵션", "Drawing options")}
      className="studio-drawing-row-popover studio-drawing-options-popover"
      data-studio-options-popover="true"
      data-own-control-size="true"
      style={{ left: anchor.left, top: anchor.top }}
    >
      {children}
    </div></StudioRowPopoverPortal>
  );
}
