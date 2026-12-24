/** 브러시 모양의 기록이 진짜 SQLite 연결(`local-database-runtime`)을 거칠 때. 그 아래의 Worker 만 가짜다. */
import { afterEach, describe, expect, it, vi } from "vitest";

import { DEFAULT_STUDIO_BRUSH_SNAPSHOT } from "../brush/studio-brush-library";
import { closeStudioLocalDatabaseRuntime } from "./local-database-runtime";
import { retouchTips } from "./retouch-tip-choice";

import type { StudioLocalDatabase } from "./local-database";

const worker = vi.hoisted(() => ({ acquire: vi.fn<() => Promise<unknown>>(), close: vi.fn(async () => undefined) }));
vi.mock("./local-database-worker-client", () => ({
  acquireStudioLocalDatabaseWorker: worker.acquire, closeStudioLocalDatabaseWorker: worker.close,
}));
afterEach(() => closeStudioLocalDatabaseRuntime());

describe("다른 탭이 저장소를 쓰는 동안 고른 모양", () => {
  it("그 탭이 닫히면 다음에 고를 때 저장소를 다시 열어 저장한다", async () => {
    const rows = new Map<string, string>();
    const database: Pick<StudioLocalDatabase, "asAsyncKeyValueStore" | "close"> = {
      close: async () => undefined,
      asAsyncKeyValueStore: () => ({
        get: async (key) => rows.get(key) ?? null, set: async (key, value) => { rows.set(key, value); }, delete: async (key) => { rows.delete(key); },
      }),
    };
    worker.acquire.mockRejectedValue(Object.assign(new Error("다른 탭이 쓰는 중"), { code: "lock-unavailable" }));
    await retouchTips.load();
    expect(retouchTips.storage()).toBe("unavailable");
    const pen = { name: "매끈한 펜", brush: DEFAULT_STUDIO_BRUSH_SNAPSHOT };
    expect(retouchTips.take("smudge", pen)).toBe(true);
    await vi.waitFor(() => expect(retouchTips.storage()).toBe("unsaved"));

    worker.acquire.mockResolvedValue(database);
    retouchTips.setShaped("smudge", false);
    await vi.waitFor(() => expect(retouchTips.storage()).toBe("ready"));
    expect(JSON.parse(rows.get("smudge")!)).toMatchObject({ shaped: false, name: "매끈한 펜" });
  });
});
