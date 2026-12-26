import { readWorkVrmCutStorageBytes } from "../membership-operations/work-vrm-cut-storage-usage";
import { isWorkVrmCutReservedAssetId } from "@toonstudio/contracts/studio-work-vrm-cut";
import { sealWorkVrmCut, type StudioWorkVrmCutSeal } from "./studio-work-vrm-cut.store";
import { StudioWorkAssetNotFoundError, StudioWorkAssetForbiddenError, StudioWorkAssetTypeConflictError, StudioWorkAssetImmutableConflictError, StudioWorkAssetQuotaError, StudioWorkAssetCleanupOwnershipError, StudioWorkAssetReferencedError, StudioWorkAssetStorageReferenceNotFoundError, StudioWorkAssetStorageReferenceConflictError } from "./studio-work-asset-errors";
import { createHash, randomUUID } from "node:crypto";
import { and, asc, count, eq, inArray, ne, or, sql } from "drizzle-orm";
import * as Y from "yjs";
import { canonicalJson } from "@toonstudio/studio-project-model";
import type { StudioScopedWriteContext } from "@toonstudio/contracts/studio-scoped-write";
import { authorizeStudioScopedAssetPurpose } from "./studio-scoped-asset-purpose";
import { normalizeStudioBrushR8TextureGrainSource, serializeStudioBrushR8TextureGrainSourceCanonical } from "@toonstudio/contracts/studio-brush-r8-grain-asset-contract";
import {
  extractStudioLinked3dPassAssetRequirements,
  isStudioLinked3dPassServerAssetId,
  type CreatorWorkLinked3dJsonEnvelope,
} from "@toonstudio/contracts/studio-linked-3d-pass-asset-fence";
import {
  STUDIO_WORK_ASSET_CONTRACT_VERSION,
  STUDIO_WORK_ASSET_MAX_ASSETS_PER_WORK,
  STUDIO_WORK_ASSET_MAX_TOMBSTONES_PER_WORK,
  STUDIO_WORK_ASSET_MAX_TOTAL_BYTES_PER_WORK,
  serializeStudioWorkAssetDescriptorCanonical,
} from "@toonstudio/contracts/studio-work-asset-contract";
import {
  creatorAssetStorageObjects,
  creatorWorkAssetStorageReferences,
  creatorWorkAssets,
  creatorWorkAssetTombstones,
  creatorWorkCollaborators,
  creatorWorkRevisions,
  creatorWorks,
  db,
} from "../../platform/database";
import {
  PRIVATE_OBJECT_STORAGE_LEGACY_CONTRACT_VERSION,
  PrivateObjectReferenceSchema,
  isLocatedPrivateObjectReference,
  samePrivateObjectContent,
  type PrivateObjectPurpose,
  type PrivateObjectReference,
} from "../../platform/adapters/private-object-storage/private-object-storage.contract";

import { resolveCreatorCollaborationAccess } from "./creator-collaboration.policy";
import {
  loadStudioCrdtDocumentInTransaction,
  withStudioCrdtWorkMutationLock,
} from "./studio-crdt.repository";
import {
  enforceMembershipGeneratedStorageQuota,
  enforceMembershipUploadQuota,
} from "../membership-operations/membership-resource-quota";

import type {
  CreatorCollaborationAccess,
  CreatorCollaborationMembershipLike,
} from "./creator-collaboration.policy";
import type {
  DrizzleStudioCrdtTransaction,
  StudioCrdtHydrationState,
} from "./studio-crdt.repository";
import type {
  StudioWorkAssetDescriptor,
  StudioWorkAssetIntrinsicImage,
  StudioWorkAssetManifest,
  StudioWorkAssetType,
} from "@toonstudio/contracts/studio-work-asset-contract";

export {
  StudioWorkAssetCleanupOwnershipError,
  StudioWorkAssetForbiddenError,
  StudioWorkAssetImmutableConflictError,
  StudioWorkAssetNotFoundError,
  StudioWorkAssetQuotaError,
  StudioWorkAssetReferencedError,
  StudioWorkAssetStorageReferenceConflictError,
  StudioWorkAssetStorageReferenceNotFoundError,
  StudioWorkAssetTypeConflictError,
} from "./studio-work-asset-errors";

export const STUDIO_WORK_ASSET_REPOSITORY = Symbol("STUDIO_WORK_ASSET_REPOSITORY");

type DrizzleStudioWorkAssetTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

export type StudioWorkAssetGeneratedObjectPurpose = Exclude<
  PrivateObjectPurpose,
  "source"
>;

export interface StudioWorkAssetStorageReference {
  readonly workId: string;
  readonly sourceAssetId: string;
  readonly referenceId: string;
  readonly object: PrivateObjectReference;
}

export interface StudioWorkAssetGeneratedDeletePlan {
  readonly reference: StudioWorkAssetStorageReference;
  readonly deleteToken: string | null;
  readonly remoteDeleteRequired: boolean;
}

export interface StudioWorkAssetWrite {
  writeContext?: StudioScopedWriteContext;
  workId: string;
  assetId: string;
  elementType: StudioWorkAssetType;
  mimeType: StudioWorkAssetManifest["mimeType"];
  descriptor: StudioWorkAssetDescriptor;
  payload: Uint8Array;
  sha256: string;
  intrinsicImage: StudioWorkAssetIntrinsicImage | null;
  storageObject: PrivateObjectReference;
}

export interface StudioWorkAssetContent {
  manifest: StudioWorkAssetManifest;
  payload: Uint8Array;
}

export interface StudioWorkAssetRepository {
  assertCanEditWork(actorUserId: string, workId: string, writeContext?: StudioScopedWriteContext): Promise<void>;
  assertCanStoreGeneratedObject(
    actorUserId: string,
    workId: string,
    sourceAssetId: string,
    writeContext?: StudioScopedWriteContext,
  ): Promise<void>;
  findReusableStorageObject(
    object: PrivateObjectReference,
  ): Promise<PrivateObjectReference | null>;
  upsert(actorUserId: string, input: StudioWorkAssetWrite): Promise<StudioWorkAssetManifest>;
  upsertBatch(
    actorUserId: string,
    inputs: readonly StudioWorkAssetWrite[],
    seal?: StudioWorkVrmCutSeal,
  ): Promise<readonly StudioWorkAssetManifest[]>;
  getManifest(
    actorUserId: string,
    workId: string,
    assetId: string,
    elementType: StudioWorkAssetType
  ): Promise<StudioWorkAssetManifest>;
  getManifests(
    actorUserId: string,
    workId: string,
    assetIds: readonly string[]
  ): Promise<readonly StudioWorkAssetManifest[]>;
  getContents(
    actorUserId: string,
    workId: string,
    assetIds: readonly string[]
  ): Promise<readonly StudioWorkAssetContent[]>;
  getManifestsInTransaction(
    transaction: DrizzleStudioCrdtTransaction,
    actorUserId: string,
    workId: string,
    assetIds: readonly string[]
  ): Promise<readonly StudioWorkAssetManifest[]>;
  getContentsInTransaction(
    transaction: DrizzleStudioCrdtTransaction,
    actorUserId: string,
    workId: string,
    assetIds: readonly string[]
  ): Promise<readonly StudioWorkAssetContent[]>;
  getContent(
    actorUserId: string,
    workId: string,
    assetId: string,
    elementType: StudioWorkAssetType
  ): Promise<StudioWorkAssetContent>;
  deleteUnreferencedUpload(
    actorUserId: string,
    workId: string,
    assetId: string,
    elementType: StudioWorkAssetType,
    expectedSha256: string
  ): Promise<boolean>;
  getStorageReference(
    actorUserId: string,
    workId: string,
    sourceAssetId: string,
    purpose: PrivateObjectPurpose,
    referenceId: string,
    sourceElementType?: StudioWorkAssetType,
  ): Promise<StudioWorkAssetStorageReference>;
  registerGeneratedStorageReference(
    actorUserId: string,
    input: StudioWorkAssetStorageReference,
    reactivateDeletedObject: boolean, writeContext?: StudioScopedWriteContext,
  ): Promise<StudioWorkAssetStorageReference>;
  listGeneratedStorageReferencesForWorkDeletion(
    actorUserId: string,
    workId: string,
    allowAdminOverride: boolean,
  ): Promise<readonly StudioWorkAssetStorageReference[]>;
  beginGeneratedStorageReferenceDelete(
    actorUserId: string,
    input: {
      workId: string;
      sourceAssetId: string;
      purpose: StudioWorkAssetGeneratedObjectPurpose;
      referenceId: string;
      expectedDigest: string;
    },
    allowAdminOverride?: boolean,
    forWorkDeletion?: boolean,
  ): Promise<StudioWorkAssetGeneratedDeletePlan>;
  completeGeneratedStorageReferenceDelete(
    plan: StudioWorkAssetGeneratedDeletePlan,
  ): Promise<void>;
}

