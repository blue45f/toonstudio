// 창작 갤러리의 탭 본문 — 전체 작품·북마크, 시리즈, 팔로잉. 각 탭은 불러오기·연결 불가·빈 상태·로그인 유도를 구분해 보여 준다.
// 목록 요청은 useShowcaseResource가 취소·재시도를 맡고, 격자는 ShowcaseWorkGrid가 "더 보기"로 분량을 나눈다.
import {
  ChevronDown,
  PenLine,
  Trophy,
  X,
} from "lucide-react";
import { useState } from "react";

import { CreateFeaturedSections } from "../CreateFeaturedSections";
import { SeriesCard, WorkGridSkeleton } from "../creator-community-ui";
import { spatialShowcaseObjects, spatialShowcaseSeriesObjects } from "../workspace/spatial-showcase-placement";
import { TABPANEL_ID, galleryTabId, hasActiveFilters, type GalleryView, type WorksQuery } from "./gallery-query";
import { PublishingEmptyArt } from "./PublishingEmptyArt";
import { SeriesCreateEntry } from "./SeriesCreateEntry";
import { SHOWCASE_CHALLENGES_PATH } from "./showcase-links";
import { ShowcaseEmptyState, ShowcaseUnavailableState } from "./ShowcaseStates";
import { ShowcaseMoreGrid } from "./ShowcaseMoreGrid";
import { ShowcaseWorkGrid } from "./ShowcaseWorkGrid";
import { useShowcaseResource } from "./use-showcase-resource";

import { CampusObjectSource } from "@/shared/components/spatial-campus/CampusObjectSource";
import type { SceneId } from "@/shared/components/scene/scene-media";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { useApp } from "@/shared/lib/store";
import { formatCount } from "@/shared/lib/utils";
import Link from "@/shared/navigation/router-link";
import { requestAuthModalOpen } from "@/domains/auth/public/session/auth-modal-intent";
import {
  listFollowingFeed,
  listSeries,
  listWorks,
  type SeriesSummary,
  type WorkSort,
  type WorkSummary,
} from "@/platform/creator-client";
import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";

/** 시리즈 카드는 가로형이라 한 장이 길다 — 처음에는 6개(모바일 약 2화면)만 보여 준다. */
const SERIES_INITIAL = 6;

// root-relative 자산은 정적 경로 헬퍼를 거쳐 렌더링합니다.

/** 서버에 닿지 못했을 때도 지금 할 수 있는 다음 행동을 함께 둔다. */
function GalleryUnavailable({ title, detail, onRetry }: { title: string; detail: string; onRetry: () => void }) {
  const bt = useBilingual("CreateGalleryPage");
  return (
    <ShowcaseUnavailableState
      title={title}
      detail={detail}
      onRetry={onRetry}
      actions={
        <>
          <Link href="/studio" className={buttonClass({ size: "md", variant: "outline", className: "min-h-11 gap-1.5" })}>
            <PenLine size={15} aria-hidden />
            {bt("웹툰 그리기", "Draw a webtoon")}
          </Link>
          <Link href={SHOWCASE_CHALLENGES_PATH} className={buttonClass({ size: "md", variant: "outline", className: "min-h-11 gap-1.5" })}>
            <Trophy size={15} aria-hidden />
            {bt("창작 챌린지 보기", "See challenges")}
          </Link>
        </>
      }
    />
  );
}

function LoginPrompt({ scene, title, description, source }: {
  scene: SceneId;
  title: string;
  description?: string;
  source: string;
}) {
  const bt = useBilingual("CreateGalleryPage");
  return (
    <ShowcaseEmptyState
      scene={scene}
      title={title}
      description={description}
      action={
        <button
          type="button"
          onClick={() => requestAuthModalOpen({ reason: "protected-action", source, mode: "login" })}
          className={buttonClass({ size: "md", variant: "solid", className: "min-h-11 gap-1.5" })}
        >
          {bt("로그인하기", "Log in")}
        </button>
      }
    />
  );
}

