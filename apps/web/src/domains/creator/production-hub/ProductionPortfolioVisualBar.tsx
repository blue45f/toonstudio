import { AlertTriangle, CheckCircle2, Library } from "lucide-react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import type { PortfolioHealthFilter } from "./production-landing-csv";

interface SeriesFilterProps {
  readonly totalCount: number;
  readonly attentionCount: number;
  readonly filter: PortfolioHealthFilter;
  readonly onSelect: (filter: PortfolioHealthFilter) => void;
}

/** 막대의 두 구간과 선택 버튼은 같은 작품 수를 사용한다. 한 작품은 한 구간에만 들어간다. */
export function ProductionPortfolioVisualBar({ totalCount, attentionCount, filter, onSelect }: SeriesFilterProps) {
  const bt = useBilingual("ProductionPortfolioVisualBar");
  const total = Math.max(0, totalCount);
  const attention = Math.min(total, Math.max(0, attentionCount));
  const rest = total - attention;
  const categories = [
    { id: "all", name: bt("전체 작품", "All series"), icon: Library, count: total },
    { id: "risk", name: bt("확인 필요", "Needs attention"), icon: AlertTriangle, count: attention },
    { id: "healthy", name: bt("경고 없음", "No alerts"), icon: CheckCircle2, count: rest },
  ] as const;
  return (
    <div
      data-testid="production-portfolio-visual-bar"
      className="series-filters"
      role="group"
      aria-label={bt("작품 상태로 보기", "Filter series by status")}
    >
      <div className="series-filters__choices">
        {categories.map(({ id, name, icon: Icon, count }) => (
          <button key={id} type="button" aria-pressed={filter === id} data-health={id} onClick={() => onSelect(id)}>
            <Icon size={17} aria-hidden="true" />
            <span>{name}</span>
            <strong>{count}</strong>
          </button>
        ))}
      </div>
      {total > 0 ? (
        <div className="series-filters__bar" aria-hidden="true">
          <span data-health="risk" style={{ flexGrow: attention }} />
          <span data-health="healthy" style={{ flexGrow: rest }} />
        </div>
      ) : null}
    </div>
  );
}
