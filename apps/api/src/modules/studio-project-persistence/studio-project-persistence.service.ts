import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
  ServiceUnavailableException,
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
  collectStudioStoryContiImageRefs,
  hasStudioStoryContiInlineImage,
  type StudioStoryContiDocument,
} from "@toonstudio/contracts/studio-story-conti-persistence";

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
import {
  STUDIO_STORY_CONTI_IMAGE_REPOSITORY,
  type StudioStoryContiImageRepository,
} from "./studio-story-conti-image.repository";

export function studioProjectActorId(raw: string | undefined): string {
  // 전역 sessionAuth가 서명 토큰·쿠키를 검증하고 헤더를 실제 사용자 ID로 치환한다.
  if (!raw?.trim()) {
    throw new UnauthorizedException("로그인하면 프로젝트 문서를 동기화할 수 있어요.");
  }
  return raw.trim();
}

export function studioProjectIdFromParams(raw: string): string {
  const parsed = StudioProjectIdSchema.safeParse(raw);
  if (!parsed.success) {
    throw new BadRequestException({
      code: "invalid_project_id",
      message: "프로젝트 식별자를 확인해 주세요.",
    });
  }
  return parsed.data;
}

export function studioProjectUserIdFromParams(raw: string, label: string): string {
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

function sameDecision(
  a: StoryStagePipelineDocument["stages"]["keywords"]["decisions"][number],
  b: StoryStagePipelineDocument["stages"]["keywords"]["decisions"][number],
): boolean {
  return a.kind === b.kind && a.decidedBy === b.decidedBy
    && a.decidedAt === b.decidedAt && a.note === b.note;
}

/**
 * 단계 결정 기록은 덧붙이기만 허용한다.
 * - 기존 결정 삭제·재작성·순서 변경 금지 (모든 역할)
 * - 새 결정은 decideReview 권한자만, 단계당 한 번에 1건, 결정자와 시각은 서버가 찍는다
 * - 승인·수정요청 상태 전이는 같은 종류의 새 결정이 있을 때만
 * - 본문을 고치면서 승인 상태를 그대로 유지할 수 없다 (승인 무효화)
 * - 문서 쓰기 권한이 없는 검토·게스트는 본문·개정·낡음 표시를 바꿀 수 없다
 */
export function sanitizeStagePipelineSave(input: {
  readonly current: StoryStagePipelineDocument;
  readonly next: StoryStagePipelineDocument;
  readonly actorId: string;
  readonly canWriteDocuments: boolean;
  readonly canDecideReview: boolean;
  readonly now?: number;
}): StoryStagePipelineDocument {
  const now = input.now ?? Date.now();
  const stages = { ...input.next.stages };
  for (const stageId of Object.keys(input.current.stages) as (keyof typeof input.current.stages)[]) {
    const current = input.current.stages[stageId];
    const next = input.next.stages[stageId];
    const prefixPreserved = next.decisions.length >= current.decisions.length
      && current.decisions.every((decision, index) => sameDecision(decision, next.decisions[index]!));
    if (!prefixPreserved) {
      throw forbidden("단계 결정 기록은 지우거나 고칠 수 없어요.");
    }
    const added = next.decisions.slice(current.decisions.length);
    if (added.length > 1) {
      throw forbidden("단계 결정은 한 번에 한 건만 남길 수 있어요.");
    }
    if (added.length === 1 && !input.canDecideReview) {
      throw forbidden("승인·수정 요청 결정은 검토 권한이 있어야 해요.");
    }
    const decision = added[0];
    if (decision && next.status !== decision.kind) {
      throw forbidden("단계 상태가 결정 내용과 달라요.");
    }
    if (
      (next.status === "approved" || next.status === "changes-requested")
      && current.status !== next.status
      && !decision
    ) {
      throw forbidden("승인·수정 요청 상태는 결정 기록과 함께만 바꿀 수 있어요.");
    }
    if (!input.canWriteDocuments) {
      if (next.text !== current.text || next.revision !== current.revision || next.stale !== current.stale) {
        throw forbidden("검토 역할은 단계 본문을 고칠 수 없어요.");
      }
      if (!decision && next.status !== current.status) {
        throw forbidden("검토 역할은 결정 없이 단계 상태를 바꿀 수 없어요.");
      }
    } else if (
      next.text !== current.text
      && (next.status === "approved" || next.status === "changes-requested")
      && !decision
    ) {
      throw forbidden("본문을 고치면 승인 상태를 유지할 수 없어요. 초안으로 되돌려 주세요.");
    }
    if (decision) {
      stages[stageId] = {
        ...next,
        decisions: [
          ...current.decisions,
          { ...decision, decidedBy: input.actorId, decidedAt: now },
        ],
      };
    }
  }
  return { ...input.next, stages };
}

/**
 * 프로젝트 문서 저장의 권한·충돌 경계.
 *
 * 문서는 소유자 이름공간(ownerId+projectId)에 붙고, 편집·검토·게스트
 * 멤버는 공유 계약의 권한 판정을 통과할 때만 읽고 쓴다. 편집은 승인
 * 결정을, 검토·게스트는 문서 쓰기를 하지 못한다(단계 결정 저장만 예외).
 */
/** 행위자의 프로젝트 접근 판정. 문서와 콘티 이미지가 같은 규칙을 쓴다. */
export async function resolveStudioProjectActorAccess(
  repository: Pick<StudioProjectPersistenceRepository, "getMember">,
  actorId: string,
  ownerId: string,
  projectId: string,
): Promise<StudioProjectAccess> {
  if (actorId === ownerId) {
    return resolveStudioProjectAccess({ actorId, ownerId });
  }
  const membership = await repository.getMember(ownerId, projectId, actorId);
  return resolveStudioProjectAccess({ actorId, ownerId, membership });
}

@Injectable()
export class StudioProjectPersistenceService {
  constructor(
    @Inject(STUDIO_PROJECT_PERSISTENCE_REPOSITORY)
    private readonly repository: StudioProjectPersistenceRepository,
    @Optional()
    @Inject(STUDIO_STORY_CONTI_IMAGE_REPOSITORY)
    private readonly contiImages: StudioStoryContiImageRepository | null = null,
  ) {}

  private access(
    actorId: string,
    ownerId: string,
    projectId: string,
  ): Promise<StudioProjectAccess> {
    return resolveStudioProjectActorAccess(
      this.repository,
      actorId,
      ownerId,
      projectId,
    );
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
    const actorId = studioProjectActorId(userId);
    const projectId = studioProjectIdFromParams(rawProjectId);
    const ownerId = rawOwnerId
      ? studioProjectUserIdFromParams(rawOwnerId, "소유자")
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
    const actorId = studioProjectActorId(userId);
    const projectId = studioProjectIdFromParams(rawProjectId);
    const ownerId = rawOwnerId
      ? studioProjectUserIdFromParams(rawOwnerId, "소유자")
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
    const actorId = studioProjectActorId(userId);
    const projectId = studioProjectIdFromParams(rawProjectId);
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
    if (
      kind === "story-conti" &&
      (body.document as { projectId?: unknown }).projectId !== projectId
    ) {
      throw new BadRequestException({
        code: "story_conti_project_mismatch",
        message: "기획 콘티의 프로젝트 식별자가 프로젝트와 달라요.",
      });
    }
    const access = await this.access(actorId, ownerId, projectId);
    let document = body.document;
    if (kind === "story-stage-pipeline") {
      if (!access.permissions.writeDocuments && !access.permissions.decideReview) {
        throw forbidden("이 프로젝트 문서를 저장할 권한이 없어요.");
      }
      const current = (
        await this.repository.get(kind, ownerId, projectId)
      ).document as StoryStagePipelineDocument;
      document = sanitizeStagePipelineSave({
        current,
        next: body.document as StoryStagePipelineDocument,
        actorId,
        canWriteDocuments: access.permissions.writeDocuments,
        canDecideReview: access.permissions.decideReview,
      }) as typeof document;
    } else if (!access.permissions.writeDocuments) {
      throw forbidden("이 프로젝트 문서를 저장할 권한이 없어요.");
    }
    if (kind === "story-conti") {
      return this.saveStoryConti(ownerId, projectId, body.baseRevision, document as StudioStoryContiDocument, access) as Promise<StudioProjectDocumentView<Kind>>;
    }
    const saved = await this.repository.save(
      kind,
      ownerId,
      projectId,
      body.baseRevision,
      document,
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

  /**
   * 콘티 저장은 참조 객체만 허용한다. 레거시 dataUrl이 남아 있으면
   * 클라이언트가 이미지를 먼저 외부화해야 하며, 참조 행이 없는
   * digest는 빠진 목록과 함께 거절한다. 검증·저장·참조 시각 갱신은
   * 저장소 트랜잭션이 원자적으로 맡는다.
   */
  private async saveStoryConti(
    ownerId: string,
    projectId: string,
    baseRevision: number,
    document: StudioStoryContiDocument,
    access: StudioProjectAccess,
  ): Promise<StudioProjectDocumentView<"story-conti">> {
    if (hasStudioStoryContiInlineImage(document)) {
      throw new BadRequestException({
        code: "story_conti_image_inline",
        message: "콘티 이미지를 먼저 업로드해 참조로 바꾼 뒤 저장해 주세요.",
      });
    }
    if (!this.contiImages) {
      throw new ServiceUnavailableException({
        code: "story_conti_image_unavailable",
        message: "콘티 이미지 저장소를 사용할 수 없어요.",
      });
    }
    const digests = collectStudioStoryContiImageRefs(document).map(
      (ref) => ref.digest,
    );
    const result = await this.contiImages.saveDocumentWithRefs({
      ownerId,
      projectId,
      baseRevision,
      document,
      digests,
    });
    if (result.status === "missing") {
      throw new BadRequestException({
        code: "missing_image_refs",
        message: "업로드되지 않은 콘티 이미지가 있어요. 이미지를 먼저 올려 주세요.",
        missingDigests: result.missingDigests,
      });
    }
    if (result.status === "saved") return this.view(result.snapshot, access);
    throw new ConflictException({
      code: "project_document_revision_conflict",
      message: "다른 화면에서 기획 콘티 문서가 변경됐어요. 보관할 버전을 선택해 주세요.",
      latest: this.view(
        await this.repository.get("story-conti", ownerId, projectId),
        access,
      ),
    });
  }

  async listMembers(
    userId: string | undefined,
    rawProjectId: string,
    rawOwnerId?: string,
  ): Promise<readonly StudioProjectMember[]> {
    const actorId = studioProjectActorId(userId);
    const projectId = studioProjectIdFromParams(rawProjectId);
    const ownerId = rawOwnerId
      ? studioProjectUserIdFromParams(rawOwnerId, "소유자")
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
    const actorId = studioProjectActorId(userId);
    const projectId = studioProjectIdFromParams(rawProjectId);
    const memberId = studioProjectUserIdFromParams(rawMemberId, "멤버");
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
    const actorId = studioProjectActorId(userId);
    const projectId = studioProjectIdFromParams(rawProjectId);
    const memberId = studioProjectUserIdFromParams(rawMemberId, "멤버");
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
    const actorId = studioProjectActorId(userId);
    const projectId = studioProjectIdFromParams(rawProjectId);
    const ownerId = studioProjectUserIdFromParams(rawOwnerId, "소유자");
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
    const actorId = studioProjectActorId(userId);
    return this.repository.listSharedProjects(actorId);
  }
}
