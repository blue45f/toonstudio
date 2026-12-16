import { and, eq, or } from "drizzle-orm";
import { Injectable } from "@nestjs/common";

import { migrateProductionProjectAggregate, type ProductionProjectAggregate,
  type ProductionTaskOutputCaptures, type ProductionTaskOutputSources } from "@toonstudio/contracts/production";

import {
  creatorWorkCollaborators,
  creatorWorks,
  db,
  productionProjectEvents,
  productionProjectMutationReceipts,
  productionProjects,
} from "../../platform/database";
import { resolveCreatorCollaborationAccess } from "../creator/creator-collaboration.policy";
import { studioScopedDrizzle, studioScopedRequestHash, studioScopedRequiresEffectAdmission } from "../creator/studio-scoped-write-store";
import { assertStudioRolePipelineProductionMutation } from "../creator/studio-role-pipeline-management";
import { matchesProductionTaskBatchPreconditions, type ProductionTaskBatchPreconditions } from "./production-task-batch-concurrency";
import { getVerifiedProductionTaskOutputCaptures } from "./production-task-output-source";
import { authorizeProductionTaskOutput, inspectScopedProductionTaskOutput, lockProductionTaskOutputWork,
  recordScopedProductionTaskOutput, type ScopedProductionTaskOutputCommand } from "./production-task-output-authority";

export interface ProductionProjectAccess {
  readonly view: boolean;
  readonly comment: boolean;
  readonly edit: boolean;
  readonly manage: boolean;
  readonly owner: boolean;
  readonly role: "owner" | "admin" | "editor" | "commenter" | "viewer" | null;
}

export interface ProductionProjectRecord {
  readonly aggregate: ProductionProjectAggregate;
  readonly access: ProductionProjectAccess;
}

export interface ProductionMutationResponse {
  readonly aggregate: ProductionProjectAggregate;
  readonly derived?: unknown;
}

export class ProductionProjectNotFoundError extends Error {
  constructor(readonly target: "work" | "project") {
    super(`production_${target}_not_found`);
    this.name = "ProductionProjectNotFoundError";
  }
}

export class ProductionProjectForbiddenError extends Error {
  constructor(readonly operation: "view" | "create" | "edit" | "manage") {
    super(`production_${operation}_forbidden`);
    this.name = "ProductionProjectForbiddenError";
  }
}

export class ProductionProjectRevisionConflictError extends Error {
  constructor(readonly currentRevision: number) {
    super("production_revision_conflict");
    this.name = "ProductionProjectRevisionConflictError";
  }
}

export class ProductionProjectMutationConflictError extends Error {
  constructor() {
    super("production_mutation_conflict");
    this.name = "ProductionProjectMutationConflictError";
  }
}

export class ProductionProjectIdentityConflictError extends Error {
  constructor(readonly code: "project_exists" | "work_already_linked") {
    super(code);
    this.name = "ProductionProjectIdentityConflictError";
  }
}

interface ProjectRow {
  id: string;
  workId: string;
  revision: number;
  aggregate: ProductionProjectAggregate;
}

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Executor = typeof db | Transaction;

function accessProjection(input: {
  readonly actorUserId: string;
  readonly ownerUserId: string;
  readonly membershipRole: string | null;
  readonly membershipStatus: string | null;
}): ProductionProjectAccess {
  const owner = input.actorUserId === input.ownerUserId;
  const role = owner
    ? "owner" as const
    : input.membershipRole === "admin"
      || input.membershipRole === "editor"
      || input.membershipRole === "commenter"
      || input.membershipRole === "viewer"
      ? input.membershipRole
      : null;
  const access = resolveCreatorCollaborationAccess({
    actorUserId: input.actorUserId,
    ownerUserId: input.ownerUserId,
    membership: role && role !== "owner"
      ? { userId: input.actorUserId, role, status: input.membershipStatus }
      : null,
  });
  return Object.freeze({
    view: access.view,
    comment: access.comment,
    edit: access.edit,
    manage: access.manageMembers,
    owner,
    role,
  });
}

async function loadAccess(
  executor: Executor,
  actorUserId: string,
  workId: string,
): Promise<ProductionProjectAccess | null> {
  const rows = await executor
    .select({
      ownerUserId: creatorWorks.userId,
      membershipRole: creatorWorkCollaborators.role,
      membershipStatus: creatorWorkCollaborators.status,
    })
    .from(creatorWorks)
    .leftJoin(
      creatorWorkCollaborators,
      and(
        eq(creatorWorkCollaborators.workId, creatorWorks.id),
        eq(creatorWorkCollaborators.userId, actorUserId),
      ),
    )
    .where(eq(creatorWorks.id, workId))
    .limit(1);
  const row = rows[0];
  return row
    ? accessProjection({ actorUserId, ...row })
    : null;
}

