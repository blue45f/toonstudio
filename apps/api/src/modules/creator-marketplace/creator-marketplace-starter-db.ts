import {
  CreatorMarketplaceResourceManifestSchema,
  type CreatorMarketplaceResourceRecord,
} from "@toonstudio/contracts/creator-marketplace-resource-contract";

import { creatorMarketplacePackageModeration } from "../../platform/database/creator-marketplace-package-moderation.schema";
import { creatorMarketplaceResources } from "../../platform/database/creator-marketplace-resource.schema";
import { users } from "../../platform/database/schema";

import type { db } from "../../platform/database";

type DatabaseTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * 공식·CC0·GPT25·절차형 스타터 카탈로그를 처음 획득/설치 확인할 때
 * DB FK·트리거 무결성 안에서 1회 materialize한다.
 */
export async function ensureStarterMarketplaceResourceInTransaction(
  transaction: DatabaseTransaction,
  starter: CreatorMarketplaceResourceRecord,
): Promise<{ publisherId: string; packageId: string }> {
  const publisherEmail = `starter-${starter.publisher.id}@system.toonstudio.invalid`;
  await transaction
    .insert(users)
    .values({
      id: starter.publisher.id,
      name: starter.publisher.name,
      email: publisherEmail,
      avatar: starter.publisher.avatar ?? null,
      role: "user",
      status: "active",
    })
    .onConflictDoNothing({ target: users.id });

  const {
    id: _id,
    publisher: _publisher,
    createdAt: _createdAt,
    updatedAt: _updatedAt,
    isOwner: _isOwner,
    access: _access,
    catalog: _catalog,
    manifestHash,
    manifestByteSize,
    ...publicManifest
  } = starter;
  const manifest = CreatorMarketplaceResourceManifestSchema.parse({
    ...publicManifest,
    rightsConfirmed: true,
  });

  await transaction
    .insert(creatorMarketplaceResources)
    .values({
      id: starter.id,
      publisherId: starter.publisher.id,
      packageId: starter.packageId,
      name: starter.name,
      description: starter.description,
      tags: [...starter.tags],
      kind: starter.kind,
      resourceVersion: starter.resourceVersion,
      releaseOrdinal: 1,
      semverContractVersion: 2,
      minimumStudioVersion: starter.minimumStudioVersion,
      license: starter.license,
      provenanceOrigin: starter.provenance.origin,
      manifest,
      manifestHash,
      manifestByteSize,
      hidden: false,
      delistedAt: null,
      createdAt: new Date(starter.createdAt),
      updatedAt: new Date(starter.updatedAt),
    })
    .onConflictDoNothing({ target: creatorMarketplaceResources.id });

  await transaction
    .insert(creatorMarketplacePackageModeration)
    .values({
      publisherId: starter.publisher.id,
      packageId: starter.packageId,
      state: "active",
      revision: 0,
    })
    .onConflictDoNothing({
      target: [
        creatorMarketplacePackageModeration.publisherId,
        creatorMarketplacePackageModeration.packageId,
      ],
    });

  return { publisherId: starter.publisher.id, packageId: starter.packageId };
}
