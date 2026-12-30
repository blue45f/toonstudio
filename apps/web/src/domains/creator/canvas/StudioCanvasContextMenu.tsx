import { useLayoutEffect, useRef } from "react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { nameWithShortcut, useStudioShortcut } from "../shortcuts/use-studio-shortcut";
import { createPortal } from "react-dom";
import { STUDIO_Z } from "../workspace/z-index";
import { readStudioMainMenuViewport } from "../workspace/main-menu-viewport";
import {
  ArrowDownToLine,
  ArrowUpToLine,
  Boxes,
  ChevronDown,
  ChevronUp,
  Copy,
  FlipHorizontal2,
  ImagePlus,
  Lock,
  LockOpen,
  Maximize2,
  MessageCircle,
  Pencil,
  Plus,
  Redo2,
  RefreshCw,
  Scissors,
  Shirt,
  Shapes,
  Compass,
  Trash2,
  Type as TypeIcon,
  Undo2,
} from "lucide-react";

import {
  STUDIO_ICON_SIZE,
  STUDIO_ICON_STROKE,
  studioChromeIconClass,
} from "../workspace/chrome-ui";

import { StudioLayersHere, type StudioLayerHere } from "./StudioLayersHere";
import type { StudioCharacterCutRefreshScope } from "../character-platform/sculpt-workspace/studio-character-linked-cut-refresh";

export type StudioCanvasLayerReorder = "front" | "forward" | "backward" | "back";

export interface StudioCanvasContextMenuProps {
  open: boolean;
  x: number;
  y: number;
  hasElement: boolean;
  locked: boolean;
  /** 누른 자리에 겹쳐 보이는 레이어. 위에 있는 것부터다. */
  layersHere?: readonly StudioLayerHere[];
  onPickLayer?: (elementId: string) => void;
  onEditVrm?: () => void;
  onRefreshLinkedCuts?: (scope?: StudioCharacterCutRefreshScope) => void;
  onEditBackground3d?: () => void;
  onPreloadBackground3d: () => void;
  onSaveAsEmeres: () => void;
  onDuplicate: () => void;
  onReorder: (direction: StudioCanvasLayerReorder) => void;
  onToggleLock: () => void;
  onDelete: () => void;
  onSelectPen: () => void;
  onAddSpeechBubble: () => void;
  onAddText: () => void;
  onAddPage: () => void;
  onEnableQuickShape: () => void;
  onOpenQuickAccess?: () => void;
  onUndo?: () => void;
  onRedo?: () => void;
  onFlipHorizontal?: () => void;
  onZoomReset?: () => void;
  onClose: () => void;
}

function runAndClose(action: () => void, onClose: () => void): void {
  action();
  onClose();
}