export interface StudioWorkAssetCleanupCandidate {
  elementType: string;
  sha256: string;
  uploadedBy: string | null;
}

/**
 * A cleanup request is a receipt-bound compensation, not a general asset delete. Mismatched
 * identity receipts are idempotent no-ops; another uploader or any durable reference fails
 * closed. Durable references remain protected even after their scene element is marked deleted,
 * because that retained identity can still be reached by another replica or an undo frontier.
 */
export function planStudioWorkAssetOrphanCleanup(input: {
  existing: StudioWorkAssetCleanupCandidate | null;
  actorUserId: string;
  elementType: StudioWorkAssetType;
  expectedSha256: string;
  durablyReferenced: boolean;
}): boolean {
  if (
    !input.existing ||
    input.existing.elementType !== input.elementType ||
    input.existing.sha256 !== input.expectedSha256
  ) return false;
  if (input.existing.uploadedBy !== input.actorUserId) {
    throw new StudioWorkAssetCleanupOwnershipError();
  }
  if (input.durablyReferenced) throw new StudioWorkAssetReferencedError();
  return true;
}

/**
 * Linked-pass compensation is routinely replayed after an ambiguous save response. An exact row
 * owned by another collaborator or already present in any durable authority is a successful safe
 * no-op, not an authorization/reference error shown to the editor.
 */
export function planStudioLinked3dPassOrphanCleanup(input: {
  existing: StudioWorkAssetCleanupCandidate | null;
  actorUserId: string;
  elementType: StudioWorkAssetType;
  expectedSha256: string;
  durablyReferenced: boolean;
}): boolean {
  return Boolean(
    input.existing
    && input.existing.elementType === input.elementType
    && input.existing.sha256 === input.expectedSha256
    && input.existing.uploadedBy === input.actorUserId
    && !input.durablyReferenced
  );
}

function isPlainR8CleanupRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  try {
    const prototype = Object.getPrototypeOf(value);
    return prototype === Object.prototype || prototype === null;
  } catch {
    return false;
  }
}

function durableDocumentReferencesR8WorkAsset(
  document: Y.Doc,
  assetId: string,
): boolean {
  if (!document.share.has("strokes")) return false;
  let strokes: Y.Map<Y.Map<unknown>>;
  try {
    // Hydrated Yjs roots remain an AbstractType placeholder until materialized through getMap.
    strokes = document.getMap<Y.Map<unknown>>("strokes");
  } catch {
    // Cleanup is irreversible. A malformed durable root cannot prove absence.
    return true;
  }

  const sourceByAssetId = new Map<string, string>();
  let referencesRequestedAsset = false;
  for (const value of strokes.values()) {
    if (!(value instanceof Y.Map)) return true;
    const brushDynamics = value.get("brushDynamics");
    if (brushDynamics == null) continue;
    if (!isPlainR8CleanupRecord(brushDynamics)) {
      // Schema skew or corruption may conceal a source understood by another client version.
      return true;
    }
    if (!Object.prototype.hasOwnProperty.call(brushDynamics, "grain")) continue;
    const grain = brushDynamics.grain;
    if (grain == null) continue;
    if (!isPlainR8CleanupRecord(grain)) return true;
    if (!Object.prototype.hasOwnProperty.call(grain, "source")) continue;
    const sourceValue = grain.source;
    if (sourceValue == null) continue;
    const source = normalizeStudioBrushR8TextureGrainSource(sourceValue);
    const sourceKey = source
      ? serializeStudioBrushR8TextureGrainSourceCanonical(source)
      : null;
    if (!source || !sourceKey) return true;

    const existingSourceKey = sourceByAssetId.get(source.asset.assetId);
    if (existingSourceKey && existingSourceKey !== sourceKey) return true;
    sourceByAssetId.set(source.asset.assetId, sourceKey);
    if (source.asset.assetId === assetId) referencesRequestedAsset = true;
  }
  return referencesRequestedAsset;
}

/**
 * Replays the exact retained server frontier and checks for the asset's materialized scene root.
 * Scene references and renderer-significant R8 sources intentionally ignore `deleted`: once an
 * identity entered the durable Yjs frontier it is no longer eligible for upload compensation.
 * Malformed/conflicting R8 state proves no safe absence and blocks every physical cleanup.
 */
export function studioCrdtHydrationReferencesWorkAsset(
  state: StudioCrdtHydrationState,
  assetId: string
): boolean {
  const document = new Y.Doc({ gc: false });
  try {
    if (state.snapshot) {
      Y.applyUpdate(document, state.snapshot.snapshot, "work-asset-cleanup-snapshot");
    }
    for (const update of state.updates) {
      Y.applyUpdate(document, update.payload, "work-asset-cleanup-update");
    }
    const rootName = `scene-element:${encodeURIComponent(assetId)}`;
    const sceneReference = document.share.has(rootName)
      && document.getMap<unknown>(rootName).get("type") === "reference";
    return sceneReference
      || durableDocumentReferencesR8WorkAsset(document, assetId);
  } finally {
    document.destroy();
  }
}

function isPlainJsonRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  try {
    const prototype = Object.getPrototypeOf(value);
    return prototype === Object.prototype || prototype === null;
  } catch {
    return false;
  }
}

function revisionLinked3dEnvelope(
  value: unknown,
): CreatorWorkLinked3dJsonEnvelope | null {
  if (
    !isPlainJsonRecord(value)
    || !Object.prototype.hasOwnProperty.call(value, "cover")
    || !Object.prototype.hasOwnProperty.call(value, "pages")
    || !Object.prototype.hasOwnProperty.call(value, "doc")
  ) return null;
  return {
    cover: value.cover,
    pages: value.pages,
    doc: value.doc,
  };
}

/**
 * Proves that an immutable linked-pass upload is absent from every current/retained JSON
 * authority. Any malformed envelope fails closed because deleting a content-addressed row is
 * irreversible while an older revision may still restore its locator.
 */
export function studioLinked3dJsonAuthoritiesReferenceAsset(input: {
  readonly assetId: string;
  readonly current: CreatorWorkLinked3dJsonEnvelope;
  readonly revisionSnapshots: readonly unknown[];
}): boolean {
  const authorities: Array<CreatorWorkLinked3dJsonEnvelope | null> = [input.current];
  for (const snapshot of input.revisionSnapshots) {
    authorities.push(revisionLinked3dEnvelope(snapshot));
  }
  for (const authority of authorities) {
    if (!authority) return true;
    try {
      if (
        extractStudioLinked3dPassAssetRequirements(authority)
          .some((requirement) => requirement.assetId === input.assetId)
      ) return true;
    } catch {
      return true;
    }
  }
  return false;
}

export function isStudioWorkAssetIdempotentReplay(
  existing: Pick<StudioWorkAssetWrite, "elementType" | "sha256" | "descriptor" | "intrinsicImage">,
  incoming: Pick<StudioWorkAssetWrite, "elementType" | "sha256" | "descriptor" | "intrinsicImage">
): boolean {
  return existing.elementType === incoming.elementType &&
    existing.sha256 === incoming.sha256 &&
    serializeStudioWorkAssetDescriptorCanonical(existing.descriptor)
      === serializeStudioWorkAssetDescriptorCanonical(incoming.descriptor) &&
    JSON.stringify(existing.intrinsicImage) === JSON.stringify(incoming.intrinsicImage);
}

export interface StudioWorkAssetBatchExisting {
  assetId: string;
  elementType: StudioWorkAssetType;
  sha256: string;
  descriptor: StudioWorkAssetDescriptor;
  intrinsicImage: StudioWorkAssetIntrinsicImage | null;
}

/**
 * Computes the complete missing-row set only after every member has passed immutable identity,
 * tombstone and aggregate quota preflight. The repository performs no insert before this plan
 * succeeds, and consumes it inside the same work-locked database transaction.
 */
