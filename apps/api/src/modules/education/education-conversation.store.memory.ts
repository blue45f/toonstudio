import { randomUUID } from "node:crypto";

import type { ClassroomConversationCreateInput, ClassroomConversationReviewInput } from "@toonstudio/contracts/classroom-conversation";

import { EDUCATION_CONVERSATION_PAGE_SIZE, resolveEducationConversationAccess, type EducationConversationCursor } from "./education-conversation.policy";
import type { EducationConversationRecord, EducationConversationStore } from "./education-conversation.store";
import type { EducationStore } from "./education.store";

/** 서비스·경합 테스트용. 운영은 SQL 권한 조건이 포함된 저장소를 사용한다. */
export class InMemoryEducationConversationStore implements EducationConversationStore {
  private readonly rows = new Map<string, EducationConversationRecord>();
  constructor(private readonly education: EducationStore) {}

  private async visible(actorId: string, row: EducationConversationRecord, instructorOnly = false) {
    const access = await resolveEducationConversationAccess(this.education, actorId, row.classId);
    const student = await this.education.findClassMember(row.classId, row.studentId);
    return Boolean(access && student?.id === row.studentMembershipId && student.status === "active"
      && student.role === "student" && student.joinedAt.getTime() === row.membershipJoinedAt.getTime()
      && (access.role === "instructor" || (!instructorOnly && row.studentId === actorId)));
  }

  async create(actorId: string, classId: string, input: ClassroomConversationCreateInput, digest: string) {
    const access = await resolveEducationConversationAccess(this.education, actorId, classId);
    const member = access?.membership;
    if (!member || member.role !== "student" || member.status !== "active") return null;
    const existing = [...this.rows.values()].find((row) => row.classId === classId && row.studentId === actorId && row.requestId === input.requestId);
    if (existing) return await this.visible(actorId, existing) ? structuredClone(existing) : null;
    const now = new Date();
    const row: EducationConversationRecord = {
      id: randomUUID(), classId, studentId: actorId, studentMembershipId: member.id, membershipJoinedAt: member.joinedAt,
      requestId: input.requestId, requestDigest: digest, title: input.title, messages: input.messages,
      status: "pending", revision: 1, consentVersion: input.consentVersion, consentedAt: now,
      revokedAt: null, reviewedAt: null, reviewedBy: null, reviewReason: "", createdAt: now, updatedAt: now,
    };
    this.rows.set(row.id, structuredClone(row));
    return structuredClone(row);
  }

  async list(actorId: string, classId: string, cursor: EducationConversationCursor | null) {
    const visible: EducationConversationRecord[] = [];
    for (const row of this.rows.values()) {
      if (row.classId !== classId || (row.status === "revoked" && row.studentId !== actorId) || !await this.visible(actorId, row)) continue;
      if (cursor && (row.createdAt > cursor.createdAt || (row.createdAt.getTime() === cursor.createdAt.getTime() && row.id >= cursor.id))) continue;
      visible.push(structuredClone(row));
    }
    return visible.sort((left, right) => right.createdAt.getTime() - left.createdAt.getTime() || right.id.localeCompare(left.id))
      .slice(0, EDUCATION_CONVERSATION_PAGE_SIZE + 1);
  }

  async get(actorId: string, classId: string, id: string) {
    const row = this.rows.get(id);
    if (!row || row.classId !== classId || row.status === "revoked" || !await this.visible(actorId, row)) return null;
    return this.rows.get(id) === row ? structuredClone(row) : null;
  }

  async review(actorId: string, classId: string, id: string, input: ClassroomConversationReviewInput) {
    const row = this.rows.get(id);
    if (!row || row.classId !== classId || row.studentId === actorId || row.status === "revoked"
      || row.revision !== input.revision || !await this.visible(actorId, row, true)) return null;
    // 권한 확인을 기다리는 동안 철회·다른 검토가 끝났으면 이전 사본을 되살리지 않는다.
    if (this.rows.get(id) !== row) return null;
    const now = new Date();
    const updated = { ...row, status: input.status, reviewReason: input.reason, reviewedBy: actorId,
      reviewedAt: now, updatedAt: now, revision: row.revision + 1 };
    this.rows.set(id, updated);
    return structuredClone(updated);
  }

  async revoke(actorId: string, classId: string, id: string) {
    const row = this.rows.get(id);
    if (!row || row.classId !== classId || row.studentId !== actorId) return null;
    if (row.status === "revoked") return structuredClone(row);
    const now = new Date();
    const updated: EducationConversationRecord = { ...row, status: "revoked", revokedAt: now, updatedAt: now,
      title: "철회한 대화", messages: [], requestDigest: null, reviewReason: "", reviewedBy: null, reviewedAt: null,
      revision: row.revision + 1 };
    this.rows.set(id, updated);
    return structuredClone(updated);
  }
}
