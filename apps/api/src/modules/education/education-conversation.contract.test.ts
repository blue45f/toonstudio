import { describe, expect, it } from "vitest";
import { parseClassroomConversationCreateInput, parseClassroomConversationMessages, parseClassroomConversationReviewInput } from "@toonstudio/contracts/classroom-conversation";

const valid = () => ({ requestId: "64f6fa71-d6cc-4b0f-b85e-a2dfac2941c2", title: "선택한 이야기", consent: true, consentVersion: 1,
  messages: [{ id: "m-1", role: "user", speaker: "나", content: "첫 질문\n다음 문장" }, { id: "m-2", role: "assistant", speaker: "캐릭터", content: "선택한 답변" }] });

describe("교실 대화 사본 계약", () => {
  it("원문·화자·순서를 보존한 독립 객체를 만든다", () => {
    const input = valid();
    const result = parseClassroomConversationCreateInput(input);
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error(result.error);
    expect(result.value.messages).toEqual(input.messages);
    input.messages[0] = { id: "changed", role: "user", speaker: "나", content: "바뀐 입력" };
    expect(result.value.messages[0]?.content).toBe("첫 질문\n다음 문장");
  });
  it.each([false, undefined, "true", 1])("명시 동의가 아닌 값 %s을 거절한다", (consent) => {
    expect(parseClassroomConversationCreateInput({ ...valid(), consent }).ok).toBe(false);
  });
  it.each([0, 2, "1", undefined])("확인하지 않은 동의 버전 %s을 거절한다", (consentVersion) => {
    expect(parseClassroomConversationCreateInput({ ...valid(), consentVersion }).ok).toBe(false);
  });
  it.each(["studentId", "ownerId", "classId", "reviewedBy", "autoCollect"])("다른 사용자를 지정하거나 숨은 권한 %s을 주입할 수 없다", (field) => {
    expect(parseClassroomConversationCreateInput({ ...valid(), [field]: "another-person" }).ok).toBe(false);
  });
  it("빈 선택·중복 메시지·시스템 메시지를 거절한다", () => {
    expect(parseClassroomConversationMessages([]).ok).toBe(false);
    expect(parseClassroomConversationMessages([valid().messages[0], valid().messages[0]]).ok).toBe(false);
    expect(parseClassroomConversationMessages([{ ...valid().messages[0], role: "system" }]).ok).toBe(false);
  });
  it("개별·전체·개수 상한을 넘어도 원문을 잘라 저장하지 않는다", () => {
    const make = (id: number, size: number) => ({ id: `m-${id}`, role: "user", speaker: "나", content: "가".repeat(size) });
    expect(parseClassroomConversationMessages([make(1, 4001)]).ok).toBe(false);
    expect(parseClassroomConversationMessages(Array.from({ length: 7 }, (_, id) => make(id, 4000))).ok).toBe(false);
    expect(parseClassroomConversationMessages(Array.from({ length: 51 }, (_, id) => make(id, 1))).ok).toBe(false);
    expect(parseClassroomConversationMessages(Array.from({ length: 6 }, (_, id) => make(id, 4000))).ok).toBe(true);
  });
  it.each(["잘린\ud800", "잘린\udc00", "NUL\u0000본문", "제어\u0001문자"])("DB 계약에 맞지 않는 문자열을 거절한다", (content) => {
    expect(parseClassroomConversationMessages([{ ...valid().messages[0], content }]).ok).toBe(false);
  });
  it("이모지·줄바꿈·태그 문자열은 텍스트로 보존한다", () => {
    const content = "😀\n<script>원문</script>";
    const result = parseClassroomConversationMessages([{ ...valid().messages[0], content }]);
    expect(result.ok && result.value[0]?.content).toBe(content);
  });
  it.each(["", "x", "😀", "a".repeat(101)])("부적절한 제목을 거절한다", (title) => {
    expect(parseClassroomConversationCreateInput({ ...valid(), title }).ok).toBe(false);
  });
  it("두 이모지 제목과 개수·본문 상한의 정상 문자열은 DB 크기 안에 들어간다", () => {
    expect(parseClassroomConversationCreateInput({ ...valid(), title: "😀😀" }).ok).toBe(true);
    const messages = Array.from({ length: 50 }, (_, index) => ({ id: `${index}`.padEnd(100, "가"), role: "user", speaker: "가".repeat(80), content: '"'.repeat(480) }));
    const parsed = parseClassroomConversationMessages(messages);
    expect(parsed.ok).toBe(true);
    // PostgreSQL JSONB 출력은 구분자에 공백을 더한다. 최대 메시지 수의 모든 구분자 여유도 포함한다.
    expect(Buffer.byteLength(JSON.stringify(messages)) + 50 * 10).toBeLessThan(200_000);
  });
  it("승인은 빈 사유를 허용하지만 반려는 사유가 필요하다", () => {
    expect(parseClassroomConversationReviewInput({ revision: 1, status: "approved", reason: "" }).ok).toBe(true);
    expect(parseClassroomConversationReviewInput({ revision: 1, status: "rejected", reason: " " }).ok).toBe(false);
    expect(parseClassroomConversationReviewInput({ revision: 1, status: "rejected", reason: "근거를 보충해 주세요." }).ok).toBe(true);
  });
  it("검토 상태·revision·사유의 범위를 엄격히 검사한다", () => {
    const base = { revision: 1, status: "approved", reason: "" };
    for (const revision of [0, -1, 1.5, 2_147_483_647, "1"]) expect(parseClassroomConversationReviewInput({ ...base, revision }).ok).toBe(false);
    expect(parseClassroomConversationReviewInput({ ...base, status: "revoked" }).ok).toBe(false);
    expect(parseClassroomConversationReviewInput({ ...base, reason: "a".repeat(1001) }).ok).toBe(false);
    expect(parseClassroomConversationReviewInput({ ...base, studentId: "victim" }).ok).toBe(false);
  });
});
