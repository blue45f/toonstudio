import {
  BarChart3, Bell, BookOpen, Briefcase, CalendarDays, Clapperboard, Compass, Cpu, FileJson2, FlaskConical, Gamepad2,
  GitBranch, Grip, Home, Images, Layers, LayoutGrid, Library, LifeBuoy, Lightbulb, Map as MapIcon,
  MessageCircle, MessageSquareQuote, Moon, Mountain, PackageCheck, Palette, PanelsTopLeft, PersonStanding,
  Settings, Shapes, SlidersHorizontal, SquarePen, Store, Telescope, TrendingUp, Trophy, UserRound,
  UserRoundPen, Users, Workflow, type LucideIcon,
} from "lucide-react";

import {
  canonicalSitePath,
  primarySiteRouteAuthority,
  type SitePrimaryRouteId,
} from "@/shared/lib/site-route-authority";
import { resolveSiteRouteNavigationContext } from "@/shared/lib/site-route-metadata";
import { isPublicCreativeRoute } from "./site-public-routes";


export type SiteNavigationLocale = "ko" | "en";
export type SiteNavigationContext = "studio" | "spectrum";
export type SiteNavigationText = Record<SiteNavigationLocale, string>;

export type SiteNavigationTier = "primary" | "contextual" | "directory";

/** 노출 대상 — public은 비로그인, signed-in은 로그인, team은 팀 소속, project는 담당 회차 보유. */
export type SiteNavigationAudience = "public" | "signed-in" | "team" | "project";

/** 항목 성격 — 디렉터리 표면에서창작 목적지만 1차 블록으로 올린다. */
export type SiteNavigationKind =
  | "destination"
  | "workspace"
  | "creation"
  | "discovery"
  | "social"
  | "personal"
  | "reference";

export interface SiteNavigationItem {
  id: string;
  href: string;
  label: SiteNavigationText;
  description: SiteNavigationText;
  icon: LucideIcon;
  exact?: boolean;
  kind: SiteNavigationKind;
  tier: SiteNavigationTier;
  audience: SiteNavigationAudience;
}

/** 핵심 여정 4단계. 지도는 하나이고, 현재 여정에 맞는 구간만 강조가 바뀐다. */
export type SiteNavigationJourney = "start" | "create" | "publish" | "collaborate" | "rest";

export interface SiteNavigationGroup {
  id: string;
  label: SiteNavigationText;
  description: SiteNavigationText;
  /** 이 구간이 속한 핵심 여정. 현재 여정 구간 하이라이트의 기준이다.
   * 단일 지도(SITE_NAVIGATION_GROUPS)는 항상 지정한다. 사이트 디렉터리처럼
   * 같은 타입을 쓰는 자체 구간 데이터는 지정하지 않을 수 있다. */
  journey?: SiteNavigationJourney;
  items: readonly SiteNavigationItem[];
}

const item = (
  id: string,
  href: string,
  icon: LucideIcon,
  ko: string,
  en: string,
  koDescription: string,
  enDescription: string,
  exact = false,
  kind: SiteNavigationKind = "reference",
  tier: SiteNavigationTier = "contextual",
  audience: SiteNavigationAudience = "public",
): SiteNavigationItem => ({
  id,
  href,
  icon,
  exact,
  kind,
  tier,
  audience,
  label: { ko, en },
  description: { ko: koDescription, en: enDescription },
});

const creationItem = (
  id: string,
  href: string,
  icon: LucideIcon,
  ko: string,
  en: string,
  koDescription: string,
  enDescription: string,
): SiteNavigationItem => item(id, href, icon, ko, en, koDescription, enDescription, false, "creation");

const primaryItem = (
  id: string,
  routeId: SitePrimaryRouteId,
  icon: LucideIcon,
  exact = false,
  kind: SiteNavigationKind = "reference",
  tier: SiteNavigationTier = "contextual",
  audience: SiteNavigationAudience = "public",
  enLabelOverride?: string,
): SiteNavigationItem => {
  const definition = primarySiteRouteAuthority(routeId);
  return item(
    id,
    definition.canonicalPath,
    icon,
    definition.label.ko,
    enLabelOverride ?? definition.label.en,
    definition.description.ko,
    definition.description.en,
    exact,
    kind,
    tier,
    audience,
  );
};