async function loadProjectRow(
  executor: Executor,
  projectId: string,
  lock: boolean,
): Promise<ProjectRow | null> {
  const query = executor
    .select({
      id: productionProjects.id,
      workId: productionProjects.workId,
      revision: productionProjects.revision,
      aggregate: productionProjects.aggregate,
    })
    .from(productionProjects)
    .where(eq(productionProjects.id, projectId))
    .limit(1);
  const rows = lock ? await query.for("update") : await query;
  return rows[0] ?? null;
}

function assertAggregateRow(row: ProjectRow): ProductionProjectAggregate {
  const aggregate = migrateProductionProjectAggregate(row.aggregate);
  if (
    aggregate.projectId !== row.id
    || aggregate.workId !== row.workId
    || aggregate.revision !== row.revision
    || aggregate.modelVersion !== 2
  ) {
    throw new Error("production project aggregate row is inconsistent");
  }
  return aggregate;
}

@Injectable()
export class ProductionCollaborationRepository {
  async getProject(
    actorUserId: string,
    projectId: string,
  ): Promise<ProductionProjectRecord> {
    const row = await loadProjectRow(db, projectId, false);
    if (!row) throw new ProductionProjectNotFoundError("project");
    const aggregate = assertAggregateRow(row);
    const access = await loadAccess(db, actorUserId, row.workId);
    if (!access?.view) throw new ProductionProjectForbiddenError("view");
    return { aggregate, access };
  }

  async listProjects(actorUserId: string): Promise<readonly ProductionProjectRecord[]> {
    const rows = await db
      .select({
        id: productionProjects.id,
        workId: productionProjects.workId,
        revision: productionProjects.revision,
        aggregate: productionProjects.aggregate,
        ownerUserId: creatorWorks.userId,
        membershipRole: creatorWorkCollaborators.role,
        membershipStatus: creatorWorkCollaborators.status,
      })
      .from(productionProjects)
      .innerJoin(creatorWorks, eq(creatorWorks.id, productionProjects.workId))
      .leftJoin(
        creatorWorkCollaborators,
        and(
          eq(creatorWorkCollaborators.workId, creatorWorks.id),
          eq(creatorWorkCollaborators.userId, actorUserId),
        ),
      )
      .where(or(
        eq(creatorWorks.userId, actorUserId),
        eq(creatorWorkCollaborators.userId, actorUserId),
      ));

    return Object.freeze(rows.flatMap((row) => {
      const projectRow: ProjectRow = {
        id: row.id,
        workId: row.workId,
        revision: row.revision,
        aggregate: row.aggregate,
      };
      assertAggregateRow(projectRow);
      const access = accessProjection({
        actorUserId,
        ownerUserId: row.ownerUserId,
        membershipRole: row.membershipRole,
        membershipStatus: row.membershipStatus,
      });
      return access.view ? [{ aggregate: row.aggregate, access }] : [];
    }));
  }

  async getPublicProject(projectId: string): Promise<ProductionProjectAggregate> {
    const row = await loadProjectRow(db, projectId, false);
    if (!row) throw new ProductionProjectNotFoundError("project");
    assertAggregateRow(row);
    return row.aggregate;
  }

  async getProjectByWork(
    actorUserId: string,
    workId: string,
  ): Promise<ProductionProjectRecord> {
    const rows = await db
      .select({
        id: productionProjects.id,
        workId: productionProjects.workId,
        revision: productionProjects.revision,
        aggregate: productionProjects.aggregate,
      })
      .from(productionProjects)
      .where(eq(productionProjects.workId, workId))
      .limit(1);
    const row = rows[0];
    if (!row) throw new ProductionProjectNotFoundError("project");
    const aggregate = assertAggregateRow(row);
    const access = await loadAccess(db, actorUserId, workId);
    if (!access?.view) throw new ProductionProjectForbiddenError("view");
    return { aggregate, access };
  }

  /**
   * 연결된 작품의 대표 표지(creator_work.cover)를 읽는다. 프로젝트 생성 시 표지 시드 전용 —
   * 작품이 없거나 표지가 비어 있으면 null이다(표지를 지어내지 않는다).
   */
  async findWorkCoverImageUrl(workId: string): Promise<string | null> {
    const rows = await db
      .select({ cover: creatorWorks.cover })
      .from(creatorWorks)
      .where(eq(creatorWorks.id, workId))
      .limit(1);
    const cover = rows[0]?.cover;
    return cover && cover.trim() ? cover : null;
  }

