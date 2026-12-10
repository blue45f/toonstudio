import { useRef, type ReactNode } from "react";

import {
  prefersReducedMotion,
  siteTabId,
  siteTabPanelId,
} from "@/domains/legal/public/site-tabs";
import { UnderlineTabs } from "@/shared/components/ui/segmented";
import { cn } from "@/shared/lib/utils";

export interface LearnUnderlineTabItem<T extends string> {
  readonly id: T;
  readonly label: ReactNode;
  /** 라벨 옆에 조용한 tabular-nums 숫자로 붙는 보조 집계(예: 12, 36). */
  readonly count?: ReactNode;
}

export interface LearnUnderlineTabsProps<T extends string> {
  readonly tabs: readonly LearnUnderlineTabItem<T>[];
  readonly value: T;
  readonly onChange: (next: T) => void;
  readonly label: string;
  readonly idPrefix: string;
  readonly className?: string;
}

/**
 * 배우기 탭 — 모양·키보드·잘림 흐림은 공용 정본 `UnderlineTabs`를 쓰고,
 * 여기서는 탭·패널 id 연결과 "탭을 고르면 탭 줄이 화면 위로 올라온다"는 학습 화면 동작만 더한다.
 */
export function LearnUnderlineTabs<T extends string>({
  tabs,
  value,
  onChange,
  label,
  idPrefix,
  className,
}: LearnUnderlineTabsProps<T>) {
  const anchorRef = useRef<HTMLDivElement>(null);

  const select = (next: T) => {
    onChange(next);
    const anchor = anchorRef.current;
    if (anchor && anchor.getBoundingClientRect().top < 0 && typeof anchor.scrollIntoView === "function") {
      anchor.scrollIntoView({ block: "start", behavior: prefersReducedMotion() ? "auto" : "smooth" });
    }
  };

  return (
    <div ref={anchorRef} className={cn("mb-5 scroll-mt-24 sm:mb-7", className)}>
      <UnderlineTabs
        items={tabs.map((tab) => ({ value: tab.id, label: tab.label, count: tab.count }))}
        value={value}
        onChange={select}
        ariaLabel={label}
        getTabId={(id) => siteTabId(idPrefix, id)}
        getPanelId={(id) => siteTabPanelId(idPrefix, id)}
      />
    </div>
  );
}