export function planStudioWorkAssetBatchUpsert(input: {
  writes: readonly StudioWorkAssetWrite[];
  existing: readonly StudioWorkAssetBatchExisting[];
  reservedAssetIds: ReadonlySet<string>;
  assetCount: number;
  totalBytes: number;
}): readonly StudioWorkAssetWrite[] {
  if (input.writes.length === 0) {
    throw new Error("studio work asset batch must not be empty");
  }
  const workId = input.writes[0]!.workId;
  const requestedIds = new Set<string>();
  for (const write of input.writes) {
    if (write.workId !== workId) {
      throw new Error("studio work asset batch spans multiple works");
    }
    if (requestedIds.has(write.assetId)) {
      throw new StudioWorkAssetImmutableConflictError();
    }
    requestedIds.add(write.assetId);
    assertStudioWorkAssetIdNotReserved(input.reservedAssetIds.has(write.assetId));
  }

  const existingById = new Map<string, StudioWorkAssetBatchExisting>();
  for (const existing of input.existing) {
    if (!requestedIds.has(existing.assetId) || existingById.has(existing.assetId)) {
      throw new Error("studio work asset batch preflight returned an unexpected row");
    }
    existingById.set(existing.assetId, existing);
  }

  const missing: StudioWorkAssetWrite[] = [];
  for (const write of input.writes) {
    const existing = existingById.get(write.assetId);
    if (!existing) {
      missing.push(write);
      continue;
    }
    if (existing.elementType !== write.elementType) {
      throw new StudioWorkAssetTypeConflictError();
    }
    if (!isStudioWorkAssetIdempotentReplay(existing, write)) {
      throw new StudioWorkAssetImmutableConflictError();
    }
  }
  if (missing.length === 0) return [];

  if (!Number.isSafeInteger(input.assetCount) || input.assetCount < 0) {
    throw new StudioWorkAssetQuotaError("count");
  }
  if (!Number.isSafeInteger(input.totalBytes) || input.totalBytes < 0) {
    throw new StudioWorkAssetQuotaError("bytes");
  }
  if (input.assetCount + missing.length > STUDIO_WORK_ASSET_MAX_ASSETS_PER_WORK) {
    throw new StudioWorkAssetQuotaError("count");
  }
  const missingBytes = missing.reduce(
    (total, write) => total + write.payload.byteLength,
    0
  );
  const nextTotalBytes = input.totalBytes + missingBytes;
  if (
    !Number.isSafeInteger(missingBytes) ||
    !Number.isSafeInteger(nextTotalBytes) ||
    nextTotalBytes > STUDIO_WORK_ASSET_MAX_TOTAL_BYTES_PER_WORK
  ) {
    throw new StudioWorkAssetQuotaError("bytes");
  }
  return missing;
}

export function assertStudioWorkAssetIdNotReserved(reserved: boolean): void {
  if (reserved) throw new StudioWorkAssetImmutableConflictError();
}

export function planStudioWorkAssetDeletion(
  existingType: string | null,
  requestedType: StudioWorkAssetType,
  tombstoneCount: number
): boolean {
  if (existingType !== requestedType) return false;
  if (
    !Number.isSafeInteger(tombstoneCount) || tombstoneCount < 0 ||
    tombstoneCount >= STUDIO_WORK_ASSET_MAX_TOMBSTONES_PER_WORK
  ) {
    throw new StudioWorkAssetQuotaError("tombstones");
  }
  return true;
}

function copyBytes(value: Uint8Array): Uint8Array {
  return new Uint8Array(value);
}

/**
 * Metadata-only projection for admission preflight. Keep `payload` out of this object: an
 * attacker-controlled ID list must not materialize binary columns before aggregate budgets and
 * declared identities have been checked.
 */
export const STUDIO_WORK_ASSET_MANIFEST_PROJECTION = Object.freeze({
  assetId: creatorWorkAssets.assetId,
  elementType: creatorWorkAssets.elementType,
  mimeType: creatorWorkAssets.mimeType,
  descriptor: creatorWorkAssets.descriptor,
  byteSize: creatorWorkAssets.byteSize,
  sha256: creatorWorkAssets.sha256,
  intrinsicWidth: creatorWorkAssets.intrinsicWidth,
  intrinsicHeight: creatorWorkAssets.intrinsicHeight,
  decodedRgbaBytes: creatorWorkAssets.decodedRgbaBytes,
  updatedAt: creatorWorkAssets.updatedAt,
});

type StudioWorkAssetManifestRow = Pick<
  typeof creatorWorkAssets.$inferSelect,
  keyof typeof STUDIO_WORK_ASSET_MANIFEST_PROJECTION
>;

function manifestFrom(row: StudioWorkAssetManifestRow): StudioWorkAssetManifest {
  return {
    version: STUDIO_WORK_ASSET_CONTRACT_VERSION,
    assetId: row.assetId,
    elementType: row.elementType as StudioWorkAssetType,
    mimeType: row.mimeType as StudioWorkAssetManifest["mimeType"],
    byteSize: row.byteSize,
    sha256: row.sha256,
    intrinsicImage: row.elementType === "image" ? {
      width: row.intrinsicWidth!,
      height: row.intrinsicHeight!,
      decodedRgbaBytes: row.decodedRgbaBytes!,
    } : null,
    descriptor: row.descriptor,
    updatedAt: row.updatedAt.toISOString(),
  };
}

type StudioWorkAssetStorageObjectRow =
  typeof creatorAssetStorageObjects.$inferSelect;

function storageObjectFromRow(
  row: Pick<
    StudioWorkAssetStorageObjectRow,
    | "contractVersion"
    | "providerId"
    | "purpose"
    | "digest"
    | "objectPath"
    | "byteLength"
    | "contentType"
  >,
): PrivateObjectReference {
  return PrivateObjectReferenceSchema.parse({
    contractVersion: row.contractVersion,
    providerId: row.providerId,
    purpose: row.purpose,
    digest: row.digest,
    objectPath: row.objectPath,
    byteLength: row.byteLength,
    contentType: row.contentType,
  });
}

export function isExactStudioWorkAssetStorageObject(
  actualValue: PrivateObjectReference,
  expectedValue: PrivateObjectReference,
): boolean {
  const actual = PrivateObjectReferenceSchema.parse(actualValue);
  const expected = PrivateObjectReferenceSchema.parse(expectedValue);
  if (!samePrivateObjectContent(actual, expected)) return false;
  if (!isLocatedPrivateObjectReference(expected)) return true;
  return isLocatedPrivateObjectReference(actual)
    && actual.providerId === expected.providerId;
}

export function assertStudioWorkAssetSourceStorageObject(
  write: Pick<
    StudioWorkAssetWrite,
    "mimeType" | "payload" | "sha256" | "storageObject"
  >,
): PrivateObjectReference {
  const object = PrivateObjectReferenceSchema.parse(write.storageObject);
  const payloadSha256 = createHash("sha256").update(write.payload).digest("hex");
  if (payloadSha256 !== write.sha256) {
    throw new StudioWorkAssetStorageReferenceConflictError();
  }
  const expected = PrivateObjectReferenceSchema.parse({
    contractVersion: PRIVATE_OBJECT_STORAGE_LEGACY_CONTRACT_VERSION,
    purpose: "source",
    digest: `sha256:${write.sha256}`,
    objectPath: `sha256/${write.sha256.slice(0, 2)}/${write.sha256}`,
    byteLength: write.payload.byteLength,
    contentType: write.mimeType,
  });
  if (!isExactStudioWorkAssetStorageObject(object, expected)) {
    throw new StudioWorkAssetStorageReferenceConflictError();
  }
  return object;
}

async function lockStorageObject(
  transaction: DrizzleStudioWorkAssetTransaction,
  purpose: PrivateObjectPurpose,
  digest: string,
): Promise<StudioWorkAssetStorageObjectRow | null> {
  const [row] = await transaction
    .select()
    .from(creatorAssetStorageObjects)
    .where(
      and(
        eq(creatorAssetStorageObjects.purpose, purpose),
        eq(creatorAssetStorageObjects.digest, digest),
      ),
    )
    .limit(1)
    .for("update");
  return row ?? null;
}

