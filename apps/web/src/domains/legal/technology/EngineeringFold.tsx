import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

import { SiteDisclosure } from "../public/site-disclosure";

import { cx } from "@/shared/lib/cx";

export interface EngineeringFoldProps {
  /** 주소의 #앵커. 이 앵커로 들어오면 쪽 틀이 접기를 펼쳐 준다. */
  readonly id?: string;
  readonly titleId: string;
  readonly title: ReactNode;
  /** 안에 든 개수나 상태 하나. 접혀 있어도 보인다. */
  readonly badge?: ReactNode;
  readonly icon?: LucideIcon;
  readonly level?: 2 | 3 | 4;
  readonly as?: "section" | "article" | "li";
  /** 검색·거르기로 찾아온 항목은 펼친 채로 둔다. */
  readonly open?: boolean;
  /** 다른 접기 안에 든 줄. 상자를 겹치지 않고 가는 줄로만 나눈다. */
  readonly nested?: boolean;
  readonly children: ReactNode;
  readonly className?: string;
  readonly bodyClassName?: string;
}

/** 긴 문서의 한 토막: 접혀 있을 때는 이름과 개수만, 펼치면 본문. */
export function EngineeringFold({
  id, titleId, title, badge, icon, level = 2, as: Shell = "section", open = false, nested = false, children, className, bodyClassName,
}: EngineeringFoldProps) {
  const Heading = `h${level}` as const;
  return (
    <Shell id={id} aria-labelledby={titleId} className={cx("min-w-0 scroll-mt-32", className)}>
      <SiteDisclosure
        key={open ? "open" : "closed"}
        title={<Heading id={titleId} className="m-0 text-base font-bold leading-snug text-fg [font-family:inherit]">{title}</Heading>}
        icon={icon}
        badge={typeof badge === "number" || typeof badge === "string" ? <span className="shrink-0 text-sm font-bold tabular-nums text-fg-3">{badge}</span> : badge}
        defaultOpen={open}
        className={nested ? "rounded-none border-0 border-b border-line bg-transparent" : undefined}
        bodyClassName={cx("min-w-0", nested && "border-t-0 px-0 pt-1 sm:px-0", bodyClassName)}
      >
        {children}
      </SiteDisclosure>
    </Shell>
  );
}
