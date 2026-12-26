import { and, desc, eq, lt, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";

import {
  creatorWorkCollaborators,
  creatorWorkCrdtSnapshots,
  creatorWorkCrdtUpdates,
  creatorWorks,
  db,
  users,
} from "../../platform/database";
import { CREATOR_WORK_REVISION_MAX } from "../../server/creator-work-revisions";

import type {
  CreatorSharedDocumentPatch,
  CreatorSharedWorksCursorKey,
} from "./creator-collaboration.persistence-contract";

export type DrizzleCreatorCollaborationTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];
export type DrizzleCreatorCollaborationExecutor = typeof db | DrizzleCreatorCollaborationTransaction;

export const sharedWorkViewerMemberships = alias(
  creatorWorkCollaborators,
  "creator_shared_work_viewer_membership"
);
const sharedDocumentEditorMemberships = alias(
  creatorWorkCollaborators,
  "creator_shared_document_editor_membership"
);
const sharedDocumentMetaViewerMemberships = alias(
  creatorWorkCollaborators,
  "creator_shared_document_meta_viewer_membership"
);
const sharedDocumentOwners = alias(users, "creator_shared_document_owner");
const sharedDocumentMetaOwners = alias(users, "creator_shared_document_meta_owner");
export const sharedWorkOwners = alias(users, "creator_shared_work_owner");

const creatorSharedWorkSelection = {
  workId: creatorWorks.id,
  ownerUserId: creatorWorks.userId,
  ownerName: sharedWorkOwners.name,
  ownerStatus: sharedWorkOwners.status,
  title: creatorWorks.title,
  format: creatorWorks.format,
  createdAt: creatorWorks.createdAt,
  updatedAt: creatorWorks.updatedAt,
  membershipRole: sharedWorkViewerMemberships.role,
  membershipStatus: sharedWorkViewerMemberships.status,
};

const creatorSharedDocumentMetaSelection = {
  workId: creatorWorks.id,
  ownerUserId: creatorWorks.userId,
  ownerStatus: sharedDocumentMetaOwners.status,
  revision: creatorWorks.revision,
  createdAt: creatorWorks.createdAt,
  updatedAt: creatorWorks.updatedAt,
  membershipRole: sharedDocumentMetaViewerMemberships.role,
  membershipStatus: sharedDocumentMetaViewerMemberships.status,
};

const creatorSharedDocumentMutationSelection = {
  workId: creatorWorks.id,
  ownerUserId: creatorWorks.userId,
  titleId: creatorWorks.titleId,
  title: creatorWorks.title,
  description: creatorWorks.description,
  cover: creatorWorks.cover,
  tags: creatorWorks.tags,
  format: creatorWorks.format,
  pages: creatorWorks.pages,
  doc: creatorWorks.doc,
  status: creatorWorks.status,
  seriesId: creatorWorks.seriesId,
  episodeNo: creatorWorks.episodeNo,
  challengeId: creatorWorks.challengeId,
  remixFromId: creatorWorks.remixFromId,
  revision: creatorWorks.revision,
  createdAt: creatorWorks.createdAt,
  updatedAt: creatorWorks.updatedAt,
};

/** Query-builder export keeps the correlated ACL SQL inspectable without opening a database connection. */
export function buildCreatorSharedDocumentUpdateQuery(
  executor: DrizzleCreatorCollaborationExecutor,
  actorUserId: string,
  workId: string,
  baseRevision: number,
  patch: CreatorSharedDocumentPatch,
  updatedAt: Date
) {
  if (Object.hasOwn(patch, "format")) {
    throw new Error("shared document format is immutable");
  }
  const ownerOnlyPatch = Object.hasOwn(patch, "status") || Object.hasOwn(patch, "titleId");
  const editorMembershipQuery = executor
    .select({ authorized: sql`1` })
    .from(sharedDocumentEditorMemberships)
    .where(
      and(
        eq(sharedDocumentEditorMemberships.workId, creatorWorks.id),
        eq(sharedDocumentEditorMemberships.userId, actorUserId),
        eq(sharedDocumentEditorMemberships.status, "active"),
        or(
          eq(sharedDocumentEditorMemberships.role, "admin"),
          eq(sharedDocumentEditorMemberships.role, "editor")
        )
      )
    );
  const activeOwnerQuery = executor
    .select({ authorized: sql`1` })
    .from(sharedDocumentOwners)
    .where(
      and(
        eq(sharedDocumentOwners.id, creatorWorks.userId),
        eq(sharedDocumentOwners.status, "active")
      )
    );
  const editorMembershipExists = sql<boolean>`exists ${editorMembershipQuery}`;
  const activeOwnerExists = sql<boolean>`exists ${activeOwnerQuery}`;
  return executor
    .update(creatorWorks)
    .set({
      ...patch,
      revision: sql`${creatorWorks.revision} + 1`,
      updatedAt,
    })
    .where(
      and(
        eq(creatorWorks.id, workId),
        eq(creatorWorks.revision, baseRevision),
        lt(creatorWorks.revision, CREATOR_WORK_REVISION_MAX),
        ownerOnlyPatch
          ? eq(creatorWorks.userId, actorUserId)
          : or(
              eq(creatorWorks.userId, actorUserId),
              and(activeOwnerExists, editorMembershipExists)
            )
      )
    )
    .returning(creatorSharedDocumentMutationSelection);
}

