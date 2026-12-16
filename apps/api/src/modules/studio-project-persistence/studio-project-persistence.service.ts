import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  UnauthorizedException,
} from "@nestjs/common";

import {
  STUDIO_PROJECT_PERSISTENCE_LABELS,
  StudioProjectIdSchema,
  type SaveStudioProjectDocument,
  type StudioProjectDocumentSnapshot,
  type StudioProjectPersistenceKind,
} from "./studio-project-persistence.dto";
import {
  STUDIO_PROJECT_PERSISTENCE_REPOSITORY,
  type StudioProjectPersistenceRepository,
} from "./studio-project-persistence.repository";

function ownerIdFromSession(raw: string | undefined): string {
  // 전역 sessionAuth가 서명 토큰·쿠키를 검증하고 헤더를 실제 사용자 ID로 치환한다.
  if (!raw?.trim()) {
    throw new UnauthorizedException("로그인하면 프로젝트 문서를 동기화할 수 있어요.");
  }
  return raw.trim();
}

function projectIdFromParams(raw: string): string {
  const parsed = StudioProjectIdSchema.safeParse(raw);
  if (!parsed.success) {
    throw new BadRequestException({
      code: "invalid_project_id",
      message: "프로젝트 식별자를 확인해 주세요.",
    });
  }
  return parsed.data;
}

/**
 * 프로젝트 문서 저장의 권한·충돌 경계.
 * 문서는 소유자 계정에만 붙는다. 팀 공유 프로젝트의 공동 편집은 기존 협업
 * 경로가 맡고, 이 저장소는 개인 프로젝트 문서의 기기 간 동기화를 맡는다.
 */
@Injectable()
export class StudioProjectPersistenceService {
  constructor(
    @Inject(STUDIO_PROJECT_PERSISTENCE_REPOSITORY)
    private readonly repository: StudioProjectPersistenceRepository,
  ) {}

  async get<Kind extends StudioProjectPersistenceKind>(
    kind: Kind,
    userId: string | undefined,
    rawProjectId: string,
  ): Promise<StudioProjectDocumentSnapshot<Kind>> {
    const ownerId = ownerIdFromSession(userId);
    const projectId = projectIdFromParams(rawProjectId);
    return this.repository.get(kind, ownerId, projectId);
  }

  async save<Kind extends StudioProjectPersistenceKind>(
    kind: Kind,
    userId: string | undefined,
    rawProjectId: string,
    body: SaveStudioProjectDocument<Kind>,
  ): Promise<StudioProjectDocumentSnapshot<Kind>> {
    const ownerId = ownerIdFromSession(userId);
    const projectId = projectIdFromParams(rawProjectId);
    const label = STUDIO_PROJECT_PERSISTENCE_LABELS[kind];
    if (body.expectedOwnerId !== ownerId) {
      throw new ForbiddenException({
        code: "project_document_owner_changed",
        message: "로그인 계정이 변경됐어요. 프로젝트를 다시 열어 주세요.",
      });
    }
    if (
      kind === "story-stage-pipeline" &&
      (body.document as { workId?: unknown }).workId !== projectId
    ) {
      throw new BadRequestException({
        code: "pipeline_work_mismatch",
        message: "단계 파이프라인의 작품 식별자가 프로젝트와 달라요.",
      });
    }
    const saved = await this.repository.save(
      kind,
      ownerId,
      projectId,
      body.baseRevision,
      body.document,
    );
    if (saved) return saved;
    throw new ConflictException({
      code: "project_document_revision_conflict",
      message: `다른 화면에서 ${label} 문서가 변경됐어요. 보관할 버전을 선택해 주세요.`,
      latest: await this.repository.get(kind, ownerId, projectId),
    });
  }
}
