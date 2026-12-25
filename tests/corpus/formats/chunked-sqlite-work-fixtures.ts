/// <reference types="node" />
/** 시험용 `.cmc` 작품 파일을 만든다. 표와 열의 이름은 제3자 명세(S1 07장)를 따르고, 값은 시험이 정한다. */

import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import type { FixtureSqlValue } from "./chunked-sqlite-document-fixtures";

type FixtureRow = Readonly<Record<string, FixtureSqlValue>>;

export interface FixtureWorkSpec {
  /** `null`이면 표를 만들지 않는다. */
  readonly project?: FixtureRow | null;
  /** `null`이면 표를 만들지 않는다. */
  readonly nodes?: readonly FixtureRow[] | null;
  readonly omitNodeColumns?: readonly string[];
}

const NODE_COLUMNS = ["MainId", "Type", "NextIndex", "FirstChildIndex", "SelectedIndex", "PageFlag", "LinkPath"] as const;

const quote = (name: string): string => `"${name.replaceAll('"', '""')}"`;

function insert(database: DatabaseSync, table: string, columns: readonly string[], rows: readonly FixtureRow[]): void {
  database.exec(`CREATE TABLE ${quote(table)} (_PW_ID INTEGER PRIMARY KEY AUTOINCREMENT, ${columns.map(quote).join(", ")})`);
  const statement = database.prepare(`INSERT INTO ${quote(table)} (${columns.map(quote).join(", ")}) VALUES (${columns.map(() => "?").join(", ")})`);
  for (const row of rows) statement.run(...columns.map((name) => row[name] ?? null));
}

/** 뿌리 하나와 차례로 이어진 쪽들. `pages`의 값은 그 쪽의 열을 덮는다. */
export function fixtureWorkNodes(pages: readonly FixtureRow[]): readonly FixtureRow[] {
  return [
    { MainId: 1, Type: 0, NextIndex: 0, FirstChildIndex: pages.length === 0 ? 0 : 2, SelectedIndex: 2, PageFlag: 0 },
    ...pages.map((page, index) => ({
      MainId: index + 2,
      Type: 2,
      NextIndex: index + 1 < pages.length ? index + 3 : 0,
      FirstChildIndex: 0,
      SelectedIndex: 0,
      PageFlag: 0,
      LinkPath: `.:page${String(index + 1).padStart(4, "0")}.clip`,
      ...page,
    })),
  ];
}

export function buildClipWork({ project = { ProjectRootCanvasNode: 1 }, nodes = [], omitNodeColumns = [] }: FixtureWorkSpec): Uint8Array {
  const directory = mkdtempSync(join(tmpdir(), "clip-work-fixture-"));
  const filePath = join(directory, "work.cmc");
  try {
    const database = new DatabaseSync(filePath);
    try {
      // 곧 지울 파일이라 디스크에 내려쓰기를 기다리지 않는다. 적히는 바이트는 그대로다.
      database.exec("PRAGMA journal_mode = MEMORY; PRAGMA synchronous = OFF;");
      if (project !== null) insert(database, "Project", Object.keys(project), [project]);
      if (nodes !== null) insert(database, "CanvasNode", NODE_COLUMNS.filter((name) => !omitNodeColumns.includes(name)), nodes);
    } finally {
      database.close();
    }
    return new Uint8Array(readFileSync(filePath));
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}
