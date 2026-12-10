import { MoreHorizontal } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { StudioRowPopoverPortal } from "./StudioDrawingOptionsRowControls";
import { useStudioRowPopoverDismiss } from "./use-studio-row-popover";
import type { StudioRowPopoverAnchor } from "./use-studio-row-popover";

/**
 * 데스크톱 `레이어·속성` 머리의 ⋯. 머리를 두 줄(제목+닫기 / 탭)로 줄이려고 작업 패널 자체 머리 줄
 * (현재 설정 열기·탭 고정·패널 구성)은 숨기고, 같은 단추를 이 목록에서 누른다(동작·상태는 패널 쪽 단추 하나가 정본).
 * 대상은 패널 안에 붙은 작업 패널(`#studio-inspector[role=region]`)뿐이다. 태블릿·폰처럼 작업 패널이 시트(dialog)로 뜨면
 * 시트가 자기 머리 줄을 보이므로 ⋯는 그리지 않는다(StudioDrawingClarityBarLook.css).
 */
const PANE_COMMANDS = [
  { id: "open-current", control: "panel.chrome.open-current-settings", ko: "지금 쓰는 것의 설정 열기", en: "Open current settings" },
  { id: "pin", control: "panel.chrome.pin", ko: "지금 탭 고정", en: "Keep this tab" },
  { id: "options", control: "panel.chrome.options", ko: "작업 패널 구성", en: "Panel layout" },
] as const;
const PANE_MENU_WIDTH = 240;
const DOCKED_INSPECTOR = '#studio-inspector[role="region"]';
const FOCUSABLE = 'button:not(:disabled), input:not(:disabled), select:not(:disabled), [tabindex]:not([tabindex="-1"])';

/**
 * ⋯에서 '작업 패널 구성'을 고르면 구성 창은 숨긴 패널 단추 아래에 열린다. 연 뒤 첫 조작으로 초점을 옮기고,
 * 키보드나 창 안의 닫기로 닫히면(패널은 숨은 단추로 초점을 돌리려다 실패한다) ⋯로 초점을 돌려준다.
 * 창 밖을 눌러 닫은 경우에는 초점을 건드리지 않는다. 반환 함수는 따라가기를 멈춘다.
 */
function followPanelOptions(source: HTMLElement, returnTo: () => HTMLElement | null): () => void {
  let stopped = false;
  let restore = true;
  let observer: MutationObserver | null = null;
  const controller = new AbortController();
  const stop = () => { stopped = true; observer?.disconnect(); controller.abort(); };
  const hidden = (element: Element) => element.getClientRects().length === 0;
  const settle = () => {
    stop();
    // 패널이 닫을 때 rAF 한 번 뒤에 숨은 단추로 초점을 돌린다. 그 다음 프레임에 본다.
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const active = document.activeElement;
      if (!restore || (active && active !== document.body && !hidden(active))) return;
      returnTo()?.focus({ preventScroll: true });
    }));
  };
  let frames = 0;
  const attach = () => {
    if (stopped) return;
    const dialogId = source.getAttribute("aria-controls");
    const dialog = dialogId ? document.getElementById(dialogId) : null;
    if (!dialog) {
      frames += 1;
      if (frames < 30) requestAnimationFrame(attach); else stop();
      return;
    }
    const first = dialog.querySelector<HTMLElement>(`fieldset :is(${FOCUSABLE})`) ?? dialog.querySelector<HTMLElement>(FOCUSABLE);
    first?.focus({ preventScroll: true });
    document.addEventListener("pointerdown", (event) => {
      restore = event.target instanceof Node && dialog.contains(event.target);
    }, { capture: true, signal: controller.signal });
    document.addEventListener("keydown", () => { restore = true; }, { capture: true, signal: controller.signal });
    // 작업 패널째 닫혀도 알 수 있게 패널 칸 전체를 본다(창이 떨어져 나가는지만 확인한다).
    observer = new MutationObserver(() => { if (!dialog.isConnected) settle(); });
    observer.observe(source.closest(".studio-drawing-clarity-pane") ?? document.body, { childList: true, subtree: true });
  };
  requestAnimationFrame(attach);
  return stop;
}