// 전체 작품 빈 상태. 만들기 단추가 이미 머리에 있는 전시에서는 설명과 단추 대신 그림만 크게 보인다.
function IllustratedEmptyState({ title, description, onResetFilters, pictured = false }: {
  title: string;
  description: string;
  onResetFilters?: () => void;
  pictured?: boolean;
}) {
  const bt = useBilingual("CreateGalleryPage");
  const [picturedFailed, setPicturedFailed] = useState(false);
  return (
    <div
      data-gallery-empty-state="works"
      className={pictured ? "px-4 py-2 text-center" : "rounded-2xl border border-line bg-panel px-6 py-8 text-center"}
    >
      {pictured ? (
        picturedFailed ? (
          <span
            aria-hidden="true"
            className="mx-auto mb-4 inline-grid size-11 place-items-center rounded-xl border border-line bg-card text-accent"
          >
            <PenLine size={20} aria-hidden="true" />
          </span>
        ) : (
          <span className="mx-auto mb-4 block w-72 max-w-full overflow-hidden rounded-2xl">
            <img
              src="/brand/ink-tide/states/blank.webp"
              alt=""
              width={560}
              height={560}
              loading="lazy"
              decoding="async"
              onError={() => setPicturedFailed(true)}
              onLoad={(event) => {
                if (event.currentTarget.naturalWidth === 0) setPicturedFailed(true);
              }}
              className="aspect-square w-full object-cover outline-1 -outline-offset-1 outline-black/10 dark:outline-white/10 [[data-theme=light]_&]:outline-black/10 [[data-theme=dark]_&]:outline-white/10"
            />
          </span>
        )
      ) : (
        <div className="mx-auto mb-4 max-w-[18rem]">
          <PublishingEmptyArt kind="storyboard" />
        </div>
      )}
      <p className="text-base font-semibold text-fg [word-break:keep-all]">{title}</p>
      {pictured ? null : (
        <p className="mx-auto mt-1.5 max-w-sm text-pretty text-sm leading-relaxed text-fg-2 [word-break:keep-all]">
          {description}
        </p>
      )}
      <div className="mt-5 flex flex-wrap justify-center gap-2">
        {onResetFilters ? (
          <button
            type="button"
            onClick={onResetFilters}
            className={buttonClass({ size: "md", variant: "outline", className: "min-h-11 gap-1.5 [word-break:keep-all]" })}
          >
            <X size={15} aria-hidden />
            {bt("필터 모두 지우기", "Clear all filters")}
          </button>
        ) : null}
        {pictured ? null : (
          <Link
            href="/studio"
            className={buttonClass({ size: "md", variant: "solid", className: "min-h-11 gap-1.5 [word-break:keep-all]" })}
          >
            <PenLine size={15} aria-hidden />
            {bt("창작 스튜디오로 만들기", "Create in the Studio")}
          </Link>
        )}
      </div>
    </div>
  );
}

function WorkResultCount({ count, loadedCount }: { count: number; loadedCount?: number }) {
  const bt = useBilingual("CreateGalleryPage");
  return (
    <p className="mb-3 text-sm text-fg-2" aria-live="polite">
      {loadedCount === undefined ? formatI18nTemplate(bt("작품 {count}개", "{count} works"), { count: formatCount(count) }) : formatI18nTemplate(bt("불러온 {total}개 중 {count}개", "{count} matches among {total} loaded works"), { total: formatCount(loadedCount), count: formatCount(count) })}
    </p>
  );
}

function WorkGrid({ works, resetKey, desktopColumns }: { works: readonly WorkSummary[]; resetKey: string; desktopColumns?: 4 | 5 }) {
  return (
    <>
      <CampusObjectSource objects={spatialShowcaseObjects(works)} />
      <ShowcaseWorkGrid works={works} resetKey={resetKey} desktopColumns={desktopColumns} />
    </>
  );
}

