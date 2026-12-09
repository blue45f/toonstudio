import { describe, expect, it } from "vitest";
import {
  clearPostedCreationShareDraft, readCreationShareDraft, stageCreationShareDraft, type CreationShareStorage,
} from "./creation-share-draft";

function memoryStorage(): CreationShareStorage & { readonly values: Map<string, string> } {
  const values = new Map<string, string>();
  return { values, getItem: (key) => values.get(key) ?? null, setItem: (key, value) => { values.set(key, value); },
    removeItem: (key) => { values.delete(key); } };
}
const input = { source: "conversation" as const, title: "장면 아이디어", text: "선택한 두 인물의 대화\n원문은 그대로 보존합니다." };
describe("창작 결과의 게시 전 인계", () => {
  it("원문을 보존하고 URL에는 불투명 식별자만 넣는다", () => {
    const storage = memoryStorage();
    const staged = stageCreationShareDraft(input, "author-a", () => true, storage);
    expect(staged.url).toBe("/community/share?draft=" + staged.id);
    expect(staged.url).not.toContain(input.title);
    expect(readCreationShareDraft(staged.id, "author-a", () => true, storage)).toMatchObject(input);
    expect(storage.values.size).toBe(1);
  });
  it("계정과 게스트 사이에 초안을 노출하지 않는다", () => {
    const storage = memoryStorage();
    const staged = stageCreationShareDraft(input, "author-a", () => true, storage);
    expect(readCreationShareDraft(staged.id, "author-b", () => true, storage)).toBeNull();
    expect(readCreationShareDraft(staged.id, null, () => true, storage)).toBeNull();
  });
  it("인증이 바뀌거나 readback이 실패하면 이동 결과를 반환하지 않는다", () => {
    const storage = memoryStorage();
    expect(() => stageCreationShareDraft(input, "author-a", () => false, storage)).toThrow("account-changed");
    const broken: CreationShareStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
    expect(() => stageCreationShareDraft(input, "author-a", () => true, broken)).toThrow("storage-unavailable");
    expect(storage.values.size).toBe(0);
  });
  it("게시 한도보다 긴 본문도 준비 화면까지 온전히 보존한다", () => {
    const storage = memoryStorage();
    const text = "가".repeat(2_500);
    const staged = stageCreationShareDraft({ ...input, text }, "author-a", () => true, storage);
    expect(readCreationShareDraft(staged.id, "author-a", () => true, storage)?.text).toBe(text);
    expect(() => stageCreationShareDraft({ ...input, text: "가".repeat(10_001) }, "author-a", () => true, storage)).toThrow("too-large");
  });
  it("외부 URL과 SVG 첨부를 거절하고 래스터 data URL을 보존한다", () => {
    const storage = memoryStorage();
    for (const image of ["https://example.com/image.png", "data:image/svg+xml;base64,PHN2Zz4="]) {
      expect(() => stageCreationShareDraft({ ...input, images: [image] }, "author-a", () => true, storage)).toThrow("invalid");
    }
    const image = "data:image/png;base64,aGVsbG8=";
    const staged = stageCreationShareDraft({ ...input, images: [image] }, "author-a", () => true, storage);
    expect(readCreationShareDraft(staged.id, "author-a", () => true, storage)?.images).toEqual([image]);
  });
  it("손상된 문서와 올바르지 않은 원본 계정을 덮거나 지우지 않는다", () => {
    const storage = memoryStorage();
    const staged = stageCreationShareDraft(input, "author-a", () => true, storage);
    for (const key of storage.values.keys()) storage.values.set(key, "{broken");
    expect(() => readCreationShareDraft(staged.id, "author-a", () => true, storage)).toThrow("invalid");
    expect(storage.values.size).toBe(1);
  });
  it("게시 확인 후에만 같은 계정의 초안을 정리한다", () => {
    const storage = memoryStorage();
    const staged = stageCreationShareDraft(input, "author-a", () => true, storage);
    expect(() => clearPostedCreationShareDraft(staged.id, "author-a", () => false, storage)).toThrow("account-changed");
    expect(storage.values.size).toBe(1);
    clearPostedCreationShareDraft(staged.id, "author-a", () => true, storage);
    expect(storage.values.size).toBe(0);
  });
});
