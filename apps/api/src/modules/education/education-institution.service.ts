/**
 * education-institution.service.ts — 교육 기관용 반·과제 관리 기관·반 서비스.
 *
 * 기관 계정 개설, 반 개설, 초대 코드 발급·참여, 반 구성원 조회를 맡는다.
 * 권한 확인과 보기 변환은 education.service.base.ts의 공통 기반을 쓴다.
 */
import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
} from "@nestjs/common";

import {
  EDUCATION_INVITE_DEFAULT_MAX_USES,
  createEducationInviteCode,
  educationInviteExpiresAt,
  hashEducationInviteCode,
  isEducationClassRole,
  isEducationClassroomTemplateId,
  isEducationInstitutionKind,
  normalizeEducationName,
  type EducationClassRole,
  type EducationClassroomTemplateId,
} from "./education.policy";
import {
  EDUCATION_ADMIN_ACCESS,
  EDUCATION_STORE,
  EducationServiceBase,
  isRecord,
  requireUserId,
  type EducationClassInviteCreated,
  type EducationClassInviteView,
  type EducationClassMemberView,
  type EducationClassView,
  type EducationInstitutionView,
  type EducationMyClassView,
} from "./education.service.base";
import {
  createEducationId,
  type EducationAdminAccess,
  type EducationClassMemberRecord,
  type EducationClassRecord,
  type EducationStore,
} from "./education.store";

@Injectable()
export class EducationInstitutionService extends EducationServiceBase {
  constructor(
    @Inject(EDUCATION_STORE) @Optional() store?: EducationStore,
    @Inject(EDUCATION_ADMIN_ACCESS) @Optional()
    adminAccess?: EducationAdminAccess,
  ) {
    super(store, adminAccess);
  }

  async createInstitution(
    userId: string | undefined,
    body: unknown,
  ): Promise<{ institution: EducationInstitutionView }> {
    const actorId = requireUserId(userId);
    if (!isRecord(body)) {
      throw new BadRequestException("기관 정보가 올바르지 않아요.");
    }
    const name = normalizeEducationName(body.name);
    if (!name) {
      throw new BadRequestException("기관 이름이 비어 있거나 너무 길어요.");
    }
    if (!isEducationInstitutionKind(body.kind)) {
      throw new BadRequestException("기관 종류가 올바르지 않아요.");
    }
    const region =
      typeof body.region === "string" ? body.region.trim().slice(0, 40) : "";
    const contactEmail =
      typeof body.contactEmail === "string"
        ? body.contactEmail.trim().slice(0, 160)
        : "";
    const row = await this.store.createInstitution({
      id: createEducationId(),
      name,
      kind: body.kind,
      region,
      contactEmail,
      ownerId: actorId,
      status: "active",
    });
    return { institution: this.toInstitutionView(row) };
  }

  async listMyInstitutions(
    userId: string | undefined,
  ): Promise<{ items: readonly EducationInstitutionView[] }> {
    const actorId = requireUserId(userId);
    const rows = await this.store.listInstitutionsByOwner(actorId);
    return { items: rows.map((row) => this.toInstitutionView(row)) };
  }

  async createClass(
    userId: string | undefined,
    institutionId: string,
    body: unknown,
  ): Promise<{ class: EducationClassView }> {
    const actorId = requireUserId(userId);
    const institution = await this.requireInstitution(institutionId);
    this.requireInstitutionOwner(actorId, institution);
    if (institution.status !== "active") {
      throw new ConflictException("이용이 정지된 기관이에요.");
    }
    if (!isRecord(body)) {
      throw new BadRequestException("반 정보가 올바르지 않아요.");
    }
    const name = normalizeEducationName(body.name);
    if (!name) {
      throw new BadRequestException("반 이름이 비어 있거나 너무 길어요.");
    }
    const templateId: EducationClassroomTemplateId =
      isEducationClassroomTemplateId(body.templateId)
        ? body.templateId
        : "webtoon-foundation";
    const description =
      typeof body.description === "string"
        ? body.description.trim().slice(0, 1200)
        : "";
    const row = await this.store.createClass({
      id: createEducationId(),
      institutionId: institution.id,
      name,
      templateId,
      description,
      status: "active",
      createdBy: actorId,
    });
    return { class: this.toClassView(row) };
  }

  async listClasses(
    userId: string | undefined,
    institutionId: string,
  ): Promise<{ items: readonly EducationClassView[] }> {
    const actorId = requireUserId(userId);
    const institution = await this.requireInstitution(institutionId);
    const rows = await this.store.listClassesByInstitution(institution.id);
    if (institution.ownerId === actorId) {
      return { items: rows.map((row) => this.toClassView(row)) };
    }
    const visible: EducationClassRecord[] = [];
    for (const row of rows) {
      const member = await this.requireClassMember(actorId, row);
      if (member) visible.push(row);
    }
    return { items: visible.map((row) => this.toClassView(row)) };
  }

