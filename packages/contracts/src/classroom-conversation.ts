/** 학생이 고른 대화 사본의 제출 계약. 개인 대화 자동 수집 권한을 뜻하지 않는다. */
export const CLASSROOM_CONVERSATION_CONSENT_VERSION = 1;
export const CLASSROOM_CONVERSATION_MAX_MESSAGES = 50;
export const CLASSROOM_CONVERSATION_MAX_TEXT = 24_000;
export const CLASSROOM_CONVERSATION_MAX_MESSAGE_TEXT = 4_000;
export const CLASSROOM_CONVERSATION_MAX_TITLE = 100;
export const CLASSROOM_CONVERSATION_MAX_REASON = 1_000;

export interface ClassroomConversationMessage {
  readonly id: string;
  readonly role: "user" | "assistant";
  readonly speaker: string;
  readonly content: string;
}

export type ClassroomConversationStatus = "pending" | "approved" | "rejected" | "revoked";
export type ClassroomConversationViewerRole = "student" | "instructor";

export interface ClassroomConversationCreateInput {
  readonly requestId: string;
  readonly title: string;
  readonly messages: readonly ClassroomConversationMessage[];
  readonly consent: true;
  readonly consentVersion: typeof CLASSROOM_CONVERSATION_CONSENT_VERSION;
}

export interface ClassroomConversationReviewInput {
  readonly revision: number;
  readonly status: "approved" | "rejected";
  readonly reason: string;
}

export interface ClassroomConversationSummary {
  readonly id: string;
  readonly classId: string;
  readonly studentId: string;
  readonly title: string;
  readonly status: ClassroomConversationStatus;
  readonly revision: number;
  readonly messageCount: number;
  readonly reviewReason: string;
  readonly reviewedBy: string | null;
  readonly reviewedAt: string | null;
  readonly consentedAt: string;
  readonly revokedAt: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface ClassroomConversationDetail extends ClassroomConversationSummary {
  readonly messages: readonly ClassroomConversationMessage[];
  readonly consentVersion: typeof CLASSROOM_CONVERSATION_CONSENT_VERSION;
}

export interface ClassroomConversationList {
  readonly role: ClassroomConversationViewerRole;
  readonly items: readonly ClassroomConversationSummary[];
  readonly nextCursor: string | null;
}

export type ClassroomConversationValidation<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: string };

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;

export function isClassroomConversationId(value: unknown): value is string {
  return typeof value === "string" && UUID_PATTERN.test(value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasOnlyKeys(value: Record<string, unknown>, keys: readonly string[]): boolean {
  return Object.keys(value).every((key) => keys.includes(key));
}

/** JSONB가 받지 못하는 UTF-16과 본문에 필요 없는 제어 문자를 저장 전에 거절한다. */
function isDatabaseText(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if ((code < 32 && code !== 9 && code !== 10 && code !== 13) || (code >= 0xdc00 && code <= 0xdfff)) return false;
    if (code < 0xd800 || code > 0xdbff) continue;
    const next = value.charCodeAt(index + 1);
    if (!(next >= 0xdc00 && next <= 0xdfff)) return false;
    index += 1;
  }
  return true;
}

function boundedText(value: unknown, maximum: number, minimum = 1): value is string {
  return typeof value === "string" && value.length <= maximum
    && Array.from(value.trim()).length >= minimum && isDatabaseText(value);
}

export function parseClassroomConversationMessages(
  input: unknown,
): ClassroomConversationValidation<readonly ClassroomConversationMessage[]> {
  if (!Array.isArray(input) || input.length === 0 || input.length > CLASSROOM_CONVERSATION_MAX_MESSAGES) {
    return { ok: false, error: "공유할 대화는 1개 이상 50개 이하로 골라 주세요." };
  }
  const ids = new Set<string>();
  const messages: ClassroomConversationMessage[] = [];
  let total = 0;
  for (const item of input) {
    if (!isRecord(item) || !hasOnlyKeys(item, ["id", "role", "speaker", "content"])
      || !boundedText(item.id, 100) || !boundedText(item.speaker, 80)
      || !boundedText(item.content, CLASSROOM_CONVERSATION_MAX_MESSAGE_TEXT)
      || (item.role !== "user" && item.role !== "assistant") || ids.has(item.id)) {
      return { ok: false, error: "대화의 식별자·화자·본문을 확인해 주세요. 메시지는 각각 4,000자 이하여야 해요." };
    }
    total += item.content.length;
    if (total > CLASSROOM_CONVERSATION_MAX_TEXT) {
      return { ok: false, error: "선택한 대화의 전체 본문은 24,000자 이하여야 해요." };
    }
    ids.add(item.id);
    messages.push({ id: item.id, role: item.role, speaker: item.speaker, content: item.content });
  }
  return { ok: true, value: messages };
}

export function parseClassroomConversationCreateInput(
  input: unknown,
): ClassroomConversationValidation<ClassroomConversationCreateInput> {
  if (!isRecord(input) || !hasOnlyKeys(input, ["requestId", "title", "messages", "consent", "consentVersion"])) {
    return { ok: false, error: "대화 공유 요청 형식이 올바르지 않아요." };
  }
  if (!isClassroomConversationId(input.requestId)) {
    return { ok: false, error: "공유 요청 식별자가 올바르지 않아요." };
  }
  if (input.consent !== true || input.consentVersion !== CLASSROOM_CONVERSATION_CONSENT_VERSION) {
    return { ok: false, error: "선택한 대화를 이 반의 교사·기관 관리자에게 공유하는 데 동의해 주세요." };
  }
  if (!boundedText(input.title, CLASSROOM_CONVERSATION_MAX_TITLE, 2)) {
    return { ok: false, error: "제목은 2자 이상 100자 이하로 입력해 주세요." };
  }
  const messages = parseClassroomConversationMessages(input.messages);
  if (!messages.ok) return messages;
  return { ok: true, value: {
    requestId: input.requestId.toLowerCase(), title: input.title.trim(), messages: messages.value,
    consent: true, consentVersion: CLASSROOM_CONVERSATION_CONSENT_VERSION,
  } };
}

export function parseClassroomConversationReviewInput(
  input: unknown,
): ClassroomConversationValidation<ClassroomConversationReviewInput> {
  if (!isRecord(input) || !hasOnlyKeys(input, ["revision", "status", "reason"])
    || typeof input.revision !== "number" || !Number.isSafeInteger(input.revision) || input.revision < 1 || input.revision >= 2_147_483_647
    || (input.status !== "approved" && input.status !== "rejected")
    || typeof input.reason !== "string" || input.reason.length > CLASSROOM_CONVERSATION_MAX_REASON
    || !isDatabaseText(input.reason) || (input.status === "rejected" && input.reason.trim().length === 0)) {
    return { ok: false, error: "검토 상태와 사유를 확인해 주세요. 반려할 때는 사유가 필요해요." };
  }
  return { ok: true, value: { revision: input.revision, status: input.status, reason: input.reason.trim() } };
}
