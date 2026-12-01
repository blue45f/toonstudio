import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import { afterAll, afterEach, describe, expect, it } from "vitest";

import {
  createNodeSqliteOpener,
  openNodeSqlite,
  openUntrustedInMemory,
  openUntrustedReadOnly,
} from "../corpus/formats/node-sqlite-clip-reader";

import type { ClipSqliteDatabase } from "../../packages/studio-format-gateway/src/chunked-sqlite-document-types";

/** `DatabaseSync#deserialize`는 Node 24.16에 들어왔다. 이 저장소의 최소 버전이지만 Node 22에서도 시험이 돌 수 있게 나눈다. */
const HAS_DESERIALIZE = "deserialize" in DatabaseSync.prototype;
const TEMP_PREFIX = "clip-reader-";
/** 이 파일의 시험만 쓰는 임시 디렉터리 루트. 다른 시험 파일이 병렬로 열고 닫는 판독기의 디렉터리가 세어지지 않게 한다. */
const PRIVATE_ROOT = mkdtempSync(join(tmpdir(), "clip-reader-root-"));
const privateOpener = createNodeSqliteOpener({ tempRoot: PRIVATE_ROOT });

function leftoverDirectories(): string[] {
  return readdirSync(PRIVATE_ROOT).filter((name) => name.startsWith(TEMP_PREFIX));
}

