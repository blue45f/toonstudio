import { randomUUID } from "node:crypto";
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import {
  commitProductionAggregate,
  createProductionProjectAggregate,
  stableProductionFingerprint,
  type ExternalReviewAccess,
  type ExternalReviewResponse,
  type ProductionProjectAggregate,
} from "../../../../../packages/core/src/production";
import { applyProductionCommand } from "./commands/apply-production-command";
import { commandCapability, eventTarget } from "./commands/command-metadata";
import { actorPartyId, evaluateRiskAggregate, upsertById } from "./commands/command-state-helpers";
import {
  deriveActorPersonalInbox,
  EXTERNAL_REVIEW_RESPONSE_WINDOW_MS,
  externalReviewProjection,
  MAX_EXTERNAL_REVIEW_RESPONSES,
  MAX_EXTERNAL_REVIEW_RESPONSES_PER_WINDOW,
  projectCollaborationSummaries,
  requireExternalReviewAccess,
} from "./commands/snapshot-projection";
import {
  CreateProductionProjectDto,
  CreateProductionProjectSchema,
  ExecuteProductionCommandSchema,
  ProductionProjectByWorkParamsSchema,
  ProductionProjectParamsSchema,
  SubmitProductionExternalReviewDto,
  type ExecuteProductionCommand,
} from "./production-collaboration.dto";
import {
  ProductionCollaborationRepository,
  ProductionProjectForbiddenError,
  ProductionProjectIdentityConflictError,
  ProductionProjectMutationConflictError,
  ProductionProjectNotFoundError,
  ProductionProjectRevisionConflictError,
  type ProductionMutationResponse,
  type ProductionProjectRecord,
} from "./production-collaboration.repository";
import { applyCheckedProductionMutation } from "./production-resubmission-command";
import { productionTaskBatchPreconditions } from "./production-task-batch-concurrency";

@Injectable()
export class ProductionCollaborationService {
  constructor(
    @Inject(ProductionCollaborationRepository)
    private readonly repository: ProductionCollaborationRepository,
  ) {}

  async getProject(actorUserId: string, projectIdValue: string): Promise<ProductionProjectRecord> {
    const { projectId } = ProductionProjectParamsSchema.parse({ projectId: projectIdValue });
    return this.run(() => this.repository.getProject(actorUserId, projectId));
  }

  async listProjects(actorUserId: string) {
    const records = await this.run(() => this.repository.listProjects(actorUserId));
    return projectCollaborationSummaries(records);
  }

  async getPersonalInbox(actorUserId: string) {
    const records = await this.run(() => this.repository.listProjects(actorUserId));
    return deriveActorPersonalInbox(records, actorUserId);
  }

  async getProjectByWork(actorUserId: string, workIdValue: string): Promise<ProductionProjectRecord> {
    const { workId } = ProductionProjectByWorkParamsSchema.parse({ workId: workIdValue });
    return this.run(() => this.repository.getProjectByWork(actorUserId, workId));
  }

  async getExternalReview(projectId: string, reviewId: string, token: string) {
    return this.run(async () => {
      const aggregate = await this.repository.getPublicProject(projectId);
      const access = requireExternalReviewAccess(aggregate, reviewId, token);
      return externalReviewProjection(aggregate, access);
    });
  }

  async submitExternalReview(
    projectId: string,
    reviewId: string,
    body: SubmitProductionExternalReviewDto,
  ) {
    if (body.decision !== "approve" && !body.note.trim()) {
      throw new BadRequestException("댓글 또는 수정 요청에는 내용을 입력해야 해요.");
    }
    const result = await this.run(() => this.repository.mutatePublicReview({
      projectId,
      mutate: (current) => applyExternalReviewResponse(current, reviewId, body),
    }));
    return result.derived;
  }

