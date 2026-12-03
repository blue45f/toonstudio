import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

import Link from "@/shared/navigation/router-link";
import { cn } from "@/shared/lib/utils";
import { buttonClass } from "./ui/button-utils";

export interface ActionableEmptyStateAction {
  readonly href: string;
  readonly label: string;
}

/**
 * 예전 빈 상태 일러스트 키. 생성형 그림을 걷으면서 그림은 더 그리지 않는다.
 * 호출처(약 40곳)의 `art` 지정이 깨지지 않도록 타입만 남긴다.
 */
export type ActionableEmptyStateArt = "search" | "library" | "notifications" | "generic";

/** 빈 상태 일러스트 지정 — 지금은 그리지 않는다(호환용). */
export type ActionableEmptyStateArtOption = ActionableEmptyStateArt | "none";

export function ActionableEmptyState({
  icon: Icon,
  title,
  description,
  primary,
  secondary,
  sample,
  children,
  className,
  art: _art,
}: {
  readonly icon: LucideIcon;
  readonly title: string;
  readonly description: string;
  readonly primary: ActionableEmptyStateAction;
  readonly secondary?: ActionableEmptyStateAction;
  readonly sample?: ActionableEmptyStateAction;
  readonly children?: ReactNode;
  readonly className?: string;
  /** 호환용. 빈 상태는 그림 없이 제목·설명·다음 행동 단추로만 보여 준다. */
  readonly art?: ActionableEmptyStateArtOption;
}) {
  return (
    <section
      data-slot="empty-state"
      data-actionable-empty-state="true"
      className={cn(
        "rounded-2xl border border-line bg-panel p-6 text-left sm:p-8",
        className,
      )}
    >
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
        <span className="grid size-11 shrink-0 place-items-center rounded-lg border border-line text-fg-2">
          <Icon size={21} aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-lg font-bold text-fg">{title}</h2>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-fg-2">{description}</p>
          {children ? <div className="mt-4">{children}</div> : null}
          <div className="mt-5 flex flex-wrap gap-2">
            <Link href={primary.href} className={buttonClass({ size: "sm", className: "min-h-11" })}>{primary.label}</Link>
            {secondary ? <Link href={secondary.href} className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11" })}>{secondary.label}</Link> : null}
            {sample ? <Link href={sample.href} className={buttonClass({ variant: "ghost", size: "sm", className: "min-h-11" })}>{sample.label}</Link> : null}
          </div>
        </div>
      </div>
    </section>
  );
}

export default ActionableEmptyState;
