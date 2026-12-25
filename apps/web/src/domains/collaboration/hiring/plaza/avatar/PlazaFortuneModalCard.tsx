/**
 * 작업 요청 팁 카드(파일·props 이름은 예전 그대로). '요청 팁' 명소나 [⋯] 메뉴에서 연다.
 * 결과를 약속하지 않고, 작업을 맡길 때 먼저 건넬 것을 권한다. [다른 팁]·[대화 입력창에 넣기]·Escape 닫기.
 */

import { Lightbulb, X } from "lucide-react";
import { useEffect, useRef } from "react";

import { usePlazaCopy } from "../plaza-copy";
import { PLAZA_LANDMARK_ART_URLS } from "../plaza-room-art-catalog";

import { PLAZA_REQUEST_TIP_KEYS } from "./plaza-avatar-catalog";

export interface PlazaFortuneModalCardProps {
  readonly open: boolean;
  readonly fortuneIndex: number;
  readonly onRedraw: () => void;
  readonly onShareToChat: () => void;
  readonly onClose: () => void;
}

const FOCUS = "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-focus-ring)]";
const BTN = `inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-[var(--site-control-radius,0.625rem)] border border-line-strong bg-canvas px-3 text-sm text-fg hover:bg-card ${FOCUS}`;

export function PlazaFortuneModalCard({ open, fortuneIndex, onRedraw, onShareToChat, onClose }: PlazaFortuneModalCardProps) {
  const { pc } = usePlazaCopy();
  const closeRef = useRef<HTMLButtonElement>(null);
  const sharedToChatRef = useRef(false);
  const explicitCloseRef = useRef(false);
  const rafIdRef = useRef<number | null>(null);

  const focusTalkDraft = () => {
    const target =
      document.getElementById("plaza-talk-draft") ??
      document.querySelector<HTMLElement>("[data-plaza-tabpanel='talk'] [data-plaza-talk-input]");
    if (target instanceof HTMLElement) {
      target.focus({ preventScroll: true });
      return true;
    }
    return false;
  };

  useEffect(() => {
    if (!open) return undefined;
    sharedToChatRef.current = false;
    explicitCloseRef.current = false;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeRef.current?.focus({ preventScroll: true });
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.isComposing) {
        event.stopPropagation();
        explicitCloseRef.current = true;
        onClose();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      if (rafIdRef.current !== null) {
        window.cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
      if (sharedToChatRef.current) {
        sharedToChatRef.current = false;
        if (!focusTalkDraft()) {
          rafIdRef.current = window.requestAnimationFrame(() => {
            rafIdRef.current = null;
            focusTalkDraft();
          });
        }
        return;
      }
      if (explicitCloseRef.current && opener?.isConnected && !opener.closest("[role='menu']")) {
        opener.focus({ preventScroll: true });
      }
    };
  }, [open, onClose]);

  if (!open) return null;

  const tipIndex = ((fortuneIndex % PLAZA_REQUEST_TIP_KEYS.length) + PLAZA_REQUEST_TIP_KEYS.length) % PLAZA_REQUEST_TIP_KEYS.length;
  const key = PLAZA_REQUEST_TIP_KEYS[tipIndex];

  return (
    <div
      role="group"
      aria-label={pc("tip.title")}
      data-testid="plaza-fortune-card"
      data-plaza-card="tip"
      className="absolute inset-x-3 bottom-3 z-20 mx-auto max-w-md rounded-xl border border-line bg-raised p-3.5 shadow-[var(--elevation-2)] [word-break:keep-all]"
    >
      <div className="flex items-start justify-between gap-2.5">
        <div className="flex min-w-0 items-center gap-2.5">
          <span
            aria-hidden="true"
            data-plaza-tip-art="brief-kiosk"
            className="size-14 shrink-0 rounded-lg border border-line bg-card bg-cover bg-center [forced-colors:hidden]"
            style={{ backgroundImage: `url('${PLAZA_LANDMARK_ART_URLS["fortune-capsule"]}')` }}
          />
          <div className="min-w-0">
            <p className="flex flex-wrap items-center gap-1.5 text-sm font-semibold text-fg">
              <Lightbulb className="size-4 shrink-0 text-accent" strokeWidth={1.6} aria-hidden="true" />
              <span>{pc("tip.title")}</span>
              <span
                data-testid="plaza-fortune-step"
                className="rounded-md border border-line bg-canvas px-1.5 py-0.5 text-[11px] font-semibold text-fg-2 tabular-nums"
              >
                {tipIndex + 1} / {PLAZA_REQUEST_TIP_KEYS.length}
              </span>
            </p>
          </div>
        </div>
        <button
          ref={closeRef}
          type="button"
          aria-label={pc("tip.close")}
          onClick={() => {
            explicitCloseRef.current = true;
            onClose();
          }}
          className={`inline-flex size-11 shrink-0 items-center justify-center rounded-[var(--site-control-radius,0.625rem)] text-fg-2 hover:text-fg ${FOCUS}`}
        >
          <X className="size-4" strokeWidth={1.5} aria-hidden="true" />
        </button>
      </div>
      <p className="mt-2 text-sm leading-6 text-fg-2" aria-live="polite">
        {pc(key)}
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button type="button" onClick={onRedraw} className={BTN}>
          {pc("tip.next")}
        </button>
        <button
          type="button"
          onClick={() => {
            sharedToChatRef.current = true;
            onShareToChat();
          }}
          className={BTN}
        >
          {pc("tip.toChat")}
        </button>
      </div>
    </div>
  );
}
