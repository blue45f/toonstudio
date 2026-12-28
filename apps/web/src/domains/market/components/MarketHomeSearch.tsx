import { Clock3, Search, X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";

import { useMarketSearchHistory } from "../hooks/use-market-search-history";
import { extractMarketInlineOperators } from "../models/market-search-operators";

import {
  CREATOR_MARKETPLACE_RESOURCE_QUERY_SEARCH_MAX_CHARACTERS,
  CreatorMarketplaceResourceSearchQuerySchema,
} from "@/shared/lib/creator-marketplace-resource-contract";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";
import Link from "@/shared/navigation/router-link";
import "./market-home-search.css";

const SEARCH_IDEAS: readonly (readonly [string, string])[] = [
  ["학교 배경", "school background"],
  ["펜선", "ink line"],
  ["말풍선", "balloon"],
  ["3D 소품", "3D prop"],
];

/**
 * 돋보기 한 칸. 쉬는 동안은 입력칸만 있고, 눌러 비어 있으면
 * 최근 검색과 검색 시작점이 칸 바로 아래에 펼쳐진다.
 */
export function MarketHomeSearch({
  className,
  queryValue,
  onQueryChange,
  commercialOnly,
}: {
  readonly className?: string;
  readonly queryValue?: string;
  readonly onQueryChange?: (query: string) => void;
  readonly commercialOnly?: boolean;
} = {}) {
  const [localQuery, setLocalQuery] = useState("");
  const query = queryValue ?? localQuery;
  const setQuery = onQueryChange ?? setLocalQuery;
  const composing = useRef(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const [invalid, setInvalid] = useState(false);
  const [open, setOpen] = useState(false);
  const errorId = useId();
  const ideasId = useId();
  const bt = useBilingual("MarketHomeSearch");
  const location = useLocation();
  const navigate = useNavigate();
  const { recentSearches, recordRecentSearch, removeRecentSearch } = useMarketSearchHistory();
  const urlParams = new URLSearchParams(location.search);
  const isCommercialOnly =
    commercialOnly ??
    (urlParams.get("rights") === "commercial" || urlParams.get("commercial") === "true");
  const browseHrefForTerm = (term: string): string => {
    const params = new URLSearchParams({ q: term });
    if (isCommercialOnly) params.set("commercial", "true");
    return `/market/browse?${params.toString()}`;
  };
  const showIdeas = open && query.trim() === "";
  const rootRef = useRef<HTMLDivElement>(null);

  // 시작점이 펼쳐진 동안 초점이나 손끝이 칸 밖으로 나가면 접는다.
  useEffect(() => {
    if (!open) return;
    const close = (event: Event) => {
      if (!rootRef.current?.contains(event.target as Node | null)) setOpen(false);
    };
    document.addEventListener("focusin", close);
    document.addEventListener("pointerdown", close);
    return () => {
      document.removeEventListener("focusin", close);
      document.removeEventListener("pointerdown", close);
    };
  }, [open]);

  return (
    <div ref={rootRef} className={cn("market-home-search", className)}>
      <form
        role="search"
        aria-label={bt("소재 마켓 통합 검색", "Search the material market")}
        className="market-home-search__form"
        onSubmit={(event) => {
          event.preventDefault();
          if (composing.current) return;
          const inline = extractMarketInlineOperators(query);
          if (inline.hasInlineOperators) {
            const cleanParsed = CreatorMarketplaceResourceSearchQuerySchema.safeParse(inline.cleanSearch);
            setInvalid(!cleanParsed.success);
            if (!cleanParsed.success) return;
            const nextParams = new URLSearchParams();
            if (cleanParsed.data) {
              nextParams.set("q", cleanParsed.data);
              recordRecentSearch(cleanParsed.data);
            }
            for (const [key, val] of Object.entries(inline.patch)) {
              if (val) nextParams.set(key, val);
            }
            if (isCommercialOnly && !nextParams.has("commercial")) {
              nextParams.set("commercial", "true");
            }
            const qs = nextParams.toString();
            navigate(`/market/browse${qs ? `?${qs}` : ""}`);
            return;
          }
          const parsed = CreatorMarketplaceResourceSearchQuerySchema.safeParse(query);
          setInvalid(!parsed.success);
          if (parsed.success) {
            const nextParams = new URLSearchParams();
            if (parsed.data) {
              recordRecentSearch(parsed.data);
              nextParams.set("q", parsed.data);
            }
            if (isCommercialOnly) nextParams.set("commercial", "true");
            const qs = nextParams.toString();
            navigate(`/market/browse${qs ? `?${qs}` : ""}`);
          }
        }}
      >
        {query ? (
          <button type="submit" className="market-home-search__go" aria-label={bt("검색", "Search")}>
            <Search size={20} aria-hidden="true" />
          </button>
        ) : <span className="market-home-search__mark" aria-hidden="true"><Search size={20} /></span>}
        <input
          ref={inputRef}
          type="search"
          aria-label={bt("찾고 싶은 소재", "Find materials")}
          value={query}
          placeholder={bt("학교 배경 · G펜", "classroom · G-pen")}
          maxLength={CREATOR_MARKETPLACE_RESOURCE_QUERY_SEARCH_MAX_CHARACTERS}
          aria-invalid={invalid || undefined}
          aria-describedby={invalid ? errorId : undefined}
          onFocus={() => setOpen(true)}
          onChange={(event) => {
            setQuery(event.target.value);
            setInvalid(false);
          }}
          onCompositionStart={() => {
            composing.current = true;
          }}
          onCompositionEnd={() => {
            composing.current = false;
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter" && event.nativeEvent.isComposing) event.preventDefault();
            if (event.key === "Escape") setOpen(false);
          }}
          className="market-home-search__input"
        />
        {query ? (
          <button
            type="button"
            aria-label={bt("검색어 지우기", "Clear search")}
            className="market-home-search__clear"
            onClick={() => {
              setQuery("");
              setInvalid(false);
              inputRef.current?.focus({ preventScroll: true });
            }}
          >
            <X size={18} aria-hidden="true" />
          </button>
        ) : null}
      </form>

      {invalid ? (
        <p role="alert" id={errorId} className="market-home-search__error">
          {bt("검색어 길이나 문자를 확인해 주세요", "Check the length and characters")}
        </p>
      ) : null}

      {showIdeas ? (
        <div id={ideasId} className="market-home-search__ideas">
          {recentSearches.length > 0 ? (
            <ul data-testid="market-home-recent-searches" aria-label={bt("최근 검색", "Recent searches")}>
              {recentSearches.slice(0, 4).map((term) => (
                <li key={`recent-${term}`} className="market-home-search__idea">
                  <Clock3 size={16} aria-hidden="true" />
                  <Link href={browseHrefForTerm(term)}>{term}</Link>
                  <button
                    type="button"
                    aria-label={bt(`최근 검색어 ${term} 삭제`, `Remove recent search ${term}`)}
                    onClick={() => removeRecentSearch(term)}
                  >
                    <X size={16} aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
          <nav aria-label={bt("소재 검색 시작점", "Material search ideas")}>
            <ul>
              {SEARCH_IDEAS.map(([ko, en]) => (
                <li key={ko} className="market-home-search__idea">
                  <Search size={16} aria-hidden="true" />
                  <Link href={browseHrefForTerm(bt(ko, en))}>{bt(ko, en)}</Link>
                </li>
              ))}
            </ul>
          </nav>
        </div>
      ) : null}
    </div>
  );
}
