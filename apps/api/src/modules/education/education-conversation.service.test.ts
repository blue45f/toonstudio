import { randomUUID } from "node:crypto";

import { describe, expect, it, vi } from "vitest";

import { EducationConversationController } from "./education-conversation.controller";
import { EducationConversationService } from "./education-conversation.service";
import { InMemoryEducationConversationStore } from "./education-conversation.store.memory";
import { EducationInstitutionService } from "./education-institution.service";
import { InMemoryEducationStore } from "./education.store.memory";

const CLASS = "class-one";
const OTHER_CLASS = "class-two";
const OWNER = "institution-owner";
const TEACHER = "class-teacher";
const STUDENT = "student-one";
const SECOND_STUDENT = "student-two";
const STRANGER = "outside-teacher";

function submission(requestId = randomUUID()) {
  return { requestId, title: "장면 구성에 관해", consent: true, consentVersion: 1,
    messages: [{ id: "selected-question", role: "user", speaker: "나", content: "이 장면은 어떤가요?" },
      { id: "selected-answer", role: "assistant", speaker: "연출가", content: "시점을 낮춰 보세요." }] };
}

async function setup() {
  const education = new InMemoryEducationStore();
  await education.createInstitution({ id: "institution-one", name: "교육 기관", kind: "academy", region: "", contactEmail: "", ownerId: OWNER, status: "active" });
  await education.createInstitution({ id: "institution-two", name: "다른 기관", kind: "academy", region: "", contactEmail: "", ownerId: STRANGER, status: "active" });
  await education.createClass({ id: CLASS, institutionId: "institution-one", name: "이야기 반", templateId: "story-direction", description: "", status: "active", createdBy: OWNER });
  await education.createClass({ id: OTHER_CLASS, institutionId: "institution-two", name: "다른 반", templateId: "story-direction", description: "", status: "active", createdBy: STRANGER });
  for (const [userId, role] of [[TEACHER, "instructor"], [STUDENT, "student"], [SECOND_STUDENT, "student"]] as const) {
    await education.createClassMember({ id: `member-${userId}`, classId: CLASS, userId, role, status: "active", joinedAt: new Date("2026-12-01T00:00:00.000Z") });
  }
  const store = new InMemoryEducationConversationStore(education);
  const service = new EducationConversationService(education, store);
  const controller = new EducationConversationController(service);
  return { education, store, service, controller };
}