  async createProject(input: {
    readonly actorUserId: string;
    readonly aggregate: ProductionProjectAggregate;
    readonly mutationId: string;
    readonly requestDigest: string;
  }): Promise<ProductionMutationResponse> {
    return db.transaction(async (transaction) => {
      // 생성 재전송도 현재 작품 소유권을 다시 확인한다. 작품 잠금 이후 영수증을 읽어
      // 같은 요청의 동시 재전송은 중복 생성 충돌 대신 최초 결과를 반환한다.
      const workRows = await transaction
        .select({ ownerUserId: creatorWorks.userId })
        .from(creatorWorks)
        .where(eq(creatorWorks.id, input.aggregate.workId))
        .limit(1)
        .for("update");
      const work = workRows[0];
      if (!work) throw new ProductionProjectNotFoundError("work");
      if (work.ownerUserId !== input.actorUserId) {
        throw new ProductionProjectForbiddenError("create");
      }

      const existingReceipt = await transaction
        .select({
          requestDigest: productionProjectMutationReceipts.requestDigest,
          response: productionProjectMutationReceipts.response,
        })
        .from(productionProjectMutationReceipts)
        .where(and(
          eq(productionProjectMutationReceipts.projectId, input.aggregate.projectId),
          eq(productionProjectMutationReceipts.actorUserId, input.actorUserId),
          eq(productionProjectMutationReceipts.mutationId, input.mutationId),
        ))
        .limit(1);
      if (existingReceipt[0]) {
        if (existingReceipt[0].requestDigest !== input.requestDigest) {
          throw new ProductionProjectMutationConflictError();
        }
        return existingReceipt[0].response;
      }

      const duplicateByProject = await loadProjectRow(transaction, input.aggregate.projectId, true);
      if (duplicateByProject) throw new ProductionProjectIdentityConflictError("project_exists");
      const duplicateByWork = await transaction
        .select({ id: productionProjects.id })
        .from(productionProjects)
        .where(eq(productionProjects.workId, input.aggregate.workId))
        .limit(1)
        .for("update");
      if (duplicateByWork[0]) throw new ProductionProjectIdentityConflictError("work_already_linked");

      await transaction.insert(productionProjects).values({
        id: input.aggregate.projectId,
        workId: input.aggregate.workId,
        organizationId: input.aggregate.organizationId,
        title: input.aggregate.title,
        collaborationModel: input.aggregate.collaborationModel,
        modelVersion: input.aggregate.modelVersion,
        revision: input.aggregate.revision,
        aggregate: input.aggregate,
        createdBy: input.actorUserId,
        createdAt: new Date(input.aggregate.createdAt),
        updatedAt: new Date(input.aggregate.updatedAt),
      });
      const event = input.aggregate.auditEvents.at(-1);
      if (!event || event.aggregateRevision !== input.aggregate.revision) {
        throw new Error("production project creation requires a matching audit event");
      }
      await transaction.insert(productionProjectEvents).values({
        id: event.id,
        projectId: event.projectId,
        aggregateRevision: event.aggregateRevision,
        actorUserId: input.actorUserId,
        actorPartyId: event.actorPartyId,
        action: event.action,
        targetType: event.targetType,
        targetId: event.targetId,
        beforeDigest: event.beforeDigest,
        afterDigest: event.afterDigest,
        reason: event.reason,
        occurredAt: new Date(event.occurredAt),
      });
      const response = Object.freeze({ aggregate: input.aggregate });
      await transaction.insert(productionProjectMutationReceipts).values({
        projectId: input.aggregate.projectId,
        actorUserId: input.actorUserId,
        mutationId: input.mutationId,
        requestDigest: input.requestDigest,
        resultRevision: input.aggregate.revision,
        response,
      });
      return response;
    });
  }