/** 단일 아이콘 소유권 원칙: 한 아이콘은 한 목적지만 뜻한다(Home만 /home·/ 공유). */
export const SITE_NAVIGATION_ITEMS = {
  workspaceHome: primaryItem("workspace-home", "workspace-home", Home, true, "workspace", "primary", "signed-in"),
  workspaceTeam: primaryItem("workspace-team", "workspace-team", Users, false, "workspace", "contextual", "team"),
  workspaceHub: primaryItem("workspace-hub", "workspace-hub", Shapes, false, "workspace", "contextual", "public"),
  home: item("home", "/", Home, "사이트 홈", "Site home", "작품 찾기와 서비스 소개", "Discover works and the service", true, "reference", "primary"),
  production: primaryItem("production", "production", Workflow, false, "destination", "contextual", "project"),
  make: item("make", "/create", SquarePen, "작품 시작하기", "Start a work", "새 작품, 템플릿, 이어 하기를 한 화면에서 고르기", "Start new, begin from a template or continue — in one place", true, "creation"),
  studio: primaryItem("studio", "studio-home", Palette, true, "creation", "primary"),
  studioAssets: primaryItem("studio-assets", "studio-assets", Layers, false, "creation", "contextual", "public", "Project Assets"),
  publish: primaryItem("publish", "studio-publish", PackageCheck, false, "creation"),
  publishFile: primaryItem("publish-file", "publish-center", FileJson2, true, "creation", "directory", "signed-in"),
  learn: item("learn", "/learn", BookOpen, "배우기", "Learn", "처음 시작부터 전문 제작과 문제 해결까지", "From first steps to professional workflows and troubleshooting", false, "reference", "primary"),
  technology: item("technology", "/about/technology", Cpu, "제작 기술", "Engineering", "제작 과정과 아키텍처, 오픈소스, 적용 가이드", "Build process, architecture, open source and implementation guides"),
  comic: creationItem("comic", "/studio/comic", LayoutGrid, "웹툰 만들기", "Webtoon", "컷과 말풍선, 대사를 한 화면에서", "Arrange panels, dialogue and balloons"),
  shaper: creationItem("shaper", "/studio/assets/characters/new", UserRoundPen, "3D 캐릭터 작업실", "3D Character Studio", "캐릭터의 표정과 포즈, 3D 참고 자료", "Build characters, expressions, poses and 3D reference"),
  virtualStudio: item("virtual-studio", "/studio/space", MapIcon, "가상 스튜디오", "Virtual studio", "내 캐릭터로 걷고 만나고 함께 작업하는 공간", "Walk, meet and work together as your character", false, "destination", "contextual", "signed-in"),
  market: item("market", "/market", Store, "소재 마켓", "Asset Market", "호환성과 사용 권리를 확인하고 새 소재 찾기", "Discover assets with compatibility and rights information", false, "discovery", "primary"),
  gallery: item("gallery", "/showcase", Images, "창작 쇼케이스", "Showcase", "다른 창작자의 작품과 제작 흐름", "Meet creators and their work", false, "discovery"),
  explore: item("explore", "/discover", Compass, "작품 찾기", "Discover", "검색이나 취향, 추천으로 원하는 작품 찾기", "Find stories through search, taste and recommendations", false, "discovery", "primary"),
  ranking: item("ranking", "/ranking", TrendingUp, "랭킹", "Rankings", "기간과 지표별 인기 흐름", "See trends across periods and signals", false, "discovery"),
  calendar: item("calendar", "/calendar", CalendarDays, "연재 캘린더", "Release calendar", "독자가 요일별 신작과 새 회차를 찾는 곳", "Find new releases to read by day of the week", false, "discovery"),
  recommend: item("recommend", "/recommend", SlidersHorizontal, "맞춤 추천", "Recommendations", "지금 취향에 맞는 작품", "Find stories matched to your taste", false, "discovery"),
  now: item("now", "/now", Lightbulb, "오늘의 영감", "Daily inspiration", "빈 화면 앞에서도 부담 없이 짧게 시작하기", "A small creative prompt to overcome the blank page", false, "discovery"),
  fortune: item("fortune", "/fortune", Moon, "운세", "Fortune", "오늘의 운세와 별자리, 사주, 궁합, 타로, 독서 처방", "Explore daily fortune, zodiac, saju, compatibility, tarot and reading prescriptions", false, "reference", "directory"),
  bg3d: creationItem("bg3d", "/studio/bg3d", Mountain, "배경 · 3D", "Background · 3D", "장면과 카메라, 원근을 잡아 배경 완성하기", "Frame scenes, cameras and perspective to finish backgrounds"),
  poser: creationItem("poser", "/studio/poser", PersonStanding, "3D 포즈", "3D Pose", "인체 포즈와 카메라 구도 참고 잡기", "Create figure poses and composition references"),
  easyComic: creationItem("easy-comic", "/studio/easy-comic", PanelsTopLeft, "쉬운 웹툰", "Easy Comic", "컷과 대사 중심으로 4컷·세로 웹툰 빠르게 완성하기", "Assemble 4-panel and vertical webtoons fast with cuts and dialogue"),
  motionWebtoon: creationItem("motion-webtoon", "/studio/motion-webtoon", Clapperboard, "모션 웹툰", "Motion Webtoon", "컷에 움직임과 자막을 더해 영상으로 내보내기", "Add motion and captions to cuts and export a video"),
  storyworld: creationItem("storyworld", "/studio/storyworld", GitBranch, "스토리월드", "Storyworld", "인물·장소·사건 관계와 설정 한곳에 정리하기", "Organize characters, locations and story relationships"),
  research: item("research", "/research", Telescope, "리서치 데스크", "Research desk", "출처와 작품, 트렌드 자료를 창작 소재와 판단으로 잇기", "Turn sourced references, works and trends into creative direction"),
  opportunities: item("opportunities", "/opportunities", Trophy, "창작 기회", "Opportunities", "공모전과 지원사업, 제작 기회", "Find contests, programs and opportunities", false, "social"),
  insights: item("insights", "/insights", BarChart3, "트렌드", "Trends", "장르·플랫폼 흐름을 데이터로", "Read genre and platform trends"),
  reviews: item("reviews", "/reviews", MessageSquareQuote, "리뷰", "Reviews", "작품을 깊게 읽고 기록하기", "Read and write thoughtful reviews", false, "social"),
  collaborate: item("collaborate", "/collaborate", Briefcase, "구인·의뢰", "Collaborate", "웹툰 팀원 모집과 작업 의뢰, 작업자 홍보", "Find teammates, commission work and share your skills", false, "social"),
  community: item("community", "/community", MessageCircle, "커뮤니티", "Community", "창작과 감상을 함께 나누기", "Share creation and discovery", false, "social", "primary"),
  play: item("play", "/play", Gamepad2, "놀이터", "Playground", "가볍게 즐기는 인터랙티브 콘텐츠", "Enjoy playful interactive content", false, "social"),
  library: item("library", "/library", Library, "내 서재", "My library", "저장한 작품과 취향을 한곳에서", "Keep saved stories and taste in one place", false, "personal", "contextual", "signed-in"),
  notifications: item("notifications", "/notifications", Bell, "알림 센터", "Notifications", "연재와 제공처 변화, 제작 업무를 한곳에서", "Release, availability and production updates in one place", false, "personal", "contextual", "signed-in"),
  growthLab: creationItem("growth-lab", "/studio/growth", FlaskConical, "성장 실험", "Growth lab", "표지와 제목에 따라 독자 반응이 어떻게 달라지는지 비교", "Compare reader responses to different covers and titles"),
  me: item("me", "/my", UserRound, "내 공간", "My Space", "작품과 활동, 프로필, 계정 관리", "Works, activity, profile and account", false, "personal", "contextual", "signed-in"),
  settings: item("settings", "/settings", Settings, "설정", "Settings", "언어와 데이터, 서비스 환경", "Language, data and service preferences", false, "personal", "contextual", "signed-in"),
  allMenu: item("all-menu", "/sitemap", Grip, "전체 메뉴", "All menu", "모든 기능과 신규 콘텐츠를 한곳에서", "Open every tool, destination and new experience", true, "reference", "primary"),
  help: item("help", "/help", LifeBuoy, "도움말", "Help", "하던 작업에서 바로 해결 방법 찾기", "Find help from the task or problem"),
} as const satisfies Record<string, SiteNavigationItem>;

