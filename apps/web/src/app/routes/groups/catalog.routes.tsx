import { withRouteBreadcrumb } from "@/app/components/breadcrumb";
import { defineAppRoutes } from "../app-route-definition";
import { resolveBreadcrumbTrail } from "../route-breadcrumb";
import { TitleEpisodesRedirect } from "./catalog-title-redirects";
import { lazyRetry } from "@/shared/lib/lazy-retry";

const c = <T extends Record<string, unknown>, K extends keyof T>(loader: () => Promise<T>, k: K) =>
  lazyRetry(() => loader().then((m) => ({ default: m[k] as React.ComponentType })), String(k));

const HomePage = c(() => import("@/domains/marketing/UnifiedHomePage"), "UnifiedHomePage");
const DiscoverHubPage = c(() => import("@/domains/catalog/DiscoverHubPage"), "DiscoverHubPage");
const RankingPage = c(() => import("@/domains/catalog/RankingPage"), "RankingPage");
const SearchPage = c(() => import("@/domains/catalog/SearchPage"), "SearchPage");
const RecommendPage = c(() => import("@/domains/catalog/RecommendPage"), "RecommendPage");
const ExplorePage = c(() => import("@/domains/catalog/ExplorePage"), "ExplorePage");
const CalendarPage = c(() => import("@/domains/catalog/CalendarPage"), "CalendarPage");
const LibraryPage = c(() => import("@/domains/catalog/LibraryPage"), "LibraryPage");
const ComparePage = c(() => import("@/domains/catalog/ComparePage"), "ComparePage");
const StudioCompetitorBenchmarkPage = c(() => import("@/domains/showcase/StudioCompetitorBenchmarkPage"), "StudioCompetitorBenchmarkPage");
const ToonStudioTechShowcasePage = c(() => import("@/domains/showcase/ToonStudioTechShowcasePage"), "ToonStudioTechShowcasePage");
const StudioInfraArchitecturePage = c(() => import("@/domains/creator/public/studio-zero-overage-infra"), "StudioInfraArchitecturePage");
const RandomPage = c(() => import("@/domains/catalog/RandomPage"), "RandomPage");
const InsightsPage = c(() => import("@/domains/catalog/InsightsPage"), "InsightsPage");
const TitleDetailPage = c(() => import("@/domains/catalog/TitleDetailPage"), "TitleDetailPage");
const TitleReaderPage = c(() => import("@/domains/catalog/TitleReaderPage"), "TitleReaderPage");
const AuthorPage = c(() => import("@/domains/catalog/AuthorPage"), "AuthorPage");
const TagsPage = c(() => import("@/domains/catalog/TagsPage"), "TagsPage");
const AuthorsPage = c(() => import("@/domains/catalog/AuthorsPage"), "AuthorsPage");
const NewsPage = c(() => import("@/domains/catalog/NewsPage"), "NewsPage");
const GuidePage = c(() => import("@/domains/catalog/GuidePage"), "GuidePage");

export const catalogRoutes = defineAppRoutes([
  { id: "catalog-home", path: "/", element: <HomePage /> },
  { id: "catalog-discover", path: "/discover", element: withRouteBreadcrumb(resolveBreadcrumbTrail("/discover"), <DiscoverHubPage />) },
  { id: "catalog-ranking", path: "/ranking", element: withRouteBreadcrumb(resolveBreadcrumbTrail("/ranking"), <RankingPage />) },
  { id: "catalog-search", path: "/search", element: withRouteBreadcrumb(resolveBreadcrumbTrail("/search"), <SearchPage />) },
  { id: "catalog-recommend", path: "/recommend", element: withRouteBreadcrumb(resolveBreadcrumbTrail("/recommend"), <RecommendPage />) },
  { id: "catalog-explore", path: "/explore", element: withRouteBreadcrumb(resolveBreadcrumbTrail("/explore"), <ExplorePage />) },
  { id: "catalog-calendar", path: "/calendar", element: withRouteBreadcrumb(resolveBreadcrumbTrail("/calendar"), <CalendarPage />) },
  { id: "catalog-library", path: "/library", element: withRouteBreadcrumb(resolveBreadcrumbTrail("/library"), <LibraryPage />) },
  { id: "catalog-compare", path: "/compare", element: withRouteBreadcrumb(resolveBreadcrumbTrail("/compare"), <ComparePage />) },
  { id: "catalog-compare-studio", path: "/compare/studio", element: <StudioCompetitorBenchmarkPage /> },
  { id: "catalog-tech", path: "/tech", element: <ToonStudioTechShowcasePage /> },
  { id: "catalog-tech-infrastructure", path: "/tech/infrastructure", element: <StudioInfraArchitecturePage /> },
  { id: "catalog-docs-infrastructure", path: "/docs/infrastructure", element: <StudioInfraArchitecturePage /> },
  { id: "catalog-random", path: "/random", element: withRouteBreadcrumb(resolveBreadcrumbTrail("/random"), <RandomPage />) },
  { id: "catalog-insights", path: "/insights", element: withRouteBreadcrumb(resolveBreadcrumbTrail("/insights"), <InsightsPage />) },
  { id: "catalog-tags", path: "/tags", element: withRouteBreadcrumb(resolveBreadcrumbTrail("/tags"), <TagsPage />) },
  { id: "catalog-authors", path: "/authors", element: withRouteBreadcrumb(resolveBreadcrumbTrail("/authors"), <AuthorsPage />) },
  { id: "catalog-news", path: "/news", element: withRouteBreadcrumb(resolveBreadcrumbTrail("/news"), <NewsPage />) },
  { id: "catalog-guide", path: "/guide", element: withRouteBreadcrumb(resolveBreadcrumbTrail("/guide"), <GuidePage />) },
  { id: "catalog-title", path: "/title/:slug", element: <TitleDetailPage /> },
  { id: "catalog-title-episodes", path: "/title/:slug/episodes", element: <TitleEpisodesRedirect /> },
  { id: "catalog-title-read", path: "/title/:slug/read/:episode", element: <TitleReaderPage /> },
  { id: "catalog-author", path: "/author/:name", element: <AuthorPage /> },
]);
