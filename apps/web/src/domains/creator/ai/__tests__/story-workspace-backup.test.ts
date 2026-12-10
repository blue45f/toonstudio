// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createPortableStoryBackup } from "../story-workspace-backup";
import { createStoryWorkspaceDocument } from "../story-workspace-document";
import { deferredStoryResult, STORY_TEST_PNG } from "./story-workspace-test-fixtures";

const { readCover } = vi.hoisted(() => ({ readCover: vi.fn() }));
vi.mock("../story-workspace-cover", async () => ({ ...await vi.importActual<typeof import("../story-workspace-cover")>("../story-workspace-cover"), readStoryCover: readCover }));
beforeEach(() => { readCover.mockReset(); });
afterEach(() => { vi.unstubAllGlobals(); });
function document() {
  return { ...createStoryWorkspaceDocument("원고"), cloudBinding: { actorId: "user-a", workId: "work-a", revision: 1 },
    cover: { kind: "stored" as const, workId: "work-a", source: `/api/creator/works/work-a/media/cover/${"a".repeat(64)}`, altText: "표지 설명" } };
}

describe("서버 표지가 있는 휴대용 스토리 백업", () => {
  it("표지의 실제 이미지를 담고 서버 갱신 연결은 제외한다", async () => {
    const fetcher = vi.fn().mockResolvedValue({ ok: true, blob: async () => new Blob(["fixture"], { type: "image/png" }) });
    vi.stubGlobal("fetch", fetcher);
    readCover.mockResolvedValue({ kind: "upload", source: STORY_TEST_PNG, width: 1, height: 1, altText: "" });
    const raw = await createPortableStoryBackup(document(), () => true);
    const result: unknown = JSON.parse(raw ?? "null");
    expect(result).toMatchObject({ cloudBinding: null, cover: { kind: "upload", source: STORY_TEST_PNG, altText: "표지 설명" } });
    expect(fetcher).toHaveBeenCalledWith(document().cover.source, { credentials: "same-origin" });
  });
  it("표지를 읽는 동안 문서가 바뀌면 이전 문서 백업을 만들지 않는다", async () => {
    const pending = deferredStoryResult<{ ok: boolean; blob: () => Promise<Blob> }>();
    vi.stubGlobal("fetch", vi.fn(() => pending.promise));
    let active = true;
    const backup = createPortableStoryBackup(document(), () => active);
    active = false;
    pending.resolve({ ok: true, blob: async () => new Blob(["fixture"]) });
    expect(await backup).toBeNull(); expect(readCover).not.toHaveBeenCalled();
  });
  it("표지 읽기 실패를 불완전한 백업 성공으로 처리하지 않는다", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false }));
    const original = document();
    await expect(createPortableStoryBackup(original, () => true)).rejects.toThrow("완전한 백업");
    expect(original.cover.kind).toBe("stored");
  });
});
