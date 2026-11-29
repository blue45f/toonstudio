import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  encodeClipContainer,
  encodeClipExternalChunkPayload,
  encodeClipHeadPayload,
  planClipContainerLayout,
} from "../packages/studio-format-gateway/src/chunked-sqlite-container";

import {
  describeChunkedContainer,
  readSqliteSchemaWithNodeSqlite,
  runInspectCli,
  type CliDeps,
} from "./inspect-chunked-container.mts";

/** `DatabaseSync#deserialize`(Node 24.16 이상)가 있으면 검사 도구는 DB를 메모리에서 연다. */
const HAS_DESERIALIZE = "deserialize" in DatabaseSync.prototype;
const SENTINEL = "SENTINEL-LAYER-NAME-DO-NOT-PRINT";
const EXTERNAL_ID = `extrnlid${"0".repeat(32)}`;

/** 실제 SQLite 파일을 임시로 만들어 바이트를 읽는다(`serialize`가 없는 Node 22에서도 동작한다). */
function buildSqliteBytes(): Uint8Array {
  const directory = mkdtempSync(join(tmpdir(), "inspect-container-test-"));
  try {
    const path = join(directory, "document.sqlite");
    const database = new DatabaseSync(path);
    database.exec(
      "CREATE TABLE Layer (MainId INTEGER PRIMARY KEY, LayerName TEXT, LayerOpacity INTEGER)",
    );
    database.exec('CREATE TABLE "Odd""Name" (payload BLOB)');
    const insert = database.prepare("INSERT INTO Layer (LayerName, LayerOpacity) VALUES (?, ?)");
    insert.run(SENTINEL, 256);
    insert.run("two", 128);
    database.close();
    return new Uint8Array(readFileSync(path));
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

function buildContainer(): Uint8Array {
  const exta = encodeClipExternalChunkPayload({ externalId: EXTERNAL_ID, data: Uint8Array.from([1, 2, 3]) });
  const sqlite = buildSqliteBytes();
  const layout = planClipContainerLayout([40, exta.byteLength, sqlite.byteLength, 0]);
  return encodeClipContainer({
    chunks: [
      { label: "Head", payload: encodeClipHeadPayload({ sqliteChunkOffset: layout.headerOffsets[2]!, fileId: Uint8Array.from({ length: 16 }, (_, index) => index + 1) }) },
      { label: "CHNKExta", payload: exta },
      { label: "SQLi", payload: sqlite },
      { label: "Foot", payload: new Uint8Array(0) },
    ],
  });
}

function makeCli(files: Record<string, Uint8Array>, schemaCalls?: { count: number }) {
  const out: string[] = [];
  const err: string[] = [];
  const deps: CliDeps = {
    readFile: (path) => {
      const bytes = files[path];
      if (bytes === undefined) throw new Error(`ENOENT: no such file, open '${path}'`);
      return bytes;
    },
    stdout: (text) => out.push(text),
    stderr: (text) => err.push(text),
    readSqliteSchema: (databaseBytes) => {
      if (schemaCalls !== undefined) schemaCalls.count += 1;
      return readSqliteSchemaWithNodeSqlite(databaseBytes);
    },
  };
  return { deps, out, err };
}

describe("청크형 SQLite 컨테이너 구조 검사", () => {
  it("구조를 요약하되 행 내용은 담지 않는다", () => {
    const bytes = buildContainer();
    const report = describeChunkedContainer(bytes, { readSqliteSchema: readSqliteSchemaWithNodeSqlite });

    expect(report.kind).toBe("csfchunk");
    expect(report.headerLayout).toBe("length-then-offset");
    expect(report.truncated).toBe(false);
    expect(report.issues).toEqual([]);
    expect(report.head).toMatchObject({ version: 256, fileIdLength: 16 });
    expect(report.head?.sqliteChunkOffset).toBeGreaterThan(0);
    expect(report.chunkTypeCounts).toEqual({ Head: 1, Exta: 1, SQLi: 1, Foot: 1 });
    expect(report.externalBlocks).toMatchObject({
      total: 1,
      parsed: 1,
      unparsed: 0,
      dataBytes: 3,
      externalIdLengths: [EXTERNAL_ID.length],
    });
    expect(report.sha256).toBe(createHash("sha256").update(bytes).digest("hex"));

    const tables = report.sqlite?.schema?.tables ?? [];
    expect(tables.map((table) => table.name)).toEqual(["Layer", 'Odd"Name']);
    expect(tables[0]).toMatchObject({ rowCount: 2 });
    expect(tables[0]?.columns.map((column) => column.name)).toEqual([
      "MainId",
      "LayerName",
      "LayerOpacity",
    ]);
    // 따옴표가 든 식별자도 안전하게 인용되어 세어진다.
    expect(tables[1]).toMatchObject({ rowCount: 0 });

    expect(JSON.stringify(report)).not.toContain(SENTINEL);
  });

  it("스키마 판독기를 주입하지 않으면 SQLite 헤더 판정만 한다", () => {
    const report = describeChunkedContainer(buildContainer());

    expect(report.sqlite?.container).toBe("sqlite3");
    expect(report.sqlite?.schema).toBeUndefined();
    expect(report.sqlite?.schemaError).toBeUndefined();
  });

  it("SQLite 페이로드가 손상됐으면 예외 대신 schemaError로 보고한다", () => {
    const corrupt = new Uint8Array(200);
    corrupt.set(new TextEncoder().encode("SQLite format 3\0"), 0);
    const container = encodeClipContainer({
      chunks: [
        { label: "SQLi", payload: corrupt },
        { label: "Foot", payload: new Uint8Array(0) },
      ],
    });

    const report = describeChunkedContainer(container, {
      readSqliteSchema: readSqliteSchemaWithNodeSqlite,
    });

    expect(report.sqlite?.schema).toBeUndefined();
    expect(report.sqlite?.schemaError).toEqual(expect.any(String));
  });

  it("CLI는 JSON 보고서에 파일명만 쓰고 경로와 행 내용을 출력하지 않는다", () => {
    const path = "/private/home/user/Drawing.clip";
    const { deps, out, err } = makeCli({ [path]: buildContainer() });

    const code = runInspectCli(["--json", path], deps);

    expect(code).toBe(0);
    expect(err).toEqual([]);
    const text = out.join("");
    const parsed = JSON.parse(text) as Array<{ file: string; report: { kind: string } }>;
    expect(parsed).toHaveLength(1);
    expect(parsed[0]?.file).toBe("Drawing.clip");
    expect(parsed[0]?.report.kind).toBe("csfchunk");
    expect(text).not.toContain("/private/home/user");
    expect(text).not.toContain(SENTINEL);
  });

  it("CLI 텍스트 출력은 가설 검증에 필요한 구조를 담고 행 내용은 담지 않는다", () => {
    const path = "sample.clip";
    const { deps, out } = makeCli({ [path]: buildContainer() });

    const code = runInspectCli([path], deps);

    expect(code).toBe(0);
    const text = out.join("");
    expect(text).toContain("headerLayout=length-then-offset");
    expect(text).toMatch(/head: version=256 sqliteChunkOffset=\d+ fileIdLength=16/);
    expect(text).toContain("chunks: Head×1 Exta×1 SQLi×1 Foot×1");
    expect(text).toContain("table Layer (2 rows): MainId INTEGER, LayerName TEXT, LayerOpacity INTEGER");
    expect(text).toContain("issues: (없음)");
    expect(text).not.toContain(SENTINEL);
  });

  it("--no-sqlite는 스키마 판독기를 호출하지 않는다", () => {
    const calls = { count: 0 };
    const { deps, out } = makeCli({ "a.clip": buildContainer() }, calls);

    const code = runInspectCli(["--no-sqlite", "a.clip"], deps);

    expect(code).toBe(0);
    expect(calls.count).toBe(0);
    expect(out.join("")).toContain("sqlite: container=sqlite3");
    expect(out.join("")).not.toContain("table Layer");
  });

  it("사용법 오류는 종료 코드 2를 돌려준다", () => {
    const noFiles = makeCli({});
    expect(runInspectCli([], noFiles.deps)).toBe(2);
    expect(noFiles.err.join("")).toContain("사용법");

    const unknownOption = makeCli({});
    expect(runInspectCli(["--bogus", "a.clip"], unknownOption.deps)).toBe(2);
    expect(unknownOption.err.join("")).toContain("알 수 없는 옵션");
  });

  it("읽을 수 없는 파일이 있어도 나머지는 검사하고 종료 코드 1을 돌려준다", () => {
    const { deps, out, err } = makeCli({ "ok.clip": buildContainer() });

    const code = runInspectCli(["missing.clip", "ok.clip"], deps);

    expect(code).toBe(1);
    expect(err.join("")).toContain("missing.clip: 읽기 실패");
    expect(out.join("")).toContain("== ok.clip");
  });

  it("스키마를 읽다 난 오류 문구는 200자까지 그대로, 넘으면 200자에서 자르고 말줄임표를 붙인다(경계)", () => {
    for (const [length, expected] of [[200, "x".repeat(200)], [201, `${"x".repeat(200)}…`]] as const) {
      const report = describeChunkedContainer(buildContainer(), {
        readSqliteSchema: () => {
          throw new Error("x".repeat(length));
        },
      });
      expect(report.sqlite?.schemaError).toBe(expected);
    }
  });

  it("표 목록은 이름순이고 색인·뷰·sqlite_로 시작하는 내부 표는 담지 않는다", () => {
    const directory = mkdtempSync(join(tmpdir(), "inspect-container-test-"));
    try {
      const path = join(directory, "order.sqlite");
      const database = new DatabaseSync(path);
      database.exec("CREATE TABLE Zeta (a INTEGER)");
      database.exec("CREATE TABLE Alpha (a INTEGER)");
      database.exec("CREATE TABLE Mid (a INTEGER)");
      database.exec("CREATE TABLE Auto (id INTEGER PRIMARY KEY AUTOINCREMENT)");
      database.exec("INSERT INTO Auto DEFAULT VALUES");
      database.exec("CREATE INDEX ZetaIndex ON Zeta (a)");
      database.exec("CREATE VIEW AView AS SELECT a FROM Alpha");
      database.close();
      const schema = readSqliteSchemaWithNodeSqlite(new Uint8Array(readFileSync(path)));

      expect(schema.tables.map((table) => table.name)).toEqual(["Alpha", "Auto", "Mid", "Zeta"]);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it("명령줄에서 직접 실행하면 동작하고, 다른 모듈이 가져오기만 하면 아무것도 출력하지 않는다", () => {
    const script = fileURLToPath(new URL("./inspect-chunked-container.mts", import.meta.url));
    const run = spawnSync(process.execPath, ["--import", "tsx", script, "--help"], { encoding: "utf8" });
    expect(run.status).toBe(0);
    expect(run.stdout).toContain("사용법: pnpm exec tsx scripts/inspect-chunked-container.mts");

    const imported = spawnSync(process.execPath, ["--import", "tsx", "--input-type=module", "-e", `await import(${JSON.stringify(script)});`], { encoding: "utf8" });
    expect(imported.status).toBe(0);
    expect(imported.stdout).toBe("");
    expect(imported.stderr.replace(/^\(node:\d+\) ExperimentalWarning.*\n(?:\(Use `node --trace-warnings.*\n)?/gmu, "")).toBe("");
  });

  it("-로 시작하는 알 수 없는 인자는 사용법 오류(2)이고, -- 뒤의 인자는 모두 파일로 본다", () => {
    for (const typo of ["-json", "-x", "--nope"]) {
      const { deps, err } = makeCli({});
      expect(runInspectCli([typo, "a.clip"], deps)).toBe(2);
      expect(err.join("")).toContain(`알 수 없는 옵션: ${typo}`);
    }
    const { deps, out, err } = makeCli({ "-odd.clip": buildContainer() });
    expect(runInspectCli(["--", "-odd.clip"], deps)).toBe(0);
    expect(err).toEqual([]);
    expect(out.join("")).toContain("== -odd.clip");
  });

  it("읽기 실패는 경로 없이 오류 코드로만 알린다", () => {
    const { deps, err } = makeCli({});
    const failing: CliDeps = {
      ...deps,
      readFile: (path) => {
        throw Object.assign(new Error(`ENOENT: no such file or directory, open '${path}'`), { code: "ENOENT" });
      },
    };

    expect(runInspectCli(["/home/someone/비밀/sample.clip"], failing)).toBe(1);
    expect(err.join("")).toBe("sample.clip: 읽기 실패(ENOENT): 파일이 없다. 경로와 권한을 확인한 뒤 다시 실행하라\n");
  });

  it("파일 하나에서 예상 밖 예외가 나도 다른 파일은 검사하고, 예외 이름만 알리며 종료 코드는 가장 큰 4다", () => {
    const { deps, out, err } = makeCli({ "ok.clip": buildContainer() });
    const hostile = new Proxy(new Uint8Array(8), {
      get() {
        throw new TypeError("파일 속 비밀 \u001b[31m");
      },
    });
    const withHostile: CliDeps = { ...deps, readFile: (path) => (path === "odd.clip" ? hostile : deps.readFile(path)) };

    expect(runInspectCli(["odd.clip", "missing.clip", "ok.clip"], withHostile)).toBe(4);
    expect(err.join("")).toContain("odd.clip: 예상 밖 오류(TypeError)");
    expect(err.join("")).not.toContain("비밀");
    expect(out.join("")).toContain("== ok.clip");
  });

  it("파일명·표·열 이름의 제어 문자는 이스케이프하고, 가상 표는 열과 행 수를 읽지 않으며, sqlite_로 시작하지 않는 표는 빠뜨리지 않는다", () => {
    const directory = mkdtempSync(join(tmpdir(), "inspect-container-test-"));
    try {
      const path = join(directory, "odd.sqlite");
      const database = new DatabaseSync(path);
      database.exec('CREATE TABLE "evil\u001b[2Jtable" ("col\u0007umn" TEXT)');
      database.exec("CREATE TABLE sqliteXdata (a INTEGER)");
      let virtualCreated = true;
      try {
        database.exec("CREATE VIRTUAL TABLE Notes USING fts5(body)");
      } catch {
        virtualCreated = false;
      }
      database.close();
      const schema = readSqliteSchemaWithNodeSqlite(new Uint8Array(readFileSync(path)));
      const names = schema.tables.map((table) => table.name);

      expect(names).toContain("evil\\u001b[2Jtable");
      expect(names).toContain("sqliteXdata");
      expect(schema.tables.find((table) => table.name === "evil\\u001b[2Jtable")?.columns).toEqual([{ name: "col\\u0007umn", type: "TEXT" }]);
      const printed = schema.tables.flatMap((table) => [table.name, ...table.columns.map((column) => column.name)]).join("");
      expect([...printed].some((character) => character.charCodeAt(0) < 0x20)).toBe(false);
      if (virtualCreated) {
        expect(schema.tables.find((table) => table.name === "Notes")).toEqual({ name: "Notes", columns: [], rowCount: null, error: "가상 테이블이라 열과 행 수를 읽지 않는다" });
      }
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it.runIf(HAS_DESERIALIZE)("메모리에서 열 수 있으면 임시 파일을 만들지 않는다: 임시 폴더가 없어도 읽고, 파일 경로는 그때 실패한다", () => {
    const bytes = buildSqliteBytes();
    withTemporaryDirectoryEnv((root) => {
      process.env.TMPDIR = join(root, "missing");
      expect(readSqliteSchemaWithNodeSqlite(bytes).tables.map((table) => table.name)).toEqual(["Layer", 'Odd"Name']);
      expect(() => readSqliteSchemaWithNodeSqlite(bytes, { allowInMemory: false })).toThrow(/ENOENT/u);
    });
  });

  it("메모리에서 연 요약과 임시 파일로 연 요약이 같고, 임시 파일 경로는 끝나면 복사본을 지운다", () => {
    const bytes = buildSqliteBytes();
    withTemporaryDirectoryEnv((root) => {
      const fromFile = readSqliteSchemaWithNodeSqlite(bytes, { allowInMemory: false });
      expect(readdirSync(root)).toEqual([]);
      expect(readSqliteSchemaWithNodeSqlite(bytes)).toEqual(fromFile);
      expect(fromFile.tables.find((table) => table.name === "Layer")).toEqual({
        name: "Layer",
        columns: [
          { name: "MainId", type: "INTEGER" },
          { name: "LayerName", type: "TEXT" },
          { name: "LayerOpacity", type: "INTEGER" },
        ],
        rowCount: 2,
      });
    });
  });

  it("빈 DB 바이트는 두 경로 모두 표가 없는 요약이다", () => {
    expect(readSqliteSchemaWithNodeSqlite(new Uint8Array(0))).toEqual({ tables: [], tablesOmitted: false });
    expect(readSqliteSchemaWithNodeSqlite(new Uint8Array(0), { allowInMemory: false })).toEqual({ tables: [], tablesOmitted: false });
  });
});

/** `os.tmpdir()`가 보는 `TMPDIR`을 이 시험만의 빈 디렉터리로 잠시 바꾼다. 끝나면 되돌리고 디렉터리를 지운다. */
function withTemporaryDirectoryEnv(run: (root: string) => void): void {
  const root = mkdtempSync(join(tmpdir(), "inspect-container-tmp-"));
  const previous = process.env.TMPDIR;
  process.env.TMPDIR = root;
  try {
    run(root);
  } finally {
    if (previous === undefined) delete process.env.TMPDIR;
    else process.env.TMPDIR = previous;
    rmSync(root, { recursive: true, force: true });
  }
}
