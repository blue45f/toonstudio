import { lazyRetry } from "@/shared/lib/lazy-retry";

export const HomePage = lazyRetry(
  () => import("@/domains/marketing/UnifiedHomePage").then((module) => ({ default: module.UnifiedHomePage })),
  "UnifiedHomePage",
);
export const DiscoverHubPage = lazyRetry(
  () => import("@/domains/catalog/DiscoverHubPage").then((module) => ({ default: module.DiscoverHubPage })),
  "DiscoverHubPage",
);
export const RankingPage = lazyRetry(
  () => import("@/domains/catalog/RankingPage").then((module) => ({ default: module.RankingPage })),
  "RankingPage",
);
export const SearchPage = lazyRetry(
  () => import("@/domains/catalog/SearchPage").then((module) => ({ default: module.SearchPage })),
  "SearchPage",
);
export const RecommendPage = lazyRetry(
  () => import("@/domains/catalog/RecommendPage").then((module) => ({ default: module.RecommendPage })),
  "RecommendPage",
);
export const ExplorePage = lazyRetry(
  () => import("@/domains/catalog/ExplorePage").then((module) => ({ default: module.ExplorePage })),
  "ExplorePage",
);
export const CalendarPage = lazyRetry(
  () => import("@/domains/catalog/CalendarPage").then((module) => ({ default: module.CalendarPage })),
  "CalendarPage",
);
export const LibraryPage = lazyRetry(
  () => import("@/domains/catalog/LibraryPage").then((module) => ({ default: module.LibraryPage })),
  "LibraryPage",
);
export const ComparePage = lazyRetry(
  () => import("@/domains/catalog/ComparePage").then((module) => ({ default: module.ComparePage })),
  "ComparePage",
);
export const StudioCompetitorBenchmarkPage = lazyRetry(
  () =>
    import("@/domains/showcase/StudioCompetitorBenchmarkPage").then((module) => ({
      default: module.StudioCompetitorBenchmarkPage,
    })),
  "StudioCompetitorBenchmarkPage",
);
export const ToonStudioTechShowcasePage = lazyRetry(
  () =>
    import("@/domains/showcase/ToonStudioTechShowcasePage").then((module) => ({
      default: module.ToonStudioTechShowcasePage,
    })),
  "ToonStudioTechShowcasePage",
);
export const StudioInfraArchitecturePage = lazyRetry(
  () =>
    import("@/domains/creator/public/studio-zero-overage-infra").then((module) => ({
      default: module.StudioInfraArchitecturePage,
    })),
  "StudioInfraArchitecturePage",
);
export const RandomPage = lazyRetry(
  () => import("@/domains/catalog/RandomPage").then((module) => ({ default: module.RandomPage })),
  "RandomPage",
);
export const InsightsPage = lazyRetry(
  () => import("@/domains/catalog/InsightsPage").then((module) => ({ default: module.InsightsPage })),
  "InsightsPage",
);
export const TitleDetailPage = lazyRetry(
  () => import("@/domains/catalog/TitleDetailPage").then((module) => ({ default: module.TitleDetailPage })),
  "TitleDetailPage",
);
export const TitleReaderPage = lazyRetry(
  () => import("@/domains/catalog/TitleReaderPage").then((module) => ({ default: module.TitleReaderPage })),
  "TitleReaderPage",
);
export const AuthorPage = lazyRetry(
  () => import("@/domains/catalog/AuthorPage").then((module) => ({ default: module.AuthorPage })),
  "AuthorPage",
);
export const TagsPage = lazyRetry(
  () => import("@/domains/catalog/TagsPage").then((module) => ({ default: module.TagsPage })),
  "TagsPage",
);
export const AuthorsPage = lazyRetry(
  () => import("@/domains/catalog/AuthorsPage").then((module) => ({ default: module.AuthorsPage })),
  "AuthorsPage",
);
export const NewsPage = lazyRetry(
  () => import("@/domains/catalog/NewsPage").then((module) => ({ default: module.NewsPage })),
  "NewsPage",
);
export const GuidePage = lazyRetry(
  () => import("@/domains/catalog/GuidePage").then((module) => ({ default: module.GuidePage })),
  "GuidePage",
);
