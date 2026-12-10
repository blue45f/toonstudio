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

  async createStudentInvites(userId: string | undefined, classId: string, body: unknown) {
    const actorId = requireUserId(userId);
    const group = await this.requireClass(classId);
    const { institution } = await this.requireClassInstructor(actorId, group);
    if (group.status !== "active" || institution.status !== "active") {
      throw new ConflictException("운영 중인 기관과 반에만 초대할 수 있어요.");
    }
    if (!isRecord(body) || Object.keys(body).length !== 1 || typeof body.count !== "number"
      || !Number.isInteger(body.count) || body.count < 1 || body.count > 50) {
      throw new BadRequestException("학생 수를 1명부터 50명 사이의 정수로 입력해 주세요.");
    }
    const expiresAt = educationInviteExpiresAt(new Date());
    const codes = new Map<string, string>();
    const records = Array.from({ length: body.count }, () => {
      const id = createEducationId();
      const code = createEducationInviteCode();
      codes.set(id, code);
      return { id, classId: group.id, role: "student" as const, maxUses: 1, usedCount: 0,
        createdBy: actorId, codeHash: hashEducationInviteCode(code), expiresAt, revokedAt: null };
    });
    const rows = await this.store.createStudentInvites(records);
    if (rows.length !== records.length) throw new ConflictException("반과 강사 권한을 다시 확인해 주세요.");
    return { items: rows.map((row): EducationClassInviteCreated => {
      const code = codes.get(row.id);
      if (!code) throw new ConflictException("발급 내역을 다시 확인해 주세요.");
      return { invite: this.toInviteView(row), code };
    }) };
  }

  async revokeInvite(userId: string | undefined, classId: string, inviteId: string) {
    const actorId = requireUserId(userId);
    const group = await this.requireClass(classId);
    await this.requireClassInstructor(actorId, group);
    const row = await this.store.revokeInvite(group.id, inviteId, actorId);
    if (!row) throw new NotFoundException("이 반의 초대 코드를 찾을 수 없어요.");
    return { invite: this.toInviteView(row) };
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
    const member = await this.store.redeemInvite(invite, actorId);
    if (!member) throw new ConflictException("이 초대 코드를 더 이상 사용할 수 없어요.");
    if (member.role !== "student") return { class: this.toClassView(classRow), member: this.toMemberView(member) };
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

  async enrollment(userId: string | undefined, institutionId: string) {
    const actorId = requireUserId(userId);
    const institution = await this.requireInstitution(institutionId);
    this.requireInstitutionOwner(actorId, institution);
    const counts = await this.store.getEnrollment(institution.id, actorId);
    if (!counts) throw new ConflictException("기관 운영 상태와 권한을 다시 확인해 주세요.");
    return { institutionId: institution.id, ...counts };
  }

  async removeStudent(userId: string | undefined, classId: string, memberId: string, body: unknown) {
    const actorId = requireUserId(userId);
    const group = await this.requireClass(classId);
    await this.requireClassInstructor(actorId, group);
    if (!isRecord(body) || Object.keys(body).length !== 2
      || typeof body.studentId !== "string" || !body.studentId.trim()
      || typeof body.joinedAt !== "string" || body.joinedAt.length !== 24
      || !Number.isFinite(Date.parse(body.joinedAt)) || new Date(body.joinedAt).toISOString() !== body.joinedAt) {
      throw new BadRequestException("제외할 학생과 참여 시각을 확인해 주세요.");
    }
    const member = await this.store.removeStudent(group.id, memberId, body.studentId, body.joinedAt, actorId);
    if (!member) throw new ConflictException("반 구성원이나 권한이 바뀌었어요. 목록을 다시 확인해 주세요.");
    return { member: this.toMemberView(member) };
  }

  async listClassMembers(
    userId: string | undefined,
    classId: string,
  ) {
    const actorId = requireUserId(userId);
    const classRow = await this.requireClass(classId);
    const { institution, member } = await this.requireClassAccess(actorId, classRow);
    const manager = institution.ownerId === actorId || member?.role === "instructor";
    const rows = await this.store.listClassMembers(classRow.id);
    return { items: rows.filter((row) => manager || row.status === "active").map((row) => ({
      ...this.toMemberView(row),
      canRemove: manager && institution.status === "active" && classRow.status === "active"
        && row.status === "active" && row.role === "student" && row.userId !== actorId && row.userId !== institution.ownerId,
    })) };
  }

}
