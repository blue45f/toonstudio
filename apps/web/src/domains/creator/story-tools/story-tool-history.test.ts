import { describe, expect, it } from "vitest";
import { appendStoryToolHistory, readStoryToolHistory, storyToolHistoryKey, type StoryToolHistoryStorage, type StoryToolResult } from "./story-tool-history";

function fixture() {
  const data = new Map<string, string>();
  const storage: StoryToolHistoryStorage = { getItem: (key) => data.get(key) ?? null, setItem: (key, value) => { data.set(key, value); } };
  return { data, storage };
}
function entry(id: string): StoryToolResult {
  return { id, createdAt: "2026-12-09T10:00:00.000Z", input: { presetId: "story-idea", language: "ko", values: { genre: "", seed: "도서관" } },
    content: `  ${id} 원문\n줄바꿈을 보존한다.  `, provider: "user", model: "test-model" };
}

describe("계정별 집필 기기 기록", () => {
  it("게스트·A·B 기록을 다른 키에 보관하고 원문을 그대로 복원한다", async () => {
    const { storage, data } = fixture();
    await appendStoryToolHistory(null, entry("guest"), () => true, storage);
    await appendStoryToolHistory("A", entry("A"), () => true, storage);
    await appendStoryToolHistory("B", entry("B"), () => true, storage);
    expect((await readStoryToolHistory("A", () => true, storage)).map((result) => result.id)).toEqual(["A"]);
    expect((await readStoryToolHistory("B", () => true, storage))[0]?.content).toBe(entry("B").content);
    expect((await readStoryToolHistory(null, () => true, storage))[0]?.id).toBe("guest");
    expect(data.size).toBe(3);
    expect(storyToolHistoryKey("guest")).not.toBe(storyToolHistoryKey(null));
  });

  it("최신 10개를 유지하고 저장 응답을 잃은 재시도도 중복 생성하지 않는다", async () => {
    const { storage } = fixture();
    for (let id = 0; id < 12; id++) await appendStoryToolHistory("A", entry(String(id)), () => true, storage);
    await appendStoryToolHistory("A", entry("11"), () => true, storage);
    const history = await readStoryToolHistory("A", () => true, storage);
    expect(history.map((result) => result.id)).toEqual(["11", "10", "9", "8", "7", "6", "5", "4", "3", "2"]);
  });

  it("읽지 못한 이전 문서를 빈 기록으로 덮어쓰지 않는다", async () => {
    const { storage, data } = fixture();
    const key = storyToolHistoryKey("A");
    data.set(key, "기존 손상 문서");
    await expect(readStoryToolHistory("A", () => true, storage)).rejects.toMatchObject({ code: "invalid" });
    await expect(appendStoryToolHistory("A", entry("new"), () => true, storage)).rejects.toMatchObject({ code: "invalid" });
    expect(data.get(key)).toBe("기존 손상 문서");
  });

  it("저장소가 쓰기를 무시하거나 할당량 오류를 내면 성공으로 보고하지 않는다", async () => {
    const dropping: StoryToolHistoryStorage = { getItem: () => null, setItem: () => {} };
    const full: StoryToolHistoryStorage = { getItem: () => null, setItem: () => { throw Error("quota"); } };
    await expect(appendStoryToolHistory("A", entry("new"), () => true, dropping)).rejects.toMatchObject({ code: "unavailable" });
    await expect(appendStoryToolHistory("A", entry("new"), () => true, full)).rejects.toMatchObject({ code: "unavailable" });
  });

  it("A→B→A 대기 큐에서 이전 A 세대는 새 A 기록을 덮어쓰지 못한다", async () => {
    const { storage } = fixture();
    let release = () => {};
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const locks = globalThis.navigator?.locks;
    const held = locks ? ["A", "B"].map((actor) => locks.request(storyToolHistoryKey(actor), async () => gate)) : [];
    let generation = 1;
    const old = appendStoryToolHistory("A", entry("old-A"), () => generation === 1, storage).catch((error: unknown) => error);
    generation = 2;
    const b = appendStoryToolHistory("B", entry("B"), () => generation === 2, storage).catch((error: unknown) => error);
    generation = 3;
    const latest = appendStoryToolHistory("A", entry("new-A"), () => generation === 3, storage);
    release();
    await Promise.all(held);
    await latest;
    await expect(old).resolves.toMatchObject({ code: "auth-changed" });
    await expect(b).resolves.toMatchObject({ code: "auth-changed" });
    expect((await readStoryToolHistory("A", () => true, storage)).map((result) => result.id)).toEqual(["new-A"]);
    expect(await readStoryToolHistory("B", () => true, storage)).toEqual([]);
  });

  it("저장 직전에 계정이 바뀌면 읽은 자료를 쓰지 않는다", async () => {
    let current = true;
    const data = new Map<string, string>();
    const storage: StoryToolHistoryStorage = {
      getItem: (key) => { current = false; return data.get(key) ?? null; },
      setItem: (key, value) => { data.set(key, value); },
    };
    await expect(appendStoryToolHistory("A", entry("old"), () => current, storage)).rejects.toMatchObject({ code: "auth-changed" });
    expect(data.size).toBe(0);
  });

  it("큰 응답을 절삭하지 않으며 인증 토큰 같은 추가 필드는 기록에 저장하지 않는다", async () => {
    const { storage, data } = fixture();
    await expect(appendStoryToolHistory("A", { ...entry("huge"), content: "가".repeat(60_001) }, () => true, storage))
      .rejects.toMatchObject({ code: "too-large" });
    expect(data.size).toBe(0);
    const result = { ...entry("safe"), sessionToken: "never-store-this-marker", authGeneration: 99 };
    await appendStoryToolHistory("A", result, () => true, storage);
    expect(data.get(storyToolHistoryKey("A"))).not.toContain("never-store-this-marker");
    expect(data.get(storyToolHistoryKey("A"))).not.toContain("authGeneration");
  });
});
