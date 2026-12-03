import { lazyRetry } from "@/shared/lib/lazy-retry";

export const ProductionLandingPage = lazyRetry(
  () => import("@/domains/creator/production-hub/ProductionLandingPage").then((module) => ({
    default: module.ProductionLandingPage,
  })),
  "ProductionLandingPage",
);

export const ProductionProjectDirectory = lazyRetry(
  () => import("@/domains/creator/production-hub/ProductionProjectDirectory").then((module) => ({
    default: module.ProductionProjectDirectory,
  })),
  "ProductionProjectDirectory",
);

export const ProductionProjectPage = lazyRetry(
  () => import("@/domains/creator/production-hub/ProductionHubPage").then((module) => ({
    default: module.ProductionProjectPage,
  })),
  "ProductionProjectPage",
);

export const ProductionEpisodeRoomPage = lazyRetry(
  () => import("@/domains/creator/production-hub/ProductionHubPage").then((module) => ({
    default: module.ProductionEpisodeRoomPage,
  })),
  "ProductionEpisodeRoomPage",
);

export const ProductionExternalReviewPage = lazyRetry(
  () => import("@/domains/creator/production-hub/ProductionExternalReviewPage").then((module) => ({
    default: module.ProductionExternalReviewPage,
  })),
  "ProductionExternalReviewPage",
);

export const StudioPinnedReviewSharePage = lazyRetry(
  () => import("@/domains/creator/review-share/StudioPinnedReviewSharePage").then((module) => ({
    default: module.StudioPinnedReviewSharePage,
  })),
  "StudioPinnedReviewSharePage",
);

export const VersionSharePage = lazyRetry(
  () => import("@/domains/creator/production-hub/VersionSharePage").then((module) => ({
    default: module.VersionSharePage,
  })),
  "VersionSharePage",
);

export const TeamPeoplePage = lazyRetry(
  () => import("@/domains/creator/production-hub/TeamPeoplePage").then((m) => ({ default: m.TeamPeoplePage })),
  "TeamPeoplePage",
);
export const OrganizationHomePage = lazyRetry(
  () => import("@/domains/creator/production-hub/OrganizationHomePage").then((m) => ({ default: m.OrganizationHomePage })),
  "OrganizationHomePage",
);
export const TeamWorkspacePage = lazyRetry(
  () => import("@/domains/creator/production-hub/TeamWorkspacePage").then((m) => ({ default: m.TeamWorkspacePage })),
  "TeamWorkspacePage",
);
export const TeamWorkspaceJoinPage = lazyRetry(
  () => import("@/domains/creator/production-hub/TeamWorkspaceJoinPage").then((m) => ({ default: m.TeamWorkspaceJoinPage })),
  "TeamWorkspaceJoinPage",
);
export const TeamWorkspaceUsagePage = lazyRetry(
  () => import("@/domains/creator/production-hub/TeamWorkspaceUsagePage").then((m) => ({ default: m.TeamWorkspaceUsagePage })),
  "TeamWorkspaceUsagePage",
);
