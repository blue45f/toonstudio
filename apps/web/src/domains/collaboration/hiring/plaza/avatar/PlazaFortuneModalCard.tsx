/**
 * 오늘의 작화 궁합 캡슐 카드.
 * 광장 중앙의 '오늘의 작화 캡슐' 명소를 눌렀을 때 뜨며, 다시 뽑기·대화 공유·Escape 닫기를 지원한다.
 */

import { Dices, X } from "lucide-react";
import { useEffect, useRef } from "react";

import { usePlazaCopy } from "../plaza-copy";

import { FORTUNE_COPY_KEYS } from "./plaza-avatar-catalog";

export interface PlazaFortuneModalCardProps {
  readonly open: boolean;
  readonly fortuneIndex: number;
  readonly onRedraw: () => void;
  readonly onShareToChat: () => void;
  readonly onClose: () => void;
}

const BTN =
  "inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-lg border border-line-strong bg-canvas px-3 text-xs font-medium text-fg hover:bg-card focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

export function PlazaFortuneModalCard({
  open,
  fortuneIndex,
  onRedraw,
  onShareToChat,
  onClose,
}: PlazaFortuneModalCardProps) {
  const { pc } = usePlazaCopy();
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return undefined;
    closeRef.current?.focus({ preventScroll: true });
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.isComposing) {
        event.stopPropagation();
        onClose();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const key = FORTUNE_COPY_KEYS[fortuneIndex % FORTUNE_COPY_KEYS.length];

  return (
    <div
      role="group"
      aria-label={pc("fortune.title")}
      data-testid="plaza-fortune-card"
      className="absolute inset-x-3 bottom-3 z-20 mx-auto max-w-md rounded-xl border border-accent bg-raised p-3.5 shadow-[var(--elevation-2)] [word-break:keep-all]"
    >
      <div className="flex items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 text-sm font-semibold text-fg">
          <Dices className="size-4 shrink-0 text-accent" aria-hidden="true" />
          <span>{pc("fortune.title")}</span>
        </p>
        <button
          ref={closeRef}
          type="button"
          aria-label={pc("fortune.close")}
          onClick={onClose}
          className="inline-flex size-11 items-center justify-center rounded-lg text-fg-2 hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
        >
          <X className="size-4" aria-hidden="true" />
        </button>
      </div>
      <p className="mt-2 text-sm leading-6 text-fg-2">{pc(key)}</p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button type="button" onClick={onRedraw} className={BTN}>
          {pc("fortune.drawAgain")}
        </button>
        <button type="button" onClick={onShareToChat} className={BTN}>
          {pc("fortune.toChat")}
        </button>
      </div>
    </div>
  );
}
