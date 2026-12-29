import { Ellipsis, Menu, MessageSquareText } from "lucide-react";
import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import type { KeyboardEvent, ReactNode } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { areTooltipsEnabled, setTooltipsEnabled, subscribeTooltipPreference } from "@/shared/lib/tooltip-preference";
import { StudioToolArtwork, type StudioArtworkTool } from "../tool-artwork/StudioToolArtwork";
import type { StudioStandardSevenMenuId } from "../studio-shell/studio-standard-seven-menu-projection";
import { revealStudioMainMenuItem } from "../workspace/main-menu-viewport";
import { StudioMainMenu } from "../workspace/StudioMainMenu";
import type { StudioMainMenuGroup } from "../workspace/StudioMainMenu";
import { StudioRowPopoverPortal } from "./StudioDrawingOptionsRowControls";
import { studioRowPopoverAnchor, useStudioRowPopoverDismiss } from "./use-studio-row-popover";
import type { StudioRowPopoverAnchor } from "./use-studio-row-popover";

/** 메뉴가 body로 띄우는 하위 메뉴. 이 안의 누름·초점은 `메뉴` 팝오버 안쪽으로 본다. */
const SUBMENU = '[data-studio-main-menu-panel="true"]';
const menuArt: Readonly<Partial<Record<string, StudioArtworkTool>>> = {
  file: "projects", edit: "pen", "canvas-layer": "layers", "webtoon-lettering": "bubble",
  "3d-motion": "model", "collab-ai": "team", "view-help": "fit",
} satisfies Record<StudioStandardSevenMenuId, StudioArtworkTool>;

function groupIcon(id: string) {
  const tool = menuArt[id];
  return tool && <StudioToolArtwork tool={tool} />;
}

const TRIGGER = "[data-studio-main-menu-trigger]";

/** `⋯` 서랍 맨 위 줄: 첫 화면에서 옮겨 온 단추. 누르면 서랍을 닫고 `⋯` 단추를 복귀 자리로 넘긴다. */
export interface StudioDrawingMenuQuickAction {
  readonly id: string;
  readonly label: string;
  readonly icon: ReactNode;
  readonly shortcut?: string;
  readonly pressed?: boolean;
  /** 읽기 이름이 보이는 이름과 다를 때(예: 동료 수). */
  readonly ariaLabel?: string;
  readonly dataAttributes?: Readonly<Record<`data-${string}`, string>>;
  readonly run: (trigger: HTMLElement) => void;
}

/**
 * 간단히 화면 구성의 행1: 표준 7메뉴를 `메뉴` 단추 하나로 접는다.
 * 팝오버 안에는 같은 `StudioMainMenu`를 그대로 그리고(항목 id·하위 메뉴·키보드 계약 불변), 세로로만 눕힌다.
 * 세로 목록이라 위·아래 방향키는 제목 사이를 옮기고, 오른쪽·Enter·Space가 하위 메뉴를 연다.
 */
