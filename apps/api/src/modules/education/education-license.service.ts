/**
 * education-license.service.ts — 교육 기관용 반·과제 관리 수업 계획·이용권 서비스.
 *
 * 반 수업 계획 서버 저장과 기관 일괄 이용권 장부 기록을 맡는다.
 * 이용권은 실결제가 아니라 장부 기록만 한다 (사업자 등록 전).
 * 권한 확인과 보기 변환은 education.service.base.ts의 공통 기반을 쓴다.
 */
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
} from "@nestjs/common";

import {
  EDUCATION_MAX_LICENSE_AMOUNT_KRW,
  EDUCATION_MAX_LICENSE_SEATS,
  normalizeEducationNotes,
  validateLessonPlanDocument,
} from "./education.policy";
import {
  EDUCATION_ADMIN_ACCESS,
  EDUCATION_STORE,
  EducationServiceBase,
  isRecord,
  requireUserId,
  type EducationLessonPlanView,
  type EducationLicenseView,
} from "./education.service.base";
import {
  createEducationId,
  type EducationAdminAccess,
  type EducationStore,
} from "./education.store";

@Injectable()
export class EducationLicenseService extends EducationServiceBase {
  constructor(
    @Inject(EDUCATION_STORE) @Optional() store?: EducationStore,
    @Inject(EDUCATION_ADMIN_ACCESS) @Optional()
    adminAccess?: EducationAdminAccess,
  ) {
    super(store, adminAccess);
  }

  async getLessonPlan(
    userId: string | undefined,
    classId: string,
  ): Promise<{ plan: EducationLessonPlanView | null }> {
    const actorId = requireUserId(userId);
    const classRow = await this.requireClass(classId);
    await this.requireClassAccess(actorId, classRow);
    const row = await this.store.getLessonPlanByClass(classRow.id);
    return { plan: row ? this.toLessonPlanView(row) : null };
  }

  async saveLessonPlan(
    userId: string | undefined,
    classId: string,
    body: unknown,
  ): Promise<{ plan: EducationLessonPlanView }> {
    const actorId = requireUserId(userId);
    const classRow = await this.requireClass(classId);
    await this.requireClassInstructor(actorId, classRow);
    if (!isRecord(body)) {
      throw new BadRequestException("수업 계획 문서가 아니에요.");
    }
    const validated = validateLessonPlanDocument(body.document ?? body);
    if (!validated.ok) {
      throw new BadRequestException(validated.reason);
    }
    const existing = await this.store.getLessonPlanByClass(classRow.id);
    if (existing) {
      const updated = await this.store.updateLessonPlan(existing.id, {
        ownerId: actorId,
        name: validated.document.name,
        templateId: validated.document.templateId,
        document: validated.document,
        revision: existing.revision + 1,
      });
      if (!updated) {
        throw new ConflictException("수업 계획 저장에 실패했어요.");
      }
      return { plan: this.toLessonPlanView(updated) };
    }
    const created = await this.store.createLessonPlan({
      id: createEducationId(),
      classId: classRow.id,
      ownerId: actorId,
      name: validated.document.name,
      templateId: validated.document.templateId,
      document: validated.document,
      revision: 1,
    });
    return { plan: this.toLessonPlanView(created) };
  }

  async recordLicense(
    userId: string | undefined,
    institutionId: string,
    body: unknown,
  ): Promise<{ license: EducationLicenseView }> {
    const actorId = requireUserId(userId);
    const institution = await this.requireInstitution(institutionId);
    this.requireInstitutionOwner(actorId, institution);
    if (!isRecord(body)) {
      throw new BadRequestException("이용권 정보가 올바르지 않아요.");
    }
    if (
      typeof body.seats !== "number" ||
      !Number.isInteger(body.seats) ||
      body.seats < 1 ||
      body.seats > EDUCATION_MAX_LICENSE_SEATS
    ) {
      throw new BadRequestException(
        `이용권 좌석은 1–${EDUCATION_MAX_LICENSE_SEATS}석 사이여야 해요.`,
      );
    }
    if (
      typeof body.amountKrw !== "number" ||
      !Number.isInteger(body.amountKrw) ||
      body.amountKrw < 0 ||
      body.amountKrw > EDUCATION_MAX_LICENSE_AMOUNT_KRW
    ) {
      throw new BadRequestException("이용권 금액이 올바르지 않아요.");
    }
    const note = normalizeEducationNotes(body.note ?? "");
    if (note === null) {
      throw new BadRequestException("이용권 메모가 너무 길어요.");
    }
    const row = await this.store.createLicenseEntry({
      id: createEducationId(),
      institutionId: institution.id,
      seats: body.seats,
      amountKrw: body.amountKrw,
      currency: "KRW",
      status: "recorded",
      note,
      recordedBy: actorId,
      recordedAt: new Date(),
    });
    return { license: this.toLicenseView(row) };
  }

  async listLicenses(
    userId: string | undefined,
    institutionId: string,
  ): Promise<{ items: readonly EducationLicenseView[] }> {
    const actorId = requireUserId(userId);
    const institution = await this.requireInstitution(institutionId);
    this.requireInstitutionOwner(actorId, institution);
    const rows = await this.store.listLicenseEntriesByInstitution(
      institution.id,
    );
    return { items: rows.map((row) => this.toLicenseView(row)) };
  }

  async voidLicense(
    userId: string | undefined,
    institutionId: string,
    licenseId: string,
  ): Promise<{ license: EducationLicenseView }> {
    const actorId = requireUserId(userId);
    const institution = await this.requireInstitution(institutionId);
    this.requireInstitutionOwner(actorId, institution);
    const rows = await this.store.listLicenseEntriesByInstitution(
      institution.id,
    );
    const target = rows.find((row) => row.id === licenseId);
    if (!target) {
      throw new NotFoundException("이용권 기록을 찾을 수 없어요.");
    }
    if (target.status === "voided") {
      throw new ConflictException("이미 취소된 이용권 기록이에요.");
    }
    const updated = await this.store.updateLicenseEntry(target.id, {
      status: "voided",
    });
    if (!updated) {
      throw new ConflictException("이용권 취소에 실패했어요.");
    }
    return { license: this.toLicenseView(updated) };
  }

  async listAdminLicenses(
    userId: string | undefined,
    limit: unknown,
  ): Promise<{ items: readonly EducationLicenseView[] }> {
    const actorId = requireUserId(userId);
    const isAdmin = await this.adminAccess.isAdmin(actorId);
    if (!isAdmin) {
      throw new ForbiddenException("관리자만 볼 수 있어요.");
    }
    const parsedLimit =
      typeof limit === "string" && /^\d+$/.test(limit)
        ? Math.max(1, Math.min(100, Number(limit)))
        : 50;
    const rows = await this.store.listAllLicenseEntries(parsedLimit);
    return { items: rows.map((row) => this.toLicenseView(row)) };
  }
}