// ── 전체 작품·북마크 탭 ────────────────────────────────────────────────
function WorksTab({ query, bookmarked = false, onResetFilters, searchText = "", onClearSearch, desktopColumns, picturedEmpty = false }: {
  query: WorksQuery;
  bookmarked?: boolean;
  onResetFilters: () => void;
  searchText?: string;
  onClearSearch?: () => void;
  desktopColumns?: 4 | 5;
  picturedEmpty?: boolean;
}) {
  const userId = useApp((state) => state.userId);
  const bt = useBilingual("CreateGalleryPage");
  const needsLogin = bookmarked && !userId;
  const requestKey = needsLogin
    ? null
    : JSON.stringify(["works", query.sort, query.tag, query.contentType, query.provenance ?? "", query.portfolio, bookmarked, userId ?? ""]);
  const works = useShowcaseResource<WorkSummary[]>(
    requestKey,
    (signal) => listWorks({
      sort: query.sort,
      tag: query.tag || undefined,
      contentType: query.contentType,
      provenance: query.provenance,
      portfolio: query.portfolio ? "1" : undefined,
      bookmarked: bookmarked ? "1" : undefined,
    }, signal),
    bt("창작물 목록을 불러오지 못했어요.", "Couldn't load the creations list."),
  );

  if (needsLogin) {
    return (
      <LoginPrompt
        scene="key"
        title={bt("로그인하면 북마크가 모여요", "Log in to keep bookmarks")}
        source="create-gallery-bookmark"
      />
    );
  }
  if (works.status === "error") {
    return (
      <GalleryUnavailable
        title={bt("작품 목록을 잠시 불러올 수 없어요", "Works are temporarily unavailable")}
        detail={works.error}
        onRetry={works.reload}
      />
    );
  }
  if (works.status !== "ready") return <WorkGridSkeleton />;
  if (works.data.length === 0) {
    if (bookmarked) {
      return (
        <ShowcaseEmptyState
          scene="keep"
          title={bt("아직 북마크한 작품이 없어요.", "No bookmarked works yet.")}
          description={bt("작품의 북마크를 누르면 여기에 모여요", "Bookmark a work to keep it here")}
        />
      );
    }
    const filtered = hasActiveFilters(query);
    return (
      <IllustratedEmptyState
        title={query.tag
          ? formatI18nTemplate(bt("#{tag} 태그의 창작물이 아직 없어요.", "No creations tagged #{tag} yet."), { tag: query.tag })
          : filtered
            ? bt("조건에 맞는 창작물이 아직 없어요.", "No creations match these filters yet.")
            : bt("첫 번째 작품을 기다리고 있어요.", "Waiting for the first work.")}
        description={filtered
          ? bt("필터를 줄이거나 새 작품을 공개해 보세요.", "Loosen the filters or publish a new work.")
          : bt("스튜디오에서 그린 작품을 공개하면 이곳에 올라가요.", "Publish a work from the Studio to show it here.")}
        onResetFilters={filtered ? onResetFilters : undefined}
        pictured={picturedEmpty}
      />
    );
  }
  const needle = searchText.trim().normalize("NFKC").toLocaleLowerCase();
  const matchingWorks = needle ? works.data.filter(work => (work.title + " " + work.author.name).normalize("NFKC").toLocaleLowerCase().includes(needle)) : works.data;
  return (
    <>
      <WorkResultCount count={matchingWorks.length} loadedCount={needle ? works.data.length : undefined} />
      {matchingWorks.length === 0 ? (
        <div className="rounded-2xl border border-line bg-panel p-5 text-sm text-fg-2 [word-break:keep-all]" role="status">
          <p>{bt("불러온 작품에서 일치하는 제목·작가가 없어요.", "No matching title or creator in the loaded works.")}</p>
          {onClearSearch ? <button type="button" onClick={onClearSearch} className={buttonClass({ variant: "outline", className: "mt-3 min-h-11 [word-break:keep-all]" })}>{bt("검색 지우기", "Clear search")}</button> : null}
        </div>
      ) : <WorkGrid works={matchingWorks} resetKey={(requestKey ?? "") + "|" + needle} desktopColumns={desktopColumns} />}
    </>
  );
}