describe("교실 선택 대화 공유 권한과 저장", () => {
  it("학생이 선택한 사본만 저장하고 자기 반 교사·기관 관리자에게 제공한다", async () => {
    const { controller } = await setup();
    const input = submission();
    const { conversation } = await controller.create(STUDENT, CLASS, input);
    expect(conversation.messages).toEqual(input.messages);
    expect(conversation.status).toBe("pending");
    expect((await controller.list(TEACHER, CLASS)).items.map((row) => row.id)).toEqual([conversation.id]);
    expect((await controller.get(OWNER, CLASS, conversation.id)).conversation.id).toBe(conversation.id);
    expect((await controller.get(STUDENT, CLASS, conversation.id)).conversation.studentId).toBe(STUDENT);
  });

  it("같은 반 다른 학생과 다른 기관의 교사는 대화 본문을 볼 수 없다", async () => {
    const { controller } = await setup();
    const { conversation } = await controller.create(STUDENT, CLASS, submission());
    expect((await controller.list(SECOND_STUDENT, CLASS)).items).toEqual([]);
    await expect(controller.get(SECOND_STUDENT, CLASS, conversation.id)).rejects.toMatchObject({ status: 404 });
    await expect(controller.get(STRANGER, CLASS, conversation.id)).rejects.toMatchObject({ status: 403 });
    await expect(controller.get(STRANGER, OTHER_CLASS, conversation.id)).rejects.toMatchObject({ status: 404 });
  });

  it("미로그인·교사 본인의 제출과 소유자 주입을 거절한다", async () => {
    const { controller } = await setup();
    expect(() => controller.create(STUDENT, CLASS, { ...submission(), studentId: SECOND_STUDENT })).toThrow("형식");
    await expect(controller.create(undefined, CLASS, submission())).rejects.toMatchObject({ status: 403 });
    await expect(controller.create(TEACHER, CLASS, submission())).rejects.toMatchObject({ status: 403 });
  });

  it("같은 요청의 재확인은 한 행만 반환하고 바뀐 본문 재사용은 거절한다", async () => {
    const { controller } = await setup();
    const input = submission();
    const first = await controller.create(STUDENT, CLASS, input);
    const repeated = await controller.create(STUDENT, CLASS, input);
    expect(repeated.conversation.id).toBe(first.conversation.id);
    expect((await controller.list(STUDENT, CLASS)).items).toHaveLength(1);
    await expect(controller.create(STUDENT, CLASS, { ...input, title: "바뀐 제목" })).rejects.toMatchObject({ status: 409 });
  });

  it("학생·외부 교사는 검토할 수 없고 교사도 다른 반의 ID를 사용할 수 없다", async () => {
    const { controller } = await setup();
    const { conversation } = await controller.create(STUDENT, CLASS, submission());
    const review = { revision: 1, status: "approved", reason: "" };
    await expect(controller.review(STUDENT, CLASS, conversation.id, review)).rejects.toMatchObject({ status: 403 });
    await expect(controller.review(STRANGER, CLASS, conversation.id, review)).rejects.toMatchObject({ status: 403 });
    await expect(controller.review(STRANGER, OTHER_CLASS, conversation.id, review)).rejects.toMatchObject({ status: 409 });
  });

  it("검토 사유·교사·revision을 보존하고 오래된 검토 응답으로 덮지 않는다", async () => {
    const { controller } = await setup();
    const { conversation } = await controller.create(STUDENT, CLASS, submission());
    const approved = await controller.review(TEACHER, CLASS, conversation.id, { revision: 1, status: "approved", reason: "근거가 분명해요." });
    expect(approved.conversation).toMatchObject({ status: "approved", revision: 2, reviewedBy: TEACHER, reviewReason: "근거가 분명해요." });
    await expect(controller.review(OWNER, CLASS, conversation.id, { revision: 1, status: "rejected", reason: "오래된 검토" })).rejects.toMatchObject({ status: 409 });
    const rejected = await controller.review(TEACHER, CLASS, conversation.id, { revision: 2, status: "rejected", reason: "마지막 질문을 보충해 주세요." });
    expect(rejected.conversation).toMatchObject({ status: "rejected", revision: 3, reviewReason: "마지막 질문을 보충해 주세요." });
  });

  it("공유 철회는 본문·검토 내용까지 제거하고 다시 제출해도 되살리지 않는다", async () => {
    const { controller, store } = await setup();
    const input = submission();
    const { conversation } = await controller.create(STUDENT, CLASS, input);
    await controller.review(TEACHER, CLASS, conversation.id, { revision: 1, status: "approved", reason: "개인 대화를 인용한 사유" });
    const revoked = await controller.revoke(STUDENT, CLASS, conversation.id, {});
    expect(revoked.conversation).toMatchObject({ status: "revoked", messageCount: 0, reviewReason: "", reviewedBy: null, reviewedAt: null });
    expect((await store.list(STUDENT, CLASS, null))[0]).toMatchObject({ messages: [], requestDigest: null, title: "철회한 대화" });
    expect((await controller.list(TEACHER, CLASS)).items).toEqual([]);
    await expect(controller.get(TEACHER, CLASS, conversation.id)).rejects.toMatchObject({ status: 404 });
    await expect(controller.get(STUDENT, CLASS, conversation.id)).rejects.toMatchObject({ status: 404 });
    await expect(controller.create(STUDENT, CLASS, input)).rejects.toMatchObject({ status: 409 });
    await expect(controller.review(TEACHER, CLASS, conversation.id, { revision: 3, status: "approved", reason: "" })).rejects.toMatchObject({ status: 409 });
    expect((await controller.revoke(STUDENT, CLASS, conversation.id, {})).conversation.revision).toBe(revoked.conversation.revision);
  });

  it("다른 학생이나 교사는 철회할 수 없다", async () => {
    const { controller } = await setup();
    const { conversation } = await controller.create(STUDENT, CLASS, submission());
    await expect(controller.revoke(SECOND_STUDENT, CLASS, conversation.id, {})).rejects.toMatchObject({ status: 404 });
    await expect(controller.revoke(TEACHER, CLASS, conversation.id, {})).rejects.toMatchObject({ status: 404 });
    expect(() => controller.revoke(STUDENT, CLASS, conversation.id, { studentId: STUDENT })).toThrow("철회 요청");
  });

  it("학생이 실제 초대 서비스로 재가입해도 이전 동의가 되살아나지 않는다", async () => {
    const { controller, education } = await setup();
    const institutions = new EducationInstitutionService(education, { isAdmin: async () => false });
    const { code } = await institutions.createInvite(OWNER, CLASS, { role: "student" });
    const { conversation } = await controller.create(STUDENT, CLASS, submission());
    await education.updateClassMember(`member-${STUDENT}`, { status: "removed" });
    expect((await controller.list(TEACHER, CLASS)).items).toEqual([]);
    await expect(controller.get(STUDENT, CLASS, conversation.id)).rejects.toMatchObject({ status: 403 });
    const rejoined = await institutions.joinClassWithInvite(STUDENT, { code });
    expect(rejoined.member.joinedAt).not.toBe("2026-12-01T00:00:00.000Z");
    expect((await controller.list(TEACHER, CLASS)).items).toEqual([]);
    await expect(controller.get(STUDENT, CLASS, conversation.id)).rejects.toMatchObject({ status: 404 });
    const next = await controller.create(STUDENT, CLASS, submission());
    expect((await controller.list(TEACHER, CLASS)).items.map((row) => row.id)).toEqual([next.conversation.id]);
  });

  it("교사 역할 박탈·재가입 학생 역할에는 이전 교사 열람 권한이 없다", async () => {
    const { controller, education } = await setup();
    const institutions = new EducationInstitutionService(education, { isAdmin: async () => false });
    const { code } = await institutions.createInvite(OWNER, CLASS, { role: "student" });
    const { conversation } = await controller.create(STUDENT, CLASS, submission());
    await education.updateClassMember(`member-${TEACHER}`, { status: "removed" });
    await expect(controller.get(TEACHER, CLASS, conversation.id)).rejects.toMatchObject({ status: 403 });
    await institutions.joinClassWithInvite(TEACHER, { code });
    expect((await controller.list(TEACHER, CLASS)).items).toEqual([]);
    await expect(controller.get(TEACHER, CLASS, conversation.id)).rejects.toMatchObject({ status: 404 });
    await expect(controller.review(TEACHER, CLASS, conversation.id, { revision: 1, status: "approved", reason: "" })).rejects.toMatchObject({ status: 403 });
  });

  it("같은 밀리초의 실제 재가입도 동의 세대를 갱신한다", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-01T00:00:00.000Z"));
    try {
      const { controller, education } = await setup();
      const institutions = new EducationInstitutionService(education, { isAdmin: async () => false });
      const { code } = await institutions.createInvite(OWNER, CLASS, { role: "student" });
      const { conversation } = await controller.create(STUDENT, CLASS, submission());
      await education.updateClassMember(`member-${STUDENT}`, { status: "removed" });
      const rejoined = await institutions.joinClassWithInvite(STUDENT, { code });
      expect(rejoined.member.joinedAt).toBe("2026-12-01T00:00:00.002Z");
      expect((await controller.list(TEACHER, CLASS)).items).toEqual([]);
      await expect(controller.get(STUDENT, CLASS, conversation.id)).rejects.toMatchObject({ status: 404 });
    } finally { vi.useRealTimers(); }
  });

  it("기관이 중단돼도 학생은 이미 보낸 사본을 철회할 수 있다", async () => {
    const { controller, education } = await setup();
    const { conversation } = await controller.create(STUDENT, CLASS, submission());
    await education.updateInstitution("institution-one", { status: "suspended" });
    await expect(controller.get(OWNER, CLASS, conversation.id)).rejects.toMatchObject({ status: 403 });
    expect((await controller.revoke(STUDENT, CLASS, conversation.id, {})).conversation.status).toBe("revoked");
  });

  it("서비스 권한 확인 뒤 학생이 탈퇴해도 저장소에서 다시 거절한다", async () => {
    const { controller, education, store } = await setup();
    const { conversation } = await controller.create(STUDENT, CLASS, submission());
    const originalGet = store.get.bind(store);
    vi.spyOn(store, "get").mockImplementation(async (...args) => {
      await education.updateClassMember(`member-${STUDENT}`, { status: "removed" });
      return originalGet(...args);
    });
    await expect(controller.get(TEACHER, CLASS, conversation.id)).rejects.toMatchObject({ status: 404 });
  });

  it("검토와 철회가 경합해도 철회된 사본이 되살아나지 않는다", async () => {
    const { controller } = await setup();
    const { conversation } = await controller.create(STUDENT, CLASS, submission());
    const results = await Promise.allSettled([
      controller.review(TEACHER, CLASS, conversation.id, { revision: 1, status: "approved", reason: "검토" }),
      controller.revoke(STUDENT, CLASS, conversation.id, {}),
    ]);
    expect(results[1]?.status).toBe("fulfilled");
    expect((await controller.list(TEACHER, CLASS)).items).toEqual([]);
    expect((await controller.list(STUDENT, CLASS)).items[0]?.status).toBe("revoked");
  });

  it("목록에는 본문·내부 동의 세대·요청 해시를 직렬화하지 않는다", async () => {
    const { controller } = await setup();
    await controller.create(STUDENT, CLASS, submission());
    const list = await controller.list(TEACHER, CLASS);
    const serialized = JSON.stringify(list);
    expect(serialized).not.toContain("이 장면은 어떤가요?");
    for (const key of ["messages", "membershipJoinedAt", "studentMembershipId", "requestDigest", "requestId"]) expect(serialized).not.toContain(`"${key}"`);
    expect(list.items[0]?.consentedAt).toMatch(/Z$/u);
  });

  it("반환 사본을 바꿔도 저장한 원문은 달라지지 않는다", async () => {
    const { controller } = await setup();
    const { conversation } = await controller.create(STUDENT, CLASS, submission());
    Reflect.set(conversation.messages[0] ?? {}, "content", "외부 수정");
    expect((await controller.get(STUDENT, CLASS, conversation.id)).conversation.messages[0]?.content).toBe("이 장면은 어떤가요?");
  });

  it("저장 실패는 성공으로 반환하지 않고 원문·DB 상세를 노출하지 않는다", async () => {
    const { controller, store } = await setup();
    vi.spyOn(store, "create").mockRejectedValue(new Error("DB failed: password=private, confidential-content"));
    await expect(controller.create(STUDENT, CLASS, submission())).rejects.toMatchObject({ status: 503 });
    try { await controller.create(STUDENT, CLASS, submission()); }
    catch (error) { expect(String(error)).not.toContain("private"); expect(String(error)).not.toContain("confidential-content"); }
    expect((await controller.list(STUDENT, CLASS)).items).toEqual([]);
  });

  it("저장된 잘못된 메시지는 원문을 반환하지 않고 오류로 처리한다", async () => {
    const { controller, store } = await setup();
    const { conversation } = await controller.create(STUDENT, CLASS, submission());
    const original = await store.get(STUDENT, CLASS, conversation.id);
    if (!original) throw new Error("Missing fixture");
    vi.spyOn(store, "get").mockResolvedValue({ ...original, messages: [] });
    await expect(controller.get(STUDENT, CLASS, conversation.id)).rejects.toMatchObject({ status: 503 });
  });

  it("목록을 50개씩 중복 없이 순서대로 읽고 잘못된 cursor를 거절한다", async () => {
    const { controller } = await setup();
    for (let index = 0; index < 51; index += 1) await controller.create(STUDENT, CLASS, submission());
    const first = await controller.list(STUDENT, CLASS);
    expect(first.items).toHaveLength(50);
    if (!first.nextCursor) throw new Error("Missing cursor");
    const next = await controller.list(STUDENT, CLASS, first.nextCursor);
    expect(next.items).toHaveLength(1);
    expect(new Set([...first.items, ...next.items].map((row) => row.id)).size).toBe(51);
    await expect(controller.list(STUDENT, CLASS, "invalid")).rejects.toMatchObject({ status: 400 });
  });
});
