import { beforeEach, describe, expect, it, vi } from "vitest";
import { changeHistory, comicHistoryBackup, historyScope, readComicHistoryBackup, type ComicResult } from "./comic-image-history";

const store = new Map<string, string>();
const compareAndSet = vi.fn(async (_ns: string, key: string, expected: string | null, next: string) => {
  if ((store.get(key) ?? null) !== expected) return false;
  store.set(key, next);
  return true;
});
vi.mock("../workspace/local-database-runtime", () => ({
  resetFailedStudioLocalDatabaseOwnership: async () => false,
  acquireStudioLocalDatabase: async () => ({
    kvGet: async (_ns: string, key: string) => store.get(key) ?? null,
    kvCompareAndSet: compareAndSet,
  }),
}));
vi.mock("./comic-image-io", async importOriginal => ({
  ...await importOriginal<typeof import("./comic-image-io")>(),
  checkedComicImage: async (dataUrl: string) => ({ dataUrl, width: 1, height: 1 }),
}));

const image: ComicResult = {
  id: "first", title: "역", createdAt: "2026-12-12T00:00:00.000Z", width: 1, height: 1,
  dataUrl: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
  provenance: { provider: "studio", action: "edited", transport: "byok" },
};
const key = historyScope("creator", "chapter");
const active = () => true;
const read = (blob: Blob) => readComicHistoryBackup(blob, new AbortController().signal);

beforeEach(() => { store.clear(); compareAndSet.mockClear(); });

describe("이미지 기록을 다른 기기로 옮기기", () => {
  it("계정과 키를 내보내지 않고 다른 기기에서 복원해도 중복 저장하지 않는다", async () => {
    const extra = { ...image, userId: "private", provenance: { action: "edited" as const, apiKey: "private" } };
    const backup = comicHistoryBackup([extra]);
    expect(await backup.text()).not.toContain("private");
    const restore = await read(comicHistoryBackup([image]));
    expect(restore).toEqual([image]);
    const other = { ...image, id: "other" };
    await changeHistory(key, active, { add: other });
    expect(await changeHistory(key, active, { restore })).toEqual([image, other]);
    expect(await changeHistory(key, active, { restore })).toEqual([image, other]);
    expect(await changeHistory(historyScope("guest", "chapter"), active)).toEqual([]);
    expect(compareAndSet).toHaveBeenCalledTimes(2);
  });

  it("동일 ID의 다른 자료·초과·충돌은 일부도 덮어쓰지 않는다", async () => {
    await changeHistory(key, active, { add: image });
    const prior = store.get(key);
    const many = Array.from({ length: 8 }, (_, i) => ({ ...image, id: String(i) }));
    await expect(changeHistory(key, active, { restore: many })).rejects.toThrow(/8개/);
    await expect(changeHistory(key, active, { restore: [many[0], { ...image, title: "변경" }] })).rejects.toThrow();
    compareAndSet.mockResolvedValueOnce(false);
    await expect(changeHistory(key, active, { restore: [many[1]] })).rejects.toThrow(/다른 창/);
    expect(store.get(key)).toBe(prior);
  });

  it("빈 파일, 변조된 크기, 잘못된 형식, 취소된 읽기를 거부한다", async () => {
    for (const blob of [new Blob(), new Blob(["{"]), new Blob(["{}"]), new Blob([JSON.stringify([image])]),
      comicHistoryBackup([{ ...image, width: 2 }])]) await expect(read(blob)).rejects.toThrow();
    await expect(readComicHistoryBackup(comicHistoryBackup([image]), AbortSignal.abort())).rejects.toThrow();
    expect(compareAndSet).not.toHaveBeenCalled();
  });
});
