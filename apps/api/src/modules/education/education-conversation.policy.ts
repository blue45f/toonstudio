import type { ClassroomConversationViewerRole } from "@toonstudio/contracts/classroom-conversation";

import type { EducationClassMemberRecord, EducationStore } from "./education.store";

export interface EducationConversationAccess {
  readonly role: ClassroomConversationViewerRole;
  readonly membership: EducationClassMemberRecord | null;
}

/** 기관·반·구성원 정본을 매 요청 확인한다. 강사 역할만으로 다른 반에 접근하지 않는다. */
export async function resolveEducationConversationAccess(
  store: EducationStore, actorId: string, classId: string,
): Promise<EducationConversationAccess | null> {
  const classRow = await store.getClass(classId);
  if (!classRow || classRow.status !== "active") return null;
  const institution = await store.getInstitution(classRow.institutionId);
  if (!institution || institution.status !== "active") return null;
  const membership = await store.findClassMember(classId, actorId);
  if (institution.ownerId === actorId) return { role: "instructor", membership };
  if (!membership || membership.status !== "active") return null;
  return { role: membership.role, membership };
}

export interface EducationConversationCursor {
  readonly createdAt: Date;
  readonly id: string;
}

export function parseEducationConversationCursor(value: unknown): EducationConversationCursor | null {
  if (typeof value !== "string" || value.length !== 61 || value[24] !== "_") return null;
  const dateText = value.slice(0, 24);
  const id = value.slice(25);
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu.test(id)) return null;
  const createdAt = new Date(dateText);
  if (!Number.isFinite(createdAt.getTime()) || createdAt.toISOString() !== dateText) return null;
  return { createdAt, id: id.toLowerCase() };
}

export const EDUCATION_CONVERSATION_PAGE_SIZE = 50;