export function StudioCanvasContextMenu({
  open,
  x,
  y,
  hasElement,
  locked,
  layersHere = [],
  onPickLayer,
  onEditVrm,
  onRefreshLinkedCuts,
  onEditBackground3d,
  onPreloadBackground3d,
  onSaveAsEmeres,
  onDuplicate,
  onReorder,
  onToggleLock,
  onDelete,
  onSelectPen,
  onAddSpeechBubble,
  onAddText,
  onAddPage,
  onEnableQuickShape,
  onOpenQuickAccess,
  onUndo,
  onRedo,
  onFlipHorizontal,
  onZoomReset,
  onClose,
}: StudioCanvasContextMenuProps) {
  const bt = useBilingual("StudioCanvasContextMenu");
  const undoName = nameWithShortcut(bt("실행 취소", "Undo"), useStudioShortcut("edit.undo", "⌘Z"));
  const redoName = nameWithShortcut(bt("다시 실행", "Redo"), useStudioShortcut("edit.redo", "⇧⌘Z"));
  const duplicateName = nameWithShortcut(bt("복제하기", "Duplicate"), useStudioShortcut("edit.duplicate", "⌘J"));
  const menuRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const menu = menuRef.current;
    if (!open || !menu) return;
    const view = menu.ownerDocument.defaultView;
    if (!view) return;
    const place = () => {
      const frame = readStudioMainMenuViewport(view);
      const inset = 6;
      const left = frame.left + inset, top = frame.top + inset;
      menu.style.maxWidth = `${Math.max(1, frame.width - inset * 2)}px`;
      menu.style.maxHeight = `${Math.max(1, frame.height - inset * 2)}px`;
      const { width, height } = menu.getBoundingClientRect();
      menu.style.left = `${Math.max(left, Math.min(x, left + frame.width - inset * 2 - width))}px`;
      menu.style.top = `${Math.max(top, Math.min(y, top + frame.height - inset * 2 - height))}px`;
    };
    place();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(place);
    observer?.observe(menu);
    view.addEventListener("resize", place);
    view.visualViewport?.addEventListener("resize", place);
    view.visualViewport?.addEventListener("scroll", place);
    return () => {
      observer?.disconnect();
      view.removeEventListener("resize", place);
      view.visualViewport?.removeEventListener("resize", place);
      view.visualViewport?.removeEventListener("scroll", place);
    };
  }, [open, x, y]);
  useLayoutEffect(() => {
    const menu = menuRef.current;
    if (!open || !menu) return;
    const previous = menu.ownerDocument.activeElement;
    menu.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus({ preventScroll: true });
    return () => {
      if (previous instanceof HTMLElement && previous.isConnected && menu.contains(menu.ownerDocument.activeElement)) previous.focus({ preventScroll: true });
    };
  }, [open]);
  if (!open || typeof document === "undefined") return null;

  const hasQuickStrip = Boolean(onUndo || onRedo || onFlipHorizontal || onZoomReset);

  return createPortal(
    <div
      // 터치 표준: 모든 항목이 최소 44px(min-h-11) 높이를 가진다 — 태블릿에서 요소 편집의 주 경로이기 때문이다.
      ref={menuRef}
      role="menu"
      tabIndex={-1}
      aria-label={bt("캔버스 작업", "Canvas actions")}
      data-studio-canvas-context-menu="true"
      style={{ top: y, left: x, zIndex: STUDIO_Z.toolPopover }}
      className="fixed w-max min-w-0 overflow-y-auto overscroll-contain rounded-lg border border-line bg-panel p-1 shadow-xl motion-safe:animate-fade-in"
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.stopPropagation();
          event.preventDefault();
          onClose();
          return;
        }
        const items = [...event.currentTarget.querySelectorAll<HTMLButtonElement>("button:not(:disabled)")];
        const index = items.indexOf(event.currentTarget.ownerDocument.activeElement as HTMLButtonElement);
        const next = event.key === "ArrowDown" ? (index + 1) % items.length
          : event.key === "ArrowUp" ? (index - 1 + items.length) % items.length
          : event.key === "Home" ? 0 : event.key === "End" ? items.length - 1 : null;
        if (next !== null) {
          event.preventDefault();
          event.stopPropagation();
          items[next]?.focus({ preventScroll: false });
        } else if (event.key === "Tab") onClose();
      }}
      onClick={(event) => {
        event.stopPropagation();
        // 포털과 바깥 클릭 감시기가 같은 body에 붙어도 메뉴 안의 클릭은 전달하지 않는다.
        event.nativeEvent.stopImmediatePropagation();
      }}
    >
      {hasQuickStrip ? (
        <div
          role="group"
          aria-label={bt("빠른 캔버스 제어", "Quick canvas controls")}
          data-testid="canvas-context-quick-strip"
          className="mb-1 flex items-center justify-between gap-1 rounded-md border border-line/70 bg-card/75 p-1"
        >
          {onUndo ? (
            <button
              type="button" role="menuitem" tabIndex={-1}
              title={undoName}
              aria-label={undoName}
              onClick={() => runAndClose(onUndo, onClose)}
              className="flex min-h-11 flex-1 items-center justify-center gap-1 rounded px-2 py-1 text-xs font-semibold text-fg hover:bg-raised"
            >
              <Undo2 size={14} aria-hidden />{bt("취소", "Undo")}
            </button>
          ) : null}
          {onRedo ? (
            <button
              type="button" role="menuitem" tabIndex={-1}
              title={redoName}
              aria-label={redoName}
              onClick={() => runAndClose(onRedo, onClose)}
              className="flex min-h-11 flex-1 items-center justify-center gap-1 rounded px-2 py-1 text-xs font-semibold text-fg hover:bg-raised"
            >
              <Redo2 size={14} aria-hidden />{bt("다시", "Redo")}
            </button>
          ) : null}
          {onFlipHorizontal ? (
            <button
              type="button" role="menuitem" tabIndex={-1}
              title={bt("캔버스 좌우 반전(보기만 바뀜)", "Flip the canvas (view only)")}
              aria-label={bt("캔버스 좌우 반전(보기만 바뀜)", "Flip the canvas (view only)")}
              onClick={() => runAndClose(onFlipHorizontal, onClose)}
              className="flex min-h-11 flex-1 items-center justify-center gap-1 rounded px-2 py-1 text-xs font-semibold text-fg hover:bg-raised"
            >
              <FlipHorizontal2 size={14} aria-hidden />{bt("반전", "Flip")}
            </button>
          ) : null}
          {onZoomReset ? (
            <button
              type="button" role="menuitem" tabIndex={-1}
              title={bt("보기 배율 초기화", "Reset the zoom")}
              aria-label={bt("보기 배율 초기화", "Reset the zoom")}
              onClick={() => runAndClose(onZoomReset, onClose)}
              className="flex min-h-11 flex-1 items-center justify-center gap-1 rounded px-2 py-1 text-xs font-semibold text-fg hover:bg-raised"
            >
              <Maximize2 size={14} aria-hidden />{bt("배율", "Zoom")}
            </button>
          ) : null}
        </div>
      ) : null}
      {onPickLayer ? <StudioLayersHere layers={layersHere} onPick={(elementId) => runAndClose(() => onPickLayer(elementId), onClose)} /> : null}
      {onOpenQuickAccess ? <button type="button" role="menuitem" tabIndex={-1} className="flex min-h-11 w-full items-center gap-2 rounded-lg px-2.5 text-left text-sm text-fg hover:bg-raised"
        onClick={() => runAndClose(onOpenQuickAccess, onClose)}><Compass size={18} aria-hidden />{bt("커서 근처 빠른 실행", "Quick actions near the cursor")}</button> : null}
      {hasElement ? (
        <>
          {onEditVrm && (
            <>
              <button
                type="button" role="menuitem" tabIndex={-1}
                onClick={() => runAndClose(onEditVrm, onClose)}
                className="flex min-h-11 w-full items-center gap-2 rounded px-2.5 py-1.5 text-left text-xs font-semibold text-accent hover:bg-raised"
              >
                <Compass
                  size={STUDIO_ICON_SIZE.contextMenu}
                  strokeWidth={STUDIO_ICON_STROKE}
                  aria-hidden
                  className={studioChromeIconClass({ tone: "accent" })}
                />
                {bt("3D 캐릭터 편집", "Edit the 3D character")}
              </button>
              <div className="my-1 h-px bg-line" />
            </>
          )}
          {onRefreshLinkedCuts && (
            <>
              <button type="button" role="menuitem" tabIndex={-1}
                onClick={() => runAndClose(onRefreshLinkedCuts, onClose)}
                className="flex min-h-11 w-full items-center gap-2 rounded px-2.5 py-1.5 text-left text-xs font-semibold text-fg hover:bg-raised">
                <RefreshCw size={STUDIO_ICON_SIZE.contextMenu} strokeWidth={STUDIO_ICON_STROKE} aria-hidden />
                {bt("이 페이지의 같은 캐릭터 컷 갱신", "Refresh this character’s cuts on this page")}
              </button>
              <button type="button" role="menuitem" tabIndex={-1}
                onClick={() => runAndClose(() => onRefreshLinkedCuts("hair"), onClose)}
                className="flex min-h-11 w-full items-center gap-2 rounded px-2.5 py-1.5 text-left text-xs font-semibold text-fg [word-break:keep-all] hover:bg-raised">
                <Scissors className="shrink-0" size={STUDIO_ICON_SIZE.contextMenu} strokeWidth={STUDIO_ICON_STROKE} aria-hidden />
                {bt("이 페이지의 같은 캐릭터 머리 모양·색만 갱신", "Update only this character’s hair style and color on this page")}
              </button>
              <button type="button" role="menuitem" tabIndex={-1}
                onClick={() => runAndClose(() => onRefreshLinkedCuts("outfit"), onClose)}
                className="flex min-h-11 w-full items-center gap-2 rounded px-2.5 py-1.5 text-left text-xs font-semibold text-fg [word-break:keep-all] hover:bg-raised">
                <Shirt className="shrink-0" size={STUDIO_ICON_SIZE.contextMenu} strokeWidth={STUDIO_ICON_STROKE} aria-hidden />
                {bt("이 페이지의 같은 캐릭터 의상·신발만 갱신", "Update only this character’s outfit and shoes on this page")}
              </button>
            </>
          )}
          {onEditBackground3d && (
            <>
              <button
                type="button" role="menuitem" tabIndex={-1}
                onClick={() => runAndClose(onEditBackground3d, onClose)}
                onPointerEnter={onPreloadBackground3d}
                onPointerDown={onPreloadBackground3d}
                onFocus={onPreloadBackground3d}
                className="flex min-h-11 w-full items-center gap-2 rounded px-2.5 py-1.5 text-left text-xs font-semibold text-accent hover:bg-raised"
              >
                <Boxes
                  size={STUDIO_ICON_SIZE.contextMenu}
                  strokeWidth={STUDIO_ICON_STROKE}
                  aria-hidden
                  className={studioChromeIconClass({ tone: "accent" })}
                />
                {bt("3D 배경 편집", "Edit the 3D background")}
              </button>
              <div className="my-1 h-px bg-line" />
            </>
          )}
          <button
            type="button" role="menuitem" tabIndex={-1}
            onClick={onSaveAsEmeres}
            className="flex min-h-11 w-full items-center gap-2 rounded px-2.5 py-1.5 text-left text-xs text-fg hover:bg-raised"
          >
            <ImagePlus
              size={STUDIO_ICON_SIZE.contextMenu}
              strokeWidth={STUDIO_ICON_STROKE}
              aria-hidden
              className={studioChromeIconClass({ tone: "default" })}
            />
            {bt("내 틀 보관함에 저장(이메레스)", "Save to my templates")}
          </button>
          <div className="my-1 h-px bg-line" />
          <button
            type="button" role="menuitem" tabIndex={-1}
            onClick={() => runAndClose(onDuplicate, onClose)}
            className="flex min-h-11 w-full items-center gap-2 rounded px-2.5 py-1.5 text-left text-xs text-fg hover:bg-raised"
          >
            <Copy
              size={STUDIO_ICON_SIZE.contextMenu}
              strokeWidth={STUDIO_ICON_STROKE}
              aria-hidden
              className={studioChromeIconClass({ tone: "default" })}
            />
            {duplicateName}
          </button>
          <div className="my-1 h-px bg-line" />
          <button
            type="button" role="menuitem" tabIndex={-1}
            onClick={() => runAndClose(() => onReorder("front"), onClose)}
            className="flex min-h-11 w-full items-center gap-2 rounded px-2.5 py-1.5 text-left text-xs text-fg hover:bg-raised"
          >
            <ArrowUpToLine
              size={STUDIO_ICON_SIZE.contextMenu}
              strokeWidth={STUDIO_ICON_STROKE}
              aria-hidden
              className={studioChromeIconClass({ tone: "default" })}
            />
            {bt("맨 앞으로", "Bring to front")}
          </button>
          <button
            type="button" role="menuitem" tabIndex={-1}
            onClick={() => runAndClose(() => onReorder("forward"), onClose)}
            className="flex min-h-11 w-full items-center gap-2 rounded px-2.5 py-1.5 text-left text-xs text-fg hover:bg-raised"
          >
            <ChevronUp
              size={STUDIO_ICON_SIZE.contextMenu}
              strokeWidth={STUDIO_ICON_STROKE}
              aria-hidden
              className={studioChromeIconClass({ tone: "default" })}
            />
            {bt("한 단계 앞으로", "Bring forward")}
          </button>
          <button
            type="button" role="menuitem" tabIndex={-1}
            onClick={() => runAndClose(() => onReorder("backward"), onClose)}
            className="flex min-h-11 w-full items-center gap-2 rounded px-2.5 py-1.5 text-left text-xs text-fg hover:bg-raised"
          >
            <ChevronDown
              size={STUDIO_ICON_SIZE.contextMenu}
              strokeWidth={STUDIO_ICON_STROKE}
              aria-hidden
              className={studioChromeIconClass({ tone: "default" })}
            />
            {bt("한 단계 뒤로", "Send backward")}
          </button>
          <button
            type="button" role="menuitem" tabIndex={-1}
            onClick={() => runAndClose(() => onReorder("back"), onClose)}
            className="flex min-h-11 w-full items-center gap-2 rounded px-2.5 py-1.5 text-left text-xs text-fg hover:bg-raised"
          >
            <ArrowDownToLine
              size={STUDIO_ICON_SIZE.contextMenu}
              strokeWidth={STUDIO_ICON_STROKE}
              aria-hidden
              className={studioChromeIconClass({ tone: "default" })}
            />
            {bt("맨 뒤로", "Send to back")}
          </button>
          <div className="my-1 h-px bg-line" />
          <button
            type="button" role="menuitem" tabIndex={-1}
            onClick={() => runAndClose(onToggleLock, onClose)}
            className="flex min-h-11 w-full items-center gap-2 rounded px-2.5 py-1.5 text-left text-xs text-fg hover:bg-raised"
          >
            {locked ? (
              <LockOpen
                size={STUDIO_ICON_SIZE.contextMenu}
                strokeWidth={STUDIO_ICON_STROKE}
                aria-hidden
                className={studioChromeIconClass({ tone: "default" })}
              />
            ) : (
              <Lock
                size={STUDIO_ICON_SIZE.contextMenu}
                strokeWidth={STUDIO_ICON_STROKE}
                aria-hidden
                className={studioChromeIconClass({ tone: "default" })}
              />
            )}
            {locked ? bt("잠금 해제", "Unlock") : bt("위치 잠금", "Lock position")}
          </button>
          <button
            type="button" role="menuitem" tabIndex={-1}
            onClick={() => runAndClose(onDelete, onClose)}
            className="flex min-h-11 w-full items-center gap-2 rounded px-2.5 py-1.5 text-left text-xs text-bad hover:bg-bad-soft/30"
          >
            <Trash2
              size={STUDIO_ICON_SIZE.contextMenu}
              strokeWidth={STUDIO_ICON_STROKE}
              aria-hidden
              className={studioChromeIconClass({ tone: "danger" })}
            />
            {bt("삭제하기", "Delete")}
          </button>
        </>
      ) : (
        <>
          <button
            type="button" role="menuitem" tabIndex={-1}
            onClick={() => runAndClose(onSelectPen, onClose)}
            className="flex min-h-11 w-full items-center gap-2 rounded px-2.5 py-1.5 text-left text-xs font-semibold text-fg hover:bg-raised"
          >
            <Pencil
              size={STUDIO_ICON_SIZE.contextMenu}
              strokeWidth={STUDIO_ICON_STROKE}
              aria-hidden
              className={studioChromeIconClass({ tone: "default" })}
            />
            {bt("펜으로 그리기", "Draw with the pen")}
          </button>
          <button
            type="button" role="menuitem" tabIndex={-1}
            onClick={() => runAndClose(onAddSpeechBubble, onClose)}
            className="flex min-h-11 w-full items-center gap-2 rounded px-2.5 py-1.5 text-left text-xs text-fg hover:bg-raised"
          >
            <MessageCircle
              size={STUDIO_ICON_SIZE.contextMenu}
              strokeWidth={STUDIO_ICON_STROKE}
              aria-hidden
              className={studioChromeIconClass({ tone: "default" })}
            />
            {bt("말풍선 추가", "Add a balloon")}
          </button>
          <button
            type="button" role="menuitem" tabIndex={-1}
            onClick={() => runAndClose(onAddText, onClose)}
            className="flex min-h-11 w-full items-center gap-2 rounded px-2.5 py-1.5 text-left text-xs text-fg hover:bg-raised"
          >
            <TypeIcon
              size={STUDIO_ICON_SIZE.contextMenu}
              strokeWidth={STUDIO_ICON_STROKE}
              aria-hidden
              className={studioChromeIconClass({ tone: "default" })}
            />
            {bt("텍스트 추가", "Add text")}
          </button>
          <div className="my-1 h-px bg-line" />
          <button
            type="button" role="menuitem" tabIndex={-1}
            onClick={() => runAndClose(onAddPage, onClose)}
            className="flex min-h-11 w-full items-center gap-2 rounded px-2.5 py-1.5 text-left text-xs text-fg hover:bg-raised"
          >
            <Plus
              size={STUDIO_ICON_SIZE.contextMenu}
              strokeWidth={STUDIO_ICON_STROKE}
              aria-hidden
              className={studioChromeIconClass({ tone: "default" })}
            />
            {bt("새 페이지 추가", "Add a page")}
          </button>
          <button
            type="button" role="menuitem" tabIndex={-1}
            onClick={() => runAndClose(onEnableQuickShape, onClose)}
            className="flex min-h-11 w-full items-center gap-2 rounded px-2.5 py-1.5 text-left text-xs text-accent hover:bg-raised"
          >
            <Shapes
              size={STUDIO_ICON_SIZE.contextMenu}
              strokeWidth={STUDIO_ICON_STROKE}
              aria-hidden
              className={studioChromeIconClass({ tone: "accent" })}
            />
            {bt("스마트 도형 켜기", "Turn on smart shapes")}
          </button>
        </>
      )}
    </div>,
    document.fullscreenElement ?? document.body,
  );
}
