import { Clock3, X } from "lucide-react";

import { useT } from "@/shared/lib/i18n";
import { useApp } from "@/shared/lib/store";

/** 최근 검색어. 누르면 다시 찾고, 하나씩 또는 한꺼번에 지운다. */
export function SearchRecentQueries({ onPick }: { readonly onPick: (query: string) => void }) {
  const t = useT();
  const recentSearches = useApp((s) => s.recentSearches);
  const removeRecentSearch = useApp((s) => s.removeRecentSearch);
  const clearRecentSearches = useApp((s) => s.clearRecentSearches);
  if (recentSearches.length === 0) return null;
  return (
    <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-line pt-3">
      <span className="inline-flex items-center gap-1 text-xs font-medium text-fg-3">
        <Clock3 size={13} aria-hidden="true" />
        {t("search.explorer.recent")}
      </span>
      {recentSearches.map((entry) => (
        <span
          key={entry}
          className="group inline-flex items-center overflow-hidden rounded-full border border-line bg-card text-xs text-fg-2 transition-colors hover:border-line-strong"
        >
          <button
            type="button"
            onClick={() => onPick(entry)}
            className="inline-flex min-h-11 items-center px-3 py-1 font-medium transition-colors hover:text-fg"
          >
            {entry}
          </button>
          <button
            type="button"
            onClick={() => removeRecentSearch(entry)}
            aria-label={t("search.explorer.recent.delete").replace("{query}", `"${entry}"`)}
            className="grid min-h-11 min-w-11 place-items-center text-fg-3 transition-colors hover:text-bad"
          >
            <X size={12} />
          </button>
        </span>
      ))}
      <button
        type="button"
        onClick={clearRecentSearches}
        className="ml-0.5 inline-flex min-h-11 items-center rounded-full px-2.5 py-1 text-xs text-fg-3 underline-offset-2 transition-colors hover:text-fg hover:underline"
      >
        {t("search.explorer.recent.clearAll")}
      </button>
    </div>
  );
}
