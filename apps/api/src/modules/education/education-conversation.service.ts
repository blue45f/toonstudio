import { createHash } from "node:crypto";

import { BadRequestException, ConflictException, ForbiddenException, HttpException, Inject, Injectable, NotFoundException, Optional, ServiceUnavailableException } from "@nestjs/common";
import {
  CLASSROOM_CONVERSATION_CONSENT_VERSION, isClassroomConversationId, parseClassroomConversationMessages,
  type ClassroomConversationCreateInput, type ClassroomConversationDetail, type ClassroomConversationList,
  type ClassroomConversationReviewInput, type ClassroomConversationSummary,
} from "@toonstudio/contracts/classroom-conversation";

import { EDUCATION_CONVERSATION_PAGE_SIZE, parseEducationConversationCursor, resolveEducationConversationAccess } from "./education-conversation.policy";
import { dbEducationConversationStore, EDUCATION_CONVERSATION_STORE, type EducationConversationRecord, type EducationConversationStore } from "./education-conversation.store";
import { EDUCATION_STORE, requireUserId } from "./education.service.base";
import { dbEducationStore, type EducationStore } from "./education.store";

function requireClassId(value: string): string {
  if (!/^[\w-]{1,100}$/u.test(value)) throw new BadRequestException("반 식별자가 올바르지 않아요.");
  return value;
}

function requireConversationId(value: string): string {
  if (!isClassroomConversationId(value)) throw new BadRequestException("공유 대화 식별자가 올바르지 않아요.");
  return value.toLowerCase();
}

function validIso(value: Date): string {
  if (!(value instanceof Date) || !Number.isFinite(value.getTime())) throw new Error("Invalid conversation timestamp");
  return value.toISOString();
}

function toSummary(row: EducationConversationRecord): ClassroomConversationSummary {
  if (!Number.isSafeInteger(row.revision) || row.revision < 1 || row.consentVersion !== CLASSROOM_CONVERSATION_CONSENT_VERSION) {
    throw new Error("Invalid stored conversation revision");
  }
  const revoked = row.status === "revoked";
  const parsed = revoked ? null : parseClassroomConversationMessages(row.messages);
  if (parsed && !parsed.ok) throw new Error("Invalid stored conversation messages");
  return {
    id: row.id, classId: row.classId, studentId: row.studentId,
    title: revoked ? "철회한 대화" : row.title, status: row.status, revision: row.revision,
    messageCount: parsed?.ok ? parsed.value.length : 0, reviewReason: revoked ? "" : row.reviewReason,
    reviewedBy: revoked ? null : row.reviewedBy, reviewedAt: !revoked && row.reviewedAt ? validIso(row.reviewedAt) : null,
    consentedAt: validIso(row.consentedAt), revokedAt: row.revokedAt ? validIso(row.revokedAt) : null,
    createdAt: validIso(row.createdAt), updatedAt: validIso(row.updatedAt),
  };
}

function toDetail(row: EducationConversationRecord): ClassroomConversationDetail {
  if (row.status === "revoked") throw new NotFoundException("공유 대화를 볼 수 없어요.");
  const parsed = parseClassroomConversationMessages(row.messages);
  if (!parsed.ok) throw new Error("Invalid stored conversation messages");
  return { ...toSummary(row), messages: parsed.value, consentVersion: CLASSROOM_CONVERSATION_CONSENT_VERSION };
}

export function hashEducationConversation(input: ClassroomConversationCreateInput): string {
  return createHash("sha256").update(JSON.stringify({
    title: input.title, messages: input.messages, consentVersion: input.consentVersion,
  })).digest("hex");
}

@Injectable()
export class EducationConversationService {
  private readonly education: EducationStore;
  private readonly conversations: EducationConversationStore;

  constructor(
    @Inject(EDUCATION_STORE) @Optional() education?: EducationStore,
    @Inject(EDUCATION_CONVERSATION_STORE) @Optional() conversations?: EducationConversationStore,
  ) {
    this.education = education ?? dbEducationStore;
    this.conversations = conversations ?? dbEducationConversationStore;
  }

