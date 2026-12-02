import { lazyRetry } from "@/shared/lib/lazy-retry";

export const CatalogResearchPage = lazyRetry(
  () => import("@/domains/creator-resources/CatalogResearchPage").then((m) => ({ default: m.CatalogResearchPage })),
  "CatalogResearchPage",
);
// /research 는 앱 계층 래퍼를 거쳐 문장 허브의 "AI로 다듬기"(선택 기능)를 주입받는다.
export const CreatorHubPage = lazyRetry(
  () => import("./research-home-route").then((m) => ({ default: m.ResearchHomeRoute })),
  "CreatorHubPage",
);
export const NowPage = lazyRetry(
  () => import("@/domains/creator-resources/NowPage").then((m) => ({ default: m.NowPage })),
  "NowPage",
);
export const OpportunitiesPage = lazyRetry(
  () => import("@/domains/creator-resources/ResourceSearchPage").then((m) => ({ default: m.OpportunitiesPage })),
  "OpportunitiesPage",
);
export const ReferenceAssetsPage = lazyRetry(
  () => import("@/domains/creator-resources/ReferenceAssetsPage").then((m) => ({ default: m.ReferenceAssetsPage })),
  "ReferenceAssetsPage",
);
export const MaterialAtlasPage = lazyRetry(
  () => import("@/domains/creator-resources/MaterialAtlasPage").then((m) => ({ default: m.MaterialAtlasPage })),
  "MaterialAtlasPage",
);
export const WorksPage = lazyRetry(
  () => import("@/domains/creator-resources/ResourceSearchPage").then((m) => ({ default: m.WorksPage })),
  "WorksPage",
);
export const PolyHavenPage = lazyRetry(
  () => import("@/domains/creator-resources/ResourceSearchPage").then((m) => ({ default: m.PolyHavenPage })),
  "PolyHavenPage",
);
export const AmbientCgPage = lazyRetry(
  () => import("@/domains/creator-resources/ResourceSearchPage").then((m) => ({ default: m.AmbientCgPage })),
  "AmbientCgPage",
);
export const NasaImagesPage = lazyRetry(
  () => import("@/domains/creator-resources/ResourceSearchPage").then((m) => ({ default: m.NasaImagesPage })),
  "NasaImagesPage",
);
export const VamCollectionsPage = lazyRetry(
  () => import("@/domains/creator-resources/ResourceSearchPage").then((m) => ({ default: m.VamCollectionsPage })),
  "VamCollectionsPage",
);
export const RijksmuseumPage = lazyRetry(
  () => import("@/domains/creator-resources/ResourceSearchPage").then((m) => ({ default: m.RijksmuseumPage })),
  "RijksmuseumPage",
);
export const GoogleFontsPage = lazyRetry(
  () => import("@/domains/creator-resources/ResourceSearchPage").then((m) => ({ default: m.GoogleFontsPage })),
  "GoogleFontsPage",
);
export const GbifPage = lazyRetry(
  () => import("@/domains/creator-resources/ResourceSearchPage").then((m) => ({ default: m.GbifPage })),
  "GbifPage",
);
export const MusicBrainzPage = lazyRetry(
  () => import("@/domains/creator-resources/ResourceSearchPage").then((m) => ({ default: m.MusicBrainzPage })),
  "MusicBrainzPage",
);
export const InternetArchivePage = lazyRetry(
  () => import("@/domains/creator-resources/ResourceSearchPage").then((m) => ({ default: m.InternetArchivePage })),
  "InternetArchivePage",
);
export const MetWeatherPage = lazyRetry(
  () => import("@/domains/creator-resources/ResourceSearchPage").then((m) => ({ default: m.MetWeatherPage })),
  "MetWeatherPage",
);
export const KoreanHeritagePage = lazyRetry(
  () => import("@/domains/creator-resources/ResourceSearchPage").then((m) => ({ default: m.KoreanHeritagePage })),
  "KoreanHeritagePage",
);
export const NeisSchoolPage = lazyRetry(
  () => import("@/domains/creator-resources/ResourceSearchPage").then((m) => ({ default: m.NeisSchoolPage })),
  "NeisSchoolPage",
);
export const TourApiPage = lazyRetry(
  () => import("@/domains/creator-resources/ResourceSearchPage").then((m) => ({ default: m.TourApiPage })),
  "TourApiPage",
);
export const KoreanDictionaryPage = lazyRetry(
  () => import("@/domains/creator-resources/ResourceSearchPage").then((m) => ({ default: m.KoreanDictionaryPage })),
  "KoreanDictionaryPage",
);
export const SmithsonianPage = lazyRetry(
  () => import("@/domains/creator-resources/ResourceSearchPage").then((m) => ({ default: m.SmithsonianPage })),
  "SmithsonianPage",
);
export const WikimediaInterestPage = lazyRetry(
  () => import("@/domains/creator-resources/ResourceSearchPage").then((m) => ({ default: m.WikimediaInterestPage })),
  "WikimediaInterestPage",
);
export const EuropeanaPage = lazyRetry(
  () => import("@/domains/creator-resources/ResourceSearchPage").then((m) => ({ default: m.EuropeanaPage })),
  "EuropeanaPage",
);
export const DplaPage = lazyRetry(
  () => import("@/domains/creator-resources/ResourceSearchPage").then((m) => ({ default: m.DplaPage })),
  "DplaPage",
);
export const OpenDataLabPage = lazyRetry(
  () => import("@/domains/creator-resources/OpenDataLabPage").then((m) => ({ default: m.OpenDataLabPage })),
  "OpenDataLabPage",
);
export const OpenDataNasaPage = lazyRetry(
  () => import("@/domains/creator-resources/ResourceSearchPage").then((m) => ({ default: m.OpenDataNasaPage })),
  "OpenDataNasaPage",
);
export const OpenDataGbifPage = lazyRetry(
  () => import("@/domains/creator-resources/ResourceSearchPage").then((m) => ({ default: m.OpenDataGbifPage })),
  "OpenDataGbifPage",
);
export const OpenDataVamPage = lazyRetry(
  () => import("@/domains/creator-resources/ResourceSearchPage").then((m) => ({ default: m.OpenDataVamPage })),
  "OpenDataVamPage",
);
export const OpenDataMusicBrainzPage = lazyRetry(
  () => import("@/domains/creator-resources/ResourceSearchPage").then((m) => ({ default: m.OpenDataMusicBrainzPage })),
  "OpenDataMusicBrainzPage",
);
export const OpenDataInternetArchivePage = lazyRetry(
  () => import("@/domains/creator-resources/ResourceSearchPage").then((m) => ({ default: m.OpenDataInternetArchivePage })),
  "OpenDataInternetArchivePage",
);
export const OpenDataSmithsonianPage = lazyRetry(
  () => import("@/domains/creator-resources/ResourceSearchPage").then((m) => ({ default: m.OpenDataSmithsonianPage })),
  "OpenDataSmithsonianPage",
);
export const OpenDataEuropeanaPage = lazyRetry(
  () => import("@/domains/creator-resources/ResourceSearchPage").then((m) => ({ default: m.OpenDataEuropeanaPage })),
  "OpenDataEuropeanaPage",
);
export const OpenDataDplaPage = lazyRetry(
  () => import("@/domains/creator-resources/ResourceSearchPage").then((m) => ({ default: m.OpenDataDplaPage })),
  "OpenDataDplaPage",
);
export const OpenDataKheritagePage = lazyRetry(
  () => import("@/domains/creator-resources/ResourceSearchPage").then((m) => ({ default: m.OpenDataKheritagePage })),
  "OpenDataKheritagePage",
);
export const OpenDataTourApiPage = lazyRetry(
  () => import("@/domains/creator-resources/ResourceSearchPage").then((m) => ({ default: m.OpenDataTourApiPage })),
  "OpenDataTourApiPage",
);
export const OpenDataKoreanPage = lazyRetry(
  () => import("@/domains/creator-resources/ResourceSearchPage").then((m) => ({ default: m.OpenDataKoreanPage })),
  "OpenDataKoreanPage",
);
export const OpenDataWikimediaPage = lazyRetry(
  () => import("@/domains/creator-resources/ResourceSearchPage").then((m) => ({ default: m.OpenDataWikimediaPage })),
  "OpenDataWikimediaPage",
);
export const OpenDataAmbientCgPage = lazyRetry(
  () => import("@/domains/creator-resources/ResourceSearchPage").then((m) => ({ default: m.OpenDataAmbientCgPage })),
  "OpenDataAmbientCgPage",
);
export const OpenDataNeisPage = lazyRetry(
  () => import("@/domains/creator-resources/ResourceSearchPage").then((m) => ({ default: m.OpenDataNeisPage })),
  "OpenDataNeisPage",
);
export const GlobalBooksPage = lazyRetry(
  () => import("@/domains/creator-resources/GlobalBooksPage").then((m) => ({ default: m.GlobalBooksPage })),
  "GlobalBooksPage",
);
// 제작 레시피는 학습 셸로 감싼 요소를 한 청크로 지연 로딩한다(셸이 학습 콘텐츠를 끌어오므로
// 라우트 표가 셸을 정적으로 import하면 앱 진입 번들에 섞인다 — learn-recipes-route.tsx 참조).
export const LearnRecipesRoute = lazyRetry(
  () => import("./learn-recipes-route").then((m) => ({ default: m.LearnRecipesRoute })),
  "LearnRecipesRoute",
);
export const StoryLabPage = lazyRetry(
  () => import("@/domains/creator-resources/StoryLabPage").then((m) => ({ default: m.StoryLabPage })),
  "StoryLabPage",
);
export const PublishingPage = lazyRetry(
  () => import("@/domains/creator-resources/PublishingPage").then((m) => ({ default: m.PublishingPage })),
  "PublishingPage",
);
export const OpenCreationPage = lazyRetry(
  () => import("@/domains/creator-resources/OpenCreationPage").then((m) => ({ default: m.OpenCreationPage })),
  "OpenCreationPage",
);
export const SourcesPage = lazyRetry(
  () => import("@/domains/creator-resources/SourcesPage").then((m) => ({ default: m.SourcesPage })),
  "SourcesPage",
);
export const ContentPacksPage = lazyRetry(
  () => import("@/domains/creator-resources/ContentPacksPage").then((m) => ({ default: m.ContentPacksPage })),
  "ContentPacksPage",
);
export const EducationHubPage = lazyRetry(
  () => import("@/domains/creator-ecosystem/EducationHubPage").then((m) => ({ default: m.EducationHubPage })),
  "EducationHubPage",
);
export const CollaborationHubPage = lazyRetry(
  () => import("@/domains/creator-ecosystem/CollaborationHubPage").then((m) => ({ default: m.CollaborationHubPage })),
  "CollaborationHubPage",
);
export const FandomCosplayPage = lazyRetry(
  () => import("@/domains/creator-ecosystem/FandomCosplayPage").then((m) => ({ default: m.FandomCosplayPage })),
  "FandomCosplayPage",
);
export const ComicLibraryPage = lazyRetry(
  () => import("@/domains/creator-ecosystem/ComicLibraryPage").then((m) => ({ default: m.ComicLibraryPage })),
  "ComicLibraryPage",
);
