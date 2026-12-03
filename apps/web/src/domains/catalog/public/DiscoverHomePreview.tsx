import "./discover-home-preview.css";

import { ArrowRight, ChevronDown } from "lucide-react";
import { lazy, Suspense, useState } from "react";

import { useApiResource } from "@/platform/use-api-resource";
import { CoverImage } from "@/shared/components/cover-image";
import { EditorialCoverMotif } from "@/shared/components/editorial-cover-motif";
import { usePointerTilt } from "@/shared/hooks/use-pointer-tilt";
import { coverStandardSrcSet, isRenderableCoverUrl } from "@/shared/lib/cover-proxy";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import type { Title } from "@/shared/lib/types";
import Link from "@/shared/navigation/router-link";

import {
  DISCOVER_HOME_SNAPSHOT_URL,
  DISCOVER_HUB_HREF,
  buildDiscoverShelves,
  hasWorkingCoverImage,
  pickDiscoverSpotlight,
  type DiscoverHomeSnapshot,
} from "../discover-home";

const LazyDiscoverWeekdayRail = lazy(() => import("../DiscoverWeekdayRail").then(
  ({ DiscoverWeekdayRail }) => ({ default: DiscoverWeekdayRail }),
));

const cardLimit = 3;
const coverSizes = "(max-width: 744px) calc(50vw - 24px), min(calc(33vw - 25px), 27rem)";
const STORY_DOMAINS = ["draw", "character", "3d"] as const;

function HomeStoryCard({ title, index }: { readonly title: Title; readonly index: number }) {
  const glyph = title.title.replace(/[^가-힣A-Za-z0-9]/gu, "").charAt(0) || "T";
  const restricted = title.ageRating === "19";
  const hasRenderableCover = !restricted && isRenderableCoverUrl(title.coverImage);
  const primaryGenre = Array.isArray(title.genres) ? title.genres[0] : undefined;
  const fallback = restricted ? (
    <span className="discover-home-cover-fallback">19+</span>
  ) : (
    <span className="discover-home-cover-fallback discover-home-cover-fallback--editorial">
      <EditorialCoverMotif genres={title.genres} className="discover-home-cover-motif" />
      <span className="discover-home-cover-editorial-inner">
        {primaryGenre ? <span className="discover-home-cover-genre">{primaryGenre}</span> : null}
        <span className="discover-home-cover-monogram">{glyph}</span>
      </span>
    </span>
  );
  const tilt = usePointerTilt<HTMLAnchorElement>({ maxTilt: 6 });
  const domain = STORY_DOMAINS[index % STORY_DOMAINS.length] ?? "draw";
  const leadGenre = primaryGenre;
  return (
    <li data-spectrum-domain={domain}>
      <Link
        ref={tilt.ref}
        {...tilt.handlers}
        href={`/title/${encodeURIComponent(title.slug)}`}
        data-route-return-focus={`catalog-title:${title.id}`}
        className="discover-home-story atelier-tilt-surface fx-press"
      >
        <span className="atelier-tilt-sheen" aria-hidden="true" />
        <span className="discover-home-cover ink-cover ink-sheen" aria-hidden={!restricted}>
          {hasRenderableCover && title.coverImage ? (
            <CoverImage
              src={title.coverImage}
              alt=""
              sizes={coverSizes}
              srcSet={coverStandardSrcSet(title.coverImage)}
              fallback={fallback}
              className="discover-home-cover-image"
            />
          ) : fallback}
          {leadGenre && !restricted ? (
            <span className="discover-home-genre-pill" aria-hidden="true">{leadGenre}</span>
          ) : null}
        </span>
        <span className="discover-home-story-copy">
          <strong>{title.title}</strong>
          {title.author ? <small>{title.author}</small> : null}
        </span>
      </Link>
    </li>
  );
}

