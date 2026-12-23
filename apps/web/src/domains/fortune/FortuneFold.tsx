import { ChevronDown } from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "@/shared/lib/utils";

/** 상자 없이 한 줄로 접히는 자리. 덜 쓰는 입력과 긴 풀이를 여기 둔다. */
export function FortuneFold({ id, title, children, defaultOpen, className }: {
  readonly id?: string;
  readonly title: ReactNode;
  readonly children: ReactNode;
  readonly defaultOpen?: boolean;
  readonly className?: string;
}) {
  return (
    <details id={id} className={cn("group/fold text-left", className)} open={defaultOpen}>
      <summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-1.5 rounded-lg text-sm font-semibold text-fg-2 hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent [&::-webkit-details-marker]:hidden">
        {title}
        <ChevronDown size={16} aria-hidden="true" className="transition-transform group-open/fold:rotate-180 motion-reduce:transition-none" />
      </summary>
      <div className="space-y-3 pt-2">{children}</div>
    </details>
  );
}
