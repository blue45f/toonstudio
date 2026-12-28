import { ArrowRight } from "lucide-react";

import type { Title } from "@/shared/lib/types";

import { CoverImage } from "@/shared/components/cover-image";
import { SceneCoverArt } from "@/shared/components/scene-cover-art";
import { buildSafeCoverBackground } from "@/shared/lib/cover-fallback-palette";
import { coverStandardSrcSet, isRenderableCoverUrl } from "@/shared/lib/cover-proxy";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useApp, useHydrated } from "@/shared/lib/store";
import { useApiResource } from "@/platform/use-api-resource";
import Link from "@/shared/navigation/router-link";

import { orderTitlesByIds } from "./discover-home";
import { useLocalCatalogFallback } from "./local-catalog-fallback";

/** 현재 기기에 남은 방문 기록만 사용하며, 읽기 진도로 해석하지 않는다. */
export const DISCOVER_RECENT_LIMIT = 10;
const DISCOVER_RECENT_LOOKUP_LIMIT = 24;

const RECENT_THUMB_HAIRLINE =
  "outline-1 -outline-offset-1 outline-black/10 dark:outline-white/10 [[data-theme=light]_&]:outline-black/10 [[data-theme=dark]_&]:outline-white/10 [[data-design-theme=contrast]_&]:outline-line-strong forced-colors:outline-[CanvasText]";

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
        <h2 id="discover-recent-title" className="[word-break:keep-all]">{heading}</h2>
        <Link
          href="/library"
          className="ink-arrow min-h-11 transition-colors duration-150 [word-break:keep-all] motion-reduce:transition-none"
        >
          {bt("내 서재", "My library")}
          <ArrowRight size={15} strokeWidth={1.5} aria-hidden="true" />
        </Link>
      </header>
      {error ? (
        <div role="alert" className="discover-recent-state">
          <p className="[word-break:keep-all]">{bt("최근 본 작품 정보를 불러오지 못했어요.", "Couldn't load recently viewed stories.")}</p>
          <button
            type="button"
            onClick={reload}
            className="min-h-11 transition-[background-color,border-color,color,transform] duration-150 [word-break:keep-all] motion-reduce:transform-none motion-reduce:transition-none"
          >
            {bt("다시 시도", "Try again")}
          </button>
        </div>
      ) : null}
      {loading && titles.length === 0 && !error ? (
        <div role="status" aria-busy="true" aria-label={bt("최근 본 작품을 불러오는 중", "Loading recently viewed stories")} className="discover-recent-loading">
          <span className="skeleton" aria-hidden="true" />
          <span className="skeleton" aria-hidden="true" />
        </div>
      ) : titles.length === 0 ? (
        !error ? <p role="status" className="discover-recent-state [word-break:keep-all]">{bt("이전에 본 작품 정보를 찾을 수 없어요. 내 서재에서 다른 작품을 확인해 주세요.", "These previously viewed stories aren't available. Find other stories in your library.")}</p> : null
      ) : (
        <ul aria-label={heading} className="discover-recent-list">
          {titles.map((title) => {
            const hasRenderableCover = isRenderableCoverUrl(title.coverImage);
            // 썸네일 안 중복 제목·장르 배지를 걷고 순수 아트워크만 배치해 옆 제목에 시선을 모은다.
            const fallback = (
              <span
                className="discover-recent-fallback relative block size-full overflow-hidden"
                style={{
                  background: buildSafeCoverBackground({
                    cover: title.cover,
                    genres: title.genres,
                    angleDeg: 145,
                  }),
                }}
              >
                <SceneCoverArt seed={title.id || title.slug || title.title} />
              </span>
            );
            return (
              <li key={title.id}>
                <Link
                  href={`/title/${title.slug}`}
                  className="discover-recent-link ink-frame rounded-[0.875rem] p-1.5 transition-[background-color,border-color,transform] duration-150 ease-out motion-reduce:transform-none motion-reduce:transition-none"
                >
                  <span
                    className={`discover-recent-art ink-cover ink-sheen relative rounded-lg ${RECENT_THUMB_HAIRLINE}`}
                    aria-hidden="true"
                  >
                    {hasRenderableCover && title.coverImage ? (
                      <CoverImage
                        src={title.coverImage}
                        alt=""
                        srcSet={coverStandardSrcSet(title.coverImage)}
                        sizes="3.5rem"
                        className="size-full object-cover"
                        fallback={fallback}
                      />
                    ) : fallback}
                  </span>
                  <span className="discover-recent-copy">
                    <strong className="[word-break:keep-all]">{title.title}</strong>
                    <span className="ink-arrow [word-break:keep-all]">
                      {bt("작품으로 돌아가기", "Return to story")}
                      <ArrowRight size={15} strokeWidth={1.5} aria-hidden="true" />
                    </span>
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
