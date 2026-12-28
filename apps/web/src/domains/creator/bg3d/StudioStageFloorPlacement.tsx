"use no memo";
// 미리 보는 동안 문서, 렌더러와 선택이 외부에서 바뀔 수 있다.
import { Footprints, MapPin, X } from "lucide-react";
import { useCallback, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { createPortal } from "react-dom";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { STUDIO_FOCUS_RING } from "../studio-panel-ui";
import type { StudioBg3dSceneAssistantHost as Host } from "./studio-bg3d-assistant-host";
import {
  readStageFloorFrame, sameStageFloorFrame, selectedFloorActor, stageFloorArrow, stageFloorPointer,
  type StageFloorFrame, type StageFloorViewport,
} from "./studio-stage-floor-frame";
import { useStagePlanMovement } from "./useStagePlanMovement";
import { useBg3dLayoutFlag } from "./studio-bg3d-layout-flags";

type Pointer = ReactPointerEvent<HTMLButtonElement>;
interface Hold { readonly frame: StageFloorFrame; readonly id: number; readonly node: HTMLButtonElement }
interface Props { readonly h: Host; readonly busy: boolean; readonly viewport: StageFloorViewport }

function release(hold: Hold | null) {
  if (hold?.node.hasPointerCapture?.(hold.id)) hold.node.releasePointerCapture(hold.id);
}

export function StudioStageFloorPlacement({ h, busy, viewport }: Props) {
  const bt = useBilingual("StudioStageFloorPlacement");
  const movement = useStagePlanMovement(h, busy);
  const subject = selectedFloorActor(h);
  const scope = subject?.scope;
  const button = useRef<HTMLButtonElement>(null);
  const surface = useRef<HTMLButtonElement>(null);
  const hold = useRef<Hold | null>(null);
  const hover = useRef<StageFloorFrame | null>(null);
  const [notice, setNotice] = useState<{ scope: string; text: string } | null>(null);
  const [session, setSession] = useState<string | null>(null);
  const [marker, setMarker] = useState<ReturnType<typeof stageFloorPointer>>();
  const active = session !== null && scope === session && !movement.disabled;
  useBg3dLayoutFlag("floorPlacement", Boolean(active && subject && h.captureRef?.current?.camera));
  const close = useCallback((restore = true) => {
    const previous = hold.current;
    hold.current = hover.current = null;
    release(previous);
    setSession(null);
    setMarker(undefined);
    if (restore) button.current?.focus({ preventScroll: true });
  }, []);

  useLayoutEffect(() => {
    if (!active) {
      if (session !== null) close(false);
      return;
    }
    const node = surface.current;
    node?.focus({ preventScroll: true });
    const controller = new AbortController();
    const options = { capture: true, signal: controller.signal };
    const cancel = () => close(false);
    window.addEventListener("blur", cancel, options);
    window.addEventListener("resize", cancel, options);
    document.addEventListener("visibilitychange", cancel, options);
    window.addEventListener("scroll", () => { if (hold.current) cancel(); }, options);
    window.addEventListener("focusin", event => {
      if (event.target instanceof Node && !node?.parentElement?.contains(event.target)
        && !button.current?.contains(event.target)) cancel();
    }, options);
    window.addEventListener("pointerdown", event => {
      const target = event.target;
      if (hold.current || event.isPrimary === false || !(target instanceof Node && (node?.parentElement?.contains(target)
        || button.current?.contains(target)))) cancel();
    }, options);
    window.addEventListener("keydown", event => {
      if (event.key !== "Escape" || event.isComposing) return;
      event.preventDefault();
      event.stopPropagation();
      close();
    }, options);
    return () => {
      controller.abort();
      const previous = hold.current;
      hold.current = hover.current = null;
      release(previous);
    };
  }, [active, session, close, viewport.target]);

  if (!subject || !h.captureRef?.current?.camera) return null;

  const frameForInput = () => {
    const frame = readStageFloorFrame(h, viewport, subject.scope);
    if (frame && frame.companion !== "blocked") return frame;
    setNotice({ scope: subject.scope, text: frame
      ? bt("의자의 잠금과 좌판 위치를 확인해 주세요.", "Check the seat position and lock.")
      : bt("인물이 보이면 다시 눌러 주세요.", "Try again once the character is visible.") });
    close();
    return null;
  };
  const begin = (event: Pointer) => {
    event.stopPropagation();
    if (!active || hold.current || event.isPrimary === false || event.button !== 0 || event.target !== event.currentTarget) return;
    event.preventDefault();
    const node = event.currentTarget;
    const frame = frameForInput();
    if (!frame) return;
    if (!node.setPointerCapture) return close();
    try {
      node.setPointerCapture(event.pointerId);
    } catch {
      // 터치를 시작한 프레임에서 브라우저가 이미 포인터를 회수했다.
      return close();
    }
    hold.current = { frame, id: event.pointerId, node };
    setMarker(stageFloorPointer(frame, node, event.clientX, event.clientY));
  };
  const preview = (event: Pointer) => {
    event.stopPropagation();
    const pressed = hold.current;
    if (pressed ? pressed.id !== event.pointerId : event.pointerType === "touch" || event.target !== event.currentTarget) return;
    const frame = pressed?.frame ?? (hover.current ??= readStageFloorFrame(h, viewport, subject.scope));
    if (frame) setMarker(stageFloorPointer(frame, event.currentTarget, event.clientX, event.clientY));
  };
  const place = (event: Pointer) => {
    event.stopPropagation();
    const pressed = hold.current;
    if (!pressed || pressed.id !== event.pointerId) return;
    hold.current = hover.current = null;
    release(pressed);
    const frame = readStageFloorFrame(h, viewport, subject.scope);
    if (!active || !frame || !sameStageFloorFrame(pressed.frame, frame) || event.button !== 0) return close();
    const point = stageFloorPointer(frame, pressed.node, event.clientX, event.clientY);
    if (!point || typeof point === "string") return setMarker(point);
    close();
    if (point.shift) movement.nudge(point.shift, 1);
  };
  const shift = typeof marker === "string" ? null : marker?.shift;
  const hint = marker === null ? bt("가까운 바닥을 짚어 주세요", "Aim at nearby ground")
    : marker === "body" ? bt("몸이 벽이나 가구에 걸려요", "A wall or prop is in the way")
    : marker === "seat" ? bt("의자를 놓을 자리가 좁아요", "No room for the seat")
    : marker === undefined ? bt("발을 놓을 바닥을 짚으세요", "Pick a spot for the feet")
      : shift ? (shift.seatId ? bt("의자와 함께", "With seat") : bt("놓으면 이동", "Release to move")) + " · " + Math.round(Math.hypot(shift.across, shift.depth) * 10) + " cm"
        : bt("현재 발 위치", "Current position");

  return (
    <>
      <button ref={button} type="button" disabled={movement.disabled} aria-pressed={active}
        className={"flex min-h-11 w-full items-center justify-center gap-2 rounded-lg border border-accent bg-accent-soft px-2 text-sm font-semibold text-fg "
          + "hover:bg-raised aria-pressed:bg-accent aria-pressed:text-on-accent disabled:opacity-60 " + STUDIO_FOCUS_RING}
        onClick={() => {
          if (active) return close();
          if (selectedFloorActor(h)?.scope !== subject.scope) return;
          setNotice(null);
          viewport.onOpen?.();
          setSession(subject.scope);
        }}>
        <MapPin size={17} aria-hidden className="shrink-0" />{bt("화면에서 발 위치 찍기", "Place feet in view")}
      </button>
      {notice?.scope === subject.scope && <p role="status" className="text-xs text-fg [word-break:keep-all]">{notice.text}</p>}
      {movement.message && !movement.disabled && <p role="status" className="text-xs text-fg">{movement.message}</p>}
      {active && createPortal(
        <div data-stage-floor-placement className="absolute inset-0 z-50 overflow-hidden rounded-lg select-none">
          <button ref={surface} type="button" aria-label={bt("발 위치 지정", "Choose foot position")}
            aria-keyshortcuts="ArrowUp ArrowDown ArrowLeft ArrowRight Escape"
            style={{ touchAction: "none" }}
            className="absolute inset-0 h-full w-full cursor-crosshair rounded-lg ring-2 ring-inset ring-accent focus-visible:ring-4"
            onPointerDown={begin} onPointerMove={preview} onPointerUp={place}
            onPointerLeave={event => {
              if (hold.current) return;
              hover.current = null;
              // 터치 종료 직후에도 브라우저가 이탈 이벤트를 보내므로, 거절 사유는 다음 입력까지 둔다.
              if (event.pointerType !== "touch") setMarker(undefined);
            }}
            onPointerCancel={() => close()} onLostPointerCapture={event => { if (hold.current?.id === event.pointerId) close(); }}
            onContextMenu={event => { event.preventDefault(); close(); }}
            onClick={event => { if (!event.detail) close(); }}
            onKeyDown={event => {
              if (event.target !== event.currentTarget || !["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(event.key)) return;
              event.preventDefault();
              event.stopPropagation();
              if (hold.current || event.repeat || selectedFloorActor(h)?.scope !== subject.scope) return;
              const frame = frameForInput();
              if (!frame) return;
              const step = stageFloorArrow(h, frame, event.key === "ArrowUp" || event.key === "ArrowDown",
                event.key === "ArrowUp" || event.key === "ArrowLeft" ? -1 : 1);
              if (!step || typeof step === "string") return setMarker(step);
              close();
              movement.nudge(step, 1);
            }}>
            <span className="pointer-events-none sr-only">{bt("방향키로 10cm 이동하거나 Esc 또는 Enter로 취소하세요.", "Move 10 cm with an arrow key or cancel with Escape or Enter.")}</span>
          </button>
          {marker && typeof marker !== "string" && (
            <div data-stage-foot-point aria-hidden className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2"
              style={{ left: marker.left, top: marker.top }}>
              <div className="h-4 w-12 rounded-[100%] border-2 border-on-scrim bg-scrim-good/75 ring-2 ring-scrim/80" />
              <Footprints size={28} className="absolute bottom-1 left-2.5 rounded-full bg-scrim p-1 text-on-scrim ring-2 ring-on-scrim" />
            </div>
          )}
          <div className="pointer-events-none absolute inset-x-2 top-2 flex items-center justify-center gap-1.5">
            <div role="status" className="flex min-h-11 items-center gap-2 rounded-full bg-scrim px-3 text-xs font-semibold text-on-scrim shadow [word-break:keep-all]">
              {typeof marker === "string" ? <X size={18} aria-hidden className="shrink-0 text-scrim-accent" />
                : <MapPin size={16} aria-hidden className={marker === null ? "text-scrim-accent" : "text-scrim-good"} />}
              {hint}
            </div>
            <button type="button" className={"pointer-events-auto flex min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-full bg-scrim text-on-scrim shadow " + STUDIO_FOCUS_RING}
              aria-label={bt("발 위치 지정 취소", "Cancel foot placement")} onClick={() => close()}>
              <X aria-hidden size={18} />
            </button>
          </div>
        </div>, viewport.target)}
    </>
  );
}