// ── 시리즈 탭 — 연재 시리즈 카드 + 새 시리즈 만들기 ─────────────────────
function SeriesSkeleton() {
  return (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3" aria-hidden>
      {Array.from({ length: 6 }, (_, index) => (
        <div key={index} className="flex gap-3.5 rounded-2xl border border-line bg-panel/30 p-3">
          <span className="skeleton block aspect-[3/4] w-24 rounded-xl sm:w-28" />
          <div className="flex-1 space-y-2 py-1">
            <span className="skeleton block h-4 w-2/3" />
            <span className="skeleton block h-3 w-full" />
            <span className="skeleton block h-3 w-1/2" />
          </div>
        </div>
      ))}
    </div>
  );
}

function SeriesTab({ sort }: { sort: WorkSort }) {
  const userId = useApp((s) => s.userId);
  const bt = useBilingual("CreateGalleryPage");
  // 방금 만든 시리즈는 목록을 다시 받지 않아도 맨 앞에 보이게 한다(서버 목록과 id로 중복 제거).
  const [created, setCreated] = useState<SeriesSummary[]>([]);
  const series = useShowcaseResource<SeriesSummary[]>(
    JSON.stringify(["series", sort]),
    (signal) => listSeries({ sort }, signal),
    bt("시리즈 목록을 불러오지 못했어요.", "Couldn't load the series list."),
  );

  const list = series.status === "ready"
    ? [...created, ...series.data.filter((item) => !created.some((mine) => mine.id === item.id))]
    : [];

  return (
    <div className="flex flex-col gap-4">
      {userId ? (
        <SeriesCreateEntry
          onCreated={(saved) => setCreated((current) => [saved, ...current.filter((item) => item.id !== saved.id)])}
        />
      ) : null}

      {series.status === "error" ? (
        <GalleryUnavailable
          title={bt("시리즈 목록을 잠시 불러올 수 없어요", "Series are temporarily unavailable")}
          detail={series.error}
          onRetry={series.reload}
        />
      ) : series.status !== "ready" ? (
        <SeriesSkeleton />
      ) : list.length === 0 ? (
        <div
          role="status"
          data-slot="empty-state"
          data-gallery-empty-state="series"
          className="rounded-2xl border border-line bg-panel px-6 py-8 text-center"
        >
          {userId ? null : (
            <div className="mx-auto mb-4 max-w-[18rem]">
              <PublishingEmptyArt kind="publish" />
            </div>
          )}
          <h2 className="m-0 text-base font-semibold text-fg [word-break:keep-all]">
            {bt("아직 연재 시리즈가 없어요.", "No series yet.")}
          </h2>
          <p className="mx-auto mt-1.5 max-w-sm text-pretty text-sm leading-relaxed text-fg-2 [word-break:keep-all]">
            {bt("작품을 회차로 묶으면 연재가 시작돼요.", "Group works into episodes to start a series.")}
          </p>
        </div>
      ) : (
        <>
          <CampusObjectSource objects={spatialShowcaseSeriesObjects(list)} />
          <ShowcaseMoreGrid
            items={list}
            itemKey={(item) => item.id}
            renderItem={(item) => <SeriesCard series={item} />}
            resetKey={sort}
            initial={SERIES_INITIAL}
            step={SERIES_INITIAL}
            className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3"
            moreLabel={(remaining) => formatI18nTemplate(bt("더 보기 · 남은 시리즈 {count}개", "Show more · {count} series left"), { count: remaining })}
          />
        </>
      )}
    </div>
  );
}

