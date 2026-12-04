import { LibraryBig, ListFilter, PackageSearch, Search, SearchX, X } from "lucide-react";
import { useId } from "react";

import { buttonClass } from "@/shared/components/ui/button-utils";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import Link from "@/shared/navigation/router-link";

const ESSENTIALS_HREF = "/studio/assets?view=essentials";

interface MarketBrowseEmptyStateProps {
  readonly keyword?: string;
  readonly filterCount: number;
  readonly onEditKeyword: () => void;
  readonly onClearKeyword: () => void;
  readonly onShowFilters: () => void;
}

/** 빈 목록에서 검색어나 조건은 사용자가 고른 경우에만 바꾼다. */
export function MarketBrowseEmptyState({
  keyword,
  filterCount,
  onEditKeyword,
  onClearKeyword,
  onShowFilters,
}: MarketBrowseEmptyStateProps) {
  const t = useBilingual("MarketBrowsePage");
  const titleId = useId();
  const filtered = filterCount > 0;
  const Icon = keyword ? SearchX : filtered ? ListFilter : PackageSearch;
  const title = keyword
    ? t(`“${keyword}” 검색 결과가 없어요`, `No results for “${keyword}”`)
    : filtered
      ? t("선택한 조건에 맞는 소재가 없어요", "No materials match these filters")
      : t("공개 마켓에 표시할 소재가 없어요", "No public market materials to show");
  const description = keyword
    ? filtered
      ? t("검색어를 바꿔도 사용권 등 선택한 조건은 그대로 남아요.", "Changing your keyword keeps your license and other filters.")
      : t("더 짧은 단어나 비슷한 표현으로 다시 찾아보세요.", "Try a shorter keyword or a similar term.")
    : filtered
      ? t("필터를 열어 꼭 필요한 조건은 두고, 나머지만 바꿔 보세요.", "Open filters to keep the conditions you need and adjust the others.")
      : t("별도 기본 소재 목록에서 파일과 사용 조건을 확인할 수 있어요.", "Check files and usage terms in the separate built-in library.");
  const tap = "min-h-11 rounded-[8px] text-center [word-break:keep-all]";
  const recovery = buttonClass({ variant: "solid", size: "sm", className: tap });
  const secondary = buttonClass({ variant: "outline", size: "sm", className: tap });

  return (
    <section
      data-market-empty=""
      aria-labelledby={titleId}
      className="mt-6 grid gap-3 rounded-2xl border border-line bg-panel px-5 py-6 sm:grid-cols-[auto_minmax(0,1fr)] sm:gap-x-4 sm:px-7"
    >
      <div className="grid size-11 place-items-center rounded-xl bg-raised text-fg-2">
        <Icon className="size-5" aria-hidden="true" />
      </div>
      <div className="min-w-0">
        <div aria-live="polite">
          <h2 id={titleId} className="text-base font-semibold text-fg [overflow-wrap:anywhere] [word-break:keep-all]">{title}</h2>
          <p className="mt-1 text-sm leading-relaxed text-fg-2 [word-break:keep-all]">{description}</p>
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          {keyword ? (
            <>
              <button type="button" onClick={onEditKeyword} className={recovery}>
                <Search className="mr-1.5 size-4 shrink-0" aria-hidden="true" />
                {t("검색어 바꾸기", "Edit keyword")}
              </button>
              <button type="button" onClick={onClearKeyword} className={secondary}>
                <X className="mr-1.5 size-4 shrink-0" aria-hidden="true" />
                {t("검색어만 지우기", "Clear keyword only")}
              </button>
            </>
          ) : null}
          {filtered ? (
            <button type="button" onClick={onShowFilters} className={keyword ? secondary : recovery}>
              <ListFilter className="mr-1.5 size-4 shrink-0" aria-hidden="true" />
              {t("조건 확인하기", "Review filters")}
            </button>
          ) : null}
          <Link href={ESSENTIALS_HREF} className={keyword || filtered ? secondary : recovery}>
            <LibraryBig className="mr-1.5 size-4 shrink-0" aria-hidden="true" />
            {t("기본 무료 소재 보기", "Browse built-in free materials")}
          </Link>
        </div>
      </div>
    </section>
  );
}
