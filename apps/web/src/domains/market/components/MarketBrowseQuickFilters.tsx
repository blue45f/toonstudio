import { Check, Plus, ShieldCheck, X } from "lucide-react";

import type { MarketBrowseQueryValues } from "../models/market-query";
import type { MarketDisplaySortMode } from "../models/market-similar-resources";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

interface Props {
  readonly query: MarketBrowseQueryValues;
  readonly displaySort: MarketDisplaySortMode;
  readonly onChange: (patch: Record<string, string | null>) => void;
}

/** 서버 필터의 같은 두 키만 사용한다. 무료 여부로 상업 권한을 추론하지 않는다. */
export function MarketBrowseQuickFilters({ query, displaySort, onChange }: Props) {
  const t = useBilingual("MarketBrowsePage");
  const choices = [
    {
      key: "commercial",
      value: "true",
      selected: query.commercial === true,
      label: t("상업 이용 가능만", "Commercial use only"),
      testId: "market-browse-commercial-only-toggle",
    },
    {
      key: "containsAi",
      value: "false",
      selected: query.containsAi === false,
      label: t("AI 미포함 공개", "Disclosed as AI-free"),
      testId: "market-browse-no-ai-toggle",
    },
  ] as const;

  return (
    <div role="group" className="market-quick-terms" aria-label={t("이용 조건 빠른 선택", "Quick usage filters")}>
      {choices.map(({ key, value, selected, label, testId }) => {
        const Icon = selected ? Check : key === "commercial" ? ShieldCheck : Plus;
        return (
          <button
            key={key}
            type="button"
            data-testid={testId}
            aria-pressed={selected}
            className="inline-flex min-h-11 items-center gap-1.5 [word-break:keep-all]"
            onClick={() => onChange({ [key]: selected ? null : value })}
          >
            <Icon size={15} aria-hidden="true" className="shrink-0" />
            <span>{label}</span>
          </button>
        );
      })}
      {displaySort !== "server" && (
        <button
          type="button"
          className="inline-flex min-h-11 items-center gap-1.5 [word-break:keep-all]"
          onClick={() => onChange({ displaySort: null })}
        >
          <span>{t("보조 정렬 해제", "Clear secondary sort")}</span>
          <X size={15} aria-hidden="true" className="shrink-0" />
        </button>
      )}
    </div>
  );
}