// ── 팔로잉 탭 — 팔로우한 창작자의 최신 작품(비로그인 시 로그인 유도) ──────
function FollowingTab() {
  const userId = useApp((s) => s.userId);
  const bt = useBilingual("CreateGalleryPage");
  const feed = useShowcaseResource<WorkSummary[]>(
    userId ? JSON.stringify(["following", userId]) : null,
    (signal) => listFollowingFeed(signal),
    bt("팔로잉 피드를 불러오지 못했어요.", "Couldn't load the following feed."),
  );

  if (!userId) {
    return (
      <LoginPrompt
        scene="together"
        title={bt("로그인하면 팔로우할 수 있어요", "Log in to follow creators")}
        source="create-gallery-following"
      />
    );
  }
  if (feed.status === "error") {
    return (
      <GalleryUnavailable
        title={bt("팔로잉 피드를 잠시 불러올 수 없어요", "Following feed is temporarily unavailable")}
        detail={feed.error}
        onRetry={feed.reload}
      />
    );
  }
  if (feed.status !== "ready") return <WorkGridSkeleton count={5} />;
  if (feed.data.length === 0) {
    return (
      <ShowcaseEmptyState
        scene="gathering"
        title={bt("아직 팔로우한 창작자가 없어요.", "No followed creators yet.")}
        description={bt("작성자 프로필에서 팔로우해 보세요", "Follow creators from their profile")}
      />
    );
  }
  return <WorkGrid works={feed.data} resetKey="following" />;
}

/** 선택한 탭의 본문. 쇼케이스만 추가 추천을 접고, 다른 소비자는 기존 배치를 유지한다. */
export function GalleryTabPanel({ view, onResetFilters, searchText = "", onClearSearch, featuredCollapsed = false }: {
  readonly view: GalleryView;
  readonly onResetFilters: () => void;
  /** 서버 검색이 아닌, 이 목록 요청으로 반환된 제목·작가의 로컬 찾기다. */
  readonly searchText?: string;
  readonly onClearSearch?: () => void;
  readonly featuredCollapsed?: boolean;
}) {
  const { tab, query } = view;
  const bt = useBilingual("CreateGalleryPage");
  const showFeatured = tab === "works" && !hasActiveFilters(query) && !searchText.trim();
  return (
    <div role="tabpanel" id={TABPANEL_ID} aria-labelledby={galleryTabId(tab)}>
      {showFeatured && !featuredCollapsed ? <CreateFeaturedSections /> : null}
      {tab === "works" ? (
        <WorksTab query={query} onResetFilters={onResetFilters} searchText={searchText} onClearSearch={onClearSearch} desktopColumns={featuredCollapsed ? 4 : 5} picturedEmpty={featuredCollapsed} />
      ) : tab === "saved" ? (
        <WorksTab query={{ ...query, tag: "", contentType: "all", provenance: undefined, portfolio: false }} bookmarked onResetFilters={onResetFilters} searchText={searchText} onClearSearch={onClearSearch} desktopColumns={featuredCollapsed ? 4 : 5} />
      ) : tab === "series" ? (
        <SeriesTab sort={query.sort} />
      ) : (
        <FollowingTab />
      )}
      {/* 전시에서는 작품 그림을 먼저 보이고 추천은 목록 뒤에 접어 둔다. */}
      {showFeatured && featuredCollapsed ? (
        <details className="group/featured mt-5 rounded-xl border border-line bg-panel px-3" aria-label={bt("추천 컬렉션·챌린지", "Featured collections and challenges")}>
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-lg text-sm font-semibold text-fg-2 outline-none focus-visible:ring-2 focus-visible:ring-accent [&::-webkit-details-marker]:hidden">{bt("추천 컬렉션·챌린지 더 보기", "More collections and challenges")}<ChevronDown size={15} aria-hidden className="shrink-0 transition-transform group-open/featured:rotate-180 motion-reduce:transition-none" /></summary>
          <div className="border-t border-line pt-4"><CreateFeaturedSections /></div>
        </details>
      ) : null}
    </div>
  );
}
