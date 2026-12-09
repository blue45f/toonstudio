import { beforeEach, describe, expect, it, vi } from "vitest";
import { writeDirectorDeviceDraft } from "../ai/studio-director-device-draft";
import { createStoryToolComposeHandoff } from "./story-tool-compose-handoff";
import type { StoryToolResult } from "./story-tool-history";

vi.mock("../ai/studio-director-device-draft", () => ({ writeDirectorDeviceDraft: vi.fn() }));
const result: StoryToolResult = { id: "response-1", createdAt: "2026-12-09T10:00:00.000Z", input: { presetId: "comic-script", language: "ko", values: { premise: "기억 도서관", beatCount: "4", genre: "" } },
  content: "  Page 1\nPanel 1\nScene: 도서관\nDialogue:\n민수: 놓치지 마.  ", provider: "user", model: "fixture" };

describe("집필 결과를 새 기기 코믹으로 인계", () => {
  beforeEach(() => { vi.mocked(writeDirectorDeviceDraft).mockReset().mockResolvedValue(undefined); });
  it("원문·계정·새 ID·dirty checkpoint를 저장한 뒤에만 이동 주소를 만든다", async () => {
    const canWrite = () => true;
    const save = createStoryToolComposeHandoff(result, "actor-A", canWrite);
    expect(writeDirectorDeviceDraft).not.toHaveBeenCalled();
    const href = await save();
    const call = vi.mocked(writeDirectorDeviceDraft).mock.calls[0]!;
    const raw = JSON.parse(call[2]);
    expect(call[1]).toBeNull();
    expect(call[3]).toBe("actor-A");
    expect(call[4]).toBe(canWrite);
    expect(raw.storyText).toBe(result.content);
    expect(raw.entrySource).toBe("episode-script");
    expect(raw.localCheckpoint).toEqual({ dirty: true, remoteRevision: null });
    expect(raw.creationSettings).toEqual({ version: 1, artStyleId: "webtoon-clean", dialogueLanguage: "ko" });
    expect(raw.id).not.toBe(result.id);
    expect(href).toBe(`/studio/compose/${raw.id}`);
    expect(raw).not.toHaveProperty("sessionToken");
  });
  it("저장 실패 후 재시도도 같은 ID와 동일 JSON으로 수행한다", async () => {
    vi.mocked(writeDirectorDeviceDraft).mockRejectedValueOnce(Error("disk unavailable")).mockResolvedValueOnce(undefined);
    const save = createStoryToolComposeHandoff(result, null, () => true);
    await expect(save()).rejects.toThrow("disk unavailable");
    await save();
    expect(vi.mocked(writeDirectorDeviceDraft).mock.calls[0]?.slice(0, 4)).toEqual(vi.mocked(writeDirectorDeviceDraft).mock.calls[1]?.slice(0, 4));
  });
  it("계정이 바뀌면 쓰기 전에 중단하고 저장 도중 바뀌면 이동하지 않는다", async () => {
    let current = false;
    const save = createStoryToolComposeHandoff(result, "A", () => current);
    await expect(save()).rejects.toThrow("계정이 바뀌었어요");
    expect(writeDirectorDeviceDraft).not.toHaveBeenCalled();
    current = true;
    vi.mocked(writeDirectorDeviceDraft).mockImplementationOnce(async () => { current = false; });
    await expect(save()).rejects.toThrow("이전 계정의 대본은 열지 않았어요");
  });
  it("12,000자 초과 원문을 절삭하거나 저장하지 않는다", () => {
    const content = "가".repeat(12_001);
    expect(() => createStoryToolComposeHandoff({ ...result, content }, "A", () => true)).toThrow("12,000자");
    expect(writeDirectorDeviceDraft).not.toHaveBeenCalled();
  });
  it("애니메이션 컷은 만화 패널 대본으로 오인하지 않는다", async () => {
    const save = createStoryToolComposeHandoff({ ...result, input: { ...result.input, presetId: "anime-script" } }, "A", () => true);
    await save();
    expect(JSON.parse(vi.mocked(writeDirectorDeviceDraft).mock.calls[0]![2]).entrySource).toBe("short-story");
  });
});