export function StudioDrawingClarityPaneMenu({ paneLabel }: { readonly paneLabel: string }) {
  const bt = useBilingual("studio.drawingClarity");
  const [anchor, setAnchor] = useState<StudioRowPopoverAnchor | null>(null);
  const [available, setAvailable] = useState<readonly { readonly id: string; readonly target: HTMLElement; readonly label: string; readonly checked: boolean | null }[]>([]);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const panelId = useId();
  const followRef = useRef<(() => void) | null>(null);
  useEffect(() => () => followRef.current?.(), []);
  const open = anchor !== null;
  const close = () => setAnchor(null);
  useStudioRowPopoverDismiss(open, close, [triggerRef, panelRef], () => triggerRef.current);

  const collect = (trigger: HTMLElement) => {
    const inspector = trigger.closest<HTMLElement>(".studio-drawing-clarity-pane")?.querySelector<HTMLElement>(DOCKED_INSPECTOR);
    return PANE_COMMANDS.flatMap((command) => {
      const target = inspector?.querySelector<HTMLElement>(`[data-inspector-control-id="${command.control}"]`);
      if (!target || target.matches(":disabled")) return [];
      const pressed = target.getAttribute("aria-pressed");
      return [{ id: command.id, target, label: bt(command.ko, command.en), checked: pressed === null ? null : pressed === "true" }];
    });
  };

  const label = bt(`${paneLabel} 더보기`, `More for ${paneLabel}`);
  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className="studio-drawing-clarity-button studio-drawing-clarity-pane-more"
        data-studio-clarity-pane-more="true"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        aria-label={label}
        data-tooltip={label}
        onClick={(event) => {
          const trigger = event.currentTarget;
          if (open) { close(); return; }
          const next = collect(trigger);
          // 붙은 작업 패널이 없으면 열 목록도 없다(빈 메뉴를 열지 않는다). 평소에는 CSS가 ⋯ 자체를 숨긴다.
          if (next.length === 0) return;
          setAvailable(next);
          // 머리 오른쪽 끝 단추라 목록의 오른쪽 끝을 단추에 맞춘다(펼침 기준도 오른쪽 위).
          const rect = trigger.getBoundingClientRect();
          setAnchor({ left: Math.max(8, Math.round(rect.right - PANE_MENU_WIDTH)), top: Math.round(rect.bottom + 4) });
        }}
      >
        <MoreHorizontal size={18} strokeWidth={1.75} aria-hidden />
      </button>
      {open ? (
        <StudioRowPopoverPortal panelRef={panelRef}>
          <div ref={panelRef} id={panelId} role="menu" tabIndex={-1} aria-label={label} className="studio-drawing-row-popover" data-studio-clarity-pane-menu="true"
            style={{ left: anchor.left, top: anchor.top }}
            onKeyDown={(event) => {
              if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
              const items = [...(panelRef.current?.querySelectorAll<HTMLElement>('[role^="menuitem"]') ?? [])];
              const index = items.indexOf(document.activeElement as HTMLElement);
              event.preventDefault();
              items[(index + (event.key === "ArrowDown" ? 1 : items.length - 1)) % items.length]?.focus();
            }}>
            {available.map((item) => (
              <button key={item.id} type="button" className="studio-drawing-row-popover-item" data-studio-clarity-pane-command={item.id}
                role={item.checked === null ? "menuitem" : "menuitemcheckbox"} aria-checked={item.checked === null ? undefined : item.checked}
                onClick={() => {
                  close();
                  // 패널 쪽 단추 하나가 동작·상태의 정본이다. 숨겨진 단추라도 클릭은 같은 처리기를 탄다.
                  if (item.target.isConnected) item.target.click();
                  followRef.current?.();
                  followRef.current = null;
                  if (item.id === "options") followRef.current = followPanelOptions(item.target, () => triggerRef.current);
                  else triggerRef.current?.focus({ preventScroll: true });
                }}>
                <span>{item.label}</span>
                {item.checked ? <span aria-hidden="true">✓</span> : null}
              </button>
            ))}
          </div>
        </StudioRowPopoverPortal>
      ) : null}
    </>
  );
}