const I = SITE_NAVIGATION_ITEMS;

/** 작업실에서는 내 작업 옆에 연재 관리를 둔다. 독자용 탐색 메뉴는 그대로 둔다. */
export const TOONSTUDIO_PRIMARY_NAVIGATION = [I.workspaceHome, I.studio, I.production, I.explore, I.community, I.allMenu] as const;

export const TOONSPECTRUM_PRIMARY_NAVIGATION = [I.home, I.studio, I.explore, I.community, I.allMenu] as const;
export const UNIFIED_PRIMARY_NAVIGATION = TOONSPECTRUM_PRIMARY_NAVIGATION;
export const PRIMARY_SITE_NAVIGATION = TOONSPECTRUM_PRIMARY_NAVIGATION;

/** 단일 6대 균형 목적지 지도(3×2 대칭). 내 공간 유틸리티와 공개 홈(/)은 그룹 밖에 둔다. */
export const SITE_NAVIGATION_GROUPS: readonly SiteNavigationGroup[] = [
  {
    id: "create",
    label: { ko: "원고 제작", en: "Create" },
    description: { ko: "콘티를 짜고 컷과 말풍선 그리기", en: "Plan your story, draw panels and add dialogue" },
    journey: "create",
    items: [I.studio, I.make, I.comic, I.easyComic, I.storyworld, I.motionWebtoon],
  },
  {
    id: "stage3d",
    label: { ko: "3D 무대 · 캐릭터", en: "3D Stage & Characters" },
    description: { ko: "3D 배경, 캐릭터, 포즈와 가상 스튜디오", en: "3D backgrounds, characters, poses and virtual studio" },
    journey: "create",
    items: [I.bg3d, I.shaper, I.poser, I.virtualStudio, I.studioAssets],
  },
  {
    id: "publish",
    label: { ko: "연재 · 출고 · 팀", en: "Publish & Team" },
    description: { ko: "회차 마감, 검수, 내보내기와 팀 협업", en: "Manage deadlines, review, export and team collaboration" },
    journey: "publish",
    items: [I.production, I.publish, I.publishFile, I.growthLab, I.workspaceTeam],
  },
  {
    id: "grow",
    label: { ko: "소재 · 리서치 · 배움", en: "Assets, Research & Learn" },
    description: { ko: "소재 찾기, 자료 조사, 배우기와 창작 기회", en: "Find assets, research references, learn and explore opportunities" },
    journey: "create",
    items: [I.market, I.research, I.learn, I.insights, I.opportunities, I.technology],
  },
  {
    id: "discover",
    label: { ko: "작품 찾기", en: "Discover" },
    description: { ko: "오늘 읽을 웹툰과 새로 나온 회차 찾기", en: "Find new webtoons and episodes to read" },
    journey: "start",
    items: [I.explore, I.ranking, I.calendar, I.recommend, I.gallery],
  },
  {
    id: "connect",
    label: { ko: "커뮤니티 · 쉬어가기", en: "Community & Break" },
    description: { ko: "이야기 나누기, 구인·의뢰와 가벼운 휴식", en: "Share stories, collaborate and take a creative break" },
    journey: "collaborate",
    items: [I.community, I.collaborate, I.reviews, I.now, I.play, I.fortune],
  },
];

