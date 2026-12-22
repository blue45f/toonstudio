import type { LucideIcon } from "lucide-react";
import type { ReactElement, ReactNode } from "react";

import { cn } from "@/shared/lib/utils";

import { STUDIO_EASE, STUDIO_FOCUS_RING } from "../studio-panel-ui";

/** 지시 묶음 안에 놓는 컷 카드 하나의 모양. */
export const DIRECTION_CARD_CLASS = "rounded border border-line bg-panel/80 p-1.5";

/** 연출 지시 탭 하나: 제목, 대본에 넣을 한 줄과 넣기 버튼, 컷별 카드. */
export function StudioAssistDirectionSection({
  icon: Icon,
  title,
  linePrefix,
  summary,
  threeColumns = false,
  onAppend,
  children,
}: {
  readonly icon: LucideIcon;
  readonly title: string;
  readonly linePrefix: string;
  readonly summary: string;
  readonly threeColumns?: boolean;
  readonly onAppend: (line: string) => void;
  readonly children: ReactNode;
}): ReactElement {
  return (
    <div className="flex flex-col gap-1.5 rounded border border-line bg-card/40 p-2 text-xs [word-break:keep-all]">
      <div className="flex items-center justify-between gap-2">
        <span className="font-semibold text-fg">
          <Icon className="mr-1 inline size-3 text-accent" aria-hidden="true" />
          {title}
        </span>
        <button
          type="button"
          onClick={() => onAppend(`[${linePrefix}] ${summary}`)}
          className={cn(
            "inline-flex min-h-11 shrink-0 items-center rounded border border-line bg-panel px-2 text-xs font-medium text-fg-2 hover:text-fg",
            STUDIO_EASE,
            STUDIO_FOCUS_RING,
          )}
        >
          콘티 지시문에 추가
        </button>
      </div>
      <p className="text-fg-2">{summary}</p>
      <div className={cn("grid grid-cols-1 gap-1", threeColumns ? "sm:grid-cols-3" : "sm:grid-cols-2")}>
        {children}
      </div>
    </div>
  );
}
