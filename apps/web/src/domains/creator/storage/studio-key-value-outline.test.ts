/** 그림이 든 행을 옮기지 않고 확인하고 베끼는 일. 확인은 전체를 견주는 것만큼, 베끼기는 데이터베이스에 있는 글 그대로여야 한다. */
import { createHash } from "node:crypto";
import { crc32 } from "node:zlib";

import { afterEach, describe, expect, it, vi } from "vitest";

import { serializeStudioAutosaveSegments } from "../studio-autosave";
import { openStudioLocalDatabase, type StudioSqliteApiHandle, type StudioSqliteDatabaseHandle } from "../workspace/local-database";

import { CHANGED, FIRST, image, saved, SAVED_AT, SECOND, seededRandom, variedPayload } from "./autosave-written-bytes.test-fixture";
import { joinStudioJsonSegments } from "./studio-json-segments";
import { createStudioKeyValueOutliner, matchesStudioKeyValueOutline, type StudioKeyValueOutline } from "./studio-key-value-outline";
import { canCopyStudioKeyValues, type StudioCopyingKeyValueDatabase } from "./studio-local-conditional-writes";

const encode = (text: string) => new TextEncoder().encode(text);
const TEXT = { id: "t", type: "text", text: "대사 😀 \"따옴표\"" };
const segmentsOf = (...pictures: string[]) =>
  serializeStudioAutosaveSegments(saved(0, [...pictures.map((src, index) => image(`i${index}`, src)), TEXT]));

describe("글을 목록으로 적기", () => {
  it("긴 그림만 길이와 SHA-256 으로 적고 나머지는 글 그대로 적는다", () => {
    const segments = segmentsOf(FIRST, SECOND);
    const outline = createStudioKeyValueOutliner()(segments);
    const runs = outline.filter((part) => typeof part !== "string");
    expect(runs).toEqual([FIRST, SECOND].map((picture) => ({ length: picture.length, sha256: createHash("sha256").update(picture).digest("hex") })));
    const pictures = [FIRST, SECOND];
    expect(outline.map((part) => (typeof part === "string" ? part : pictures.shift())).join("")).toBe(joinStudioJsonSegments(segments));
    expect(JSON.stringify(outline).length).toBeLessThan(2_000);
  });

  it("이미 적은 그림은 자리가 바뀌어도 다시 계산하지 않고, 새 그림만 계산한다", () => {
    const outline = createStudioKeyValueOutliner();
    const measured = () => {
      const encodeInto = vi.spyOn(TextEncoder.prototype, "encodeInto");
      return { characters: () => { const total = encodeInto.mock.calls.reduce((sum, [text]) => sum + text.length, 0); encodeInto.mockRestore(); return total; } };
    };
    const first = measured();
    const before = outline(segmentsOf(FIRST, SECOND, FIRST));
    expect(first.characters()).toBe(FIRST.length + SECOND.length);
    const again = measured();
    const swapped = outline(segmentsOf(SECOND, FIRST));
    expect(again.characters()).toBe(0);
    expect(swapped.filter((part) => typeof part !== "string")).toEqual([before[3], before[1]]);
    const added = measured();
    outline(segmentsOf(SECOND, CHANGED));
    expect(added.characters()).toBe(CHANGED.length);
  });

  it("저장된 글이 한 바이트라도 다르거나 짧거나 길면 맞지 않는다고 한다", () => {
    for (let seed = 1; seed <= 40; seed += 1) {
      const random = seededRandom(seed);
      const segments = serializeStudioAutosaveSegments(variedPayload(seed, SAVED_AT));
      const outline = createStudioKeyValueOutliner()(segments);
      const stored = encode(joinStudioJsonSegments(segments));
      expect(matchesStudioKeyValueOutline(stored, outline), `seed ${seed}`).toBe(true);
      for (let attempt = 0; attempt < 12; attempt += 1) {
        const damaged = stored.slice();
        const at = Math.floor(random() * damaged.byteLength);
        damaged[at] = (damaged[at] ?? 0) ^ (1 << Math.floor(random() * 8));
        expect(matchesStudioKeyValueOutline(damaged, outline), `seed ${seed}, ${at}번째 바이트`).toBe(false);
      }
      expect(matchesStudioKeyValueOutline(stored.subarray(0, -1), outline)).toBe(false);
      expect(matchesStudioKeyValueOutline(encode(`${joinStudioJsonSegments(segments)} `), outline)).toBe(false);
    }
  });
});

