import type { Title } from "@/shared/lib/types";

import { isRenderableCoverUrl } from "@/shared/lib/cover-proxy";
import { WEEK_DAYS } from "@/shared/lib/taxonomy";
import { kstDayOfWeek } from "@/shared/lib/utils";

/**
 * 탐색 허브(/discover)가 쓰는 빌드 시점 카탈로그 스냅샷.
 *
 * `/data/home.json`은 `pnpm catalog:gen`(prebuild)이 만드는 공개 정적 파일이라 API 연결 여부와
 * 관계없이 같은 출처에서 읽을 수 있다. 오늘 요일도 빌드 시점 값이므로 화면에서는 방문자의 KST
 * 요일과 비교해 "오늘"이라고 부를지 결정한다.
 */
export const DISCOVER_HOME_SNAPSHOT_URL = "/data/home.json";

/**
 * 탐색 허브(/discover) 전체 목록의 경로 — 홈 발견 미리보기의 "전체 보기" 출구가 가리키는
 * 실제 도착지다. 스포트라이트와 레일 네 줄 전체를 이 허브가 소유하므로(카탈로그 라우트의
 * catalog-discover), 미리보기의 출구는 여기로만 향한다. 레일별 전체 목록은 각 레일의
 * `DiscoverShelf.href`가 따로 가리킨다(예: 요일 레일 → /calendar).
 */
export const DISCOVER_HUB_HREF = "/discover";

export interface DiscoverHomeSnapshot {
  /** 편집 추천(featured) 중 조회 신호가 가장 높은 작품. 없을 수 있다. */
  readonly spotlight?: Title | null;
  /** 편집 추천 작품 목록. 예전 스냅샷에는 없을 수 있다. */
  readonly featured?: readonly Title[];
  readonly topRated: readonly Title[];
  readonly waitFree: readonly Title[];
  readonly newest: readonly Title[];
  readonly todayDay: string;
  readonly todayReleases: readonly Title[];
  readonly genres: readonly string[];
  readonly stats: {
    readonly titles: number;
    readonly platforms: number;
    readonly genres: number;
  };
  readonly generatedAt: string;
}

export type DiscoverShelfId = "weekday" | "top-rated" | "free" | "newest";

export interface DiscoverShelf {
  readonly id: DiscoverShelfId;
  readonly titles: readonly Title[];
  readonly href: string;
}

/** 한 줄에 보여 줄 최대 작품 수 — 스냅샷 목록은 12편이지만 레일은 10편이면 충분하다. */
export const DISCOVER_SHELF_LIMIT = 10;

// Date#getUTCDay()(0=일) → WEEK_DAYS 인덱스(0=월 … 6=일).
const WEEK_DAY_INDEX_FROM_UTC_DAY = [6, 0, 1, 2, 3, 4, 5] as const;

const ENGLISH_WEEK_DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"] as const;

/** 방문 시점의 KST 요일 라벨(월~일). */
export function currentKstWeekDay(): string {
  return WEEK_DAYS[WEEK_DAY_INDEX_FROM_UTC_DAY[kstDayOfWeek()]];
}

/** 한국어 요일 한 글자(월~일)를 영어 요일 이름으로 바꾼다. 알 수 없는 값은 그대로 둔다. */
export function englishWeekDay(day: string): string {
  const index = WEEK_DAYS.findIndex((entry) => entry === day);
  return index >= 0 ? ENGLISH_WEEK_DAYS[index] : day;
}

/**
 * 공개 연도로 믿을 수 있는 가장 이른 해. 수집 단계의 파싱 오류(0, 두 자리 연도 등)를 거른다.
 * 오래된 만화·웹소설도 이 해보다 늦으므로 실제 작품을 빼지 않는다.
 */
export const MIN_PLAUSIBLE_RELEASE_YEAR = 1900;

const KST_YEAR = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Seoul", year: "numeric" });

/** 방문 시점의 KST 연도. */
export function currentKstYear(now: Date = new Date()): number {
  return Number(KST_YEAR.format(now));
}

/**
 * "최근 공개" 레일에 둘 수 있는 연도인지 — 미래 연도(예: 작가명 `kore2081`에서 잘못 읽은 2081)는
 * 공개된 작품일 수 없으므로 뺀다.
 */
export function hasPlausibleReleaseYear(title: Pick<Title, "releaseYear"> | null | undefined, maxYear: number): boolean {
  return title != null
    && Number.isInteger(title.releaseYear)
    && title.releaseYear >= MIN_PLAUSIBLE_RELEASE_YEAR
    && title.releaseYear <= maxYear;
}

function validShelfTitles(list: readonly Title[] | undefined | null): readonly Title[] {
  if (!Array.isArray(list)) return [];
  return list.filter((item): item is Title => Boolean(item && typeof item.id === "string" && item.id.trim().length > 0));
}

/** 실제 렌더링 가능한 정상 표지 URL을 가진 작품인지 판별한다(빈 값·만료된 KMAS URL 제외). */
export function hasWorkingCoverImage(title: Pick<Title, "coverImage"> | null | undefined): boolean {
  return isRenderableCoverUrl(title?.coverImage);
}

/**
 * 정상 표지가 확인된 작품을 원래 순서를 보존한 채 앞쪽으로 배치한다.
 * 모든 항목이 정상 표지이거나 모두 표지가 없을 때는 기존 순서를 그대로 유지한다.
 */
