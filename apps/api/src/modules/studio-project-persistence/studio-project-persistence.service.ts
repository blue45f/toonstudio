import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from "@nestjs/common";
import {
  resolveStudioProjectAccess,
  type SaveStudioProjectMember,
  type StudioProjectAccess,
  type StudioProjectAccessView,
  type StudioProjectMember,
} from "@toonstudio/contracts/studio-project-access";
import type { StoryStagePipelineDocument } from "@toonstudio/contracts/studio-planning-persistence";

import {
  STUDIO_PROJECT_PERSISTENCE_LABELS,
  StudioProjectIdSchema,
  type SaveStudioProjectDocument,
  type StudioProjectDocumentSnapshot,
  type StudioProjectDocumentView,
  type StudioProjectPersistenceKind,
} from "./studio-project-persistence.dto";
import {
  STUDIO_PROJECT_PERSISTENCE_REPOSITORY,
  type StudioProjectPersistenceRepository,
} from "./studio-project-persistence.repository";

function actorIdFromSession(raw: string | undefined): string {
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

function userIdFromParams(raw: string, label: string): string {
  const parsed = StudioProjectIdSchema.safeParse(raw);
  if (!parsed.success) {
    throw new BadRequestException({
      code: "invalid_user_id",
      message: `${label} 식별자를 확인해 주세요.`,
    });
  }
  return parsed.data;
}

function forbidden(message: string): ForbiddenException {
  return new ForbiddenException({
    code: "project_document_forbidden",
    message,
  });
}

/**
 * 검토 역할의 단계 결정 저장인지 확인한다. 본문이 한 글자라도 바뀌면
 * 결정 저장이 아니므로 거절한다. 결정·상태·낡음 표시만 바뀔 수 있다.
 */
export function isStageDecisionOnlyChange(
  current: StoryStagePipelineDocument,
  next: StoryStagePipelineDocument,
): boolean {
  if (current.workId !== next.workId) return false;
  return (Object.keys(current.stages) as (keyof typeof current.stages)[]).every(
    (stageId) => current.stages[stageId].text === next.stages[stageId].text,
  );
}

/**
 * 프로젝트 문서 저장의 권한·충돌 경계.
 *
 * 문서는 소유자 이름공간(ownerId+projectId)에 붙고, 편집·검토·게스트
 * 멤버는 공유 계약의 권한 판정을 통과할 때만 읽고 쓴다. 편집은 승인
 * 결정을, 검토·게스트는 문서 쓰기를 하지 못한다(단계 결정 저장만 예외).
 */
@Injectable()
export class StudioProjectPersistenceService {
  constructor(
    @Inject(STUDIO_PROJECT_PERSISTENCE_REPOSITORY)
    private readonly repository: StudioProjectPersistenceRepository,
  ) {}

  private async access(
    actorId: string,
    ownerId: string,
    projectId: string,
  ): Promise<StudioProjectAccess> {
    if (actorId === ownerId) {
      return resolveStudioProjectAccess({ actorId, ownerId });
    }
    const membership = await this.repository.getMember(
      ownerId,
      projectId,
      actorId,
    );
    return resolveStudioProjectAccess({ actorId, ownerId, membership });
  }

  private view<Kind extends StudioProjectPersistenceKind>(
    snapshot: StudioProjectDocumentSnapshot<Kind>,
    access: StudioProjectAccess,
  ): StudioProjectDocumentView<Kind> {
    // 권한 검사를 통과한 뒤에만 부르므로 역할이 있다.
    return {
      ...snapshot,
      role: access.role ?? "guest",
      permissions: access.permissions,
    };
  }

  async getAccess(
    userId: string | undefined,
    rawProjectId: string,
    rawOwnerId: string | undefined,
  ): Promise<StudioProjectAccessView> {
    const actorId = actorIdFromSession(userId);
    const projectId = projectIdFromParams(rawProjectId);
    const ownerId = rawOwnerId
      ? userIdFromParams(rawOwnerId, "소유자")
      : actorId;
    const access = await this.access(actorId, ownerId, projectId);
    return {
      ownerId,
      projectId,
      actorId,
      role: access.role,
      permissions: access.permissions,
    };
  }

  async get<Kind extends StudioProjectPersistenceKind>(
    kind: Kind,
    userId: string | undefined,
    rawProjectId: string,
    rawOwnerId?: string,
  ): Promise<StudioProjectDocumentView<Kind>> {
    const actorId = actorIdFromSession(userId);
    const projectId = projectIdFromParams(rawProjectId);
    const ownerId = rawOwnerId
      ? userIdFromParams(rawOwnerId, "소유자")
      : actorId;
    const access = await this.access(actorId, ownerId, projectId);
    if (!access.permissions.read) {
      throw forbidden("이 프로젝트 문서를 읽을 권한이 없어요.");
    }
    return this.view(
      await this.repository.get(kind, ownerId, projectId),
      access,
    );
  }

  async save<Kind extends StudioProjectPersistenceKind>(
    kind: Kind,
    userId: string | undefined,
    rawProjectId: string,
    body: SaveStudioProjectDocument<Kind>,
  ): Promise<StudioProjectDocumentView<Kind>> {
    const actorId = actorIdFromSession(userId);
    const projectId = projectIdFromParams(rawProjectId);
    const ownerId = body.expectedOwnerId;
    const label = STUDIO_PROJECT_PERSISTENCE_LABELS[kind];
    if (
      kind === "story-stage-pipeline" &&
      (body.document as { workId?: unknown }).workId !== projectId
    ) {
      throw new BadRequestException({
        code: "pipeline_work_mismatch",
        message: "단계 파이프라인의 작품 식별자가 프로젝트와 달라요.",
      });
    }
    const access = await this.access(actorId, ownerId, projectId);
    if (!access.permissions.writeDocuments) {
      // 검토·게스트는 단계 파이프라인의 결정만 저장할 수 있다.
      const decisionOnly =
        kind === "story-stage-pipeline" &&
        access.permissions.decideReview &&
        isStageDecisionOnlyChange(
          (
            await this.repository.get(kind, ownerId, projectId)
          ).document as StoryStagePipelineDocument,
          body.document as StoryStagePipelineDocument,
        );
      if (!decisionOnly) {
        throw forbidden("이 프로젝트 문서를 저장할 권한이 없어요.");
      }
    }
    const saved = await this.repository.save(
      kind,
      ownerId,
      projectId,
      body.baseRevision,
      body.document,
    );
    if (saved) return this.view(saved, access);
    throw new ConflictException({
      code: "project_document_revision_conflict",
      message: `다른 화면에서 ${label} 문서가 변경됐어요. 보관할 버전을 선택해 주세요.`,
      latest: this.view(
        await this.repository.get(kind, ownerId, projectId),
        access,
      ),
    });
  }

  async listMembers(
    userId: string | undefined,
    rawProjectId: string,
    rawOwnerId?: string,
  ): Promise<readonly StudioProjectMember[]> {
    const actorId = actorIdFromSession(userId);
    const projectId = projectIdFromParams(rawProjectId);
    const ownerId = rawOwnerId
      ? userIdFromParams(rawOwnerId, "소유자")
      : actorId;
    const access = await this.access(actorId, ownerId, projectId);
    if (!access.permissions.read) {
      throw forbidden("이 프로젝트 멤버를 볼 권한이 없어요.");
    }
    return this.repository.listMembers(ownerId, projectId);
  }

  async saveMember(
    userId: string | undefined,
    rawProjectId: string,
    rawMemberId: string,
    input: SaveStudioProjectMember,
  ): Promise<StudioProjectMember> {
    const actorId = actorIdFromSession(userId);
    const projectId = projectIdFromParams(rawProjectId);
    const memberId = userIdFromParams(rawMemberId, "멤버");
    if (memberId === actorId) {
      throw new BadRequestException({
        code: "project_member_owner",
        message: "소유자는 멤버로 다시 초대할 수 없어요.",
      });
    }
    if (
      input.expiresAt &&
      Date.parse(input.expiresAt) <= Date.now()
    ) {
      throw new BadRequestException({
        code: "project_member_expiry",
        message: "게스트 만료 시각은 앞으로 정해 주세요.",
      });
    }
    // 멤버 관리는 소유자만 한다. 편집·검토에게 열면 권한 상승 경로가 된다.
    return this.repository.saveMember(
      actorId,
      projectId,
      memberId,
      actorId,
      input,
    );
  }

  async revokeMember(
    userId: string | undefined,
    rawProjectId: string,
    rawMemberId: string,
  ): Promise<StudioProjectMember> {
    const actorId = actorIdFromSession(userId);
    const projectId = projectIdFromParams(rawProjectId);
    const memberId = userIdFromParams(rawMemberId, "멤버");
    const revoked = await this.repository.revokeMember(
      actorId,
      projectId,
      memberId,
    );
    if (!revoked) {
      throw new NotFoundException({
        code: "project_member_not_found",
        message: "철회할 멤버를 찾지 못했어요.",
      });
    }
    return revoked;
  }

  async respondMemberInvite(
    userId: string | undefined,
    rawProjectId: string,
    rawOwnerId: string,
    accept: boolean,
  ): Promise<StudioProjectMember> {
    const actorId = actorIdFromSession(userId);
    const projectId = projectIdFromParams(rawProjectId);
    const ownerId = userIdFromParams(rawOwnerId, "소유자");
    const member = await this.repository.respondMemberInvite(
      ownerId,
      projectId,
      actorId,
      accept,
    );
    if (!member) {
      throw new NotFoundException({
        code: "project_member_invite_not_found",
        message: "응답할 초대를 찾지 못했어요.",
      });
    }
    return member;
  }

  async listSharedProjects(
    userId: string | undefined,
  ): Promise<readonly StudioProjectMember[]> {
    const actorId = actorIdFromSession(userId);
    return this.repository.listSharedProjects(actorId);
  }
}