async function registerStorageObjectInTransaction(
  transaction: DrizzleStudioWorkAssetTransaction,
  objectValue: PrivateObjectReference,
  reactivateDeletedObject: boolean,
): Promise<PrivateObjectReference> {
  const object = PrivateObjectReferenceSchema.parse(objectValue);
  if (!isLocatedPrivateObjectReference(object)) {
    throw new StudioWorkAssetStorageReferenceConflictError();
  }
  // 제한된 runtime ACL에 맞춰 허용 열만 쓴다. Drizzle의 생략 열 DEFAULT도 INSERT 권한을 요구한다.
  await transaction.execute(sql`INSERT INTO ${creatorAssetStorageObjects}
    ("purpose","digest","contractVersion","providerId","objectPath","byteLength","contentType")
    VALUES (${object.purpose},${object.digest},${object.contractVersion},${object.providerId},
      ${object.objectPath},${object.byteLength},${object.contentType}) ON CONFLICT DO NOTHING`);

  let row = await lockStorageObject(transaction, object.purpose, object.digest);
  if (!row || !isExactStudioWorkAssetStorageObject(storageObjectFromRow(row), object)) {
    throw new StudioWorkAssetStorageReferenceConflictError();
  }
  if (row.state === "deleted" && reactivateDeletedObject) {
    const [reactivated] = await transaction
      .update(creatorAssetStorageObjects)
      .set({
        state: "active",
        deleteToken: null,
        deletedAt: null,
        updatedAt: sql`now()`,
      })
      .where(
        and(
          eq(creatorAssetStorageObjects.purpose, object.purpose),
          eq(creatorAssetStorageObjects.digest, object.digest),
          eq(creatorAssetStorageObjects.state, "deleted"),
        ),
      )
      .returning();
    row = reactivated ?? null;
  }
  if (!row || row.state !== "active" || row.deleteToken !== null) {
    throw new StudioWorkAssetStorageReferenceConflictError();
  }
  return storageObjectFromRow(row);
}

async function registerStorageReferenceInTransaction(
  transaction: DrizzleStudioWorkAssetTransaction,
  actorUserId: string,
  input: StudioWorkAssetStorageReference,
): Promise<StudioWorkAssetStorageReference> {
  const object = PrivateObjectReferenceSchema.parse(input.object);
  await transaction.execute(sql`INSERT INTO ${creatorWorkAssetStorageReferences}
    ("workId","purpose","referenceId","objectDigest","sourceAssetId","createdBy")
    VALUES (${input.workId},${object.purpose},${input.referenceId},${object.digest},
      ${input.sourceAssetId},${actorUserId}) ON CONFLICT DO NOTHING`);
  const [row] = await transaction
    .select()
    .from(creatorWorkAssetStorageReferences)
    .where(
      and(
        eq(creatorWorkAssetStorageReferences.workId, input.workId),
        eq(creatorWorkAssetStorageReferences.purpose, object.purpose),
        eq(creatorWorkAssetStorageReferences.referenceId, input.referenceId),
      ),
    )
    .limit(1)
    .for("update");
  if (
    !row
    || row.sourceAssetId !== input.sourceAssetId
    || row.objectDigest !== object.digest
    || row.state !== "active"
    || row.deleteToken !== null
  ) {
    throw new StudioWorkAssetStorageReferenceConflictError();
  }
  return {
    workId: row.workId,
    sourceAssetId: row.sourceAssetId,
    referenceId: row.referenceId,
    object,
  };
}

async function readActiveStorageReferenceInTransaction(
  transaction: DrizzleStudioWorkAssetTransaction,
  input: {
    workId: string;
    sourceAssetId: string;
    purpose: PrivateObjectPurpose;
    referenceId: string;
    sourceElementType?: StudioWorkAssetType;
  },
): Promise<StudioWorkAssetStorageReference> {
  const [row] = await transaction
    .select({
      workId: creatorWorkAssetStorageReferences.workId,
      sourceAssetId: creatorWorkAssetStorageReferences.sourceAssetId,
      referenceId: creatorWorkAssetStorageReferences.referenceId,
      contractVersion: creatorAssetStorageObjects.contractVersion,
      providerId: creatorAssetStorageObjects.providerId,
      purpose: creatorAssetStorageObjects.purpose,
      digest: creatorAssetStorageObjects.digest,
      objectPath: creatorAssetStorageObjects.objectPath,
      byteLength: creatorAssetStorageObjects.byteLength,
      contentType: creatorAssetStorageObjects.contentType,
      sourceElementType: creatorWorkAssets.elementType,
      sourceSha256: creatorWorkAssets.sha256,
      sourceByteSize: creatorWorkAssets.byteSize,
      sourceMimeType: creatorWorkAssets.mimeType,
    })
    .from(creatorWorkAssetStorageReferences)
    .innerJoin(
      creatorAssetStorageObjects,
      and(
        eq(
          creatorAssetStorageObjects.purpose,
          creatorWorkAssetStorageReferences.purpose,
        ),
        eq(
          creatorAssetStorageObjects.digest,
          creatorWorkAssetStorageReferences.objectDigest,
        ),
      ),
    )
    .innerJoin(
      creatorWorkAssets,
      and(
        eq(creatorWorkAssets.workId, creatorWorkAssetStorageReferences.workId),
        eq(
          creatorWorkAssets.assetId,
          creatorWorkAssetStorageReferences.sourceAssetId,
        ),
      ),
    )
    .where(
      and(
        eq(creatorWorkAssetStorageReferences.workId, input.workId),
        eq(creatorWorkAssetStorageReferences.purpose, input.purpose),
        eq(creatorWorkAssetStorageReferences.referenceId, input.referenceId),
        eq(creatorWorkAssetStorageReferences.sourceAssetId, input.sourceAssetId),
        eq(creatorWorkAssetStorageReferences.state, "active"),
        eq(creatorAssetStorageObjects.state, "active"),
      ),
    )
    .limit(1);
  if (!row) throw new StudioWorkAssetStorageReferenceNotFoundError();
  const object = storageObjectFromRow(row);
  if (input.purpose === "source") {
    if (
      input.referenceId !== input.sourceAssetId
      || !input.sourceElementType
      || row.sourceElementType !== input.sourceElementType
      || object.digest !== `sha256:${row.sourceSha256}`
      || object.byteLength !== row.sourceByteSize
      || object.contentType !== row.sourceMimeType
    ) {
      throw new StudioWorkAssetStorageReferenceConflictError();
    }
  }
  return {
    workId: row.workId,
    sourceAssetId: row.sourceAssetId,
    referenceId: row.referenceId,
    object,
  };
}

export function resolveStudioWorkAssetAccess(input: {
  actorUserId: string;
  ownerUserId: string;
  membership?: CreatorCollaborationMembershipLike | null;
}): Pick<CreatorCollaborationAccess, "view" | "edit"> {
  const access = resolveCreatorCollaborationAccess(input);
  return { view: access.view, edit: access.edit };
}

async function workAccess(
  transaction: DrizzleStudioWorkAssetTransaction,
  actorUserId: string,
  workId: string,
  lock: boolean
): Promise<Pick<CreatorCollaborationAccess, "view" | "edit">> {
  let workQuery = transaction
    .select({ ownerUserId: creatorWorks.userId })
    .from(creatorWorks)
    .where(eq(creatorWorks.id, workId))
    .limit(1);
  if (lock) workQuery = workQuery.for("update") as typeof workQuery;
  const [work] = await workQuery;
  if (!work) throw new StudioWorkAssetNotFoundError();

  const [membership] = actorUserId === work.ownerUserId
    ? []
    : await transaction
        .select({
          userId: creatorWorkCollaborators.userId,
          role: creatorWorkCollaborators.role,
          status: creatorWorkCollaborators.status,
        })
        .from(creatorWorkCollaborators)
        .where(
          and(
            eq(creatorWorkCollaborators.workId, workId),
            eq(creatorWorkCollaborators.userId, actorUserId)
          )
        )
        .limit(1);
  return resolveStudioWorkAssetAccess({
    actorUserId,
    ownerUserId: work.ownerUserId,
    membership: membership ?? null,
  });
}

async function requireAccess(
  transaction: DrizzleStudioWorkAssetTransaction,
  actorUserId: string,
  workId: string,
  operation: "view" | "edit",
  lock: boolean
): Promise<void> {
  const access = await workAccess(transaction, actorUserId, workId, lock);
  if (!access[operation]) throw new StudioWorkAssetForbiddenError(operation);
}

async function requireWorkDeleteAccess(
  transaction: DrizzleStudioWorkAssetTransaction,
  actorUserId: string,
  workId: string,
  allowAdminOverride: boolean,
  lock: boolean,
): Promise<void> {
  let query = transaction
    .select({ ownerUserId: creatorWorks.userId })
    .from(creatorWorks)
    .where(eq(creatorWorks.id, workId))
    .limit(1);
  if (lock) query = query.for("update") as typeof query;
  const [work] = await query;
  if (!work) throw new StudioWorkAssetNotFoundError();
  if (work.ownerUserId !== actorUserId && !allowAdminOverride) {
    throw new StudioWorkAssetForbiddenError("edit");
  }
}

