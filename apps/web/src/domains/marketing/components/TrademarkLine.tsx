import { ChevronDown } from "lucide-react";
import type { ReactElement } from "react";

import { CompetitorTrademarkDisclaimer } from "./CompetitorTrademarkDisclaimer";

export interface TrademarkLineProps {
  readonly locale: "ko" | "en";
  readonly snapshotDate: string;
}

/** 상표·비제휴·자체 평가 안내 한 줄. 누르면 전체 안내가 열린다. */
export function TrademarkLine({ locale, snapshotDate }: TrademarkLineProps): ReactElement {
  return (
    <details className="group text-sm text-fg-2">
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-1.5 break-keep focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent [&::-webkit-details-marker]:hidden">
        <span>
          {locale === "en"
            ? "Trademarks belong to their owners. No affiliation; scores are our own review."
            : "상표는 각 회사의 것이고 제휴 관계가 아닙니다. 점수는 자체 평가입니다."}
        </span>
        <ChevronDown size={16} aria-hidden="true" className="shrink-0 transition-transform group-open:rotate-180 motion-reduce:transition-none" />
      </summary>
      <CompetitorTrademarkDisclaimer locale={locale} snapshotDate={snapshotDate} className="mt-2" />
    </details>
  );
}