  async createProject(
    actorUserId: string,
    body: CreateProductionProjectDto,
  ): Promise<ProductionMutationResponse> {
    const input = CreateProductionProjectSchema.parse(body);
    const now = new Date().toISOString();
    // 표지를 직접 지정하지 않았으면 연결된 작품의 대표 표지(creator_work.cover)를 시드한다.
    // 작품이 없거나 표지가 비어 있으면 null — 표지를 지어내지 않는다.
    // 소유권 검사는 저장소 생성 트랜잭션이 그대로 담당한다(여기서는 값만 읽는다).
    const seededCoverImageUrl = input.coverImageUrl !== undefined
      ? input.coverImageUrl
      : await this.run(() => this.repository.findWorkCoverImageUrl(input.workId));
    const initial = createProductionProjectAggregate({
      projectId: input.projectId,
      workId: input.workId,
      organizationId: input.organizationId ?? null,
      title: input.title,
      coverImageUrl: seededCoverImageUrl,
      collaborationModel: input.collaborationModel,
      ownerPartyId: input.ownerPartyId,
      ownerUserId: actorUserId,
      ownerDisplayName: input.ownerDisplayName,
      at: now,
    });
    const aggregate = commitProductionAggregate(initial, {
      expectedRevision: 0,
      actorPartyId: input.ownerPartyId,
      action: "project-created",
      targetType: "project",
      targetId: input.projectId,
      beforeDigest: null,
      afterDigest: stableProductionFingerprint(initial),
      at: now,
      eventId: randomUUID(),
      mutate: (current) => current,
    });
    return this.run(() => this.repository.createProject({
      actorUserId,
      aggregate,
      mutationId: input.clientMutationId,
      requestDigest: stableProductionFingerprint(input),
    }));
  }

  async executeCommand(
    actorUserId: string,
    projectIdValue: string,
    body: ExecuteProductionCommand,
  ): Promise<ProductionMutationResponse> {
    const { projectId } = ProductionProjectParamsSchema.parse({ projectId: projectIdValue });
    const input = ExecuteProductionCommandSchema.parse(body);
    const target = eventTarget(input.command);
    const requestDigest = stableProductionFingerprint(input);
    const taskBatchPreconditions = productionTaskBatchPreconditions(input.command);
    return this.run(() => this.repository.mutateProject({
      actorUserId,
      projectId,
      expectedRevision: input.expectedRevision,
      mutationId: input.mutationId,
      requestDigest,
      requiredCapability: commandCapability(input.command),
      taskBatchPreconditions,
      taskOutputSources: input.command.type === "submit-task-output"
        ? {
          output: input.command.source,
          command: input.command,
          ...(input.command.inputs.mode === "initial-capture" ? { initial: input.command.inputs.source } : {}),
        }
        : undefined,
      mutate: (current, access, taskOutputCaptures) => {
        if (input.command.type === "upsert-operations-record" && input.command.record.kind === "saved-view") {
          const id = input.command.record.value.id;
          const previous = current.savedViews?.find((view) => view.id === id);
          if (previous?.shared && previous.filters["board-kind"] === "workflow-board" && !access.manage) {
            throw new ForbiddenException("팀 보기는 관리자만 변경할 수 있어요.");
          }
        }
        const beforeDigest = stableProductionFingerprint(current);
        const at = new Date().toISOString();
        const mutation = applyCheckedProductionMutation(
          current,
          input.command,
          actorUserId,
          at,
          access,
          applyProductionCommand,
          taskOutputCaptures,
        );
        const riskEvaluation = evaluateRiskAggregate(mutation.aggregate, at);
        const aggregate = commitProductionAggregate(current, {
          expectedRevision: taskBatchPreconditions && input.expectedRevision < current.revision
            ? current.revision
            : input.expectedRevision,
          actorPartyId: actorPartyId(current, actorUserId),
          action: input.command.type,
          targetType: target.type,
          targetId: target.id,
          beforeDigest,
          afterDigest: stableProductionFingerprint(riskEvaluation.aggregate),
          at,
          eventId: randomUUID(),
          mutate: () => riskEvaluation.aggregate,
        });
        const derived = input.command.type === "evaluate-risks"
          ? riskEvaluation.derived
          : mutation.derived;
        return derived === undefined ? { aggregate } : { aggregate, derived };
      },
    }));
  }