export const TOONSTUDIO_NAVIGATION_GROUPS = SITE_NAVIGATION_GROUPS;
export const TOONSPECTRUM_NAVIGATION_GROUPS = SITE_NAVIGATION_GROUPS;

/** 모바일 공개 화면과 작업공간에서 같은 순서를 쓴다. 작품별 권한은 각 목적지에서 확인한다. */
export const TOONSTUDIO_MOBILE_TABS = [I.home, I.make, I.studio, I.production] as const;
export const TOONSPECTRUM_MOBILE_TABS = TOONSTUDIO_MOBILE_TABS;
export const UNIFIED_MOBILE_TABS = TOONSPECTRUM_MOBILE_TABS;
export const MOBILE_SITE_TABS = TOONSPECTRUM_MOBILE_TABS;

/** 그룹 밖 고정 내 공간 유틸리티 바. 공개 홈(/)은 브랜드·모바일 홈 탭이 소유한다. */
export const SITE_UTILITY_NAVIGATION = [I.workspaceHome, I.library, I.me, I.notifications, I.settings, I.help] as const;

export function siteNavigationContextForPath(pathname: string): SiteNavigationContext {
  if (isPublicCreativeRoute(pathname)) return "spectrum";
  return resolveSiteRouteNavigationContext(pathname);
}

