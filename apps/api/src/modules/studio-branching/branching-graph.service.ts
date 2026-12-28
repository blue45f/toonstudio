import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  PayloadTooLargeException,
  UnauthorizedException,
} from "@nestjs/common";
import {
  BRANCHING_NARRATIVE_FATAL_SAVE_CODES,
  BRANCHING_NARRATIVE_MAX_BYTES,
  branchingNarrativeGraphBytes,
  validateBranchingNarrativeGraph,
} from "@toonstudio/contracts";

import {
  BranchingGraphIdSchema,
  SaveBranchingGraphBodySchema,
  type BranchingGraphSnapshot,
  type BranchingGraphSummary,
  type PublicBranchingGraphSnapshot,
  type SaveBranchingGraphBody,
} from "./branching-graph.dto";
import {
  BRANCHING_GRAPH_REPOSITORY,
  PublicGraphIdTakenError,
  type BranchingGraphRepository,
} from "./branching-graph.repository";

function requireUserId(raw: string | undefined): string {
  const trimmed = raw?.trim();
  if (!trimmed) {
    throw new UnauthorizedException("로그인하면 분기 그래프를 서버에 저장하고 불러올 수 있어요.");
  }
  return trimmed;
}

function parseGraphId(raw: string): string {
  const parsed = BranchingGraphIdSchema.safeParse(raw);
  if (!parsed.success) {
    throw new BadRequestException({
      code: "invalid_branching_graph_id",
      message: "그래프 식별자를 영문·숫자·밑줄·붙임표(1~96자)로 확인해 주세요.",
    });
  }
  return parsed.data;
}

function parseSaveBody(rawBody: unknown): SaveBranchingGraphBody {
  if (rawBody && typeof rawBody === "object" && "graph" in rawBody) {
    const rawBytes = branchingNarrativeGraphBytes((rawBody as { graph: unknown }).graph);
    if (rawBytes > BRANCHING_NARRATIVE_MAX_BYTES) {
      throw new PayloadTooLargeException({
        code: "branching_graph_too_large",
        message: "분기 그래프는 UTF-8 기준 1 MiB 이하로만 저장할 수 있어요.",
        maxBytes: BRANCHING_NARRATIVE_MAX_BYTES,
        actualBytes: rawBytes,
      });
    }
  }
  const parsed = SaveBranchingGraphBodySchema.safeParse(rawBody);
  if (!parsed.success) {
    throw new BadRequestException({
      code: "invalid_branching_graph_body",
      message: "분기 그래프 형식을 다시 확인해 주세요.",
      issues: parsed.error.issues.map((issue) => ({
        path: issue.path.join("."),
        message: issue.message,
      })),
    });
  }
  return parsed.data;
}

@Injectable()
export class BranchingGraphService {
  constructor(
    @Inject(BRANCHING_GRAPH_REPOSITORY)
    private readonly repository: BranchingGraphRepository,
  ) {}

  async listGraphs(rawUserId: string | undefined): Promise<readonly BranchingGraphSummary[]> {
    const userId = requireUserId(rawUserId);
    return this.repository.listByUser(userId);
  }

  async getGraph(
    rawUserId: string | undefined,
    rawGraphId: string,
  ): Promise<BranchingGraphSnapshot> {
    const userId = requireUserId(rawUserId);
    const graphId = parseGraphId(rawGraphId);
    const snapshot = await this.repository.getByUserAndId(userId, graphId);
    if (!snapshot) {
      throw new NotFoundException({
        code: "branching_graph_not_found",
        message: "요청한 분기 그래프를 찾을 수 없어요.",
      });
    }
    return snapshot;
  }

  async getPublicGraph(rawGraphId: string): Promise<PublicBranchingGraphSnapshot> {
    const graphId = parseGraphId(rawGraphId);
    const snapshot = await this.repository.getPublicById(graphId);
    if (!snapshot) {
      throw new NotFoundException({
        code: "public_branching_graph_not_found",
        message: "공개된 분기 그래프를 찾을 수 없어요.",
      });
    }
    return snapshot;
  }

  async saveGraph(
    rawUserId: string | undefined,
    rawGraphId: string,
    rawBody: unknown,
  ): Promise<BranchingGraphSnapshot> {
    const userId = requireUserId(rawUserId);
    const graphId = parseGraphId(rawGraphId);
    const body = parseSaveBody(rawBody);

    const report = validateBranchingNarrativeGraph(body.graph);
    if (report.byteLength > BRANCHING_NARRATIVE_MAX_BYTES) {
      throw new PayloadTooLargeException({
        code: "branching_graph_too_large",
        message: "분기 그래프는 UTF-8 기준 1 MiB 이하로만 저장할 수 있어요.",
        maxBytes: BRANCHING_NARRATIVE_MAX_BYTES,
        actualBytes: report.byteLength,
      });
    }

    const fatalIssues = report.issues.filter(
      (issue) => issue.severity === "error" && BRANCHING_NARRATIVE_FATAL_SAVE_CODES.has(issue.code),
    );
    if (fatalIssues.length > 0) {
      throw new BadRequestException({
        code: "branching_graph_validation_failed",
        message: "식별자·제어 문자·크기 한도 오류가 있어 저장할 수 없어요.",
        errorCount: fatalIssues.length,
        issues: fatalIssues,
      });
    }

    if (body.visibility === "public" && !report.valid) {
      throw new BadRequestException({
        code: "public_graph_validation_failed",
        message: "공개로 전환하려면 그래프의 모든 오류를 0건으로 해결해 주세요.",
        errorCount: report.errorCount,
        issues: report.issues.filter((issue) => issue.severity === "error"),
      });
    }

    let saved: BranchingGraphSnapshot | null;
    try {
      saved = await this.repository.save({
        userId,
        graphId,
        workId: body.workId ?? null,
        title: body.title,
        expectedRevision: body.expectedRevision,
        graphVersion: report.graphVersion,
        graph: body.graph,
        graphBytes: report.byteLength,
        visibility: body.visibility,
      });
    } catch (error) {
      if (error instanceof PublicGraphIdTakenError) {
        throw new ConflictException({
          code: "public_graph_id_taken",
          message: "이미 다른 공개 작품이 사용 중인 그래프 식별자예요. 다른 식별자로 바꿔 주세요.",
        });
      }
      throw error;
    }

    if (!saved) {
      const latest = await this.repository.getByUserAndId(userId, graphId);
      if (!latest) {
        throw new NotFoundException({
          code: "branching_graph_not_found",
          message: "수정할 분기 그래프를 찾을 수 없어요.",
        });
      }
      throw new ConflictException({
        code: "branching_graph_revision_conflict",
        message: "다른 기기에서 먼저 수정된 판이 있어요. 최신 저장본과 비교한 뒤 다시 저장해 주세요.",
        latest,
      });
    }

    return saved;
  }

  async deleteGraph(
    rawUserId: string | undefined,
    rawGraphId: string,
  ): Promise<{ readonly deleted: true; readonly graphId: string }> {
    const userId = requireUserId(rawUserId);
    const graphId = parseGraphId(rawGraphId);
    const deleted = await this.repository.deleteByUserAndId(userId, graphId);
    if (!deleted) {
      throw new NotFoundException({
        code: "branching_graph_not_found",
        message: "삭제할 분기 그래프를 찾을 수 없어요.",
      });
    }
    return { deleted: true, graphId };
  }
}
