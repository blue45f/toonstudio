import { Clock3, Database } from "lucide-react";

import { compactNumber, platformColor, platformName, relativeTime } from "./search-explorer-utils";

import type { usePaginatedSearch } from "@/platform/use-paginated-search";
import { useT } from "@/shared/lib/i18n";

type SearchCatalog = NonNullable<NonNullable<ReturnType<typeof usePaginatedSearch>["data"]>["catalog"]>;

/** 결과 곁의 참고 수치: 색인 크기, 갱신 시각, 사이트별 개수. */
export function SearchCatalogStats({ catalog, className }: { readonly catalog: SearchCatalog; readonly className?: string }) {
  const t = useT();
  const filtered = catalog.filteredPlatformCoverage.slice(0, 4);
  const coverage = filtered.length ? filtered : catalog.platformCoverage.slice(0, 5);
  return (
    <div className={className}>
      <div data-search-catalog-stats="" className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
        <div className="flex min-w-0 flex-wrap items-center gap-2 text-xs text-fg-3">
          <span className="inline-flex h-7 items-center gap-1.5 rounded-lg border border-line bg-panel/50 px-2.5">
            <Database size={13} className="text-accent" />
            {t("search.explorer.catalog.label")}{" "}
            <strong className="numeral text-fg">{compactNumber(catalog.titleCount)}</strong>
            {t("search.explorer.unit.itemSuffix")}
          </span>
          <span className="inline-flex h-7 items-center gap-1.5 rounded-lg border border-line bg-panel/50 px-2.5">
            <Clock3 size={13} className="text-fg-2" />
            {relativeTime(catalog.loadedAt, t)}
          </span>
          {catalog.titleCount === 0 && (
            <span className="inline-flex h-7 items-center rounded-lg border border-warn/40 bg-warn/10 px-2.5 text-warn">
              {t("search.explorer.catalog.empty")}
            </span>
          )}
        </div>
        <div className="flex min-w-0 flex-wrap items-center gap-1.5 text-xs text-fg-3 sm:justify-end">
          {coverage.map((entry) => (
            <span
              key={entry.id}
              className="inline-flex h-7 items-center gap-1.5 rounded-lg border border-line bg-card px-2.5"
              title={`${platformName(entry.id)} ${compactNumber(entry.count)}${t("search.explorer.unit.itemSuffix")}`}
            >
              <span className="size-1.5 rounded-full" style={{ backgroundColor: platformColor(entry.id) }} />
              {platformName(entry.id)}
              <span className="numeral text-fg">{compactNumber(entry.count)}</span>
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}