  async mutatePublicReview(input: {
    readonly projectId: string;
    readonly mutate: (aggregate: ProductionProjectAggregate) => ProductionMutationResponse;
  }): Promise<ProductionMutationResponse> {
    return db.transaction(async (transaction) => {
      const row = await loadProjectRow(transaction, input.projectId, true);
      if (!row) throw new ProductionProjectNotFoundError("project");
      assertAggregateRow(row);
      const response = input.mutate(row.aggregate);
      const aggregate = response.aggregate;
      await assertStudioRolePipelineProductionMutation(studioScopedDrizzle(transaction), row.aggregate, aggregate);
      if (
        aggregate.projectId !== row.id
        || aggregate.workId !== row.workId
        || aggregate.modelVersion !== 2
      ) {
        throw new Error("public production mutation returned an invalid aggregate identity");
      }
      if (aggregate.revision === row.revision) return response;
      if (aggregate.revision !== row.revision + 1) {
        throw new Error("public production mutation returned an invalid aggregate revision");
      }
      const event = aggregate.auditEvents.at(-1);
      if (!event || event.aggregateRevision !== aggregate.revision) {
        throw new Error("public production mutation requires a matching audit event");
      }
      const updated = await transaction
        .update(productionProjects)
        .set({
          title: aggregate.title,
          organizationId: aggregate.organizationId,
          collaborationModel: aggregate.collaborationModel,
          modelVersion: aggregate.modelVersion,
          revision: aggregate.revision,
          aggregate,
          updatedAt: new Date(aggregate.updatedAt),
        })
        .where(and(
          eq(productionProjects.id, row.id),
          eq(productionProjects.revision, row.revision),
        ))
        .returning({ revision: productionProjects.revision });
      if (updated[0]?.revision !== aggregate.revision) {
        throw new ProductionProjectRevisionConflictError(row.revision);
      }
      await transaction.insert(productionProjectEvents).values({
        id: event.id,
        projectId: event.projectId,
        aggregateRevision: event.aggregateRevision,
        actorUserId: null,
        actorPartyId: event.actorPartyId,
        action: event.action,
        targetType: event.targetType,
        targetId: event.targetId,
        beforeDigest: event.beforeDigest,
        afterDigest: event.afterDigest,
        reason: event.reason,
        occurredAt: new Date(event.occurredAt),
      });
      return response;
    });
  }

