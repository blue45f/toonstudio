import { RotateCcw, Share2 } from "lucide-react";
import type { ReactNode, RefObject } from "react";

import { cn } from "@/shared/lib/utils";

/** 결과 공용 동작 — 공유·저장과 다시 보기. 낭독처럼 결과마다 다른 단추는 children으로 붙인다. */
export function FortuneResultActions({ onOpenShare, onReset, shareTriggerRef, tx, className, children }: {
  readonly onOpenShare: () => void;
  readonly onReset: () => void;
  readonly shareTriggerRef: RefObject<HTMLButtonElement | null>;
  readonly tx: (source: string) => string;
  readonly className?: string;
  readonly children?: ReactNode;
}) {
  return (
    <div className={cn("flex flex-wrap items-center gap-2", className)}>
      <button
        ref={shareTriggerRef}
        type="button"
        onClick={onOpenShare}
        className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-line px-4 text-sm font-semibold text-fg transition-colors hover:bg-card"
      >
        <Share2 aria-hidden="true" className="h-4 w-4" /> {tx("공유·저장")}
      </button>
      <button
        type="button"
        onClick={onReset}
        className="inline-flex min-h-11 items-center gap-1.5 rounded-full px-3 text-sm font-semibold text-fg-2 transition-colors hover:bg-card hover:text-fg"
      >
        <RotateCcw aria-hidden="true" className="h-4 w-4" /> {tx("다시 보기")}
      </button>
      {children}
    </div>
  );
}