it("현재 저장본에서 없어진 그림은 즉시 캐시에서 놓고, 남은 그림은 다시 해시하지 않는다", () => {
  const outline = createStudioKeyValueOutliner();
  outline(segmentsOf(FIRST, SECOND));
  outline.retain(segmentsOf(SECOND, CHANGED));
  const encodeInto = vi.spyOn(TextEncoder.prototype, "encodeInto");
  try {
    outline(segmentsOf(SECOND, FIRST));
    expect(encodeInto.mock.calls.reduce((sum, [text]) => sum + text.length, 0)).toBe(FIRST.length);
  } finally { encodeInto.mockRestore(); }
});

it("비동기 해시는 동기 해시와 같고 취소된 원고는 캐시에 남지 않는다", async () => {
  const outline = createStudioKeyValueOutliner(), segments = segmentsOf(FIRST);
  expect(await outline.buildAsync(segments)).toEqual(outline(segments));
  outline.retain([]);
  let checks = 0;
  await expect(outline.buildAsync(segments, () => ++checks < 2)).rejects.toThrow("superseded");
  const encodeInto = vi.spyOn(TextEncoder.prototype, "encodeInto");
  try {
    outline(segments);
    expect(encodeInto.mock.calls.reduce((sum, [text]) => sum + text.length, 0)).toBe(FIRST.length);
  } finally { encodeInto.mockRestore(); }
});

it("해시를 만드는 동안 다른 저장이 그림을 놓으면 이전 작업이 캐시를 되살리지 않는다", async () => {
  const outline = createStudioKeyValueOutliner(), segments = segmentsOf(FIRST);
  const pending = outline.buildAsync(segments);
  outline.retain([]);
  expect(await pending).toEqual(createStudioKeyValueOutliner()(segments));
  const encodeInto = vi.spyOn(TextEncoder.prototype, "encodeInto");
  try {
    outline(segments);
    expect(encodeInto.mock.calls.reduce((sum, [text]) => sum + text.length, 0)).toBe(FIRST.length);
  } finally { encodeInto.mockRestore(); }
});

