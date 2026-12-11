import { lazyRetry } from "@/shared/lib/lazy-retry";
import { lazyPage } from "./lazy-page";

export const CatalogResearchPage = lazyPage(() => import("@/domains/creator-resources/CatalogResearchPage"), "CatalogResearchPage");
// /research 는 앱 계층 래퍼를 거쳐 문장 허브의 "AI로 다듬기"(선택 기능)를 주입받는다.
export const CreatorHubPage = lazyRetry(
  () => import("./research-home-route").then((m) => ({ default: m.ResearchHomeRoute })),
  "CreatorHubPage",
);
export const NowPage = lazyPage(() => import("@/domains/creator-resources/NowPage"), "NowPage");
export const OpportunitiesPage = lazyPage(() => import("@/domains/creator-resources/ResourceSearchPage"), "OpportunitiesPage");
export const ReferenceAssetsPage = lazyPage(() => import("@/domains/creator-resources/ReferenceAssetsPage"), "ReferenceAssetsPage");
export const MaterialAtlasPage = lazyPage(() => import("@/domains/creator-resources/MaterialAtlasPage"), "MaterialAtlasPage");
export const WorksPage = lazyPage(() => import("@/domains/creator-resources/ResourceSearchPage"), "WorksPage");
export const PolyHavenPage = lazyPage(() => import("@/domains/creator-resources/ResourceSearchPage"), "PolyHavenPage");
export const AmbientCgPage = lazyPage(() => import("@/domains/creator-resources/ResourceSearchPage"), "AmbientCgPage");
export const NasaImagesPage = lazyPage(() => import("@/domains/creator-resources/ResourceSearchPage"), "NasaImagesPage");
export const VamCollectionsPage = lazyPage(() => import("@/domains/creator-resources/ResourceSearchPage"), "VamCollectionsPage");
export const RijksmuseumPage = lazyPage(() => import("@/domains/creator-resources/ResourceSearchPage"), "RijksmuseumPage");
export const GoogleFontsPage = lazyPage(() => import("@/domains/creator-resources/ResourceSearchPage"), "GoogleFontsPage");
export const GbifPage = lazyPage(() => import("@/domains/creator-resources/ResourceSearchPage"), "GbifPage");
export const MusicBrainzPage = lazyPage(() => import("@/domains/creator-resources/ResourceSearchPage"), "MusicBrainzPage");
export const InternetArchivePage = lazyPage(() => import("@/domains/creator-resources/ResourceSearchPage"), "InternetArchivePage");
export const MetWeatherPage = lazyPage(() => import("@/domains/creator-resources/ResourceSearchPage"), "MetWeatherPage");
export const KoreanHeritagePage = lazyPage(() => import("@/domains/creator-resources/ResourceSearchPage"), "KoreanHeritagePage");
export const NeisSchoolPage = lazyPage(() => import("@/domains/creator-resources/ResourceSearchPage"), "NeisSchoolPage");
export const TourApiPage = lazyPage(() => import("@/domains/creator-resources/ResourceSearchPage"), "TourApiPage");
export const KoreanDictionaryPage = lazyPage(() => import("@/domains/creator-resources/ResourceSearchPage"), "KoreanDictionaryPage");
export const SmithsonianPage = lazyPage(() => import("@/domains/creator-resources/ResourceSearchPage"), "SmithsonianPage");
export const WikimediaInterestPage = lazyPage(() => import("@/domains/creator-resources/ResourceSearchPage"), "WikimediaInterestPage");
export const EuropeanaPage = lazyPage(() => import("@/domains/creator-resources/ResourceSearchPage"), "EuropeanaPage");
export const DplaPage = lazyPage(() => import("@/domains/creator-resources/ResourceSearchPage"), "DplaPage");
export const OpenDataLabPage = lazyPage(() => import("@/domains/creator-resources/OpenDataLabPage"), "OpenDataLabPage");
export const OpenDataNasaPage = lazyPage(() => import("@/domains/creator-resources/ResourceSearchPage"), "OpenDataNasaPage");
export const OpenDataGbifPage = lazyPage(() => import("@/domains/creator-resources/ResourceSearchPage"), "OpenDataGbifPage");
export const OpenDataVamPage = lazyPage(() => import("@/domains/creator-resources/ResourceSearchPage"), "OpenDataVamPage");
export const OpenDataMusicBrainzPage = lazyPage(() => import("@/domains/creator-resources/ResourceSearchPage"), "OpenDataMusicBrainzPage");
export const OpenDataInternetArchivePage = lazyPage(() => import("@/domains/creator-resources/ResourceSearchPage"), "OpenDataInternetArchivePage");
export const OpenDataSmithsonianPage = lazyPage(() => import("@/domains/creator-resources/ResourceSearchPage"), "OpenDataSmithsonianPage");
export const OpenDataEuropeanaPage = lazyPage(() => import("@/domains/creator-resources/ResourceSearchPage"), "OpenDataEuropeanaPage");
export const OpenDataDplaPage = lazyPage(() => import("@/domains/creator-resources/ResourceSearchPage"), "OpenDataDplaPage");
export const OpenDataKheritagePage = lazyPage(() => import("@/domains/creator-resources/ResourceSearchPage"), "OpenDataKheritagePage");
export const OpenDataTourApiPage = lazyPage(() => import("@/domains/creator-resources/ResourceSearchPage"), "OpenDataTourApiPage");
export const OpenDataKoreanPage = lazyPage(() => import("@/domains/creator-resources/ResourceSearchPage"), "OpenDataKoreanPage");
export const OpenDataWikimediaPage = lazyPage(() => import("@/domains/creator-resources/ResourceSearchPage"), "OpenDataWikimediaPage");
export const OpenDataAmbientCgPage = lazyPage(() => import("@/domains/creator-resources/ResourceSearchPage"), "OpenDataAmbientCgPage");
export const OpenDataNeisPage = lazyPage(() => import("@/domains/creator-resources/ResourceSearchPage"), "OpenDataNeisPage");
export const GlobalBooksPage = lazyPage(() => import("@/domains/creator-resources/GlobalBooksPage"), "GlobalBooksPage");
// 제작 레시피는 학습 셸로 감싼 요소를 한 청크로 지연 로딩한다(셸이 학습 콘텐츠를 끌어오므로
// 라우트 표가 셸을 정적으로 import하면 앱 진입 번들에 섞인다 — learn-recipes-route.tsx 참조).
export const LearnRecipesRoute = lazyPage(() => import("./learn-recipes-route"), "LearnRecipesRoute");
export const StoryLabPage = lazyPage(() => import("@/domains/creator-resources/StoryLabPage"), "StoryLabPage");
export const PublishingPage = lazyPage(() => import("@/domains/creator-resources/PublishingPage"), "PublishingPage");
export const OpenCreationPage = lazyPage(() => import("@/domains/creator-resources/OpenCreationPage"), "OpenCreationPage");
export const SourcesPage = lazyPage(() => import("@/domains/creator-resources/SourcesPage"), "SourcesPage");
export const ContentPacksPage = lazyPage(() => import("@/domains/creator-resources/ContentPacksPage"), "ContentPacksPage");
export const EducationHubPage = lazyPage(() => import("@/domains/creator-ecosystem/EducationHubPage"), "EducationHubPage");
export const CollaborationHubPage = lazyPage(() => import("@/domains/creator-ecosystem/CollaborationHubPage"), "CollaborationHubPage");
export const FandomCosplayPage = lazyPage(() => import("@/domains/creator-ecosystem/FandomCosplayPage"), "FandomCosplayPage");
export const ComicLibraryPage = lazyPage(() => import("@/domains/creator-ecosystem/ComicLibraryPage"), "ComicLibraryPage");
