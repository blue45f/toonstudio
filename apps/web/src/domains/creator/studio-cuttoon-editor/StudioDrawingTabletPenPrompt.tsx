import { useCallback, useEffect, useRef, useState } from "react";
import type { RefObject } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import type { StudioTouchOneFinger } from "../studio-app-settings";

/** 한 번 물었으면 다시 묻지 않는다(기기별). 값은 "1"뿐이다. */
const STUDIO_TABLET_PEN_FINGER_ASKED_KEY = "toonstudio-studio-tablet-pen-finger-asked";

function readAsked(): boolean {
  try {
    return globalThis.localStorage?.getItem(STUDIO_TABLET_PEN_FINGER_ASKED_KEY) === "1";
  } catch {
    return false;
  }
}

function rememberAsked(): void {
  try {
    globalThis.localStorage?.setItem(STUDIO_TABLET_PEN_FINGER_ASKED_KEY, "1");
  } catch {
    // 저장소를 못 쓰면 이번 실행 동안만 다시 묻지 않는다.
  }
}

/**
 * 태블릿 셸에서 펜이 처음 화면에 닿았을 때 "손가락은 화면 이동으로 바꿀까요?"를 한 번 묻는다.
 * 묻기만 한다: 입력 설정은 사용자가 '바꾸기'를 눌렀을 때만 바꾸고, 획·좌표 경로에는 끼어들지 않는다.
 * 펜을 뗀 뒤에 띄워 그리는 손을 가리지 않고, 초점도 가져가지 않는다. 뜰 때 화면 읽기에 한 번 알리고(polite),
 * 카드 안에서 닫으면 초점을 연 자리(없으면 캔버스)로 돌려놓는다. Esc는 카드만 닫고 다른 Esc 처리로 번지지 않는다.
 */
export function StudioDrawingTabletPenPrompt({
  rootRef,
  oneFingerDrag,
  onUseFingerPan,
}: {
  readonly rootRef: RefObject<HTMLElement | null>;
  readonly oneFingerDrag: StudioTouchOneFinger;
  readonly onUseFingerPan: () => void;
}) {
  const bt = useBilingual("studio.tabletPenPrompt");
  const [phase, setPhase] = useState<"idle" | "pen-down" | "open" | "done">(() => (readAsked() ? "done" : "idle"));
  const needsAsking = oneFingerDrag === "draw";

  useEffect(() => {
    const root = rootRef.current;
    if (!root || phase !== "idle" || !needsAsking) return;
    const onPointerDown = (event: PointerEvent) => {
      if (event.pointerType === "pen") setPhase("pen-down");
    };
    root.addEventListener("pointerdown", onPointerDown, { capture: true, passive: true });
    return () => root.removeEventListener("pointerdown", onPointerDown, { capture: true });
  }, [needsAsking, phase, rootRef]);

  useEffect(() => {
    if (phase !== "pen-down") return;
    const show = () => {
      rememberAsked();
      setPhase("open");
    };
    window.addEventListener("pointerup", show, { once: true });
    window.addEventListener("pointercancel", show, { once: true });
    return () => {
      window.removeEventListener("pointerup", show);
      window.removeEventListener("pointercancel", show);
    };
  }, [phase]);

  const cardRef = useRef<HTMLElement>(null);
  const returnTargetRef = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (phase !== "open") return;
    const active = document.activeElement;
    returnTargetRef.current = active instanceof HTMLElement && active !== document.body ? active : null;
  }, [phase]);
  const close = useCallback(() => {
    const card = cardRef.current;
    if (card && card.contains(document.activeElement)) {
      const back = returnTargetRef.current;
      const fallback = rootRef.current?.querySelector<HTMLElement>("[data-studio-canvas-viewport]") ?? rootRef.current;
      (back?.isConnected ? back : fallback)?.focus({ preventScroll: true });
    }
    setPhase("done");
  }, [rootRef]);

  useEffect(() => {
    if (phase !== "open") return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      close();
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [close, phase]);

  if (phase === "done" || !needsAsking) return null;
  const question = bt("손가락은 화면 이동으로 바꿀까요?", "Use your finger to move the canvas?");
  return <>
    {/* 미리 붙어 있는 알림 자리라 카드가 뜰 때 한 번 읽힌다. */}
    <p role="status" aria-live="polite" className="sr-only">{phase === "open" ? question : ""}</p>
    {phase === "open" ? <section
      ref={cardRef}
      role="dialog"
      aria-modal="false"
      aria-labelledby="studio-tablet-pen-prompt-title"
      data-studio-tablet-pen-prompt="true"
      className="studio-drawing-tablet-pen-prompt"
    >
      <p id="studio-tablet-pen-prompt-title" className="text-sm font-semibold text-fg">
        {question}
      </p>
      <p className="mt-1 text-xs leading-5 text-fg-2">
        {bt("펜으로만 그리고, 손가락으로 끌면 화면이 움직여요. 설정 › 터치에서 언제든 바꿀 수 있어요.",
          "Only the pen draws, and dragging with a finger moves the canvas. You can change this anytime in Settings › Touch.")}
      </p>
      <div className="mt-3 flex justify-end gap-2">
        <button type="button" data-studio-tablet-pen-prompt-keep="true" onClick={close}
          className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-line px-3 text-sm font-medium text-fg transition-colors hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
          {bt("그대로 두기", "Keep as is")}
        </button>
        <button type="button" data-studio-tablet-pen-prompt-pan="true"
          onClick={() => { onUseFingerPan(); close(); }}
          className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-line-strong bg-panel px-3 text-sm font-semibold text-fg transition-colors hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
          {bt("바꾸기", "Switch")}
        </button>
      </div>
    </section> : null}
  </>;
}

export default StudioDrawingTabletPenPrompt;