  private async run<T>(operation: () => Promise<T>): Promise<T> {
    try {
      return await operation();
    } catch (error) {
      if (error instanceof ProductionProjectNotFoundError) {
        throw new NotFoundException(error.target === "work"
          ? "연결할 작품을 찾을 수 없어요."
          : "제작 프로젝트를 찾을 수 없어요.");
      }
      if (error instanceof ProductionProjectForbiddenError) {
        throw new ForbiddenException(
          error.operation === "create"
            ? "작품 소유자만 제작 프로젝트를 만들 수 있어요."
            : error.operation === "manage"
              ? "프로젝트 운영 권한이 필요해요."
              : error.operation === "view"
                ? "이 제작 프로젝트를 볼 권한이 없어요."
                : "이 제작 프로젝트를 변경할 권한이 없어요.",
        );
      }
      if (error instanceof ProductionProjectRevisionConflictError) {
        throw new ConflictException({
          message: "제작 프로젝트가 다른 사용자에 의해 변경됐어요.",
          currentRevision: error.currentRevision,
        });
      }
      if (error instanceof ProductionProjectMutationConflictError) {
        throw new ConflictException("같은 명령 식별자가 다른 내용에 이미 사용됐어요.");
      }
      if (error instanceof ProductionProjectIdentityConflictError) {
        throw new ConflictException(
          error.code === "work_already_linked"
            ? "이 작품에는 이미 제작 프로젝트가 연결되어 있어요."
            : "같은 제작 프로젝트 식별자가 이미 사용 중이에요.",
        );
      }
      if (error instanceof BadRequestException || error instanceof ForbiddenException) {
        throw error;
      }
      if (error instanceof Error && /Illegal .* transition|requires|cannot|invalid|incomplete|missing/iu.test(error.message)) {
        throw new BadRequestException(error.message);
      }
      throw error;
    }
  }
}

function applyExternalReviewResponse(
  current: ProductionProjectAggregate,
  reviewId: string,
  body: SubmitProductionExternalReviewDto,
) {
  const access = requireExternalReviewAccess(current, reviewId, body.token);
  if (!access.permissions.includes("comment") && body.decision === "comment") {
    throw new ForbiddenException("이 링크에는 댓글 권한이 없어요.");
  }
  if (!access.permissions.includes("approve") && body.decision !== "comment") {
    throw new ForbiddenException("이 링크에는 승인 결정 권한이 없어요.");
  }
  const response: ExternalReviewResponse = {
    id: body.responseId,
    reviewerName: body.reviewerName,
    decision: body.decision,
    note: body.note,
    createdAt: new Date().toISOString(),
  };
  const existingResponse = access.responses.find((entry) => entry.id === response.id);
  if (existingResponse) {
    if (
      existingResponse.reviewerName !== response.reviewerName
      || existingResponse.decision !== response.decision
      || existingResponse.note !== response.note
    ) {
      throw new ConflictException("같은 외부 검수 응답 식별자가 다른 내용에 이미 사용됐어요.");
    }
    return { aggregate: current, derived: externalReviewProjection(current, access) };
  }
  if (access.responses.length >= MAX_EXTERNAL_REVIEW_RESPONSES) {
    throw new HttpException("외부 검수 응답 한도에 도달했어요.", HttpStatus.TOO_MANY_REQUESTS);
  }
  const responseTime = Date.parse(response.createdAt);
  const recentResponseCount = access.responses.filter((entry) => {
    const createdAt = Date.parse(entry.createdAt);
    return Number.isFinite(createdAt)
      && createdAt >= responseTime - EXTERNAL_REVIEW_RESPONSE_WINDOW_MS;
  }).length;
  if (recentResponseCount >= MAX_EXTERNAL_REVIEW_RESPONSES_PER_WINDOW) {
    throw new HttpException(
      "짧은 시간에 너무 많은 검수 응답이 제출됐어요.",
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }
  const updatedAccess: ExternalReviewAccess = {
    ...access,
    lastAccessedAt: response.createdAt,
    responses: Object.freeze([...access.responses, response]),
  };
  const mutated: ProductionProjectAggregate = {
    ...current,
    externalReviewAccesses: upsertById(current.externalReviewAccesses ?? [], updatedAccess),
  };
  const aggregate = commitProductionAggregate(current, {
    expectedRevision: current.revision,
    actorPartyId: null,
    action: "external-review-response",
    targetType: "external-review-access",
    targetId: access.id,
    beforeDigest: stableProductionFingerprint(current),
    afterDigest: stableProductionFingerprint(mutated),
    at: response.createdAt,
    eventId: randomUUID(),
    mutate: () => mutated,
  });
  return {
    aggregate,
    derived: externalReviewProjection(aggregate, updatedAccess),
  };
}
