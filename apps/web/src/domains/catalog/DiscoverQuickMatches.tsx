import { ArrowRight } from "lucide-react";
import { Suspense } from "react";

import type { DiscoverLocalMatchResult } from "./local-catalog-fallback";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { GENRES } from "@/shared/lib/taxonomy";
import Link from "@/shared/navigation/router-link";

// 제목 검색을 시작하기 전에 카드의 평점·북마크·표지 효과까지 내려받지 않는다.
const TitleCard = lazyRetry(
  () => import("@/shared/components/title-card").then((mod) => ({ default: mod.TitleCard })),
  "DiscoverMatchTitleCard",
);

interface Props {
  readonly matches: DiscoverLocalMatchResult;
  readonly query: string;
  readonly loading: boolean;
  readonly unavailable: boolean;
}

/** 빠른 결과는 현재 추천 목록의 일부다. 전체 검색 건수처럼 보이지 않게 범위를 밝힌다. */
export function DiscoverQuickMatches({ matches, query, loading, unavailable }: Props) {
  const bt = useBilingual("DiscoverHubPage");
  const genres = [...new Set(matches.genres)].filter((genre) => GENRES.some((entry) => entry === genre));
  const tags = matches.tags.filter((tag) => !genres.includes(tag));
  const count = matches.titles.length;
  const message = count > 0
    ? bt(`추천 목록에서 ${count}편 미리보기`, `Previewing ${count} from current picks`)
    : loading ? bt("추천 목록에서 찾는 중…", "Looking through current picks…")
    : unavailable ? bt("추천 목록을 불러오지 못했어요. 전체 검색을 이용해 보세요.", "Picks are unavailable. Try the full search.")
    : bt("추천 목록에 일치하는 작품이 없어요. 전체 검색을 이용해 보세요.", "No matches in current picks. Try the full search.");

  return (
    <div className="discover-room-matches" data-testid="discover-local-matches">
      <div className="discover-room-matches-heading">
        <p role="status" aria-atomic="true">{message}</p>
        <Link href={`/search?q=${encodeURIComponent(query.trim())}`}>
          {bt("전체 검색 결과 보기", "See all search results")}
          <ArrowRight size={16} aria-hidden="true" />
        </Link>
      </div>
      {(genres.length > 0 || tags.length > 0) && (
        <nav className="discover-room-related" aria-label={bt("관련 장르와 태그", "Related genres and tags")}>
          {genres.map((genre) => (
            <Link key={genre} href={`/explore?genre=${encodeURIComponent(genre)}`}>
              {bt("장르", "Genre")} <strong>{genre}</strong>
            </Link>
          ))}
          {tags.map((tag) => (
            <Link key={tag} href={`/explore?tag=${encodeURIComponent(tag)}`}>#{tag}</Link>
          ))}
        </nav>
      )}
      {count > 0 && (
        <div className="ink-cascade grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
          <Suspense fallback={<p role="status">{bt("추천 작품을 불러오는 중", "Loading story picks")}</p>}>
            {matches.titles.map((title, index) => <TitleCard key={title.id} title={title} index={index} />)}
          </Suspense>
        </div>
      )}
    </div>
  );
}
