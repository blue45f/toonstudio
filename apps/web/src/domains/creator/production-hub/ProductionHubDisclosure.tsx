import { ChevronDown } from "lucide-react";
import type { ReactNode } from "react";

export interface ProductionHubDisclosureProps {
  readonly label: string;
  readonly count?: number;
  readonly className?: string;
  readonly defaultOpen?: boolean;
  readonly children: ReactNode;
}

/**
 * 제작 허브 공통 접힘 패널.
 * 정책 설명·각주·상세 가이드를 기본 화면에서 접어 초기 시각 밀도를 낮춘다.
 * 닫힌 상태에서도 children은 DOM에 남아 접근성 탐색과 계약 검증을 유지한다.
 */
export function ProductionHubDisclosure({
  label,
  count,
  className = "mt-3",
  defaultOpen = false,
  children,
}: ProductionHubDisclosureProps) {
  return (
    <details
      open={defaultOpen || undefined}
      className={`group rounded-xl border border-line bg-panel px-3 py-0.5 [word-break:keep-all] ${className}`}
    >
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-xs font-semibold text-fg-2 outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [&::-webkit-details-marker]:hidden">
        <span className="inline-flex min-w-0 items-center gap-2">
          <span className="truncate">{label}</span>
          {typeof count === "number" ? (
            <span className="rounded-md border border-line bg-card px-1.5 py-0.5 font-mono text-xs font-semibold text-accent tabular-nums">
              {count}
            </span>
          ) : null}
        </span>
        <ChevronDown
          size={15}
          aria-hidden="true"
          className="shrink-0 text-fg-3 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none"
        />
      </summary>
      <div className="grid gap-2 border-t border-line py-3 text-xs leading-6 text-fg-2">
        {children}
      </div>
    </details>
  );
}