export function StudioDrawingClarityMenuPopover({
  groups,
  ariaLabel,
  onFocusFileTrigger,
  narrowOnly = false,
  quick,
}: {
  readonly groups: readonly StudioMainMenuGroup[];
  readonly ariaLabel: string;
  /** 파일 메뉴 제목에 초점이 오면 내보내기 대화상자의 초점 복귀 자리로 기억한다(펼친 메뉴와 같은 계약). */
  readonly onFocusFileTrigger?: (trigger: HTMLElement) => void;
  /** 전체 화면 구성: 7메뉴가 펼쳐져 있어 넓은 폭에서는 숨기고, 펼친 메뉴가 숨는 좁은 폭에서만 보인다. */
  readonly narrowOnly?: boolean;
  /** 간단히: 찾기·함께·전문 도구처럼 첫 화면에서 옮긴 단추. 있으면 단추가 `⋯` 그림이 된다. */
  readonly quick?: readonly StudioDrawingMenuQuickAction[];
}) {
  const bt = useBilingual("studio.drawingClarity");
  const [anchor, setAnchor] = useState<StudioRowPopoverAnchor | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const panelId = useId();
  const open = anchor !== null;
  const close = () => setAnchor(null);
  useStudioRowPopoverDismiss(open, close, [triggerRef, panelRef], () => triggerRef.current, {
    alsoInside: (target) => target.closest(SUBMENU) !== null,
  });

  // 하위 메뉴에서 명령을 고르면 `메뉴`도 닫는다. 명령이 대화상자로 초점을 옮기지 않았다면 `메뉴` 단추로 돌려준다.
  useEffect(() => {
    if (!open) return;
    const onClick = (event: MouseEvent) => {
      const item = event.target instanceof Element ? event.target.closest<HTMLElement>(`${SUBMENU} [role^="menuitem"]`) : null;
      if (!item || item.getAttribute("aria-disabled") === "true" || item.hasAttribute("disabled") || item.getAttribute("aria-haspopup")) return;
      setAnchor(null);
      requestAnimationFrame(() => requestAnimationFrame(() => {
        const active = document.activeElement;
        if (!active || active === document.body || !active.isConnected) triggerRef.current?.focus({ preventScroll: true });
      }));
    };
    document.addEventListener("click", onClick);
    return () => document.removeEventListener("click", onClick);
  }, [open]);

  const onPanelKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const target = event.target instanceof HTMLElement ? event.target : null;
    if (!target?.matches(TRIGGER) || target.getAttribute("aria-expanded") === "true" || event.nativeEvent.isComposing) return;
    const triggers = [...(panelRef.current?.querySelectorAll<HTMLElement>(TRIGGER) ?? [])];
    const index = triggers.indexOf(target);
    let next: HTMLElement | undefined;
    if (event.key === "ArrowDown") next = triggers[(index + 1) % triggers.length];
    else if (event.key === "ArrowUp") next = triggers[(index - 1 + triggers.length) % triggers.length];
    else if (event.key === "Home") next = triggers[0];
    else if (event.key === "End") next = triggers[triggers.length - 1];
    else if (event.key === "ArrowRight") { event.preventDefault(); event.stopPropagation(); target.click(); return; }
    else if (event.key === "ArrowLeft") { event.preventDefault(); event.stopPropagation(); return; }
    if (!next) return;
    event.preventDefault();
    event.stopPropagation();
    next.focus({ preventScroll: true });
    revealStudioMainMenuItem(next, panelRef.current);
  };

  const label = bt("메뉴", "Menu");
  const drawer = Boolean(quick?.length);
  const runQuick = (action: StudioDrawingMenuQuickAction) => {
    setAnchor(null);
    const trigger = triggerRef.current;
    if (trigger) action.run(trigger);
  };
  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className="studio-drawing-clarity-button studio-drawing-clarity-compact-btn studio-drawing-menu-trigger"
        data-studio-clarity-menu-trigger="true"
        data-studio-menu-narrow-only={narrowOnly ? "true" : undefined}
        aria-haspopup="true"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        data-studio-menu-drawer={drawer ? "true" : undefined}
        data-tooltip={label}
        onClick={(event) => {
          const trigger = event.currentTarget;
          setAnchor((current) => (current ? null : studioRowPopoverAnchor(trigger)));
        }}
      >
        {drawer ? <Ellipsis size={20} strokeWidth={1.75} aria-hidden /> : <Menu size={20} strokeWidth={1.75} aria-hidden />}
        <span className={drawer ? "studio-drawing-menu-label" : undefined}>{label}</span>
      </button>
      {open ? (
        <StudioRowPopoverPortal panelRef={panelRef}>
          <div
            ref={panelRef}
            id={panelId}
            className="studio-drawing-row-popover studio-drawing-menu-popover"
            data-studio-clarity-menu-popover="true"
            data-own-control-size="true"
            data-studio-standard-seven-menu="true"
            style={{ left: anchor.left, top: anchor.top }}
            onKeyDownCapture={onPanelKeyDown}
            onFocusCapture={(event) => {
              if (event.target instanceof HTMLElement && event.target.dataset.studioMainMenuTrigger === "file") onFocusFileTrigger?.(event.target);
            }}
          >
            {drawer ? (
              <div role="group" aria-label={bt("자주 쓰는 작업", "Frequent actions")} className="studio-drawing-menu-quick-row" data-studio-menu-quick-row="true">
                {quick?.map((action) => (
                  <button key={action.id} type="button" className="studio-drawing-menu-quick" data-studio-menu-quick={action.id}
                    aria-label={action.ariaLabel} aria-pressed={action.pressed}
                    data-tooltip={action.label} data-tooltip-shortcut={action.shortcut}
                    {...action.dataAttributes} onClick={() => runQuick(action)}>
                    {action.icon}
                    <span>{action.label}</span>
                  </button>
                ))}
              </div>
            ) : null}
            {drawer ? <StudioTooltipPreferenceToggle label={bt("도구 이름표", "Tooltips")} /> : null}
            <StudioMainMenu groups={groups} presentation="quick" surface="action" ariaLabel={ariaLabel} renderGroupIcon={groupIcon} />
          </div>
        </StudioRowPopoverPortal>
      ) : null}
    </>
  );
}

/** 도구 이름표(마우스 0.4초·길게 누르기) 켜기/끄기. 앱 전체에 바로 적용한다. */
function StudioTooltipPreferenceToggle({ label }: { readonly label: string }) {
  const enabled = useSyncExternalStore(subscribeTooltipPreference, areTooltipsEnabled, () => true);
  return (
    <button type="button" role="switch" aria-checked={enabled} className="studio-drawing-menu-quick studio-drawing-menu-tooltip-toggle"
      data-studio-tooltip-preference={enabled ? "on" : "off"} onClick={() => setTooltipsEnabled(!enabled)}>
      <MessageSquareText size={20} strokeWidth={1.75} aria-hidden />
      <span>{label}</span>
      <span aria-hidden="true" className="studio-menu-switch" />
    </button>
  );
}