async function readAsset(
  transaction: DrizzleStudioWorkAssetTransaction,
  actorUserId: string,
  workId: string,
  assetId: string,
  elementType: StudioWorkAssetType
): Promise<typeof creatorWorkAssets.$inferSelect> {
  await requireAccess(transaction, actorUserId, workId, "view", false);
  const [row] = await transaction
    .select()
    .from(creatorWorkAssets)
    .where(
      and(
        eq(creatorWorkAssets.workId, workId),
        eq(creatorWorkAssets.assetId, assetId),
        eq(creatorWorkAssets.elementType, elementType)
      )
    )
    .limit(1);
  // Missing and same-ID/wrong-type rows are deliberately indistinguishable to readers.
  if (!row) throw new StudioWorkAssetNotFoundError();
  return row;
}

/**
 * Work rows are the serialization fence shared with collaboration role mutations. Upload and both
 * cleanup primitives lock that row before checking edit access, so a concurrent downgrade can
 * never race an asset mutation through an older permission snapshot.
 */
export class DrizzleStudioWorkAssetRepository implements StudioWorkAssetRepository {
  async assertCanEditWork(
    actorUserId: string,
    workId: string, writeContext?: StudioScopedWriteContext,
  ): Promise<void> {
    await db.transaction(async (transaction) => { await authorizeStudioScopedAssetPurpose(transaction, actorUserId, workId, writeContext); });
  }

  async assertCanStoreGeneratedObject(
    actorUserId: string,
    workId: string,
    sourceAssetId: string,
    writeContext?: StudioScopedWriteContext,
  ): Promise<void> {
    await db.transaction(
      async (transaction) => {
        await authorizeStudioScopedAssetPurpose(transaction, actorUserId, workId, writeContext);
        const [source] = await transaction
          .select({ assetId: creatorWorkAssets.assetId })
          .from(creatorWorkAssets)
          .where(
            and(
              eq(creatorWorkAssets.workId, workId),
              eq(creatorWorkAssets.assetId, sourceAssetId),
            ),
          )
          .limit(1);
        if (!source) throw new StudioWorkAssetNotFoundError();
      },
    );
  }

  async findReusableStorageObject(
    objectValue: PrivateObjectReference,
  ): Promise<PrivateObjectReference | null> {
    const object = PrivateObjectReferenceSchema.parse(objectValue);
    const [row] = await db
      .select()
      .from(creatorAssetStorageObjects)
      .where(
        and(
          eq(creatorAssetStorageObjects.purpose, object.purpose),
          eq(creatorAssetStorageObjects.digest, object.digest),
        ),
      )
      .limit(1);
    if (!row) return null;
    const stored = storageObjectFromRow(row);
    if (!isExactStudioWorkAssetStorageObject(stored, object)) {
      throw new StudioWorkAssetStorageReferenceConflictError();
    }
    if (row.state === "deleting") {
      // Never race a fresh immutable upload against an in-flight last-reference delete. The
      // delete state is the database authority and must be repaired or completed first.
      throw new StudioWorkAssetStorageReferenceConflictError();
    }
    return row.state === "active" ? stored : null;
  }

  async upsert(
    actorUserId: string,
    input: StudioWorkAssetWrite
  ): Promise<StudioWorkAssetManifest> {
    const [stored] = await this.upsertBatch(actorUserId, [input]);
    if (!stored) throw new Error("studio work asset upsert returned no row");
    return stored;
  }

  async upsertBatch(
    actorUserId: string,
    inputs: readonly StudioWorkAssetWrite[],
    seal?: StudioWorkVrmCutSeal,
  ): Promise<readonly StudioWorkAssetManifest[]> {
    if (inputs.length === 0) throw new Error("studio work asset batch must not be empty");
    const sourceObjects = inputs.map(assertStudioWorkAssetSourceStorageObject);
    const workId = inputs[0]!.workId;
    return db.transaction(async (transaction) => {
      // This one work-row lock serializes the entire pair against every participating upload,
      // collaborator downgrade, cleanup and trusted deletion mutation for the work.
      if (inputs.some((input) => canonicalJson(input.writeContext ?? null) !== canonicalJson(inputs[0]?.writeContext ?? null))) throw new StudioWorkAssetForbiddenError("edit");
      const authority = await authorizeStudioScopedAssetPurpose(transaction, actorUserId, workId, inputs[0]?.writeContext);
      if (seal && (seal.workId !== workId || inputs[0]?.assetId !== seal.anchorId ||
        (authority.context && !authority.targets.some(target => target.definition.pageId === seal.pageId)))) {
        throw new StudioWorkAssetForbiddenError("edit");
      }
      if (!seal && inputs.some(input => isWorkVrmCutReservedAssetId(input.assetId))) throw new StudioWorkAssetImmutableConflictError();
      const assetIds = inputs.map(({ assetId }) => assetId);
      const reserved = await transaction
        .select({ assetId: creatorWorkAssetTombstones.assetId })
        .from(creatorWorkAssetTombstones)
        .where(
          and(
            eq(creatorWorkAssetTombstones.workId, workId),
            inArray(creatorWorkAssetTombstones.assetId, [...new Set(assetIds)])
          )
        );
      const existing = await transaction
        .select()
        .from(creatorWorkAssets)
        .where(
          and(
            eq(creatorWorkAssets.workId, workId),
            inArray(creatorWorkAssets.assetId, [...new Set(assetIds)])
          )
        );
      const [usage] = await transaction
        .select({
          assetCount: count(),
          totalBytes: sql<number>`coalesce(sum(${creatorWorkAssets.byteSize}), 0)`,
        })
        .from(creatorWorkAssets)
        .where(eq(creatorWorkAssets.workId, workId));
      const existingForPlan = existing.map((row): StudioWorkAssetBatchExisting => ({
        assetId: row.assetId,
        elementType: row.elementType as StudioWorkAssetType,
        sha256: row.sha256,
        descriptor: row.descriptor,
        intrinsicImage: row.elementType === "image" ? {
          width: row.intrinsicWidth!,
          height: row.intrinsicHeight!,
          decodedRgbaBytes: row.decodedRgbaBytes!,
        } : null,
      }));
      const newCut = seal && !existing.some(row => row.assetId === seal.anchorId);
      const sceneBytes = newCut ? Buffer.byteLength(seal.sceneText, "utf8") : 0;
      const storedSceneBytes = await readWorkVrmCutStorageBytes(transaction, { workId });
      const missing = planStudioWorkAssetBatchUpsert({
        writes: inputs,
        existing: existingForPlan,
        reservedAssetIds: new Set(reserved.map(({ assetId }) => assetId)),
        assetCount: Number(usage?.assetCount ?? 0),
        totalBytes: Number(usage?.totalBytes ?? 0) + storedSceneBytes + sceneBytes,
      });

      let inserted: (typeof creatorWorkAssets.$inferSelect)[] = [];
      if (missing.length > 0) {
        const incomingBytes = missing.reduce(
          (total, input) => total + input.payload.byteLength,
          sceneBytes,
        );
        const largestFileBytes = Math.max(
          sceneBytes, ...missing.map((input) => input.payload.byteLength),
        );
        const sourceDigest = createHash("sha256")
          .update(
            missing
              .map((input) => input.assetId)
              .sort()
              .join(","),
          )
          .digest("hex");
        await enforceMembershipUploadQuota(transaction, {
          workId,
          incomingBytes,
          largestFileBytes,
          sourceKey: `studio-work-asset:${workId}:${sourceDigest}`,
          metadata: {
            assetCount: missing.length,
            surface: "studio-work-asset",
          },
        });

        const values = missing.map((input) => ({
          workId: input.workId,
          assetId: input.assetId,
          elementType: input.elementType,
          mimeType: input.mimeType,
          descriptor: input.descriptor,
          payload: copyBytes(input.payload),
          byteSize: input.payload.byteLength,
          sha256: input.sha256,
          intrinsicWidth: input.intrinsicImage?.width ?? null,
          intrinsicHeight: input.intrinsicImage?.height ?? null,
          decodedRgbaBytes: input.intrinsicImage?.decodedRgbaBytes ?? null,
          uploadedBy: actorUserId,
          updatedAt: sql`now()`,
        }));
        inserted = await transaction
          .insert(creatorWorkAssets)
          .values(values)
          .returning();
        if (inserted.length !== missing.length) {
          // Throwing here aborts the surrounding transaction, including every row returned above.
          throw new Error("studio work asset batch insert returned an incomplete row set");
        }
      }

      for (const [index, input] of inputs.entries()) {
        const object = sourceObjects[index];
        if (!object) {
          throw new StudioWorkAssetStorageReferenceConflictError();
        }
        const registeredObject = await registerStorageObjectInTransaction(
          transaction,
          object,
          false,
        );
        await registerStorageReferenceInTransaction(
          transaction,
          actorUserId,
          {
            workId: input.workId,
            sourceAssetId: input.assetId,
            referenceId: input.assetId,
            object: registeredObject,
          },
        );
      }

      if (seal) await sealWorkVrmCut(transaction, seal, Boolean(newCut));
      const rowById = new Map(
        [...existing, ...inserted].map((row) => [row.assetId, row] as const)
      );
      return inputs.map(({ assetId }) => {
        const row = rowById.get(assetId);
        if (!row) {
          // No partial receipt can escape: this throw also rolls back all missing rows.
          throw new Error("studio work asset batch result is incomplete");
        }
        return manifestFrom(row);
      });
    });
  }