/** 홈에서 탐색·작품으로 한 번에 들어가고 요일 연재는 필요한 때 펼칩니다. */
export function DiscoverHomePreview() {
  const bt = useBilingual("DiscoverHomePreview");
  const [weekdayOpen, setWeekdayOpen] = useState(false);
  const home = useApiResource<DiscoverHomeSnapshot>(
    DISCOVER_HOME_SNAPSHOT_URL,
    bt("추천 작품을 불러오지 못했어요.", "Couldn't load story picks."),
  );
  const snapshot = home.data;
  const spotlight = snapshot ? pickDiscoverSpotlight(snapshot) : null;
  const shelves = snapshot ? buildDiscoverShelves(snapshot) : [];
  const weekday = shelves.find((shelf) => shelf.id === "weekday");
  const primaryCandidates = [
    ...(spotlight ? [spotlight.lead, ...spotlight.more] : []),
    ...(weekday?.titles ?? []),
  ];
  const expandedCoverCandidates = [
    ...primaryCandidates,
    ...(snapshot?.featured ?? []),
    ...(snapshot?.topRated ?? []),
    ...(snapshot?.waitFree ?? []),
    ...(snapshot?.newest ?? []),
  ];
  const titles: Title[] = [];
  const appendUnique = (candidate: Title) => {
    if (titles.length >= cardLimit) return;
    if (!candidate.slug?.trim() || titles.some((item) => item.id === candidate.id || item.slug === candidate.slug)) return;
    titles.push(candidate);
  };
  // 1순위: 성인 가림이 없고 검증된 정상 표지가 있는 작품으로 홈 미리보기 3장을 채운다.
  for (const title of expandedCoverCandidates) {
    if (titles.length >= cardLimit) break;
    if (title.ageRating === "19" || !hasWorkingCoverImage(title)) continue;
    appendUnique(title);
  }
  // 2순위: 정상 표지 작품이 부족한 스냅샷에서는 기존 스포트라이트·요일 후보로 보충한다.
  for (const title of primaryCandidates) {
    if (titles.length >= cardLimit) break;
    appendUnique(title);
  }
  if (!home.loading && titles.length === 0) return null;

  const previewTitle = bt("읽을 이야기 미리보기", "Stories to read");
  const viewAllLabel = bt("전체 보기", "View all");
  const loadingLabel = bt("추천 작품을 불러오는 중", "Loading story picks");

  return (
    <section aria-labelledby="discover-home-preview-title" className="discover-home-preview">
      <div className="discover-home-heading" data-section-heading="">
        <h2 id="discover-home-preview-title" data-section-title="">
          {previewTitle}
        </h2>
        <Link
          href={DISCOVER_HUB_HREF}
          data-section-action=""
          className="discover-home-more ink-arrow ink-brush-link"
          aria-label={`${previewTitle} ${viewAllLabel}`}
        >
          {viewAllLabel}
          <ArrowRight size={15} strokeWidth={1.6} aria-hidden="true" />
        </Link>
      </div>
      {titles.length ? (
        <ul className="discover-home-stories" data-count={titles.length}>
          {titles.map((title, index) => <HomeStoryCard key={title.id} title={title} index={index} />)}
        </ul>
      ) : (
        <div className="discover-home-stories" role="status" aria-busy="true" aria-label={loadingLabel}>
          {[0, 1, 2].map((index) => (
            <span key={index} className="discover-home-story-loading skeleton" aria-hidden="true" />
          ))}
        </div>
      )}
      {weekday && snapshot ? (
        <details className="discover-home-weekday" onToggle={(event) => {
          if (event.target === event.currentTarget) setWeekdayOpen(event.currentTarget.open);
        }}>
          <summary>
            {bt("요일 연재 보기", "Show weekday series")}
            <ChevronDown size={15} aria-hidden="true" />
          </summary>
          {weekdayOpen ? (
            <Suspense fallback={<p role="status">{loadingLabel}</p>}>
              <LazyDiscoverWeekdayRail snapshot={snapshot} loading={false} actionLabel={viewAllLabel} />
            </Suspense>
          ) : null}
        </details>
      ) : null}
    </section>
  );
}
