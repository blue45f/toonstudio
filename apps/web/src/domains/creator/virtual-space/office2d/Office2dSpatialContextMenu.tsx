import { X } from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import type { StudioSpaceEmoteId } from "../studio-virtual-space-emote-catalog";
import {
  buildOffice2dSpatialMenuActions,
  clampOffice2dSpatialMenuPosition,
  OFFICE2D_SPATIAL_MENU_EMOTES,
  office2dSpatialTargetKindBadge,
  type Office2dSpatialActionId,
  type Office2dSpatialMenuSnapshot,
} from "./office2d-spatial-context-menu-model";

export interface Office2dSpatialContextMenuProps {
  readonly snapshot: Office2dSpatialMenuSnapshot;
  readonly onAction: (actionId: Office2dSpatialActionId, snapshot: Office2dSpatialMenuSnapshot) => void;
  readonly onQuickEmote: (emoteId: StudioSpaceEmoteId) => void;
  readonly onClose: () => void;
}

/**
 * 2D 스튜디오 캔버스 우클릭(또는 Q 단축키) 공간 퀵 액션 메뉴.
 * 평상시 60~120Hz 렌더 루프에서는 마운트되지 않아 React VDOM 부하가 0Hz이며,
 * 열릴 때만 대상(동료·NPC·좌석·작업대·소품·바닥) 맞춤 액션과 6종 즉각 리액션을 제공한다.
 */
export function Office2dSpatialContextMenu({
  snapshot,
  onAction,
  onQuickEmote,
  onClose,
}: Office2dSpatialContextMenuProps): React.ReactElement {
  const bt = useBilingual("Office2dSpatialContextMenu");
  const rootRef = useRef<HTMLDivElement | null>(null);
  const firstActionRef = useRef<HTMLButtonElement | null>(null);

  const actions = useMemo(() => buildOffice2dSpatialMenuActions(snapshot), [snapshot]);
  const badge = office2dSpatialTargetKindBadge(snapshot.target.kind);
  const [measuredSize, setMeasuredSize] = useState<{ readonly width: number; readonly height: number } | null>(null);

  useLayoutEffect(() => {
    const node = rootRef.current;
    if (!node) return;
    const width = node.offsetWidth;
    const height = node.offsetHeight;
    if (width > 0 && height > 0) {
      setMeasuredSize((prev) => (prev && prev.width === width && prev.height === height ? prev : { width, height }));
    }
  }, [
    actions.length,
    snapshot.target.id,
    snapshot.target.kind,
    snapshot.target.labelKo,
    snapshot.target.labelEn,
    snapshot.canKickPropImmediately,
    snapshot.claimedSeatId,
    snapshot.containerWidth,
  ]);

  const pos = clampOffice2dSpatialMenuPosition(
    snapshot.screenX,
    snapshot.screenY,
    snapshot.containerWidth,
    snapshot.containerHeight,
    measuredSize?.width,
    measuredSize?.height,
  );

  useEffect(() => {
    firstActionRef.current?.focus({ preventScroll: true });
  }, [snapshot.screenX, snapshot.screenY, snapshot.target.id]);

  useEffect(() => {
    const rootNode = rootRef.current;
    const preventNativeMenu = (event: MouseEvent) => event.preventDefault();
    rootNode?.addEventListener("contextmenu", preventNativeMenu);

    const handlePointerDownOutside = (event: PointerEvent) => {
      const root = rootRef.current;
      if (!root || (event.target instanceof Node && root.contains(event.target))) return;
      onClose();
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        onClose();
        return;
      }
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        const root = rootRef.current;
        if (!root || !(document.activeElement instanceof Node) || !root.contains(document.activeElement)) return;
        const items = [...root.querySelectorAll<HTMLButtonElement>("[data-spatial-action-btn='true']")];
        if (items.length === 0) return;
        event.preventDefault();
        const currentIdx = items.indexOf(document.activeElement as HTMLButtonElement);
        const delta = event.key === "ArrowDown" ? 1 : -1;
        const nextIdx = currentIdx < 0 ? 0 : (currentIdx + delta + items.length) % items.length;
        items[nextIdx]?.focus({ preventScroll: true });
      }
    };
    window.addEventListener("pointerdown", handlePointerDownOutside, true);
    window.addEventListener("keydown", handleKeyDown, true);
    return () => {
      rootNode?.removeEventListener("contextmenu", preventNativeMenu);
      window.removeEventListener("pointerdown", handlePointerDownOutside, true);
      window.removeEventListener("keydown", handleKeyDown, true);
    };
  }, [onClose]);

  const hudTarget = typeof document !== "undefined" ? document.querySelector(".space-hud") : null;
  const portalTarget = typeof document !== "undefined" ? (hudTarget ?? document.body) : null;
  const menu = (
    <div
      ref={rootRef}
      role="dialog"
      aria-label={bt("공간 빠른 동작 메뉴", "Spatial quick actions")}
      data-testid="office2d-spatial-context-menu"
      data-spatial-target-kind={snapshot.target.kind}
      data-space-interactive="true"
      style={{
        left: `${pos.left}px`,
        top: `${pos.top}px`,
        ...(portalTarget && portalTarget === document.body ? { position: "fixed" as const } : undefined),
      }}
      className="studio-office2d-context-menu"
    >
      <div className="studio-office2d-context-menu__header">
        <div className="min-w-0 flex-1">
          <span className="studio-office2d-context-menu__badge">{bt(badge.ko, badge.en)}</span>
          <strong className="studio-office2d-context-menu__title">
            {bt(snapshot.target.labelKo, snapshot.target.labelEn)}
          </strong>
        </div>
        <button
          type="button"
          aria-label={bt("메뉴 닫기", "Close menu")}
          data-testid="office2d-spatial-menu-close"
          onClick={onClose}
          className="studio-office2d-context-menu__close"
        >
          <X size={15} aria-hidden />
        </button>
      </div>

      <div
        className="studio-office2d-context-menu__emotes"
        role="group"
        aria-label={bt("빠른 감정 표현", "Quick reactions")}
      >
        {OFFICE2D_SPATIAL_MENU_EMOTES.map((emote) => (
          <button
            key={emote.id}
            type="button"
            data-testid={`office2d-spatial-emote-${emote.id}`}
            title={bt(emote.labelKo, emote.labelEn)}
            aria-label={bt(emote.labelKo, emote.labelEn)}
            onClick={() => onQuickEmote(emote.id)}
            className="studio-office2d-context-menu__emote-btn"
          >
            <span aria-hidden>{emote.glyph}</span>
          </button>
        ))}
      </div>

      <div className="studio-office2d-context-menu__actions" role="group" aria-label={bt("공간 동작", "Spatial actions")}>
        {actions.map((action, index) => (
          <button
            key={action.id}
            ref={index === 0 ? firstActionRef : undefined}
            type="button"
            data-spatial-action-btn="true"
            data-testid={`office2d-spatial-action-${action.id}`}
            data-accent={action.accent || undefined}
            onClick={() => onAction(action.id, snapshot)}
            className="studio-office2d-context-menu__action"
          >
            <span>{bt(action.labelKo, action.labelEn)}</span>
            {action.hint ? <kbd className="studio-office2d-context-menu__kbd">{action.hint}</kbd> : null}
          </button>
        ))}
      </div>
    </div>
  );

  return portalTarget ? createPortal(menu, portalTarget) : menu;
}