describe("행을 제자리에서 베끼기", () => {
  const opened: { close(): Promise<void> }[] = [];
  afterEach(async () => { await Promise.all(opened.splice(0).map((database) => database.close())); });

  async function openDatabase() {
    const api = await (await import("@sqlite.org/sqlite-wasm")).default() as unknown as StudioSqliteApiHandle;
    const handles: StudioSqliteDatabaseHandle[] = [];
    class CapturedDatabase extends api.oo1.DB {
      constructor(filename: string, flags?: string) { super(filename, flags); handles.push(this); }
    }
    const database = await openStudioLocalDatabase({ vfs: "memory", loadSqlite: async () => ({ ...api, oo1: { DB: CapturedDatabase } }) });
    opened.push(database);
    if (!canCopyStudioKeyValues(database)) throw new Error("실제 데이터베이스는 행을 베낄 수 있어야 해요.");
    return { database, handle: handles[0] };
  }
  const row = (...pictures: string[]) => joinStudioJsonSegments(segmentsOf(...pictures));
  const outlineOf = (...pictures: string[]): StudioKeyValueOutline => createStudioKeyValueOutliner()(segmentsOf(...pictures));

  it("적은 대로인 행을 새 키나 있던 키로 베끼고 다른 행은 건드리지 않는다", async () => {
    const { database } = await openDatabase();
    await database.kvSet("원고", "main", row(FIRST, SECOND));
    await database.kvSet("다른 원고", "copy", "다른 이름공간");
    await database.kvSet("원고", "other", "그대로");
    expect(await database.kvCompareAndCopy("원고", "main", "copy", outlineOf(FIRST, SECOND))).toBe(true);
    expect(await database.kvGet("원고", "copy") === row(FIRST, SECOND)).toBe(true);
    await database.kvSet("원고", "main", row(CHANGED));
    expect(await database.kvCompareAndCopy("원고", "main", "copy", outlineOf(CHANGED))).toBe(true);
    expect(await database.kvGet("원고", "copy") === row(CHANGED)).toBe(true);
    expect(await database.kvGet("원고", "main") === row(CHANGED)).toBe(true);
    expect(await database.kvGet("다른 원고", "copy")).toBe("다른 이름공간");
    expect(await database.kvGet("원고", "other")).toBe("그대로");
  });

  it.each<[string, string | null]>([
    ["길이가 같은 다른 그림이 든 행", row(CHANGED)], ["글만 조금 다른 행", row(FIRST).replace("대사", "대화")], ["그림이 하나 더 있는 행", row(FIRST, SECOND)],
    ["중간에서 잘린 행", row(FIRST).slice(0, 50_000)], ["빈 행", ""], ["없는 행", null],
  ])("%s은 베끼지 않고 앞서 있던 글을 지킨다", async (_name, stored) => {
    const { database } = await openDatabase();
    if (stored !== null) await database.kvSet("원고", "main", stored);
    await database.kvSet("원고", "copy", "앞 복구본");
    expect(await database.kvCompareAndCopy("원고", "main", "copy", outlineOf(FIRST))).toBe(false);
    expect(await database.kvGet("원고", "copy")).toBe("앞 복구본");
    expect(await database.kvGet("원고", "main")).toBe(stored);
  });

  it("같은 길이와 CRC32를 가진 다른 그림이 복구본을 덮어쓰지 못한다", async () => {
    const { database } = await openDatabase();
    // Deterministic CRC32 collision in equal-length Base64 strings.
    const prefix = FIRST.slice(0, -16);
    const expected = prefix + "zoYZZy+vMXLgXUaS";
    const different = prefix + "wVtTBy31DCrGBdPQ";
    expect(expected).not.toBe(different);
    expect(crc32(expected)).toBe(crc32(different));
    await database.kvSet("원고", "main", row(different));
    await database.kvSet("원고", "copy", "앞 복구본");
    expect(await database.kvCompareAndCopy("원고", "main", "copy", outlineOf(expected))).toBe(false);
    expect(await database.kvGet("원고", "copy")).toBe("앞 복구본");
  });

  it("행을 읽고 견주고 베끼는 일을 한 트랜잭션 안에서 한다", async () => {
    const { database, handle } = await openDatabase();
    await database.kvSet("원고", "main", row(FIRST));
    const statements: string[] = [];
    const { exec, prepare } = handle;
    handle.exec = (sql) => { statements.push(sql); return exec.call(handle, sql); };
    handle.prepare = (sql) => { statements.push(sql.trim().split(/[\s(]+/u)[0]); return prepare.call(handle, sql); };
    expect(await database.kvCompareAndCopy("원고", "main", "copy", outlineOf(FIRST))).toBe(true);
    expect(statements).toEqual(["BEGIN IMMEDIATE", "SELECT", "INSERT", "COMMIT"]);
  });

  it("데이터베이스가 쓰기를 거절하면 되돌리고, 그 뒤로도 읽고 쓸 수 있다", async () => {
    const { database, handle } = await openDatabase();
    await database.kvSet("원고", "main", row(FIRST));
    await database.kvSet("원고", "copy", "앞 복구본");
    handle.exec("CREATE TRIGGER full BEFORE UPDATE ON kv WHEN NEW.key = 'copy' BEGIN SELECT RAISE(ABORT, 'disk-full'); END");
    await expect(database.kvCompareAndCopy("원고", "main", "copy", outlineOf(FIRST))).rejects.toThrow("disk-full");
    expect(await database.kvGet("원고", "copy")).toBe("앞 복구본");
    handle.exec("DROP TRIGGER full");
    expect(await database.kvCompareAndCopy("원고", "main", "copy", outlineOf(FIRST))).toBe(true);
    expect(await database.kvGet("원고", "copy") === row(FIRST)).toBe(true);
  });

  it.each([
    ["", "main", "copy", []], ["원고", "", "copy", []], ["원고", "main", "", []], ["원고", "main", "copy\u0000", []], ["원고", "main", "main", ["a"]],
    ["원고", "main", "copy", null], ["원고", "main", "copy", "a"], ["원고", "main", "copy", [1]], ["원고", "main", "copy", [{ length: -1, sha256: "0".repeat(64) }]],
    ["원고", "main", "copy", [{ length: 1, sha256: "invalid" }], ["원고", "main", "copy", [{ length: 1, crc32: 0 }]]], ["원고", "main", "copy", [{ length: 1 }]],
  ])("잘못된 요청은 아무것도 바꾸기 전에 거절한다: %j", async (...args) => {
    const { database } = await openDatabase();
    await database.kvSet("원고", "main", "a");
    await expect(Reflect.apply(database.kvCompareAndCopy, database, args)).rejects.toThrow("invalid KV compare-and-copy");
    expect(await database.kvGet("원고", "copy")).toBeNull();
  });

  it("베낄 수 없는 구현은 그렇다고 알린다", () => {
    const older = { kvGet: async () => null, kvSet: async () => undefined };
    expect(canCopyStudioKeyValues(older)).toBe(false);
    const broken: Partial<Record<keyof StudioCopyingKeyValueDatabase, unknown>> = { kvCompareAndCopy: undefined };
    expect(canCopyStudioKeyValues(broken)).toBe(false);
  });
});