  async getManifest(
    actorUserId: string,
    workId: string,
    assetId: string,
    elementType: StudioWorkAssetType
  ): Promise<StudioWorkAssetManifest> {
    return db.transaction(
      async (transaction) => manifestFrom(
        await readAsset(transaction, actorUserId, workId, assetId, elementType)
      ),
      { isolationLevel: "repeatable read", accessMode: "read only" }
    );
  }

  async getManifests(
    actorUserId: string,
    workId: string,
    assetIds: readonly string[]
  ): Promise<readonly StudioWorkAssetManifest[]> {
    if (assetIds.length === 0) return [];
    return db.transaction(
      (transaction) => this.getManifestsInTransaction(
        transaction,
        actorUserId,
        workId,
        assetIds
      ),
      { isolationLevel: "repeatable read", accessMode: "read only" }
    );
  }

  async getContents(
    actorUserId: string,
    workId: string,
    assetIds: readonly string[]
  ): Promise<readonly StudioWorkAssetContent[]> {
    if (assetIds.length === 0) return [];
    return db.transaction(
      (transaction) => this.getContentsInTransaction(
        transaction,
        actorUserId,
        workId,
        assetIds
      ),
      { isolationLevel: "repeatable read", accessMode: "read only" }
    );
  }

  async getManifestsInTransaction(
    transaction: DrizzleStudioCrdtTransaction,
    actorUserId: string,
    workId: string,
    assetIds: readonly string[]
  ): Promise<readonly StudioWorkAssetManifest[]> {
    if (assetIds.length === 0) return [];
    await requireAccess(transaction, actorUserId, workId, "view", false);
    const rows = await transaction
      .select(STUDIO_WORK_ASSET_MANIFEST_PROJECTION)
      .from(creatorWorkAssets)
      .where(
        and(
          eq(creatorWorkAssets.workId, workId),
          inArray(creatorWorkAssets.assetId, [...new Set(assetIds)])
        )
      );
    return rows.map(manifestFrom);
  }

  async getContentsInTransaction(
    transaction: DrizzleStudioCrdtTransaction,
    actorUserId: string,
    workId: string,
    assetIds: readonly string[]
  ): Promise<readonly StudioWorkAssetContent[]> {
    if (assetIds.length === 0) return [];
    await requireAccess(transaction, actorUserId, workId, "view", false);
    const rows = await transaction
      .select()
      .from(creatorWorkAssets)
      .where(
        and(
          eq(creatorWorkAssets.workId, workId),
          inArray(creatorWorkAssets.assetId, [...new Set(assetIds)])
        )
      );
    return rows.map((row) => ({
      manifest: manifestFrom(row),
      // The admission decoder owns and scrubs this transaction-local copy. Never expose the
      // driver Buffer directly because its lifetime is not controlled by the validation seam.
      payload: copyBytes(row.payload),
    }));
  }

  async getContent(
    actorUserId: string,
    workId: string,
    assetId: string,
    elementType: StudioWorkAssetType
  ): Promise<StudioWorkAssetContent> {
    return db.transaction(
      async (transaction) => {
        const row = await readAsset(transaction, actorUserId, workId, assetId, elementType);
        return { manifest: manifestFrom(row), payload: copyBytes(row.payload) };
      },
      { isolationLevel: "repeatable read", accessMode: "read only" }
    );
  }

  async getStorageReference(
    actorUserId: string,
    workId: string,
    sourceAssetId: string,
    purpose: PrivateObjectPurpose,
    referenceId: string,
    sourceElementType?: StudioWorkAssetType,
  ): Promise<StudioWorkAssetStorageReference> {
    return db.transaction(
      async (transaction) => {
        await requireAccess(transaction, actorUserId, workId, "view", false);
        return readActiveStorageReferenceInTransaction(transaction, {
          workId,
          sourceAssetId,
          purpose,
          referenceId,
          sourceElementType,
        });
      },
      { isolationLevel: "repeatable read", accessMode: "read only" },
    );
  }

  async registerGeneratedStorageReference(
    actorUserId: string,
    input: StudioWorkAssetStorageReference,
    reactivateDeletedObject: boolean, writeContext?: StudioScopedWriteContext,
  ): Promise<StudioWorkAssetStorageReference> {
    const object = PrivateObjectReferenceSchema.parse(input.object);
    if (object.purpose === "source") {
      throw new StudioWorkAssetStorageReferenceConflictError();
    }
    const generatedPurpose = object.purpose;
    return db.transaction(async (transaction) => {
      await authorizeStudioScopedAssetPurpose(transaction, actorUserId, input.workId, writeContext);
      const [source] = await transaction
        .select({ assetId: creatorWorkAssets.assetId })
        .from(creatorWorkAssets)
        .where(
          and(
            eq(creatorWorkAssets.workId, input.workId),
            eq(creatorWorkAssets.assetId, input.sourceAssetId),
          ),
        )
        .limit(1);
      if (!source) throw new StudioWorkAssetNotFoundError();
      await enforceMembershipGeneratedStorageQuota(transaction, {
        workId: input.workId,
        purpose: generatedPurpose,
        digest: object.digest,
        byteLength: object.byteLength,
        sourceKey: `studio-generated:${input.workId}:${object.purpose}:${object.digest}`,
        metadata: {
          surface: "studio-work-asset-generated",
          sourceAssetId: input.sourceAssetId,
          referenceId: input.referenceId,
        },
      });
      const registeredObject = await registerStorageObjectInTransaction(
        transaction,
        object,
        reactivateDeletedObject,
      );
      return registerStorageReferenceInTransaction(
        transaction,
        actorUserId,
        { ...input, object: registeredObject },
      );
    });
  }

  async listGeneratedStorageReferencesForWorkDeletion(
    actorUserId: string,
    workId: string,
    allowAdminOverride: boolean,
  ): Promise<readonly StudioWorkAssetStorageReference[]> {
    return db.transaction(async (transaction) => {
      await requireWorkDeleteAccess(
        transaction,
        actorUserId,
        workId,
        allowAdminOverride,
        true,
      );
      const rows = await transaction
        .select({
          workId: creatorWorkAssetStorageReferences.workId,
          sourceAssetId: creatorWorkAssetStorageReferences.sourceAssetId,
          referenceId: creatorWorkAssetStorageReferences.referenceId,
          contractVersion: creatorAssetStorageObjects.contractVersion,
          providerId: creatorAssetStorageObjects.providerId,
          purpose: creatorAssetStorageObjects.purpose,
          digest: creatorAssetStorageObjects.digest,
          objectPath: creatorAssetStorageObjects.objectPath,
          byteLength: creatorAssetStorageObjects.byteLength,
          contentType: creatorAssetStorageObjects.contentType,
        })
        .from(creatorWorkAssetStorageReferences)
        .innerJoin(
          creatorAssetStorageObjects,
          and(
            eq(
              creatorAssetStorageObjects.purpose,
              creatorWorkAssetStorageReferences.purpose,
            ),
            eq(
              creatorAssetStorageObjects.digest,
              creatorWorkAssetStorageReferences.objectDigest,
            ),
          ),
        )
        .where(
          and(
            eq(creatorWorkAssetStorageReferences.workId, workId),
            ne(creatorWorkAssetStorageReferences.purpose, "source"),
            inArray(creatorWorkAssetStorageReferences.state, ["active", "deleting"]),
            inArray(creatorAssetStorageObjects.state, ["active", "deleting"]),
          ),
        )
        .orderBy(
          asc(creatorWorkAssetStorageReferences.purpose),
          asc(creatorWorkAssetStorageReferences.objectDigest),
          asc(creatorWorkAssetStorageReferences.referenceId),
        )
        .limit(100);
      return rows.map((row) => ({
        workId: row.workId,
        sourceAssetId: row.sourceAssetId,
        referenceId: row.referenceId,
        object: storageObjectFromRow(row),
      }));
    });
  }