  private async run<T>(action: () => Promise<T>): Promise<T> {
    try { return await action(); }
    catch (error) {
      if (error instanceof HttpException) throw error;
      // 원문·DB 오류 문자열을 응답이나 로그에 노출하지 않는다.
      throw new ServiceUnavailableException("대화 공유 저장소에 연결하지 못했어요. 잠시 후 다시 시도해 주세요.");
    }
  }

  private async access(actorId: string, classId: string) {
    const access = await resolveEducationConversationAccess(this.education, actorId, classId);
    if (!access) throw new ForbiddenException("현재 참여 중인 반에서만 대화 공유를 볼 수 있어요.");
    return access;
  }

  async create(userId: string | undefined, classId: string, input: ClassroomConversationCreateInput): Promise<{ conversation: ClassroomConversationDetail }> {
    const actorId = requireUserId(userId);
    requireClassId(classId);
    return this.run(async () => {
      const access = await this.access(actorId, classId);
      if (access.membership?.role !== "student" || access.membership.status !== "active") {
        throw new ForbiddenException("이 반의 활성 학생만 선택한 대화를 공유할 수 있어요.");
      }
      const digest = hashEducationConversation(input);
      const row = await this.conversations.create(actorId, classId, input, digest);
      if (!row || row.status === "revoked" || row.requestDigest !== digest) {
        throw new ConflictException("공유 요청이나 반 참여 상태가 바뀌었어요. 내용을 다시 확인해 주세요.");
      }
      return { conversation: toDetail(row) };
    });
  }

  async list(userId: string | undefined, classId: string, cursorInput?: string): Promise<ClassroomConversationList> {
    const actorId = requireUserId(userId);
    requireClassId(classId);
    const cursor = cursorInput === undefined ? null : parseEducationConversationCursor(cursorInput);
    if (cursorInput !== undefined && !cursor) throw new BadRequestException("목록 위치가 올바르지 않아요.");
    return this.run(async () => {
      const access = await this.access(actorId, classId);
      const rows = await this.conversations.list(actorId, classId, cursor);
      const page = rows.slice(0, EDUCATION_CONVERSATION_PAGE_SIZE);
      const last = page.at(-1);
      return {
        role: access.role, items: page.map(toSummary),
        nextCursor: rows.length > EDUCATION_CONVERSATION_PAGE_SIZE && last ? `${validIso(last.createdAt)}_${last.id}` : null,
      };
    });
  }

  async get(userId: string | undefined, classId: string, id: string): Promise<{ conversation: ClassroomConversationDetail }> {
    const actorId = requireUserId(userId);
    requireClassId(classId);
    const normalizedId = requireConversationId(id);
    return this.run(async () => {
      await this.access(actorId, classId);
      const row = await this.conversations.get(actorId, classId, normalizedId);
      if (!row) throw new NotFoundException("공유 대화를 볼 수 없어요.");
      return { conversation: toDetail(row) };
    });
  }

  async review(userId: string | undefined, classId: string, id: string, input: ClassroomConversationReviewInput): Promise<{ conversation: ClassroomConversationDetail }> {
    const actorId = requireUserId(userId);
    requireClassId(classId);
    const normalizedId = requireConversationId(id);
    return this.run(async () => {
      const access = await this.access(actorId, classId);
      if (access.role !== "instructor") throw new ForbiddenException("이 반의 교사·기관 관리자만 검토할 수 있어요.");
      const row = await this.conversations.review(actorId, classId, normalizedId, input);
      if (!row) throw new ConflictException("대화가 철회됐거나 검토 상태가 바뀌었어요. 목록을 새로 불러와 주세요.");
      return { conversation: toDetail(row) };
    });
  }

  async revoke(userId: string | undefined, classId: string, id: string): Promise<{ conversation: ClassroomConversationSummary }> {
    const actorId = requireUserId(userId);
    requireClassId(classId);
    const normalizedId = requireConversationId(id);
    return this.run(async () => {
      const row = await this.conversations.revoke(actorId, classId, normalizedId);
      if (!row) throw new NotFoundException("본인이 공유한 대화를 찾을 수 없어요.");
      return { conversation: toSummary(row) };
    });
  }
}
