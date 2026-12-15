import { afterEach, describe, expect, it, vi } from "vitest";
import { appendStoryToolHistory, readLegacyStoryToolHistory, readStoryToolHistory, storyToolHistoryKey, type StoryToolHistoryStorage, type StoryToolResult } from "./story-tool-history";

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

const database = vi.hoisted(() => ({
  asAsyncKeyValueStore: vi.fn(),
  resetFailedStudioLocalDatabaseOwnership: vi.fn(async () => {}),
}));
vi.mock("../workspace/local-database-runtime", () => ({
  acquireStudioLocalDatabase: async () => database,
  resetFailedStudioLocalDatabaseOwnership: database.resetFailedStudioLocalDatabaseOwnership,
}));
afterEach(() => {
  vi.unstubAllGlobals();
  database.asAsyncKeyValueStore.mockReset();
});

function device() {
  const legacy = fixture();
  const sqlite = new Map<string, string>();
  database.asAsyncKeyValueStore.mockReturnValue({
    get: async (key: string) => sqlite.get(key) ?? null,
    set: async (key: string, value: string) => { sqlite.set(key, value); },
  });
  vi.stubGlobal("localStorage", legacy.storage);
  return { legacy, sqlite };
}

describe("기존 기록을 유지하면서 SQLite에 새 집필 기록을 보관한다", () => {
  it("읽기만 할 때는 이관하지 않고, 저장 후에도 이전 사본과 다른 계정의 기록을 그대로 둔다", async () => {
    const { legacy, sqlite } = device();
    for (const [actor, id] of [["A", "old-a"], ["B", "old-b"], [null, "guest"]] as const) {
      await appendStoryToolHistory(actor, entry(id), () => true, legacy.storage);
    }
    const before = [...legacy.data];
    expect(await readStoryToolHistory("A", () => true)).toEqual([entry("old-a")]);
    expect(sqlite.size).toBe(0);
    await appendStoryToolHistory("A", entry("new-a"), () => true);
    expect(database.asAsyncKeyValueStore).toHaveBeenCalledWith("studio-story-tool-history");
    expect(sqlite.size).toBe(1);
    expect([...legacy.data]).toEqual(before);
    expect(await readStoryToolHistory("A", () => true)).toEqual([entry("new-a"), entry("old-a")]);
    expect(await readStoryToolHistory("B", () => true)).toEqual([entry("old-b")]);
    expect(await readStoryToolHistory(null, () => true)).toEqual([entry("guest")]);
  });
  it("손상된 SQLite 원본이 있을 때 이전 사본으로 몰래 후퇴하거나 덮어쓰지 않는다", async () => {
    const { legacy, sqlite } = device();
    await appendStoryToolHistory("A", entry("old-a"), () => true, legacy.storage);
    const key = storyToolHistoryKey("A");
    sqlite.set(key, "damaged");
    await expect(appendStoryToolHistory("A", entry("new"), () => true)).rejects.toMatchObject({ code: "invalid" });
    expect(sqlite.get(key)).toBe("damaged");
  });
});

const legacyGuestKey = "toonstudio:story-tools:history";
const legacyAccountKey = "toonstudio:story-tools:history:actor:A%3Aguest%2F%25";
const originalDate = "2026-12-01T08:07:06+09:00";
function archivedEntry(id: string, content = `  ${id} 원문\r\n두 번째 줄  `) {
  return {
    id, toolId: "scripts-seasonal-card", language: "zh-TW", inputs: { recipient: "친구", memory: "" },
    content, createdAt: originalDate,
  };
}
function archivedDocument(...entries: readonly unknown[]) {
  return JSON.stringify({ schema: 1, entries });
}

describe("구 집필 기록의 읽기 전용 복구", () => {
  it("기존 SQLite를 우선하고 같은 소유자의 localStorage만 읽으며 새 저장 이후에도 원본을 보존한다", async () => {
    const { legacy, sqlite } = device();
    const owner = "A:guest/%";
    const oldA = archivedEntry("A");
    const oldB = archivedEntry("B");
    sqlite.set(legacyAccountKey, archivedDocument(oldA));
    legacy.data.set(legacyAccountKey, archivedDocument(archivedEntry("stale-A")));
    legacy.data.set("toonstudio:story-tools:history:actor:B", archivedDocument(oldB));
    legacy.data.set(legacyGuestKey, archivedDocument(archivedEntry("guest")));
    const before = [...legacy.data];
    const original = sqlite.get(legacyAccountKey);

    expect(await readLegacyStoryToolHistory(owner, () => true)).toEqual([{
      id: "A", title: ["네 컷 선물 카드", "Four-panel gift card"], createdAt: originalDate, content: oldA.content,
    }]);
    expect((await readLegacyStoryToolHistory("B", () => true))[0]?.content).toBe(oldB.content);
    expect((await readLegacyStoryToolHistory(null, () => true))[0]?.id).toBe("guest");
    expect(await readLegacyStoryToolHistory("guest", () => true)).toEqual([]);
    expect(sqlite.size).toBe(1);

    expect(await readStoryToolHistory(owner, () => true)).toEqual([]);
    await appendStoryToolHistory(owner, entry("current-A"), () => true);
    expect((await readStoryToolHistory(owner, () => true)).map(item => item.id)).toEqual(["current-A"]);
    expect(sqlite.get(legacyAccountKey)).toBe(original);
    expect([...legacy.data]).toEqual(before);
    expect((await readLegacyStoryToolHistory(owner, () => true))[0]?.id).toBe("A");
  });

  it("이전 형식의 64,000자 원문과 저장된 기록 순서를 유지한다", async () => {
    const { legacy } = device();
    const original = "가".repeat(63_998) + "\r\n";
    legacy.data.set(legacyGuestKey, archivedDocument(archivedEntry("first", original), archivedEntry("second")));
    const recovered = await readLegacyStoryToolHistory(null, () => true);
    expect(recovered.map(item => item.id)).toEqual(["first", "second"]);
    expect(recovered[0]?.content).toBe(original);
  });

  it("손상된 구 SQLite 원본은 그대로 두고 오래된 사본을 섞지 않는다", async () => {
    const { legacy, sqlite } = device();
    const fallback = archivedDocument(archivedEntry("stale-guest"));
    legacy.data.set(legacyGuestKey, fallback);
    sqlite.set(legacyGuestKey, "damaged");
    await expect(readLegacyStoryToolHistory(null, () => true)).rejects.toMatchObject({ code: "invalid" });
    expect(sqlite.get(legacyGuestKey)).toBe("damaged");
    expect(legacy.data.get(legacyGuestKey)).toBe(fallback);
    expect(await readStoryToolHistory(null, () => true)).toEqual([]);
  });

  it("구 저장소를 읽는 중 인증 세대가 바뀌면 결과를 넘기지 않는다", async () => {
    device();
    let current = true;
    const set = vi.fn();
    database.asAsyncKeyValueStore.mockReturnValue({
      get: async () => { current = false; return archivedDocument(archivedEntry("old-A")); },
      set,
    });
    await expect(readLegacyStoryToolHistory("A", () => current)).rejects.toMatchObject({ code: "auth-changed" });
    expect(set).not.toHaveBeenCalled();
  });
});