/**
 * One statement observes the durable CRDT frontier. A compacted snapshot may be ahead of the
 * remaining update rows, while post-compaction updates may be ahead of the snapshot; the save
 * fence therefore compares against their maximum (or zero for a new room).
 */
export function buildCreatorCrdtServerSequenceQuery(
  executor: DrizzleCreatorCollaborationExecutor,
  workId: string
) {
  return executor
    .select({
      serverSequence: sql<string>`(
      greatest(
        coalesce((
          select ${creatorWorkCrdtSnapshots.compactedSequence}
          from ${creatorWorkCrdtSnapshots}
          where ${creatorWorkCrdtSnapshots.workId} = ${workId}
          limit 1
        ), 0::bigint),
        coalesce((
          select max(${creatorWorkCrdtUpdates.sequence})
          from ${creatorWorkCrdtUpdates}
          where ${creatorWorkCrdtUpdates.workId} = ${workId}
        ), 0::bigint)
      )::text
    )`,
    })
    .from(sql`(select 1) as "creator_crdt_sequence_source"`)
    .limit(1);
}

/**
 * Complete keyset query for the mixed owned/shared feed. PostgreSQL timestamps can carry
 * microseconds while JavaScript Date cursors carry milliseconds, so ordering and filtering both
 * truncate to the same precision to prevent a boundary row from repeating forever.
 */
export function buildCreatorSharedWorksListQuery(
  executor: DrizzleCreatorCollaborationExecutor,
  actorUserId: string,
  limit: number,
  cursor: CreatorSharedWorksCursorKey | null
) {
  const sortAt = sql<Date>`date_trunc('milliseconds', coalesce(${creatorWorks.updatedAt}, ${creatorWorks.createdAt}, to_timestamp(0)))`;
  const access = or(
    eq(creatorWorks.userId, actorUserId),
    and(
      eq(sharedWorkOwners.status, "active"),
      eq(sharedWorkViewerMemberships.userId, actorUserId),
      eq(sharedWorkViewerMemberships.status, "active")
    )
  );
  const afterCursor = cursor
    ? or(
        lt(sortAt, cursor.sortAt),
        and(eq(sortAt, cursor.sortAt), lt(creatorWorks.id, cursor.workId))
      )
    : undefined;
  return executor
    .select(creatorSharedWorkSelection)
    .from(creatorWorks)
    .innerJoin(sharedWorkOwners, eq(sharedWorkOwners.id, creatorWorks.userId))
    .leftJoin(
      sharedWorkViewerMemberships,
      and(
        eq(sharedWorkViewerMemberships.workId, creatorWorks.id),
        eq(sharedWorkViewerMemberships.userId, actorUserId)
      )
    )
    .where(and(access, afterCursor))
    .orderBy(desc(sortAt), desc(creatorWorks.id))
    .limit(limit);
}

/** Minimal ACL/revision probe: deliberately excludes title, cover, pages, doc and owner identity. */
export function buildCreatorSharedDocumentMetaQuery(
  executor: DrizzleCreatorCollaborationExecutor,
  actorUserId: string,
  workId: string
) {
  return executor
    .select(creatorSharedDocumentMetaSelection)
    .from(creatorWorks)
    .innerJoin(sharedDocumentMetaOwners, eq(sharedDocumentMetaOwners.id, creatorWorks.userId))
    .leftJoin(
      sharedDocumentMetaViewerMemberships,
      and(
        eq(sharedDocumentMetaViewerMemberships.workId, creatorWorks.id),
        eq(sharedDocumentMetaViewerMemberships.userId, actorUserId)
      )
    )
    .where(
      and(
        eq(creatorWorks.id, workId),
        or(
          eq(creatorWorks.userId, actorUserId),
          and(
            eq(sharedDocumentMetaOwners.status, "active"),
            eq(sharedDocumentMetaViewerMemberships.userId, actorUserId),
            eq(sharedDocumentMetaViewerMemberships.status, "active")
          )
        )
      )
    )
    .limit(1);
}
