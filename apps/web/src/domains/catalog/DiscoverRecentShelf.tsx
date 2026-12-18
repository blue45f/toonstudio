import { ArrowRight } from "lucide-react";

import type { Title } from "@/shared/lib/types";

import { CoverImage } from "@/shared/components/cover-image";
import { coverStandardSrcSet } from "@/shared/lib/cover-proxy";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useApp, useHydrated } from "@/shared/lib/store";
import { useApiResource } from "@/platform/use-api-resource";
import Link from "@/shared/navigation/router-link";

import { orderTitlesByIds } from "./discover-home";
import { useLocalCatalogFallback } from "./local-catalog-fallback";

/** 현재 기기에 남은 방문 기록만 사용하며, 읽기 진도로 해석하지 않는다. */
export const DISCOVER_RECENT_LIMIT = 10;
const DISCOVER_RECENT_LOOKUP_LIMIT = 24;

export function DiscoverRecentShelf() {
  const bt = useBilingual("DiscoverRecentShelf");
  const hydrated = useHydrated();
  const recentlyViewed = useApp((state) => state.recentlyViewed);
  const ids = hydrated ? recentlyViewed.slice(0, DISCOVER_RECENT_LOOKUP_LIMIT) : [];
  const key = ids.join(",");
  const recentPath = key ? `/api/titles?ids=${encodeURIComponent(key)}` : null;
  const apiState = useApiResource<{ readonly items?: readonly Title[] }>(
    recentPath,
    bt("최근 본 작품을 불러오지 못했어요.", "Couldn't load recently viewed stories."),
  );
  const { data, loading, error, reload } = useLocalCatalogFallback(recentPath, apiState);
  const visitedTitles = orderTitlesByIds(ids, data?.items ?? []);
  // 이 화면의 추천과 같은 웹툰 범위만 적용한다. 내 서재와 기기 방문 이력은 그대로 둔다.
  const titles = visitedTitles.filter(title => title.type === "webtoon").slice(0, DISCOVER_RECENT_LIMIT);
  if (ids.length === 0 || (!loading && !error && visitedTitles.length > 0 && titles.length === 0)) return null;

  const heading = bt("최근 본 작품", "Recently viewed");
  return (
    <section className="discover-recent-shelf" aria-labelledby="discover-recent-title">
      <header className="discover-recent-heading">
        <h2 id="discover-recent-title">{heading}</h2>
        <Link href="/library" className="ink-arrow">{bt("내 서재", "My library")}<ArrowRight size={15} strokeWidth={1.5} aria-hidden="true" /></Link>
      </header>
      {error ? (
        <div role="alert" className="discover-recent-state">
          <p>{bt("최근 본 작품 정보를 불러오지 못했어요.", "Couldn't load recently viewed stories.")}</p>
          <button type="button" onClick={reload}>{bt("다시 시도", "Try again")}</button>
        </div>
      ) : null}
      {loading && titles.length === 0 && !error ? (
        <div role="status" aria-busy="true" aria-label={bt("최근 본 작품을 불러오는 중", "Loading recently viewed stories")} className="discover-recent-loading">
          <span className="skeleton" aria-hidden="true" />
          <span className="skeleton" aria-hidden="true" />
        </div>
      ) : titles.length === 0 ? (
        !error ? <p role="status" className="discover-recent-state">{bt("이전에 본 작품 정보를 찾을 수 없어요. 내 서재에서 다른 작품을 확인해 주세요.", "These previously viewed stories aren't available. Find other stories in your library.")}</p> : null
      ) : (
        <ul aria-label={heading} className="discover-recent-list">
          {titles.map((title) => {
            const genrePill = Array.isArray(title.genres) && title.genres.length > 0 ? title.genres[0] : null;
            const fallback = (
              <span className="discover-recent-fallback">
                <span className="discover-recent-fallback__band">
                  {genrePill ? (
                    <span className="discover-recent-fallback__genre">{genrePill}</span>
                  ) : (
                    <svg viewBox="0 0 18 18" width="12" height="12" fill="none" aria-hidden="true" focusable="false">
                      <rect x="2.5" y="2" width="13" height="14" rx="2" stroke="currentColor" strokeWidth="1.4" />
                      <line x1="6" y1="2" x2="6" y2="16" stroke="currentColor" strokeWidth="1.2" />
                    </svg>
                  )}
                </span>
                <span className="discover-recent-fallback__title">{title.title}</span>
              </span>
            );
            return (
              <li key={title.id}>
                <Link href={`/title/${title.slug}`} className="discover-recent-link ink-frame">
                  <span className="discover-recent-art ink-cover ink-sheen" aria-hidden="true">
                    {title.coverImage ? (
                      <CoverImage src={title.coverImage} alt="" srcSet={coverStandardSrcSet(title.coverImage)} sizes="3.5rem" className="size-full object-cover" fallback={fallback} />
                    ) : fallback}
                  </span>
                  <span className="discover-recent-copy">
                    <strong>{title.title}</strong>
                    <span className="ink-arrow">{bt("작품으로 돌아가기", "Return to story")}<ArrowRight size={15} strokeWidth={1.5} aria-hidden="true" /></span>
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
