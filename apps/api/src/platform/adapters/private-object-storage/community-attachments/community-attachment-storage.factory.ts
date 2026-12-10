import { Logger } from "@nestjs/common";

import { resolvePrivateObjectStoragePlan } from "../private-object-storage.config";
import { resolvePrivateObjectStorageWriteAdmission, type PrivateObjectStorageWriteAdmission } from "../private-object-storage-write-admission";
import type { S3CompatibleObjectStorageRuntime } from "../s3-compatible-object-storage.client";
import { R2CommunityAttachmentStorage } from "./community-attachment-storage.client";
import { COMMUNITY_ATTACHMENT_STORAGE, type CommunityAttachmentStoragePort } from "./community-attachment-storage.port";

export function createCommunityAttachmentStorage(
  environment: Readonly<Record<string, string | undefined>>,
  runtime: S3CompatibleObjectStorageRuntime = { fetch: globalThis.fetch.bind(globalThis), now: Date.now },
  admission?: PrivateObjectStorageWriteAdmission,
): CommunityAttachmentStoragePort | null {
  if (environment.COMMUNITY_ATTACHMENTS_ENABLED !== "true") return null;
  try {
    const plan = resolvePrivateObjectStoragePlan(environment);
    const config = plan?.s3["cloudflare-r2"];
    if (!plan || plan.compatibilityMode !== "purpose-routed"
      || plan.routing.export !== "cloudflare-r2" || !config?.buckets.export) return null;
    return new R2CommunityAttachmentStorage(config, runtime,
      admission ?? resolvePrivateObjectStorageWriteAdmission(environment, plan.routing) ?? undefined);
  } catch {
    Logger.warn("community_attachment_configuration_unavailable", "CommunityAttachmentStorage");
    return null;
  }
}

export const communityAttachmentStorageProvider = {
  provide: COMMUNITY_ATTACHMENT_STORAGE,
  useFactory: () => createCommunityAttachmentStorage(process.env),
};