export function prioritizeWorkingCoverTitles(titles: readonly Title[]): Title[] {
  const withCover: Title[] = [];
  const withoutCover: Title[] = [];
  for (const title of titles) {
    if (hasWorkingCoverImage(title)) withCover.push(title);
    else withoutCover.push(title);
  }
  return [...withCover, ...withoutCover];
}

/**
 * 스냅샷을 화면 레일 목록으로 바꾼다. 비어 있는 레일은 빼서 빈 가로 스크롤이 생기지 않게 한다.
 * `now`는 "최근 공개" 레일에서 미래 연도를 거르는 기준 시각이다(테스트용 주입).
 */
export function buildDiscoverShelves(snapshot: DiscoverHomeSnapshot, now: Date = new Date()): DiscoverShelf[] {
  const maxYear = currentKstYear(now);
  const todayReleases = prioritizeWorkingCoverTitles(validShelfTitles(snapshot.todayReleases));
  const topRated = prioritizeWorkingCoverTitles(validShelfTitles(snapshot.topRated));
  const waitFree = prioritizeWorkingCoverTitles(validShelfTitles(snapshot.waitFree));
  const newest = prioritizeWorkingCoverTitles(
    validShelfTitles(snapshot.newest).filter((title) => hasPlausibleReleaseYear(title, maxYear)),
  );
  const shelves: DiscoverShelf[] = [
    { id: "weekday", titles: todayReleases, href: "/calendar" },
    { id: "top-rated", titles: topRated, href: "/ranking?axis=rating" },
    { id: "free", titles: waitFree, href: "/search?pricing=free,wait-free" },
    { id: "newest", titles: newest, href: "/explore?sort=newest" },
  ];
  return shelves
    .map((shelf) => ({ ...shelf, titles: shelf.titles.slice(0, DISCOVER_SHELF_LIMIT) }))
    .filter((shelf) => shelf.titles.length > 0);
}

/** 탐색 허브 히어로의 대표 작품과 함께 보여 줄 추천 수. */
export const DISCOVER_SPOTLIGHT_EXTRA_COUNT = 2;

export interface DiscoverSpotlightPick {
  readonly lead: Title;
  readonly more: readonly Title[];
}

/**
 * 히어로에 둘 대표 작품을 고른다 — 편집 추천(spotlight) → featured → 평점 랭킹 순서를 기본으로
 * 하되, 첫 화면(above-the-fold)이 깨진 KMAS 폴백으로 채워지지 않도록 검증된 정상 표지를 가진
 * 작품을 우선 승격한다. 기본 후보군에 정상 표지가 부족할 때만 같은 스냅샷의 보조 레일에서
 * 정상 표지 작품을 보충한다.
 */
export function pickDiscoverSpotlight(snapshot: DiscoverHomeSnapshot): DiscoverSpotlightPick | null {
  const featured = validShelfTitles(snapshot.featured);
  const topRated = validShelfTitles(snapshot.topRated);
  const spotlightLead =
    snapshot.spotlight && typeof snapshot.spotlight.id === "string" && snapshot.spotlight.id.trim().length > 0
      ? snapshot.spotlight
      : null;

  const primaryPool: Title[] = [];
  const primaryIds = new Set<string>();
  for (const title of [...(spotlightLead ? [spotlightLead] : []), ...featured, ...topRated]) {
    if (primaryIds.has(title.id)) continue;
    primaryIds.add(title.id);
    primaryPool.push(title);
  }
  if (primaryPool.length === 0) return null;

  const targetCount = 1 + DISCOVER_SPOTLIGHT_EXTRA_COUNT;
  const primaryWithCover = primaryPool.filter((title) => hasWorkingCoverImage(title));
  const primaryWithoutCover = primaryPool.filter((title) => !hasWorkingCoverImage(title));

  const supplementalWithCover: Title[] = [];
  if (primaryWithCover.length < targetCount) {
    const seen = new Set(primaryIds);
    const supplementalPool = [
      ...validShelfTitles(snapshot.todayReleases),
      ...validShelfTitles(snapshot.waitFree),
      ...validShelfTitles(snapshot.newest),
    ];
    for (const title of supplementalPool) {
      if (primaryWithCover.length + supplementalWithCover.length >= targetCount) break;
      if (seen.has(title.id) || !hasWorkingCoverImage(title)) continue;
      seen.add(title.id);
      supplementalWithCover.push(title);
    }
  }

  const ordered = [...primaryWithCover, ...supplementalWithCover, ...primaryWithoutCover];
  const [lead, ...rest] = ordered;
  if (!lead) return null;
  return {
    lead,
    more: rest.slice(0, DISCOVER_SPOTLIGHT_EXTRA_COUNT),
  };
}

/** `ids` 순서(최근 본 순)대로 작품을 정렬한다. 응답에 없는 id는 건너뛴다. */
export function orderTitlesByIds(ids: readonly string[], titles: readonly Title[]): Title[] {
  const byId = new Map(titles.map((title) => [title.id, title]));
  return ids.map((id) => byId.get(id)).filter((title): title is Title => title !== undefined);
}

const KST_DATE = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul" });

/** 스냅샷 생성일을 KST "YYYY-MM-DD"로 표시한다. 형식이 깨졌으면 null. */
export function snapshotDateLabel(generatedAt: string): string | null {
  const date = new Date(generatedAt);
  if (Number.isNaN(date.getTime())) return null;
  return KST_DATE.format(date);
}
