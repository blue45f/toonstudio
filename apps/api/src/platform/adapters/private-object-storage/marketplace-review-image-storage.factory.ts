import { Logger } from "@nestjs/common";

import { resolvePrivateObjectStoragePlan } from "./private-object-storage.config";
import {
  resolvePrivateObjectStorageWriteAdmission,
  type PrivateObjectStorageWriteAdmission,
} from "./private-object-storage-write-admission";
import { R2MarketplaceReviewImageStorage } from "./marketplace-review-image-storage.client";
import { MARKETPLACE_REVIEW_IMAGE_STORAGE, type MarketplaceReviewImageStoragePort } from "./marketplace-review-image-storage.port";
import type { S3CompatibleObjectStorageRuntime } from "./s3-compatible-object-storage.client";

/** 준비되지 않은 사진 설정은 기존 후기와 API 부팅을 막지 않는다. 모든 사진 쓰기는 비활성으로 닫는다. */
export function createMarketplaceReviewImageStorage(
  environment: Readonly<Record<string, string | undefined>>,
  runtime: S3CompatibleObjectStorageRuntime = { fetch: globalThis.fetch.bind(globalThis), now: Date.now },
  admission?: PrivateObjectStorageWriteAdmission,
): MarketplaceReviewImageStoragePort | null {
  if (environment.MARKET_REVIEW_IMAGES_ENABLED !== "true") return null;
  try {
    const plan = resolvePrivateObjectStoragePlan(environment);
    const config = plan?.s3["cloudflare-r2"];
    if (!plan || plan.compatibilityMode !== "purpose-routed"
      || plan.routing.export !== "cloudflare-r2" || !config?.buckets.export) return null;
    return new R2MarketplaceReviewImageStorage(config, runtime,
      admission ?? resolvePrivateObjectStorageWriteAdmission(environment, plan.routing) ?? undefined);
  } catch {
    Logger.warn("review_photos_configuration_unavailable", "MarketplaceReviewImageStorage");
    return null;
  }
}

export const marketplaceReviewImageStorageProvider = {
  provide: MARKETPLACE_REVIEW_IMAGE_STORAGE,
  useFactory: () => createMarketplaceReviewImageStorage(process.env),
};
