import { useEffect, useId, useRef, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { StudioToolArtwork } from "../tool-artwork/StudioToolArtwork";

/**
 * 간단히 레일의 다섯째 칸: 컷과 말풍선을 한 칸에 둔다. 누르면 바로 아래로 두 그림 단추가 펴지고,
 * 고르면 접힌다. Esc·바깥 누름으로 닫히고 초점은 칸으로 돌아온다. 위·아래 방향키로 둘 사이를 옮긴다.
 */
export function StudioDrawingRailPanelTools({
  disabled,
  disabledReasonId,
  cutsOpen,
  onOpenCutSplit,
  onOpenBubble,
}: {
  readonly disabled: boolean;
  readonly disabledReasonId?: string;
  readonly cutsOpen: boolean;
  readonly onOpenCutSplit: (trigger: HTMLElement) => void;
  readonly onOpenBubble: (trigger: HTMLElement) => void;
}) {
  const bt = useBilingual("studio.drawingClarity");
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const flyoutId = useId();

  useEffect(() => {
    if (!open) return;
    const onDown = (event: PointerEvent) => {
      if (event.target instanceof Node && wrapRef.current?.contains(event.target)) return;
      setOpen(false);
    };
    document.addEventListener("pointerdown", onDown, true);
    // 펴지면 첫 단추로 초점을 옮긴다(키보드로 연 경우에도 바로 고를 수 있게).
    wrapRef.current?.querySelector<HTMLButtonElement>("[data-studio-rail-panel-choice]")?.focus({ preventScroll: true });
    return () => document.removeEventListener("pointerdown", onDown, true);
  }, [open]);

  const choose = (run: (trigger: HTMLElement) => void) => {
    setOpen(false);
    const trigger = triggerRef.current;
    if (!trigger) return;
    // 고른 단추는 접히면서 사라진다. 초점을 칸에 먼저 돌려놓아야 열리는 창이 초점을 받고, 닫힐 때 이 칸으로 돌려준다.
    trigger.focus({ preventScroll: true });
    run(trigger);
  };

  const onChoiceKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      triggerRef.current?.focus({ preventScroll: true });
      return;
    }
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    const buttons = [...(wrapRef.current?.querySelectorAll<HTMLButtonElement>("[data-studio-rail-panel-choice]") ?? [])];
    const index = buttons.findIndex((button) => button === document.activeElement);
    const next = buttons[(index + (event.key === "ArrowDown" ? 1 : buttons.length - 1)) % buttons.length];
    if (!next) return;
    event.preventDefault();
    next.focus({ preventScroll: true });
  };

  // 좁은 레일에서 가운뎃점 뒤에서만 줄이 바뀐다. 영어도 한 낱말이 한 줄에 들어가는 길이로 쓴다(«bubbles»는 «bubble / s»로 갈라졌다).
  const name = bt("컷·말풍선", "Cuts · Bubble");
  const breakAt = name.indexOf("·") + 1;
  return (
    <div ref={wrapRef} className="studio-drawing-rail-panel-tools" data-studio-rail-panel-tools="true">
      <button
        ref={triggerRef}
        type="button"
        data-studio-rail-tool-id="panel"
        data-studio-rail-core-group="true"
        className="studio-drawing-clarity-button"
        disabled={disabled}
        aria-haspopup="true"
        aria-expanded={open}
        aria-controls={open ? flyoutId : undefined}
        aria-describedby={disabled ? disabledReasonId : undefined}
        data-tooltip={name}
        data-active={cutsOpen || undefined}
        onClick={() => setOpen((value) => !value)}
      >
        <StudioToolArtwork tool="bubble" />
        <span className="studio-drawing-rail-label">{name.slice(0, breakAt)}<wbr />{name.slice(breakAt)}</span>
      </button>
      {open ? (
        <div id={flyoutId} role="group" aria-label={name} className="studio-drawing-rail-flyout" data-studio-rail-flyout="true">
          <button type="button" data-studio-rail-panel-choice="cut-split" data-tooltip={bt("컷", "Cuts")}
            className="studio-drawing-clarity-button" onKeyDown={onChoiceKeyDown} onClick={() => choose(onOpenCutSplit)}>
            <StudioToolArtwork tool="frame" />
            <span className="studio-drawing-rail-label">{bt("컷", "Cuts")}</span>
          </button>
          <button type="button" data-studio-rail-panel-choice="bubble" data-tooltip={bt("말풍선", "Bubble")}
            className="studio-drawing-clarity-button" onKeyDown={onChoiceKeyDown} onClick={() => choose(onOpenBubble)}>
            <StudioToolArtwork tool="bubble" />
            <span className="studio-drawing-rail-label">{bt("말풍선", "Bubble")}</span>
          </button>
        </div>
      ) : null}
    </div>
  );
}