/** 표 `T(id, name, data, ratio)`를 가진 작은 SQLite 파일의 바이트. */
function sampleDatabase(): Uint8Array {
  const directory = mkdtempSync(join(tmpdir(), "clip-reader-test-"));
  try {
    const path = join(directory, "sample.sqlite");
    const database = new DatabaseSync(path);
    database.exec("CREATE TABLE T (id INTEGER, name TEXT, data BLOB, ratio REAL)");
    const insert = database.prepare("INSERT INTO T VALUES (?, ?, ?, ?)");
    insert.run(1, "가나다라마바사", Uint8Array.of(1, 2, 3, 4, 5, 6), 0.5);
    insert.run(2, "ab", Uint8Array.of(9), 1.25);
    insert.run(3, null, null, null);
    insert.run(2 ** 62, "big", Uint8Array.of(), 2);
    // 숫자 매개변수는 실수로 묶이므로 정수 셀이 필요하면 bigint로 넘긴다. BLOB 친화성 열은 값을 바꾸지 않고 그대로 담는다.
    insert.run(7, "xyz", 67890n, 1e300);
    database.close();
    return new Uint8Array(readFileSync(path));
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

/** 위 표 `T`에 더해 `setup`이 만든 객체를 가진 SQLite 파일의 바이트. */
function databaseWith(setup: (database: DatabaseSync) => void): Uint8Array {
  const directory = mkdtempSync(join(tmpdir(), "clip-reader-test-"));
  try {
    const path = join(directory, "schema.sqlite");
    // Node 24부터 기본인 방어 모드는 `writable_schema`로 정의 글자를 고치는 시험 준비를 막는다(Node 22는 이 옵션을 무시한다).
    const database = new DatabaseSync(path, { defensive: false } as ConstructorParameters<typeof DatabaseSync>[1]);
    database.exec("CREATE TABLE T (id INTEGER, name TEXT, data BLOB, ratio REAL)");
    database.exec("INSERT INTO T VALUES (1, 'a', NULL, 0.5)");
    setup(database);
    database.close();
    return new Uint8Array(readFileSync(path));
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

const FTS5_AVAILABLE = ((): boolean => {
  const probe = new DatabaseSync(":memory:");
  try {
    probe.exec("CREATE VIRTUAL TABLE probe USING fts5(text)");
    return true;
  } catch {
    return false;
  } finally {
    probe.close();
  }
})();

const opened: ClipSqliteDatabase[] = [];

async function open(bytes = sampleDatabase()): Promise<ClipSqliteDatabase> {
  const database = await openNodeSqlite(bytes, {});
  opened.push(database);
  return database;
}

afterEach(async () => {
  for (const database of opened.splice(0)) await database.close();
});

afterAll(() => {
  rmSync(PRIVATE_ROOT, { recursive: true, force: true });
});

describe("node:sqlite ClipSqliteOpener", () => {
  it("tableColumns는 열 이름을 선언 순서로 돌려주고 없는 표는 null이다", async () => {
    const database = await open();

    expect(await database.tableColumns("T")).toEqual(["id", "name", "data", "ratio"]);
    expect(await database.tableColumns("Nope")).toBeNull();
  });

  it("정수 셀은 bigint로 돌려줘 2^53을 넘는 값이 뭉개지지 않는다", async () => {
    const database = await open();
    const rows = await database.select({ table: "T", columns: [{ name: "id" }], orderBy: "id", limit: 10 });

    expect(rows.map((row) => row[0])).toEqual([1n, 3n, 7n, 2n, 4611686018427387904n].sort((left, right) => (left < right ? -1 : 1)));
    expect(typeof rows[0]![0]).toBe("bigint");
  });

  it("실수는 수로, 글자·BLOB·NULL은 그대로 돌려준다", async () => {
    const database = await open();
    const rows = await database.select({ table: "T", columns: [{ name: "name" }, { name: "data" }, { name: "ratio" }], where: { column: "id", in: [1, 3] }, orderBy: "id", limit: 10 });

    expect(rows[0]![0]).toBe("가나다라마바사");
    expect(Array.from(rows[0]![1] as Uint8Array)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(rows[0]![2]).toBe(0.5);
    expect(rows[1]).toEqual([null, null, null]);
  });

  it("limit 열은 BLOB은 앞의 limit바이트, TEXT는 앞의 limit × 4바이트로 자르고 숫자·NULL은 그대로 둔다", async () => {
    const database = await open();
    const rows = await database.select({ table: "T", columns: [{ name: "name", limit: 3 }, { name: "data", limit: 4 }, { name: "ratio", limit: 2 }], where: { column: "id", in: [1, 2, 3] }, orderBy: "id", limit: 10 });

    // 한글은 글자마다 3바이트라 12바이트에 넉 자가 든다.
    expect(rows[0]![0]).toBe("가나다라");
    expect(Array.from(rows[0]![1] as Uint8Array)).toEqual([1, 2, 3, 4]);
    expect(rows[0]![2]).toBe(0.5);
    // 짧은 값은 그대로다.
    expect(rows[1]![0]).toBe("ab");
    expect(Array.from(rows[1]![1] as Uint8Array)).toEqual([9]);
    expect(rows[2]).toEqual([null, null, null]);
  });

  it("limit 열에 든 숫자 셀은 글자로 바뀌지 않고 그대로 돌려준다(BLOB 열에 정수가 든 경우)", async () => {
    const database = await open();
    const rows = await database.select({ table: "T", columns: [{ name: "name", limit: 2 }, { name: "data", limit: 2 }], where: { column: "id", in: [7] }, limit: 10 });

    // TEXT는 limit × 4바이트로 자르므로 짧은 글자는 그대로 온다.
    expect(rows[0]).toEqual(["xyz", 67890n]);
  });

  it("limit 열의 빈 BLOB은 NULL이 아니라 빈 BLOB으로 돌려준다(빈 BLOB에 substr을 쓰면 NULL이 나오는 SQLite의 동작을 되돌린다)", async () => {
    const database = await open();
    const rows = await database.select({ table: "T", columns: [{ name: "data", limit: 4 }, { name: "data" }], where: { column: "id", in: [2 ** 62] }, limit: 10 });

    expect(rows[0]![0]).toBeInstanceOf(Uint8Array);
    expect((rows[0]![0] as Uint8Array).byteLength).toBe(0);
    expect((rows[0]![1] as Uint8Array).byteLength).toBe(0);
  });

  it("limit이 1 이상의 정수가 아니면 던진다", async () => {
    const database = await open();
    for (const limit of [0, -1, 1.5, Number.NaN]) {
      await expect(Promise.resolve().then(() => database.select({ table: "T", columns: [{ name: "name", limit }], limit: 1 }))).rejects.toThrow("limit은 1 이상의 정수여야 한다");
    }
  });

  it("TEXT는 글자로 세지 않고 바이트로 자르므로, 잘못된 UTF-8도 셀 전체를 옮기지 않고 NUL이 든 글자도 첫 NUL에서 끊지 않는다", async () => {
    // SQLite는 첫 바이트 0xC0 뒤의 이어짐 바이트(0x80) 1,000개를 한 글자로 센다. 글자로 자르면 1,001바이트가 다 온다.
    const invalid = `CAST(x'C0${"80".repeat(1000)}' AS TEXT)`;
    const database = await open(
      databaseWith((setup) => {
        setup.exec(`INSERT INTO T VALUES (8, ${invalid}, NULL, NULL)`);
        setup.exec("INSERT INTO T VALUES (9, '😀😀😀😀', NULL, NULL)");
        setup.exec("INSERT INTO T VALUES (10, '', NULL, NULL)");
        // TEXT에 쓴 substr은 첫 NUL에서 멈춘다(SQLite).
        setup.exec("INSERT INTO T VALUES (11, CAST(x'610062006300' AS TEXT), NULL, NULL)");
        setup.exec("INSERT INTO T VALUES (12, '가나다', NULL, NULL)");
      }),
    );
    const rows = await database.select({ table: "T", columns: [{ name: "name", limit: 3 }], where: { column: "id", in: [8, 9, 10, 11] }, orderBy: "id", limit: 10 });

    // 12바이트까지만 와서 바이트마다 대체 문자가 된다.
    expect(rows[0]![0]).toBe("\ufffd".repeat(12));
    // 올바른 UTF-8은 글자마다 4바이트 이하라 limit 글자가 늘 든다. 빈 글자는 빈 글자 그대로다.
    expect(rows[1]![0]).toBe("😀😀😀");
    expect(rows[2]![0]).toBe("");
    expect(rows[3]![0]).toBe("a\u0000b\u0000c\u0000");
    // 잘린 끝의 불완전한 글자는 대체 문자가 된다(가나다는 9바이트, limit 2는 8바이트).
    const cut = await database.select({ table: "T", columns: [{ name: "name", limit: 2 }], where: { column: "id", in: [12] }, limit: 10 });
    expect(cut[0]![0]).toBe("가나\ufffd");
  });

  it("textLimit은 TEXT 셀에만 limit 대신 쓰고, 0이면 TEXT 내용 없이 빈 글자를 돌려준다", async () => {
    const database = await open();
    const columns = [
      { name: "name", limit: 4, textLimit: 0 },
      { name: "data", limit: 4, textLimit: 0 },
      { name: "ratio", limit: 4, textLimit: 0 },
      { name: "name", limit: 1, textLimit: 3 },
    ];
    const rows = await database.select({ table: "T", columns, where: { column: "id", in: [1, 3, 7] }, orderBy: "id", limit: 10 });

    expect(rows[0]![0]).toBe("");
    expect(Array.from(rows[0]![1] as Uint8Array)).toEqual([1, 2, 3, 4]);
    expect(rows[0]![2]).toBe(0.5);
    expect(rows[0]![3]).toBe("가나다라");
    expect(rows[1]).toEqual([null, null, null, null]);
    // BLOB 열에 든 정수는 그대로다.
    expect(rows[2]![1]).toBe(67890n);
  });

  it("textLimit이 0 이상의 정수가 아니거나 limit 없이 오면 던진다", async () => {
    const database = await open();
    for (const textLimit of [-1, 1.5, Number.NaN]) {
      await expect(Promise.resolve().then(() => database.select({ table: "T", columns: [{ name: "name", limit: 1, textLimit }], limit: 1 }))).rejects.toThrow(
        "textLimit은 0 이상의 정수여야 한다",
      );
    }
    await expect(Promise.resolve().then(() => database.select({ table: "T", columns: [{ name: "name", textLimit: 1 }], limit: 1 }))).rejects.toThrow("textLimit은 limit과 함께만 쓴다");
  });

  it("present·length 모드와 where·distinct·orderBy·limit을 처리한다(length는 바이트 길이)", async () => {
    const database = await open();
    const modes = await database.select({
      table: "T",
      columns: [{ name: "data", mode: "present" }, { name: "name", mode: "length" }, { name: "data", mode: "length" }],
      where: { column: "id", in: [1, 2, 3] },
      orderBy: "id",
      limit: 10,
    });
    // '가나다라마바사'는 7글자, UTF-8로 21바이트다.
    expect(modes).toEqual([[1n, 21n, 6n], [1n, 2n, 1n], [0n, null, null]]);

    const limited = await database.select({ table: "T", columns: [{ name: "id" }], orderBy: "id", limit: 2 });
    expect(limited.map((row) => row[0])).toEqual([1n, 2n]);
    const distinct = await database.select({ table: "T", columns: [{ name: "ratio", mode: "present" }], distinct: true, orderBy: "ratio", limit: 10 });
    expect(distinct.map((row) => row[0]).sort()).toEqual([0n, 1n]);
  });

  it("length 모드는 TEXT도 바이트로 센다: 첫 NUL에서 멈추지 않고, 잘못된 UTF-8의 이어짐 바이트도 하나씩 센다", async () => {
    const database = await open(
      databaseWith((setup) => {
        // `length()`는 앞의 둘을 0과 1로 센다.
        setup.exec("INSERT INTO T VALUES (8, CAST(x'00616263' AS TEXT), x'', NULL)");
        setup.exec(`INSERT INTO T VALUES (9, CAST(x'C0${"80".repeat(9)}' AS TEXT), NULL, NULL)`);
        setup.exec("INSERT INTO T VALUES (10, '', x'00', NULL)");
      }),
    );
    const rows = await database.select({ table: "T", columns: [{ name: "name", mode: "length" }, { name: "data", mode: "length" }], where: { column: "id", in: [8, 9, 10] }, orderBy: "id", limit: 10 });

    expect(rows).toEqual([[4n, 0n], [10n, null], [0n, 1n]]);
  });

  it("식별자가 올바르지 않으면 던진다", async () => {
    const database = await open();

    expect(() => database.select({ table: 'T"; DROP TABLE T; --', columns: [{ name: "id" }], limit: 1 })).toThrow("허용하지 않는 식별자");
    expect(() => database.select({ table: "T", columns: [{ name: "id) FROM T; --" }], limit: 1 })).toThrow("허용하지 않는 식별자");
    expect(() => database.tableColumns("1T")).toThrow("허용하지 않는 식별자");
  });

  it("뷰는 표로 보지 않는다: tableColumns는 null이고 select는 던지며 뷰의 질의는 실행하지 않는다", async () => {
    const database = await open(
      databaseWith((builder) => {
        // 끝나지 않는 재귀 뷰: 질의를 실행하면 이 시험이 시간 초과로 실패한다.
        builder.exec("CREATE VIEW Heavy AS WITH RECURSIVE c(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM c) SELECT n FROM c");
        builder.exec("CREATE VIEW Plain AS SELECT id FROM T");
      }),
    );

    expect(await database.tableColumns("Heavy")).toBeNull();
    expect(await database.tableColumns("Plain")).toBeNull();
    expect(() => database.select({ table: "Heavy", columns: [{ name: "n" }], limit: 1 })).toThrow("일반 표가 아니라서 읽지 않는다");
    expect(await database.tableColumns("T")).toEqual(["id", "name", "data", "ratio"]);
  });

  it.skipIf(!FTS5_AVAILABLE)("가상 표는 표로 보지 않는다(정의 글자에 주석을 끼워 넣어도 CREATE TABLE로 시작하지 않으면 표가 아니다)", async () => {
    const database = await open(
      databaseWith((builder) => {
        builder.exec("CREATE VIRTUAL TABLE Notes USING fts5(body)");
        builder.exec("CREATE VIRTUAL TABLE Hidden USING fts5(body)");
        builder.exec("PRAGMA writable_schema = ON");
        builder.exec("UPDATE sqlite_master SET sql = 'CREATE/**/VIRTUAL/**/TABLE Hidden USING fts5(body)' WHERE name = 'Hidden'");
      }),
    );

    expect(await database.tableColumns("Notes")).toBeNull();
    expect(await database.tableColumns("Hidden")).toBeNull();
    expect(() => database.select({ table: "Notes", columns: [{ name: "body" }], limit: 1 })).toThrow("일반 표가 아니라서 읽지 않는다");
  });

  it("openUntrustedReadOnly는 읽기 전용으로 열고 trusted_schema를 끈다(Node 22의 기본값은 켜짐)", () => {
    const directory = mkdtempSync(join(tmpdir(), "clip-reader-test-"));
    try {
      const path = join(directory, "sample.sqlite");
      writeFileSync(path, sampleDatabase());
      const database = openUntrustedReadOnly(path);
      try {
        expect(database.prepare("PRAGMA trusted_schema").get()).toEqual({ trusted_schema: 0 });
        expect(() => database.exec("CREATE TABLE Extra (x)")).toThrow(/readonly/iu);
      } finally {
        database.close();
      }
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it("소문자로 만든 일반 표도 표이고 이름은 ASCII 대소문자만 무시한다", async () => {
    const database = await open(databaseWith((builder) => builder.exec("create table lower_t (x INTEGER)")));

    expect(await database.tableColumns("lower_t")).toEqual(["x"]);
    expect(await database.tableColumns("LOWER_T")).toEqual(["x"]);
    expect(await database.select({ table: "Lower_T", columns: [{ name: "x" }], limit: 1 })).toEqual([]);
  });

  it("close는 임시 파일을 지운다(이 시험의 임시 루트만 센다)", async () => {
    expect(leftoverDirectories()).toEqual([]);
    const database = await privateOpener(sampleDatabase(), {});
    expect(leftoverDirectories()).toHaveLength(1);
    await database.close();

    expect(leftoverDirectories()).toEqual([]);
  });

  it("열다가 실패하면 임시 파일을 남기지 않고 던진다", () => {
    expect(() => privateOpener(5 as never, {})).toThrow();
    expect(leftoverDirectories()).toEqual([]);
  });

  it("호출을 기록하고 지정한 조회에서 오류를 던지며 열기 오류와 행 변환도 시험용으로 지원한다", async () => {
    const log = { selects: [] as never[], tableColumnCalls: 0, closed: false };
    const failure = new Error("조회 실패");
    const opener = createNodeSqliteOpener({ log, failSelectAt: { call: 1, error: failure }, transformRows: (_request, rows) => rows.slice(0, 1) });
    const database = await opener(sampleDatabase(), {});
    opened.push(database);

    await database.tableColumns("T");
    expect(log.tableColumnCalls).toBe(1);
    expect(await database.select({ table: "T", columns: [{ name: "id" }], limit: 10 })).toHaveLength(1);
    expect(() => database.select({ table: "T", columns: [{ name: "id" }], limit: 10 })).toThrow(failure);
    expect(log.selects).toHaveLength(2);
    expect(() => createNodeSqliteOpener({ failOpen: new Error("열기 실패") })(sampleDatabase(), {})).toThrow("열기 실패");
  });
});

describe("openUntrustedInMemory", () => {
  it.runIf(HAS_DESERIALIZE)("임시 파일 없이 열고 쓰기를 막으며 trusted_schema를 끄고, 원본 바이트를 나중에 바꿔도 영향이 없다", () => {
    const bytes = sampleDatabase();
    const database = openUntrustedInMemory(bytes);
    if (database === null) throw new Error("deserialize가 있는데 null을 돌려줬다");
    try {
      bytes.fill(0);
      expect(database.prepare("SELECT count(*) AS n FROM T").get()).toEqual({ n: 5 });
      expect(database.prepare("PRAGMA trusted_schema").get()).toEqual({ trusted_schema: 0 });
      expect(() => database.exec("INSERT INTO T (id) VALUES (99)")).toThrow(/readonly/iu);
      expect(() => database.exec("CREATE TABLE Extra (x)")).toThrow(/readonly/iu);
    } finally {
      database.close();
    }
  });

  it.runIf(HAS_DESERIALIZE)("빈 바이트는 빈 DB로 열고, 손상된 바이트는 여는 데는 성공하고 첫 질의에서 던진다", () => {
    const empty = openUntrustedInMemory(new Uint8Array(0));
    if (empty === null) throw new Error("deserialize가 있는데 null을 돌려줬다");
    try {
      expect(empty.prepare("SELECT count(*) AS n FROM sqlite_master").get()).toEqual({ n: 0 });
    } finally {
      empty.close();
    }
    const oneByte = openUntrustedInMemory(Uint8Array.of(1));
    if (oneByte === null) throw new Error("deserialize가 있는데 null을 돌려줬다");
    try {
      expect(() => oneByte.prepare("SELECT count(*) AS n FROM sqlite_master").get()).toThrow(/not a database/iu);
    } finally {
      oneByte.close();
    }
    const garbage = openUntrustedInMemory(new Uint8Array(4096).fill(7));
    if (garbage === null) throw new Error("deserialize가 있는데 null을 돌려줬다");
    try {
      expect(() => garbage.prepare("SELECT count(*) AS n FROM sqlite_master").get()).toThrow(/not a database/iu);
    } finally {
      garbage.close();
    }
  });

  it.runIf(HAS_DESERIALIZE)("WAL 모드 머리(바이트 19가 2인 것 포함)도 사본을 고쳐 열고 원본 바이트는 바꾸지 않는다", () => {
    const directory = mkdtempSync(join(tmpdir(), "clip-reader-test-"));
    let bytes: Uint8Array;
    try {
      const path = join(directory, "wal.sqlite");
      const writer = new DatabaseSync(path);
      writer.exec("PRAGMA journal_mode = WAL");
      writer.exec("CREATE TABLE T (id INTEGER)");
      writer.exec("INSERT INTO T VALUES (1), (2)");
      writer.exec("PRAGMA wal_checkpoint(TRUNCATE)");
      writer.close();
      bytes = new Uint8Array(readFileSync(path));
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
    expect([bytes[18], bytes[19]]).toEqual([2, 2]);
    const readOnlyWal = bytes.slice();
    readOnlyWal[18] = 1;
    for (const input of [bytes, readOnlyWal]) {
      const before = [input[18], input[19]];
      const database = openUntrustedInMemory(input);
      if (database === null) throw new Error("deserialize가 있는데 null을 돌려줬다");
      try {
        expect(database.prepare("SELECT count(*) AS n FROM T").get()).toEqual({ n: 2 });
        expect(() => database.exec("INSERT INTO T VALUES (3)")).toThrow(/readonly/iu);
      } finally {
        database.close();
      }
      expect([input[18], input[19]]).toEqual(before);
    }

    // readFileSync가 돌려주는 Buffer를 그대로 넘겨도 원본은 바뀌지 않는다(Buffer#slice는 같은 메모리를 가리키는 보기라서 쓰지 않는다).
    const buffer = Buffer.from(bytes);
    const fromBuffer = openUntrustedInMemory(buffer);
    if (fromBuffer === null) throw new Error("deserialize가 있는데 null을 돌려줬다");
    try {
      expect(fromBuffer.prepare("SELECT count(*) AS n FROM T").get()).toEqual({ n: 2 });
    } finally {
      fromBuffer.close();
    }
    expect([buffer[18], buffer[19]]).toEqual([2, 2]);

    // 2가 아닌 읽기 판(3)은 고치지 않아, 파일로 열 때처럼 첫 질의에서 거부한다.
    const futureRead = bytes.slice();
    futureRead[19] = 3;
    const future = openUntrustedInMemory(futureRead);
    if (future === null) throw new Error("deserialize가 있는데 null을 돌려줬다");
    try {
      expect(() => future.prepare("SELECT count(*) AS n FROM T").get()).toThrow(/not a database/iu);
    } finally {
      future.close();
    }
  });

  it.runIf(!HAS_DESERIALIZE)("deserialize가 없는 Node에서는 null을 돌려준다(호출자는 파일로 연다)", () => {
    expect(openUntrustedInMemory(sampleDatabase())).toBeNull();
  });
});