  async beginGeneratedStorageReferenceDelete(
    actorUserId: string,
    input: {
      workId: string;
      sourceAssetId: string;
      purpose: StudioWorkAssetGeneratedObjectPurpose;
      referenceId: string;
      expectedDigest: string;
    },
    allowAdminOverride = false,
    forWorkDeletion = false,
  ): Promise<StudioWorkAssetGeneratedDeletePlan> {
    if (input.purpose === ("source" as PrivateObjectPurpose)) {
      throw new StudioWorkAssetStorageReferenceConflictError();
    }
    return db.transaction(async (transaction) => {
      if (allowAdminOverride || forWorkDeletion) {
        await requireWorkDeleteAccess(
          transaction,
          actorUserId,
          input.workId,
          allowAdminOverride,
          true,
        );
      } else {
        await requireAccess(transaction, actorUserId, input.workId, "edit", true);
      }
      const [candidate] = await transaction
        .select({
          objectDigest: creatorWorkAssetStorageReferences.objectDigest,
        })
        .from(creatorWorkAssetStorageReferences)
        .where(
          and(
            eq(creatorWorkAssetStorageReferences.workId, input.workId),
            eq(creatorWorkAssetStorageReferences.purpose, input.purpose),
            eq(creatorWorkAssetStorageReferences.referenceId, input.referenceId),
            eq(
              creatorWorkAssetStorageReferences.sourceAssetId,
              input.sourceAssetId,
            ),
          ),
        )
        .limit(1);
      if (!candidate) throw new StudioWorkAssetStorageReferenceNotFoundError();
      if (candidate.objectDigest !== input.expectedDigest) {
        throw new StudioWorkAssetStorageReferenceConflictError();
      }

      const objectRow = await lockStorageObject(
        transaction,
        input.purpose,
        candidate.objectDigest,
      );
      const [referenceRow] = await transaction
        .select()
        .from(creatorWorkAssetStorageReferences)
        .where(
          and(
            eq(creatorWorkAssetStorageReferences.workId, input.workId),
            eq(creatorWorkAssetStorageReferences.purpose, input.purpose),
            eq(creatorWorkAssetStorageReferences.referenceId, input.referenceId),
            eq(
              creatorWorkAssetStorageReferences.sourceAssetId,
              input.sourceAssetId,
            ),
            eq(
              creatorWorkAssetStorageReferences.objectDigest,
              candidate.objectDigest,
            ),
          ),
        )
        .limit(1)
        .for("update");
      if (!objectRow || !referenceRow) {
        throw new StudioWorkAssetStorageReferenceNotFoundError();
      }
      if (!forWorkDeletion && input.purpose === "derived") {
        // The preview producer holds this exact object-row lock while adding immutable graph
        // references. Check before removing even a shared storage reference: its same-work
        // ownership is required by the authenticated preview reader.
        const pinned = await transaction.execute(sql`
          SELECT 1 FROM studio_revision_blob pinned
          JOIN studio_revision revision ON revision.id = pinned."revisionId"
          JOIN studio_artifact artifact ON artifact.id = revision."artifactId"
          JOIN studio_project_graph project ON project.id = artifact."projectId"
          WHERE project."workId" = ${input.workId} AND pinned.role = 'preview'
            AND pinned."blobHash" = ${candidate.objectDigest.slice("sha256:".length)} LIMIT 1
        `);
        if (pinned.rows.length > 0) throw new StudioWorkAssetReferencedError();
      }
      const reference = {
        workId: referenceRow.workId,
        sourceAssetId: referenceRow.sourceAssetId,
        referenceId: referenceRow.referenceId,
        object: storageObjectFromRow(objectRow),
      } satisfies StudioWorkAssetStorageReference;

      if (referenceRow.state === "deleting") {
        if (
          objectRow.state !== "deleting"
          || !referenceRow.deleteToken
          || referenceRow.deleteToken !== objectRow.deleteToken
        ) {
          throw new StudioWorkAssetStorageReferenceConflictError();
        }
        return {
          reference,
          deleteToken: referenceRow.deleteToken,
          remoteDeleteRequired: true,
        };
      }
      if (
        referenceRow.state !== "active"
        || referenceRow.deleteToken !== null
        || objectRow.state !== "active"
        || objectRow.deleteToken !== null
      ) {
        throw new StudioWorkAssetStorageReferenceConflictError();
      }

      const [otherReference] = await transaction
        .select({ referenceId: creatorWorkAssetStorageReferences.referenceId })
        .from(creatorWorkAssetStorageReferences)
        .where(
          and(
            eq(creatorWorkAssetStorageReferences.purpose, input.purpose),
            eq(
              creatorWorkAssetStorageReferences.objectDigest,
              candidate.objectDigest,
            ),
            eq(creatorWorkAssetStorageReferences.state, "active"),
            or(
              ne(creatorWorkAssetStorageReferences.workId, input.workId),
              ne(
                creatorWorkAssetStorageReferences.referenceId,
                input.referenceId,
              ),
            ),
          ),
        )
        .limit(1);
      if (otherReference) {
        const deleted = await transaction
          .delete(creatorWorkAssetStorageReferences)
          .where(
            and(
              eq(creatorWorkAssetStorageReferences.workId, input.workId),
              eq(creatorWorkAssetStorageReferences.purpose, input.purpose),
              eq(
                creatorWorkAssetStorageReferences.referenceId,
                input.referenceId,
              ),
              eq(creatorWorkAssetStorageReferences.state, "active"),
            ),
          )
          .returning({ referenceId: creatorWorkAssetStorageReferences.referenceId });
        if (deleted.length !== 1) {
          throw new StudioWorkAssetStorageReferenceConflictError();
        }
        return {
          reference,
          deleteToken: null,
          remoteDeleteRequired: false,
        };
      }

      const deleteToken = randomUUID();
      const [deletingObject] = await transaction
        .update(creatorAssetStorageObjects)
        .set({
          state: "deleting",
          deleteToken,
          updatedAt: sql`now()`,
        })
        .where(
          and(
            eq(creatorAssetStorageObjects.purpose, input.purpose),
            eq(creatorAssetStorageObjects.digest, candidate.objectDigest),
            eq(creatorAssetStorageObjects.state, "active"),
          ),
        )
        .returning({ digest: creatorAssetStorageObjects.digest });
      const [deletingReference] = await transaction
        .update(creatorWorkAssetStorageReferences)
        .set({
          state: "deleting",
          deleteToken,
          updatedAt: sql`now()`,
        })
        .where(
          and(
            eq(creatorWorkAssetStorageReferences.workId, input.workId),
            eq(creatorWorkAssetStorageReferences.purpose, input.purpose),
            eq(creatorWorkAssetStorageReferences.referenceId, input.referenceId),
            eq(creatorWorkAssetStorageReferences.state, "active"),
          ),
        )
        .returning({ referenceId: creatorWorkAssetStorageReferences.referenceId });
      if (!deletingObject || !deletingReference) {
        throw new StudioWorkAssetStorageReferenceConflictError();
      }
      return { reference, deleteToken, remoteDeleteRequired: true };
    });
  }

