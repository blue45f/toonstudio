import { ChevronDown, LayoutGrid } from "lucide-react";

import { genreArt } from "@/shared/lib/genre-art";
import { useT } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { PictureGrid, PictureTile } from "./scene/PictureTile";
import { SearchRecentQueries } from "./search-explorer-recent";
import type { EmptyQuerySuggestions } from "./search-explorer-suggestions";
import { SearchEmptyQuerySuggestionsPanel, type SearchSuggestionsState } from "./search-explorer-suggestions-panel";
import { buttonClass } from "./ui/button-utils";

/** 처음에 그림으로 고르는 장르 수. */
const PICTURE_COUNT = 4;

/** 찾기 전 첫 화면: 장르 그림 네 칸. 검색어 추천과 전체 목록은 접어 둔다. */
export function SearchStart({ suggestions, suggestionsState, onPickTerm, onPickGenre, onBrowseAll, onRetry }: {
  readonly suggestions: EmptyQuerySuggestions;
  readonly suggestionsState: SearchSuggestionsState;
  readonly onPickTerm: (term: string) => void;
  readonly onPickGenre: (genre: string) => void;
  readonly onBrowseAll: () => void;
  readonly onRetry: () => void;
}) {
  const t = useT();
  const bt = useBilingual("SearchStart");
  const pictured = suggestions.genreTags.filter((genre) => genreArt(genre)).slice(0, PICTURE_COUNT);
  const rest = suggestions.genreTags.filter((genre) => !pictured.includes(genre));
  return (
    <div data-search-start="">
      <PictureGrid label={t("search.explorer.facet.genre")} className="grid-cols-2! lg:grid-cols-4!">
        {pictured.map((genre) => (
          <PictureTile
            key={genre}
            label={genre}
            description={t("search.explorer.suggestions.genreFilter").replace("{genre}", genre)}
            art={<img src={genreArt(genre)} alt="" width={480} height={480} decoding="async" />}
            onSelect={() => onPickGenre(genre)}
          />
        ))}
      </PictureGrid>
      <details className="mt-6">
        <summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-1.5 rounded-md text-sm font-bold text-fg-2 hover:text-fg focus-visible:outline-2 focus-visible:outline-accent [&::-webkit-details-marker]:hidden">
          {bt("추천·최근 검색", "Suggested and recent")}
          <ChevronDown size={16} aria-hidden="true" />
        </summary>
        <button type="button" onClick={onBrowseAll} className={buttonClass({ size: "sm", variant: "outline", className: "mt-2 min-h-11 gap-1.5" })}>
          <LayoutGrid size={15} aria-hidden="true" />
          {bt("모든 작품 보기", "Browse all titles")}
        </button>
        <SearchRecentQueries onPick={onPickTerm} />
        <SearchEmptyQuerySuggestionsPanel
          t={t}
          state={suggestionsState}
          suggestions={{ popularTerms: suggestions.popularTerms, genreTags: rest }}
          onPickTerm={onPickTerm}
          onPickGenre={onPickGenre}
          onRetry={onRetry}
        />
      </details>
    </div>
  );
}
