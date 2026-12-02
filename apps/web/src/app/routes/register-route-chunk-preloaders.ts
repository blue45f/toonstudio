import { registerRouteChunkLoaders, type RouteChunkLoaderEntry } from "@/shared/lib/route-chunk-preload";

/** 접두사 → 청크 로더. 가장 긴 접두사가 먼저 매칭된다. */
export const APP_ROUTE_CHUNK_LOADERS: readonly RouteChunkLoaderEntry[] = [
  ["/studio/new", () => import("@/domains/creator/studio-shell/StudioModeProjectCreatePage")],
  ["/studio/poser", () => import("@/domains/creator/scene-3d/StudioPoserPage")],
  ["/community", () => import("@/domains/community/CommunityPage")],
  ["/discover", () => import("@/domains/catalog/DiscoverHubPage")],
  ["/explore", () => import("@/domains/catalog/ExplorePage")],
  ["/search", () => import("@/domains/catalog/SearchPage")],
  ["/library", () => import("@/domains/catalog/LibraryPage")],
  ["/ranking", () => import("@/domains/catalog/RankingPage")],
  ["/create", () => import("@/domains/creator/CreateStartPage")],
  ["/pricing", () => import("./pricing-page")],
];

registerRouteChunkLoaders(APP_ROUTE_CHUNK_LOADERS);