export function primarySiteNavigationForPath(pathname: string): readonly SiteNavigationItem[] {
  return siteNavigationContextForPath(pathname) === "studio"
    ? TOONSTUDIO_PRIMARY_NAVIGATION
    : TOONSPECTRUM_PRIMARY_NAVIGATION;
}

export function siteNavigationGroupsForPath(_pathname: string): readonly SiteNavigationGroup[] {
  return SITE_NAVIGATION_GROUPS;
}

/** 현재 경로가 속한 지도 구간을 최장 접두사 일치로 찾는다. */
export function siteNavigationGroupForPath(pathname: string): SiteNavigationGroup | null {
  const path = canonicalSitePath(pathname);
  let current: SiteNavigationGroup | null = null;
  let longest = -1;
  for (const group of SITE_NAVIGATION_GROUPS) {
    for (const entry of group.items) {
      const href = canonicalSitePath(entry.href);
      const matches = href === "/"
        ? path === "/"
        : path === href || path.startsWith(`${href}/`);
      if (matches && href.length > longest) {
        current = group;
        longest = href.length;
      }
    }
  }
  return current;
}

export function siteNavigationJourneyForPath(pathname: string): SiteNavigationJourney | null {
  return siteNavigationGroupForPath(pathname)?.journey ?? null;
}

export function mobileSiteTabsForPath(pathname: string): readonly SiteNavigationItem[] {
  return siteNavigationContextForPath(pathname) === "studio"
    ? TOONSTUDIO_MOBILE_TABS
    : TOONSPECTRUM_MOBILE_TABS;
}

export function siteNavigationLocale(locale: string): SiteNavigationLocale {
  return locale.toLowerCase().split(/[-_]/u)[0] === "ko" ? "ko" : "en";
}

export function siteNavigationText(text: SiteNavigationText, locale: string): string {
  return text[siteNavigationLocale(locale)];
}

export interface SiteNavigationExposureContext {
  readonly signedIn: boolean;
  readonly hasTeam: boolean;
  readonly hasProject: boolean;
  readonly isSeller: boolean;
}

export const DIRECTORY_NAVIGATION_EXPOSURE_CONTEXT: SiteNavigationExposureContext = Object.freeze({
  signedIn: true,
  hasTeam: true,
  hasProject: true,
  isSeller: true,
});

export const NAVIGATION_TIER_RANK: Readonly<Record<SiteNavigationTier, number>> = Object.freeze({
  primary: 0,
  contextual: 1,
  directory: 2,
});

function navigationAudienceSatisfied(
  audience: SiteNavigationAudience,
  context: SiteNavigationExposureContext,
): boolean {
  switch (audience) {
    case "public":
      return true;
    case "signed-in":
      return context.signedIn;
    case "team":
      return context.hasTeam;
    case "project":
      return context.hasProject;
  }
}