  async listMyClasses(
    userId: string | undefined,
  ): Promise<{ items: readonly EducationMyClassView[] }> {
    const actorId = requireUserId(userId);
    const memberships = await this.store.listMembershipsByUser(actorId);
    const items: EducationMyClassView[] = [];
    for (const membership of memberships) {
      const classRow = await this.store.getClass(membership.classId);
      if (!classRow) continue;
      const institution = await this.store.getInstitution(
        classRow.institutionId,
      );
      items.push({
        class: this.toClassView(classRow),
        institutionName: institution?.name ?? "",
        role: membership.role,
      });
    }
    return { items };
  }

  async createInvite(
    userId: string | undefined,
    classId: string,
    body: unknown,
  ): Promise<EducationClassInviteCreated> {
    const actorId = requireUserId(userId);
    const classRow = await this.requireClass(classId);
    await this.requireClassInstructor(actorId, classRow);
    if (classRow.status !== "active") {
      throw new ConflictException("보관된 반에는 초대할 수 없어요.");
    }
    const role: EducationClassRole = isRecord(body) && isEducationClassRole(body.role)
      ? body.role
      : "student";
    const maxUses =
      isRecord(body) &&
      typeof body.maxUses === "number" &&
      Number.isInteger(body.maxUses) &&
      body.maxUses > 0
        ? Math.min(body.maxUses, 1000)
        : EDUCATION_INVITE_DEFAULT_MAX_USES;
    const code = createEducationInviteCode();
    const row = await this.store.createInvite({
      id: createEducationId(),
      classId: classRow.id,
      role,
      codeHash: hashEducationInviteCode(code),
      createdBy: actorId,
      expiresAt: educationInviteExpiresAt(new Date()),
      maxUses,
      usedCount: 0,
      revokedAt: null,
    });
    return { invite: this.toInviteView(row), code };
  }

  async listInvites(
    userId: string | undefined,
    classId: string,
  ): Promise<{ items: readonly EducationClassInviteView[] }> {
    const actorId = requireUserId(userId);
    const classRow = await this.requireClass(classId);
    await this.requireClassInstructor(actorId, classRow);
    const rows = await this.store.listInvitesByClass(classRow.id);
    return { items: rows.map((row) => this.toInviteView(row)) };
  }

  async joinClassWithInvite(
    userId: string | undefined,
    body: unknown,
  ): Promise<{
    class: EducationClassView;
    member: EducationClassMemberView;
  }> {
    const actorId = requireUserId(userId);
    if (!isRecord(body) || typeof body.code !== "string" || !body.code.trim()) {
      throw new BadRequestException("초대 코드를 입력해 주세요.");
    }
    const code = body.code.normalize("NFKC").trim().toUpperCase();
    const invite = await this.store.findInviteByCodeHash(
      hashEducationInviteCode(code),
    );
    if (!invite) {
      throw new NotFoundException("초대 코드를 찾을 수 없어요.");
    }
    if (invite.revokedAt) {
      throw new ConflictException("취소된 초대 코드예요.");
    }
    if (invite.expiresAt.getTime() < Date.now()) {
      throw new ConflictException("만료된 초대 코드예요.");
    }
    if (invite.usedCount >= invite.maxUses) {
      throw new ConflictException("사용 횟수를 다 쓴 초대 코드예요.");
    }
    const classRow = await this.requireClass(invite.classId);
    if (classRow.status !== "active") {
      throw new ConflictException("보관된 반에는 들어갈 수 없어요.");
    }
    const existing = await this.store.findClassMember(classRow.id, actorId);
    if (existing?.status === "active") {
      return {
        class: this.toClassView(classRow),
        member: this.toMemberView(existing),
      };
    }
    let member: EducationClassMemberRecord;
    if (existing) {
      // 저장소가 현재 행에서 참여 세대를 원자 갱신한다. 오래된 조회 값으로 덮지 않는다.
      const reactivated = await this.store.updateClassMember(existing.id, {
        role: invite.role,
        status: "active",
      });
      if (!reactivated) {
        throw new ConflictException("반 합류에 실패했어요. 다시 시도해 주세요.");
      }
      member = reactivated;
    } else {
      member = await this.store.createClassMember({
        id: createEducationId(),
        classId: classRow.id,
        userId: actorId,
        role: invite.role,
        status: "active",
        joinedAt: new Date(),
      });
    }
    await this.store.updateInvite(invite.id, {
      usedCount: invite.usedCount + 1,
    });
    const openAssignments = (
      await this.store.listAssignmentsByClass(classRow.id)
    ).filter((assignment) => assignment.status === "open");
    for (const assignment of openAssignments) {
      await this.ensureAssignedSubmissions(assignment, [actorId]);
    }
    return {
      class: this.toClassView(classRow),
      member: this.toMemberView(member),
    };
  }

  async listClassMembers(
    userId: string | undefined,
    classId: string,
  ): Promise<{ items: readonly EducationClassMemberView[] }> {
    const actorId = requireUserId(userId);
    const classRow = await this.requireClass(classId);
    await this.requireClassAccess(actorId, classRow);
    const rows = await this.store.listClassMembers(classRow.id);
    return { items: rows.map((row) => this.toMemberView(row)) };
  }

}