  async mutateProject(input: {
    readonly actorUserId: string;
    readonly projectId: string;
    readonly expectedRevision: number;
    readonly mutationId: string;
    readonly requestDigest: string;
    readonly requiredCapability?: "comment" | "edit" | "manage";
    readonly taskBatchPreconditions?: ProductionTaskBatchPreconditions;
    readonly taskOutputSources?: ProductionTaskOutputSources & { readonly command?: ScopedProductionTaskOutputCommand };
    readonly mutate: (
      aggregate: ProductionProjectAggregate,
      access: ProductionProjectAccess,
      taskOutputCaptures?: ProductionTaskOutputCaptures,
    ) => ProductionMutationResponse;
  }): Promise<ProductionMutationResponse> {
    return db.transaction(async (transaction) => {
      // 힌트는 잠금 순서에만 쓰고, 권한·원고 검증은 아래에서 잠근 최신 행을 기준으로 한다.
      const hint = input.taskOutputSources ? await loadProjectRow(transaction, input.projectId, false) : null;
      if (input.taskOutputSources && !hint) throw new ProductionProjectNotFoundError("project");
      const outputCommand = input.taskOutputSources?.command;
      const scopedWork = hint && outputCommand
        ? await lockProductionTaskOutputWork(transaction, hint.workId, input.actorUserId) : null;
      if (hint && !scopedWork) {
        // 생성 경로와 같은 작품 → 멤버십 → 제작 프로젝트 순서로 잠가 순환 대기를 막는다.
        await transaction.select({ id: creatorWorks.id }).from(creatorWorks)
          .where(eq(creatorWorks.id, hint.workId)).for("share");
        await transaction.select({ workId: creatorWorkCollaborators.workId }).from(creatorWorkCollaborators)
          .where(and(eq(creatorWorkCollaborators.workId, hint.workId),
            eq(creatorWorkCollaborators.userId, input.actorUserId))).for("share");
      }
      const row = await loadProjectRow(transaction, input.projectId, true);
      if (!row) throw new ProductionProjectNotFoundError("project");
      if (hint && hint.workId !== row.workId) throw new ProductionProjectRevisionConflictError(row.revision);
      const currentAggregate = assertAggregateRow(row);
      const access = await loadAccess(transaction, input.actorUserId, row.workId);
      const outputAuthorization = scopedWork && outputCommand
        ? await authorizeProductionTaskOutput(transaction, scopedWork, outputCommand) : null;
      const limitedOutput = studioScopedRequiresEffectAdmission(outputAuthorization ?? undefined) ? outputAuthorization : null;
      const requiredCapability = input.requiredCapability ?? "edit";
      if (!access?.view || (requiredCapability === "comment" && !access.comment)) {
        throw new ProductionProjectForbiddenError("edit");
      }
      if (requiredCapability === "edit" && !access.edit && !limitedOutput) {
        throw new ProductionProjectForbiddenError("edit");
      }
      if (requiredCapability === "manage" && !access.manage) {
        throw new ProductionProjectForbiddenError("manage");
      }
      const scopedRequestHash = studioScopedRequestHash({ projectId: input.projectId,
        expectedRevision: input.expectedRevision, command: outputCommand });
      // 제한 제출은 캐시된 응답도 현재 담당 범위와 실제 원고를 확인한 뒤 반환한다.
      let taskOutputCaptures = limitedOutput && input.taskOutputSources
        ? await getVerifiedProductionTaskOutputCaptures(transaction, currentAggregate, input.taskOutputSources) : undefined;
      const scopedOutput = limitedOutput && outputCommand && taskOutputCaptures
        ? await inspectScopedProductionTaskOutput(transaction, limitedOutput, outputCommand, taskOutputCaptures,
          input.mutationId, scopedRequestHash) : null;

      const receiptRows = await transaction
        .select({
          requestDigest: productionProjectMutationReceipts.requestDigest,
          response: productionProjectMutationReceipts.response,
        })
        .from(productionProjectMutationReceipts)
        .where(and(
          eq(productionProjectMutationReceipts.projectId, input.projectId),
          eq(productionProjectMutationReceipts.actorUserId, input.actorUserId),
          eq(productionProjectMutationReceipts.mutationId, input.mutationId),
        ))
        .limit(1);
      const receipt = receiptRows[0];
      if (receipt) {
        if (receipt.requestDigest !== input.requestDigest || (limitedOutput && !scopedOutput?.receipt)) {
          throw new ProductionProjectMutationConflictError();
        }
        return receipt.response;
      }
      if (scopedOutput?.receipt) throw new ProductionProjectMutationConflictError();
      if (row.revision !== input.expectedRevision && (input.expectedRevision > row.revision
        || !matchesProductionTaskBatchPreconditions(currentAggregate, input.taskBatchPreconditions))) {
        throw new ProductionProjectRevisionConflictError(row.revision);
      }

      taskOutputCaptures ??= input.taskOutputSources
        ? await getVerifiedProductionTaskOutputCaptures(transaction, currentAggregate, input.taskOutputSources) : undefined;
      const response = taskOutputCaptures ? input.mutate(currentAggregate, access, taskOutputCaptures)
        : input.mutate(currentAggregate, access);
      const aggregate = response.aggregate;
      await assertStudioRolePipelineProductionMutation(studioScopedDrizzle(transaction), currentAggregate, aggregate);
      if (
        aggregate.projectId !== row.id
        || aggregate.workId !== row.workId
        || aggregate.revision !== row.revision + 1
        || aggregate.modelVersion !== 2
      ) {
        throw new Error("production mutation returned an invalid aggregate revision");
      }
      const event = aggregate.auditEvents.at(-1);
      if (!event || event.aggregateRevision !== aggregate.revision) {
        throw new Error("production mutation requires a matching append-only audit event");
      }

      const updated = await transaction
        .update(productionProjects)
        .set({
          title: aggregate.title,
          organizationId: aggregate.organizationId,
          collaborationModel: aggregate.collaborationModel,
          modelVersion: aggregate.modelVersion,
          revision: aggregate.revision,
          aggregate,
          updatedAt: new Date(aggregate.updatedAt),
        })
        .where(and(
          eq(productionProjects.id, row.id),
          eq(productionProjects.revision, row.revision),
        ))
        .returning({ revision: productionProjects.revision });
      if (updated[0]?.revision !== aggregate.revision) {
        throw new ProductionProjectRevisionConflictError(row.revision);
      }

      await transaction.insert(productionProjectEvents).values({
        id: event.id,
        projectId: event.projectId,
        aggregateRevision: event.aggregateRevision,
        actorUserId: input.actorUserId,
        actorPartyId: event.actorPartyId,
        action: event.action,
        targetType: event.targetType,
        targetId: event.targetId,
        beforeDigest: event.beforeDigest,
        afterDigest: event.afterDigest,
        reason: event.reason,
        occurredAt: new Date(event.occurredAt),
      });
      await transaction.insert(productionProjectMutationReceipts).values({
        projectId: input.projectId,
        actorUserId: input.actorUserId,
        mutationId: input.mutationId,
        requestDigest: input.requestDigest,
        resultRevision: aggregate.revision,
        response,
      });
      if (limitedOutput && scopedOutput) await recordScopedProductionTaskOutput(transaction, limitedOutput,
        input.mutationId, scopedRequestHash, scopedOutput.targetIds, response);
      return response;
    });
  }
}
