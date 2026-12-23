import { Search, X } from "lucide-react";
import { useRef, type ReactNode } from "react";
import { useT } from "@/shared/lib/i18n";
import { buttonClass } from "./ui/button-utils";

export function SearchExplorerQueryField({ query, onInputChange, onQueryChange, onReload, trailing }: {
  readonly query: string;
  readonly onInputChange: (query: string) => void;
  readonly onQueryChange: (query: string) => void;
  /** 새로고침을 칸 밖(더보기)에 둔 화면은 비운다. */
  readonly onReload?: () => void;
  /** 검색 칸 곁의 단추 하나(필터). */
  readonly trailing?: ReactNode;
}) {
  const t = useT();
  const queryInputRef = useRef<HTMLInputElement>(null);
  return (<div data-search-query-field="" className="flex items-center gap-2">
          <label htmlFor="search-explorer-query" className="sr-only">
            {t("search.explorer.search.label")}
          </label>
          <div className="flex min-w-0 flex-1 items-center gap-2 rounded-xl border border-line bg-raised/60 px-3 py-2 transition-colors focus-within:border-accent/50 focus-within:bg-panel/90">
            <Search size={18} className="text-fg-3" />
            <input
              ref={queryInputRef}
              id="search-explorer-query"
              onKeyDown={(event) => {
                if (event.key === "Escape" && query && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  onQueryChange("");
                }
              }}
              type="search"
              value={query}
              onChange={(event) => onInputChange(event.target.value)}
              className="min-w-0 flex-1 bg-transparent text-sm text-fg outline-none placeholder:text-fg-3"
              placeholder={t("search.explorer.search.placeholder")}
            />
            {query && (
              <button
                type="button"
                onClick={() => {
                  onQueryChange("");
                  queryInputRef.current?.focus({ preventScroll: true });
                }}
                className="grid min-h-11 min-w-11 place-items-center rounded-md text-fg-3 transition-colors hover:bg-raised hover:text-fg"
                aria-label={t("search.explorer.search.clear")}
              >
                <X size={16} />
              </button>
            )}
            {query && onReload ? (
              <button
                type="button"
                className={buttonClass({ size: "icon", variant: "quiet" })} style={{ minInlineSize: "2.75rem" }}
                onClick={onReload}
                aria-label={t("search.explorer.search.reload")}
              >
                <Search size={14} />
              </button>
            ) : null}
          </div>
          {trailing}
  </div>);
}