  async completeGeneratedStorageReferenceDelete(
    plan: StudioWorkAssetGeneratedDeletePlan,
  ): Promise<void> {
    if (!plan.remoteDeleteRequired || !plan.deleteToken) {
      throw new StudioWorkAssetStorageReferenceConflictError();
    }
    const deleteToken = plan.deleteToken;
    const { object } = plan.reference;
    if (object.purpose === "source") {
      throw new StudioWorkAssetStorageReferenceConflictError();
    }
    await db.transaction(async (transaction) => {
      const objectRow = await lockStorageObject(
        transaction,
        object.purpose,
        object.digest,
      );
      const [referenceRow] = await transaction
        .select()
        .from(creatorWorkAssetStorageReferences)
        .where(
          and(
            eq(
              creatorWorkAssetStorageReferences.workId,
              plan.reference.workId,
            ),
            eq(creatorWorkAssetStorageReferences.purpose, object.purpose),
            eq(
              creatorWorkAssetStorageReferences.referenceId,
              plan.reference.referenceId,
            ),
          ),
        )
        .limit(1)
        .for("update");
      if (
        !objectRow
        || !referenceRow
        || objectRow.state !== "deleting"
        || referenceRow.state !== "deleting"
        || objectRow.deleteToken !== plan.deleteToken
        || referenceRow.deleteToken !== plan.deleteToken
        || referenceRow.objectDigest !== object.digest
        || referenceRow.sourceAssetId !== plan.reference.sourceAssetId
      ) {
        throw new StudioWorkAssetStorageReferenceConflictError();
      }
      const [unexpectedReference] = await transaction
        .select({ referenceId: creatorWorkAssetStorageReferences.referenceId })
        .from(creatorWorkAssetStorageReferences)
        .where(
          and(
            eq(creatorWorkAssetStorageReferences.purpose, object.purpose),
            eq(creatorWorkAssetStorageReferences.objectDigest, object.digest),
            or(
              ne(
                creatorWorkAssetStorageReferences.workId,
                plan.reference.workId,
              ),
              ne(
                creatorWorkAssetStorageReferences.referenceId,
                plan.reference.referenceId,
              ),
            ),
          ),
        )
        .limit(1);
      if (unexpectedReference) {
        throw new StudioWorkAssetStorageReferenceConflictError();
      }
      const deletedReference = await transaction
        .delete(creatorWorkAssetStorageReferences)
        .where(
          and(
            eq(
              creatorWorkAssetStorageReferences.workId,
              plan.reference.workId,
            ),
            eq(creatorWorkAssetStorageReferences.purpose, object.purpose),
            eq(
              creatorWorkAssetStorageReferences.referenceId,
              plan.reference.referenceId,
            ),
            eq(creatorWorkAssetStorageReferences.deleteToken, deleteToken),
          ),
        )
        .returning({ referenceId: creatorWorkAssetStorageReferences.referenceId });
      const deletedObject = await transaction
        .update(creatorAssetStorageObjects)
        .set({
          state: "deleted",
          deleteToken: null,
          deletedAt: sql`now()`,
          updatedAt: sql`now()`,
        })
        .where(
          and(
            eq(creatorAssetStorageObjects.purpose, object.purpose),
            eq(creatorAssetStorageObjects.digest, object.digest),
            eq(creatorAssetStorageObjects.state, "deleting"),
            eq(creatorAssetStorageObjects.deleteToken, deleteToken),
          ),
        )
        .returning({ digest: creatorAssetStorageObjects.digest });
      if (deletedReference.length !== 1 || deletedObject.length !== 1) {
        throw new StudioWorkAssetStorageReferenceConflictError();
      }
    });
  }

  async deleteUnreferencedUpload(
    actorUserId: string,
    workId: string,
    assetId: string,
    elementType: StudioWorkAssetType,
    expectedSha256: string
  ): Promise<boolean> {
    return db.transaction((transaction) =>
      withStudioCrdtWorkMutationLock(transaction, workId, async () => {
        // Append/compaction and this proof share one serialization fence. A reference cannot be
        // admitted between the replay below and the physical delete.
        await requireAccess(transaction, actorUserId, workId, "edit", true);
        const [existing] = await transaction
          .select({
            elementType: creatorWorkAssets.elementType,
            sha256: creatorWorkAssets.sha256,
            uploadedBy: creatorWorkAssets.uploadedBy,
          })
          .from(creatorWorkAssets)
          .where(
            and(
              eq(creatorWorkAssets.workId, workId),
              eq(creatorWorkAssets.assetId, assetId)
            )
          )
          .limit(1);
        if (
          !existing ||
          existing.elementType !== elementType ||
          existing.sha256 !== expectedSha256
        ) return false;

        // 봉인된 원본은 컷을 지운 뒤에도 원고 이력과 다시 열기에서 참조한다.
        if (isWorkVrmCutReservedAssetId(assetId)) throw new StudioWorkAssetReferencedError();
        const durable = await loadStudioCrdtDocumentInTransaction(transaction, workId);
        let jsonReferenced = false;
        if (isStudioLinked3dPassServerAssetId(assetId)) {
          const [current] = await transaction
            .select({
              cover: creatorWorks.cover,
              pages: creatorWorks.pages,
              doc: creatorWorks.doc,
            })
            .from(creatorWorks)
            .where(eq(creatorWorks.id, workId))
            .limit(1);
          const revisions = await transaction
            .select({ snapshot: creatorWorkRevisions.snapshot })
            .from(creatorWorkRevisions)
            .where(eq(creatorWorkRevisions.workId, workId));
          jsonReferenced = !current || studioLinked3dJsonAuthoritiesReferenceAsset({
            assetId,
            current,
            revisionSnapshots: revisions.map((revision) => revision.snapshot),
          });
        }
        const durablyReferenced = jsonReferenced
          || studioCrdtHydrationReferencesWorkAsset(durable, assetId);
        const cleanupAllowed = isStudioLinked3dPassServerAssetId(assetId)
          ? planStudioLinked3dPassOrphanCleanup({
              existing,
              actorUserId,
              elementType,
              expectedSha256,
              durablyReferenced,
            })
          : planStudioWorkAssetOrphanCleanup({
              existing,
              actorUserId,
              elementType,
              expectedSha256,
              durablyReferenced,
            });
        if (!cleanupAllowed) return false;

        const [generatedReference] = await transaction
          .select({ referenceId: creatorWorkAssetStorageReferences.referenceId })
          .from(creatorWorkAssetStorageReferences)
          .where(
            and(
              eq(creatorWorkAssetStorageReferences.workId, workId),
              eq(creatorWorkAssetStorageReferences.sourceAssetId, assetId),
              ne(creatorWorkAssetStorageReferences.purpose, "source"),
            ),
          )
          .limit(1);
        if (generatedReference) {
          // The source row owns every generated reference through its composite foreign key.
          // Cascading it here would bypass the generated-object delete state machine.
          if (isStudioLinked3dPassServerAssetId(assetId) || isWorkVrmCutReservedAssetId(assetId)) return false;
          throw new StudioWorkAssetReferencedError();
        }

        // This special compensation does not write a tombstone: the proof above establishes that
        // the ID never entered the durable collaboration frontier, so the same local element may
        // safely retry after its source changes. General/reference-aware deletion remains closed.
        const deleted = await transaction
          .delete(creatorWorkAssets)
          .where(
            and(
              eq(creatorWorkAssets.workId, workId),
              eq(creatorWorkAssets.assetId, assetId),
              eq(creatorWorkAssets.elementType, elementType),
              eq(creatorWorkAssets.sha256, expectedSha256),
              eq(creatorWorkAssets.uploadedBy, actorUserId)
            )
          )
          .returning({ assetId: creatorWorkAssets.assetId });
        return deleted.length > 0;
      })
    );
  }

  /**
   * Low-level maintenance primitive only. It is intentionally absent from the injected repository
   * interface and has no controller/service route until trusted CRDT-reference-aware GC exists.
   */
  async deleteInternalForTrustedGarbageCollection(
    actorUserId: string,
    workId: string,
    assetId: string,
    elementType: StudioWorkAssetType
  ): Promise<boolean> {
    return db.transaction(async (transaction) => {
      await requireAccess(transaction, actorUserId, workId, "edit", true);
      if (isStudioLinked3dPassServerAssetId(assetId) || isWorkVrmCutReservedAssetId(assetId)) return false;
      const [existing] = await transaction
        .select({
          assetId: creatorWorkAssets.assetId,
          elementType: creatorWorkAssets.elementType,
        })
        .from(creatorWorkAssets)
        .where(
          and(
            eq(creatorWorkAssets.workId, workId),
            eq(creatorWorkAssets.assetId, assetId)
          )
        )
        .limit(1);
      if (!existing || existing.elementType !== elementType) return false;
      const [generatedReference] = await transaction
        .select({ referenceId: creatorWorkAssetStorageReferences.referenceId })
        .from(creatorWorkAssetStorageReferences)
        .where(
          and(
            eq(creatorWorkAssetStorageReferences.workId, workId),
            eq(creatorWorkAssetStorageReferences.sourceAssetId, assetId),
            ne(creatorWorkAssetStorageReferences.purpose, "source"),
          ),
        )
        .limit(1);
      if (generatedReference) return false;
      const [usage] = await transaction
        .select({ tombstoneCount: count() })
        .from(creatorWorkAssetTombstones)
        .where(eq(creatorWorkAssetTombstones.workId, workId));
      if (!planStudioWorkAssetDeletion(
        existing.elementType,
        elementType,
        Number(usage?.tombstoneCount ?? 0)
      )) return false;
      await transaction.insert(creatorWorkAssetTombstones).values({
        workId,
        assetId,
        elementType,
        deletedBy: actorUserId,
      });
      const deleted = await transaction
        .delete(creatorWorkAssets)
        .where(
          and(
            eq(creatorWorkAssets.workId, workId),
            eq(creatorWorkAssets.assetId, assetId),
            eq(creatorWorkAssets.elementType, elementType)
          )
        )
        .returning({ assetId: creatorWorkAssets.assetId });
      return deleted.length > 0;
    });
  }
}

export const studioWorkAssetRepositoryProvider = {
  provide: STUDIO_WORK_ASSET_REPOSITORY,
  useFactory: (): StudioWorkAssetRepository => new DrizzleStudioWorkAssetRepository(),
};
