import { lazyRetry } from "@/shared/lib/lazy-retry";

export const StudioLocalizationPanel = lazyRetry(
  () => import("./StudioLocalizationPanel").then((module) => ({
    default: module.StudioLocalizationPanel,
  })),
  "StudioDocumentLocalizationPanel",
);
export const StudioReviewPanel = lazyRetry(
  () => import("./StudioReviewPanel").then((module) => ({
    default: module.StudioReviewPanel,
  })),
  "StudioDocumentReviewPanel",
);
