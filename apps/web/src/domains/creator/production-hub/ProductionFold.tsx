import { ChevronDown, type LucideIcon } from "lucide-react";
import { Suspense, useState, type ReactNode } from "react";

import { cn } from "@/shared/lib/utils";

/**
 * 한 줄 접기. 처음 열 때 안을 그리고, 그 뒤에는 접어도 그대로 둔다(적던 내용이 사라지지 않는다).
 * 여러 개를 붙여 놓으면 줄로 나뉜 목록처럼 보인다.
 */
export function ProductionFold({ label, icon: Icon, count, note, testId, id, defaultOpen = false, openSignal, className, children }: {
  readonly label: string;
  readonly icon?: LucideIcon;
  readonly count?: number;
  /** 접힌 채로도 알아야 하는 짧은 값(경고 수 등). */
  readonly note?: ReactNode;
  readonly testId?: string;
  readonly id?: string;
  readonly defaultOpen?: boolean;
  /** 값이 바뀌면 접기를 연다. 쪽지나 주소가 안쪽 자리를 가리킬 때 쓴다. */
  readonly openSignal?: string | number | null;
  readonly className?: string;
  readonly children: ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const [visited, setVisited] = useState(defaultOpen);
  const [signal, setSignal] = useState(openSignal);
  if (openSignal !== signal) {
    setSignal(openSignal);
    if (openSignal !== null && openSignal !== undefined) {
      setOpen(true);
      setVisited(true);
    }
  }
  const change = (next: boolean) => {
    setOpen(next);
    if (next) setVisited(true);
  };
  return (
    <details
      id={id}
      tabIndex={id ? -1 : undefined}
      data-testid={testId}
      data-production-fold=""
      open={open}
      onToggle={(event) => {
        if (event.target !== event.currentTarget) return;
        change(event.currentTarget.open);
      }}
      className={cn("min-w-0 border-b border-line", className)}
    >
      <summary
        onClick={(event) => {
          event.preventDefault();
          change(!open);
        }}
        className="flex min-h-12 cursor-pointer list-none items-center gap-3 rounded-lg px-1 text-sm font-semibold text-fg outline-none hover:bg-raised focus-visible:ring-2 focus-visible:ring-accent [&::-webkit-details-marker]:hidden"
      >
        {Icon ? <Icon className="size-5 shrink-0 text-fg-2" aria-hidden="true" /> : null}
        <span className="min-w-0 flex-1 truncate">{label}</span>
        {note}
        {count === undefined ? null : <span className="tabular-nums text-fg-3">{count}</span>}
        <ChevronDown className={cn("size-4 shrink-0 text-fg-3 transition-transform motion-reduce:transition-none", open && "rotate-180")} aria-hidden="true" />
      </summary>
      {visited ? <div className="min-w-0 pb-5 pt-2"><Suspense fallback={<div className="h-24 rounded-xl bg-raised" role="status" />}>{children}</Suspense></div> : null}
    </details>
  );
}
