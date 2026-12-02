import { lazyRetry } from "@/shared/lib/lazy-retry";

export const HomePage = lazyRetry(
  () => import("@/domains/marketing/UnifiedHomePage").then((m) => ({ default: m.UnifiedHomePage })),
  "UnifiedHomePage",
);
export const DiscoverHubPage = lazyRetry(
  () => import("@/domains/catalog/DiscoverHubPage").then((m) => ({ default: m.DiscoverHubPage })),
  "DiscoverHubPage",
);
export const RankingPage = lazyRetry(
  () => import("@/domains/catalog/RankingPage").then((m) => ({ default: m.RankingPage })),
  "RankingPage",
);
export const SearchPage = lazyRetry(
  () => import("@/domains/catalog/SearchPage").then((m) => ({ default: m.SearchPage })),
  "SearchPage",
);
export const RecommendPage = lazyRetry(
  () => import("@/domains/catalog/RecommendPage").then((m) => ({ default: m.RecommendPage })),
  "RecommendPage",
);
export const ExplorePage = lazyRetry(
  () => import("@/domains/catalog/ExplorePage").then((m) => ({ default: m.ExplorePage })),
  "ExplorePage",
);
export const CalendarPage = lazyRetry(
  () => import("@/domains/catalog/CalendarPage").then((m) => ({ default: m.CalendarPage })),
  "CalendarPage",
);
export const LibraryPage = lazyRetry(
  () => import("@/domains/catalog/LibraryPage").then((m) => ({ default: m.LibraryPage })),
  "LibraryPage",
);
export const ComparePage = lazyRetry(
  () => import("@/domains/catalog/ComparePage").then((m) => ({ default: m.ComparePage })),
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
  () => import("@/domains/catalog/RandomPage").then((m) => ({ default: m.RandomPage })),
  "RandomPage",
);
export const InsightsPage = lazyRetry(
  () => import("@/domains/catalog/InsightsPage").then((m) => ({ default: m.InsightsPage })),
  "InsightsPage",
);
export const TitleDetailPage = lazyRetry(
  () => import("@/domains/catalog/TitleDetailPage").then((m) => ({ default: m.TitleDetailPage })),
  "TitleDetailPage",
);
export const TitleReaderPage = lazyRetry(
  () => import("@/domains/catalog/TitleReaderPage").then((m) => ({ default: m.TitleReaderPage })),
  "TitleReaderPage",
);
export const AuthorPage = lazyRetry(
  () => import("@/domains/catalog/AuthorPage").then((m) => ({ default: m.AuthorPage })),
  "AuthorPage",
);
export const TagsPage = lazyRetry(
  () => import("@/domains/catalog/TagsPage").then((m) => ({ default: m.TagsPage })),
  "TagsPage",
);
export const AuthorsPage = lazyRetry(
  () => import("@/domains/catalog/AuthorsPage").then((m) => ({ default: m.AuthorsPage })),
  "AuthorsPage",
);
export const NewsPage = lazyRetry(
  () => import("@/domains/catalog/NewsPage").then((m) => ({ default: m.NewsPage })),
  "NewsPage",
);
export const GuidePage = lazyRetry(
  () => import("@/domains/catalog/GuidePage").then((m) => ({ default: m.GuidePage })),
  "GuidePage",
);
