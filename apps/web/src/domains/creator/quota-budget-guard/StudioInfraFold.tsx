import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

import { SiteDisclosure } from "@/domains/legal/public/site-disclosure";

export interface StudioInfraFoldProps {
  readonly title: string;
  readonly icon: LucideIcon;
  readonly count?: number;
  readonly testId?: string;
  readonly children: ReactNode;
}

/** 구성도 아래의 긴 자료 한 토막. 접혀 있을 때는 이름과 개수만 보인다. */
export function StudioInfraFold({ title, icon, count, testId, children }: StudioInfraFoldProps) {
  return (
    <section className="min-w-0" data-testid={testId}>
      <SiteDisclosure
        icon={icon}
        title={<h2 className="m-0 text-base font-bold leading-snug text-fg">{title}</h2>}
        badge={count === undefined ? undefined : <span className="shrink-0 text-sm font-bold tabular-nums text-fg-3">{count}</span>}
        bodyClassName="grid min-w-0 gap-4"
      >
        {children}
      </SiteDisclosure>
    </section>
  );
}
