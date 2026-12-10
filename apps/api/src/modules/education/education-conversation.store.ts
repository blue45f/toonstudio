import { randomUUID } from "node:crypto";

import type { ClassroomConversationCreateInput, ClassroomConversationReviewInput } from "@toonstudio/contracts/classroom-conversation";
import { and, desc, eq, lt, ne, or, sql, type SQL } from "drizzle-orm";

import { db } from "../../platform/database";
import { educationConversationShares } from "../../platform/database/schema/education-conversations.schema";
import { educationClasses, educationClassMembers, educationInstitutions } from "../../platform/database/schema/education.schema";
import { EDUCATION_CONVERSATION_PAGE_SIZE, type EducationConversationCursor } from "./education-conversation.policy";

export type EducationConversationRecord = typeof educationConversationShares.$inferSelect;
export const EDUCATION_CONVERSATION_STORE = Symbol("EDUCATION_CONVERSATION_STORE");

export interface EducationConversationStore {
  create(actorId: string, classId: string, input: ClassroomConversationCreateInput, digest: string): Promise<EducationConversationRecord | null>;
  list(actorId: string, classId: string, cursor: EducationConversationCursor | null): Promise<EducationConversationRecord[]>;
  get(actorId: string, classId: string, id: string): Promise<EducationConversationRecord | null>;
  review(actorId: string, classId: string, id: string, input: ClassroomConversationReviewInput): Promise<EducationConversationRecord | null>;
  revoke(actorId: string, classId: string, id: string): Promise<EducationConversationRecord | null>;
}

/** 읽기와 변경 SQL에도 권한을 넣어 서비스 조회 뒤의 탈퇴·역할 변경을 다시 검사한다. */
function visibleTo(actorId: string, instructorOnly = false): SQL {
  const faculty = sql`(i."ownerId" = ${actorId} or exists (
    select 1 from ${educationClassMembers} v where v."classId" = c."id"
      and v."userId" = ${actorId} and v."status" = 'active' and v."role" = 'instructor'
  ))`;
  const viewer = instructorOnly ? faculty : sql`(${educationConversationShares.studentId} = ${actorId} or ${faculty})`;
  return sql`exists (
    select 1 from ${educationClasses} c
      join ${educationInstitutions} i on i."id" = c."institutionId"
      join ${educationClassMembers} s on s."classId" = c."id"
    where c."id" = ${educationConversationShares.classId} and c."status" = 'active' and i."status" = 'active'
      and s."id" = ${educationConversationShares.studentMembershipId}
      and s."userId" = ${educationConversationShares.studentId} and s."role" = 'student' and s."status" = 'active'
      and s."joinedAt" = ${educationConversationShares.membershipJoinedAt} and ${viewer}
  )`;
}

function afterCursor(cursor: EducationConversationCursor | null): SQL | undefined {
  return cursor ? or(
    lt(educationConversationShares.createdAt, cursor.createdAt),
    and(eq(educationConversationShares.createdAt, cursor.createdAt), lt(educationConversationShares.id, cursor.id)),
  ) : undefined;
}

export const dbEducationConversationStore: EducationConversationStore = {
  async create(actorId, classId, input, digest) {
    return db.transaction(async (tx) => {
      const [membership] = await tx.select({
        id: educationClassMembers.id,
        // PostgreSQL의 마이크로초를 버리지 않고 사본에 고정한다.
        joinedAt: sql<string>`${educationClassMembers.joinedAt}::text`,
      }).from(educationClassMembers)
        .innerJoin(educationClasses, eq(educationClasses.id, educationClassMembers.classId))
        .innerJoin(educationInstitutions, eq(educationInstitutions.id, educationClasses.institutionId))
        .where(and(eq(educationClassMembers.classId, classId), eq(educationClassMembers.userId, actorId),
          eq(educationClassMembers.status, "active"), eq(educationClassMembers.role, "student"),
          eq(educationClasses.status, "active"), eq(educationInstitutions.status, "active")))
        .for("share");
      if (!membership) return null;
      const now = new Date();
      const [created] = await tx.insert(educationConversationShares).values({
        id: randomUUID(), classId, studentId: actorId, studentMembershipId: membership.id,
        membershipJoinedAt: sql`${membership.joinedAt}::timestamptz`, requestId: input.requestId,
        requestDigest: digest, title: input.title, messages: input.messages, consentVersion: input.consentVersion,
        consentedAt: now, createdAt: now, updatedAt: now,
      }).onConflictDoNothing({ target: [educationConversationShares.classId, educationConversationShares.studentId, educationConversationShares.requestId] }).returning();
      if (created) return created;
      const [existing] = await tx.select().from(educationConversationShares).where(and(
        eq(educationConversationShares.classId, classId), eq(educationConversationShares.studentId, actorId),
        eq(educationConversationShares.requestId, input.requestId), visibleTo(actorId),
      )).limit(1);
      return existing ?? null;
    });
  },
  async list(actorId, classId, cursor) {
    return db.select().from(educationConversationShares).where(and(
      eq(educationConversationShares.classId, classId), visibleTo(actorId),
      or(ne(educationConversationShares.status, "revoked"), eq(educationConversationShares.studentId, actorId)),
      afterCursor(cursor),
    )).orderBy(desc(educationConversationShares.createdAt), desc(educationConversationShares.id))
      .limit(EDUCATION_CONVERSATION_PAGE_SIZE + 1);
  },
  async get(actorId, classId, id) {
    const [row] = await db.select().from(educationConversationShares).where(and(
      eq(educationConversationShares.id, id), eq(educationConversationShares.classId, classId),
      ne(educationConversationShares.status, "revoked"), visibleTo(actorId),
    )).limit(1);
    return row ?? null;
  },
  async review(actorId, classId, id, input) {
    const now = new Date();
    const [row] = await db.update(educationConversationShares).set({
      status: input.status, reviewReason: input.reason, reviewedBy: actorId, reviewedAt: now, updatedAt: now,
      revision: sql`${educationConversationShares.revision} + 1`,
    }).where(and(eq(educationConversationShares.id, id), eq(educationConversationShares.classId, classId),
      ne(educationConversationShares.studentId, actorId), eq(educationConversationShares.revision, input.revision),
      ne(educationConversationShares.status, "revoked"), visibleTo(actorId, true))).returning();
    return row ?? null;
  },
  async revoke(actorId, classId, id) {
    const owner = and(eq(educationConversationShares.id, id), eq(educationConversationShares.classId, classId),
      eq(educationConversationShares.studentId, actorId));
    const now = new Date();
    // 탈퇴·기관 중단 뒤에도 본인 철회는 허용한다. 검토 revision과 경합해도 철회가 우선한다.
    const [row] = await db.update(educationConversationShares).set({
      status: "revoked", revokedAt: now, updatedAt: now, title: "철회한 대화", messages: [],
      requestDigest: null, reviewReason: "", reviewedBy: null, reviewedAt: null,
      revision: sql`${educationConversationShares.revision} + 1`,
    }).where(and(owner, ne(educationConversationShares.status, "revoked"))).returning();
    if (row) return row;
    const [revoked] = await db.select().from(educationConversationShares)
      .where(and(owner, eq(educationConversationShares.status, "revoked"))).limit(1);
    return revoked ?? null;
  },
};