function isDirectorySurfaceContext(context: SiteNavigationExposureContext): boolean {
  return (
    context === DIRECTORY_NAVIGATION_EXPOSURE_CONTEXT
    || (context.signedIn && context.hasTeam && context.hasProject && context.isSeller)
  );
}

export function effectiveNavigationTier(
  item: SiteNavigationItem,
  context: SiteNavigationExposureContext,
): SiteNavigationTier {
  if (item.tier === "directory") return "directory";
  if (isDirectorySurfaceContext(context)) {
    if (item.tier === "primary") return "primary";
    return item.kind === "destination" ? "primary" : "contextual";
  }
  if (!navigationAudienceSatisfied(item.audience, context)) return "directory";
  return item.tier;
}

const SITE_NAVIGATION_BY_ID: ReadonlyMap<string, SiteNavigationItem> = new Map(
  Object.values(SITE_NAVIGATION_ITEMS).map((item) => [item.id, item] as const),
);

function navigationItemById(id: string): SiteNavigationItem {
  const item = SITE_NAVIGATION_BY_ID.get(id);
  if (!item) throw new Error(`Unknown site navigation item: ${id}`);
  return item;
}

const DIRECTORY_TAIL_IDS: readonly string[] = Object.freeze([
  "workspace-home",
  "library",
  "me",
  "notifications",
  "settings",
  "help",
  "workspace-hub",
  "home",
  "all-menu",
]);

export function directoryNavigationOrder(): readonly SiteNavigationItem[] {
  const items: SiteNavigationItem[] = [];
  for (const group of SITE_NAVIGATION_GROUPS) items.push(...group.items);
  for (const id of DIRECTORY_TAIL_IDS) items.push(navigationItemById(id));
  return Object.freeze(items);
}

export interface SiteNavigationTierResolution {
  readonly primary: readonly SiteNavigationItem[];
  readonly contextual: readonly SiteNavigationItem[];
  readonly directory: readonly SiteNavigationItem[];
}

export function resolveNavigationFor(context: SiteNavigationExposureContext): SiteNavigationTierResolution {
  const primary: SiteNavigationItem[] = [];
  const contextual: SiteNavigationItem[] = [];
  const directory: SiteNavigationItem[] = [];
  for (const item of directoryNavigationOrder()) {
    const tier = effectiveNavigationTier(item, context);
    if (tier === "primary") primary.push(item);
    else if (tier === "contextual") contextual.push(item);
    else directory.push(item);
  }
  return Object.freeze({
    primary: Object.freeze(primary),
    contextual: Object.freeze(contextual),
    directory: Object.freeze(directory),
  });
}

function navigationComparator(context: SiteNavigationExposureContext) {
  const orderIndex = new Map(directoryNavigationOrder().map((entry, index) => [entry.id, index]));
  const rankOf = (entry: SiteNavigationItem) => NAVIGATION_TIER_RANK[effectiveNavigationTier(entry, context)];
  const at = (entry: SiteNavigationItem) => orderIndex.get(entry.id) ?? Number.MAX_SAFE_INTEGER;
  return (a: SiteNavigationItem, b: SiteNavigationItem) => rankOf(a) - rankOf(b) || at(a) - at(b);
}

export function resolveNavigationGroupsFor(
  context: SiteNavigationExposureContext = DIRECTORY_NAVIGATION_EXPOSURE_CONTEXT,
): readonly SiteNavigationGroup[] {
  const compare = navigationComparator(context);
  return Object.freeze(
    SITE_NAVIGATION_GROUPS.map((group) =>
      Object.freeze({ ...group, items: Object.freeze([...group.items].sort(compare)) }),
    ),
  );
}

export function resolveNavigationOrder(
  context: SiteNavigationExposureContext = DIRECTORY_NAVIGATION_EXPOSURE_CONTEXT,
): readonly SiteNavigationItem[] {
  return Object.freeze([...directoryNavigationOrder()].sort(navigationComparator(context)));
}
