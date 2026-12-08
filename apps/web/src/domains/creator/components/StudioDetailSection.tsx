import { ChevronDown } from "lucide-react";
import { useId, useState, type ReactNode } from "react";

import { cn } from "@/shared/lib/utils";

interface StudioDetailSectionProps {
  readonly title: string;
  readonly icon?: ReactNode;
  readonly summary?: ReactNode;
  readonly children: ReactNode;
  readonly defaultOpen?: boolean;
  readonly className?: string;
}

/** 상세 조작은 접어도 마운트 상태를 유지해 입력과 진행 중 작업을 보존한다. */
export function StudioDetailSection({
  title,
  icon,
  summary,
  children,
  defaultOpen = false,
  className,
}: StudioDetailSectionProps) {
  const id = useId();
  const [open, setOpen] = useState(defaultOpen);
  return (
    <details
      open={open}
      onToggle={(event) => setOpen(event.currentTarget.open)}
      className={cn("min-w-0 border-t border-line [word-break:keep-all]", className)}
    >
      <summary
        aria-controls={id}
        className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-lg py-2 text-sm font-semibold text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [&::-webkit-details-marker]:hidden"
      >
        {icon ? <span aria-hidden="true" className="shrink-0 text-fg-2">{icon}</span> : null}
        <span className="min-w-0 flex-1">{title}</span>
        {summary !== undefined && summary !== null ? <span className="text-xs font-normal tabular-nums text-fg-2">{summary}</span> : null}
        <ChevronDown
          size={16}
          aria-hidden="true"
          className={cn("shrink-0 transition-transform motion-reduce:transition-none", open && "rotate-180")}
        />
      </summary>
      <div id={id} className="min-w-0 space-y-3 pb-3 pt-1">{children}</div>
    </details>
  );
}
