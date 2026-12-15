import { describe, expect, it } from "vitest";
import { openStudioLocalDatabase, SqliteUnavailableError, type StudioSqliteApiHandle } from "../workspace/local-database";
import { DEFAULT_GRADIENT_MAP, GRADIENT_MAP_PRESETS } from "../workspace/gradient-map";
import { createGradientPresetLibrary } from "./studio-gradient-map-library";

describe("그라데이션 프리셋 SQLite 권위", () => {
  it("동시 저장 뒤 실제 SQLite 파일을 닫고 다시 열어 모든 이름과 색상 지점을 읽는다", async () => {
    const sqliteModule = await import("@sqlite.org/sqlite-wasm");
    const sqlite = await sqliteModule.default() as unknown as StudioSqliteApiHandle;
    const filename = `gradient-library-${crypto.randomUUID()}.sqlite3`;
    const open = () => openStudioLocalDatabase({ vfs: "memory", memoryFilename: filename, loadSqlite: async () => sqlite });
    const first = await open();
    const sunset = GRADIENT_MAP_PRESETS.find((preset) => preset.id === "sunset");
    if (!sunset) throw new Error("석양 색상표가 없습니다.");
    try {
      const library = createGradientPresetLibrary(async () => first);
      await Promise.all([library.save("A", DEFAULT_GRADIENT_MAP), library.save("B", sunset.map)]);
      await library.save("A", sunset.map);
    } finally {
      await first.close();
    }
    const reopened = await open();
    try {
      const library = createGradientPresetLibrary(async () => reopened);
      expect(await library.list()).toEqual({ authority: "sqlite", items: [
        { name: "A", map: sunset.map }, { name: "B", map: sunset.map },
      ] });
      await reopened.kvSet("studio-gradient-map-presets-v1", "library", "{손상}");
      await expect(library.save("C", sunset.map)).rejects.toThrow();
      expect(await reopened.kvGet("studio-gradient-map-presets-v1", "library")).toBe("{손상}");
    } finally {
      await reopened.close();
    }
  });

  it("SQLite 사용 불가일 때만 세션으로 저장하고 일반 오류는 전파한다", async () => {
    const temporary = createGradientPresetLibrary(async () => { throw new SqliteUnavailableError("OPFS unavailable"); });
    expect((await temporary.save("임시", DEFAULT_GRADIENT_MAP)).authority).toBe("memory-session");
    expect((await temporary.list()).items).toHaveLength(1);
    const unavailable = createGradientPresetLibrary(async () => { throw new Error("quota"); });
    await expect(unavailable.save("실패", DEFAULT_GRADIENT_MAP)).rejects.toThrow("quota");
  });
});
