// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";

import { preserveStoryServerCache } from "../story-workspace-cloud-cache";
import { createStoryWorkspaceDocument, parseStoryWorkspaceDocument, storyServerWorkspaceId, storyWorkspaceStorageKey } from "../story-workspace-document";

beforeEach(() => { localStorage.clear(); });
describe("서버 작품으로 이동할 때의 로컬 기록", () => {
  it("실제 저장한 계정·작품의 정식 라우트 저장 키에 비공개 문서를 보존한다", () => {
    const document = { ...createStoryWorkspaceDocument("편집 중인 원고"), cloudBinding: { actorId: "user-a", workId: "work-a", revision: 1 }, prompt: "비공개 질문" };
    const cache = preserveStoryServerCache(document, null, localStorage);
    expect(storyServerWorkspaceId("user-a", "work-a")).toBe(JSON.stringify(["stories", "user-a", "work-a", null]));
    expect(cache.key).toBe(storyWorkspaceStorageKey(storyServerWorkspaceId("user-a", "work-a")));
    expect(parseStoryWorkspaceDocument(localStorage.getItem(cache.key) ?? "").prompt).toBe("비공개 질문");
    const next = preserveStoryServerCache({ ...document, canvasText: "다음 편집" }, cache, localStorage);
    expect(JSON.parse(next.raw).canvasText).toBe("다음 편집");
  });
  it("이미 있거나 다른 탭에서 바뀐 작품 전용 기록을 덮지 않는다", () => {
    const document = { ...createStoryWorkspaceDocument("내 편집"), cloudBinding: { actorId: "user-a", workId: "work-a", revision: 1 } };
    const cache = preserveStoryServerCache(document, null, localStorage);
    localStorage.setItem(cache.key, "다른 탭의 원본");
    expect(() => preserveStoryServerCache(document, cache, localStorage)).toThrow("다른 탭");
    expect(localStorage.getItem(cache.key)).toBe("다른 탭의 원본");
    expect(() => preserveStoryServerCache(document, null, localStorage)).toThrow("이미 있거나");
  });
});
