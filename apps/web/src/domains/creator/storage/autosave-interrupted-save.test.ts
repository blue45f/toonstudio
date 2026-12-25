/** 저장이 도중에 끊기거나 저장하는 동안 편집이 이어질 때, 저장소에는 늘 온전한 원고가 남아야 한다. */
import { describe, expect, it, vi } from "vitest";

import { parseStudioAutosave, type StudioAutosavePayload } from "../studio-autosave";

import { encodeStudioAutosaveOpfsEnvelope } from "./autosave-opfs-envelope";
import { StudioAutosaveOpfsSession } from "./autosave-opfs-session";
import { createStudioAutosaveSqliteStore } from "./autosave-sqlite-store";
import {
  CHANGED,
  checkpointBytes,
  FIRST,
  image,
  KEY,
  memoryDatabase,
  memoryJournal,
  plainOpfsBytes,
  plainSqliteRow,
  plainText,
  RECOVERY_KEY,
  sameBytes,
  saved,
  SECOND,
} from "./autosave-written-bytes.test-fixture";

const TEXT = { id: "t", type: "text", text: "대사 😀 \"따옴표\"" };
const VERSIONS: readonly StudioAutosavePayload[] = [
  saved(0, [image("a", FIRST), TEXT]), saved(1, [image("a", CHANGED), TEXT]), saved(2, [image("a", CHANGED), image("b", SECOND), TEXT]), saved(3, [TEXT]),
];
/** 저장본에서 되살린 원고가 몇 번째 원고와 온전히 같은지. 어느 것과도 다르면 -1. */
const versionOf = (document: unknown): number =>
  VERSIONS.findIndex((payload) => JSON.stringify(parseStudioAutosave(plainText(payload))) === JSON.stringify(document));

describe("OPFS 저장이 끊겼을 때", () => {
  /** 둘째 저장의 `step` 번째 파일 작업에서 끊는다. 멈춘 탭은 그 뒤의 모든 작업도 하지 못한다. */
  async function interruptAt(step: number, tabStops: boolean) {
    let now = 1_800_000_000_000;
    const storage = memoryJournal(() => now);
    const open = (ownerId: string) => new StudioAutosaveOpfsSession({ autosaveKey: KEY, journal: storage.open(), ownerId, now: () => now });
    const session = open("editor");
    await session.write(VERSIONS[0]);
    let operations = 0;
    storage.beforeMutation = () => {
      operations += 1;
      if (operations === step || (tabStops && operations > step)) throw new Error("저장 공간을 쓸 수 없어요.");
    };
    const acknowledged = await session.write(VERSIONS[1]).then(() => true, () => false);
    storage.beforeMutation = () => undefined;

    // 다시 연 편집기는 끊긴 탭의 쓰기 임차가 끝난 뒤에 저장을 이어 간다.
    now += 60_000;
    const reopened = tabStops ? open("reopened") : session;
    const restored = await reopened.readLatest();
    const version = restored?.state === "snapshot" ? versionOf(restored.payload) : -1;
    expect([0, 1], `${step}번째 작업에서 끊긴 뒤`).toContain(version);
    if (acknowledged) expect(version).toBe(1);

    await reopened.write(VERSIONS[2]);
    expect(await reopened.readLatest()).toMatchObject({ state: "snapshot", savedAt: VERSIONS[2].savedAt });
    expect(sameBytes(checkpointBytes(storage.files), plainOpfsBytes(VERSIONS[2])), `${step}번째 작업에서 끊긴 뒤의 저장`).toBe(true);
    await reopened.dispose();
    return { operations, version };
  }

  it.each([["작업 하나만 실패하면", false], ["탭이 그대로 멈추면", true]])("%s 앞이나 새 저장본이 온전히 남고 이어서 저장된다", async (_name, tabStops) => {
    const versions: number[] = [];
    for (let step = 1; ; step += 1) {
      const { operations, version } = await interruptAt(step, tabStops);
      if (operations < step) break;
      versions.push(version);
    }
    // 본문·설명자·목록을 쓰는 동안은 앞 저장본이, 머리를 바꾼 뒤로는 새 저장본이 남는다.
    expect(versions.length).toBeGreaterThanOrEqual(4);
    expect(versions).toEqual(versions.toSorted((left, right) => left - right));
    expect(new Set(versions)).toEqual(new Set([0, 1]));
  });
});

it("첫 저장이 파일만 만들고 끊겨도 저장본이 없는 것으로 보고 이어서 저장한다", async () => {
  let now = 1_800_000_000_000;
  const storage = memoryJournal(() => now);
  const open = (ownerId: string) => new StudioAutosaveOpfsSession({ autosaveKey: KEY, journal: storage.open(), ownerId, now: () => now });
  let interruptions = 0;
  for (let step = 1; ; step += 1) {
    storage.files.clear();
    let operations = 0;
    storage.beforeMutation = (kind, path) => {
      operations += 1;
      if (operations < step) return;
      if (operations === step && kind === "write") storage.files.set(path, new Uint8Array(0));
      throw new Error("탭이 꺼졌다.");
    };
    const acknowledged = await open("editor").write(VERSIONS[0]).then(() => true, () => false);
    storage.beforeMutation = () => undefined;
    if (acknowledged) break;
    interruptions += 1;
    now += 60_000;
    const reopened = open("reopened");
    const restored = await reopened.readLatest();
    if (restored !== null) expect(restored.state === "snapshot" ? versionOf(restored.payload) : -1, `${step}번째 작업`).toBe(0);
    await reopened.write(VERSIONS[1]);
    expect(sameBytes(checkpointBytes(storage.files), plainOpfsBytes(VERSIONS[1])), `${step}번째 작업`).toBe(true);
    await reopened.dispose();
  }
  expect(interruptions).toBeGreaterThanOrEqual(4);
});

describe("SQLite 저장이 끊겼을 때", () => {
  type Failure = "기록하지 못함" | "기록했지만 응답을 잃음";
  /** 셋째 저장이 `key` 행을 쓸 때 끊는다. */
  async function interruptWrite(target: string, failure: Failure) {
    const database = memoryDatabase();
    let armed = false;
    const store = createStudioAutosaveSqliteStore({
      kvGet: database.kvGet,
      kvSet: async (namespace, key, value) => {
        const breaks = armed && key === target;
        if (!breaks || failure === "기록했지만 응답을 잃음") await database.kvSet(namespace, key, value);
        if (!breaks) return;
        armed = false;
        throw new Error("데이터베이스 응답이 끊겼어요.");
      },
    });
    await store.write(KEY, VERSIONS[0]);
    await store.write(KEY, VERSIONS[1]);
    armed = true;
    const acknowledged = await store.write(KEY, VERSIONS[2]).then(() => true, () => false);
    return { database, store, acknowledged };
  }

  it.each([
    [RECOVERY_KEY, "기록하지 못함", true, 2, 0], [RECOVERY_KEY, "기록했지만 응답을 잃음", true, 2, 1],
    [KEY, "기록하지 못함", false, 1, 1], [KEY, "기록했지만 응답을 잃음", false, 2, 1],
  ] as const)("%s 행을 %s: 온전한 원고 둘이 남고 다음 저장이 바로잡는다", async (target, failure, expectedAck, primary, recovery) => {
    const { database, store, acknowledged } = await interruptWrite(target, failure);
    expect(acknowledged).toBe(expectedAck);
    expect(database.rows.get(KEY) === plainSqliteRow(VERSIONS[primary])).toBe(true);
    expect(database.rows.get(RECOVERY_KEY) === plainSqliteRow(VERSIONS[recovery])).toBe(true);
    const reopened = await createStudioAutosaveSqliteStore(database).read(KEY);
    expect(reopened?.state === "snapshot" ? versionOf(reopened.payload) : -1).toBe(primary);

    await store.write(KEY, VERSIONS[3]);
    expect(database.rows.get(KEY) === plainSqliteRow(VERSIONS[3])).toBe(true);
    expect(database.rows.get(RECOVERY_KEY) === plainSqliteRow(VERSIONS[primary])).toBe(true);
  });

  it("앞 저장본을 읽지 못하면 아무것도 덮지 않는다", async () => {
    const database = memoryDatabase();
    let fails = false;
    const store = createStudioAutosaveSqliteStore({
      kvSet: database.kvSet,
      kvGet: (namespace, key) => (fails ? Promise.reject(new Error("데이터베이스를 읽을 수 없어요.")) : database.kvGet(namespace, key)),
    });
    await store.write(KEY, VERSIONS[0]);
    await store.write(KEY, VERSIONS[1]);
    const before = new Map(database.rows);
    fails = true;
    await expect(store.write(KEY, VERSIONS[2])).rejects.toThrow("읽을 수 없어요");
    expect(database.rows).toEqual(before);
    fails = false;
    await store.write(KEY, VERSIONS[2]);
    expect(database.rows.get(RECOVERY_KEY) === plainSqliteRow(VERSIONS[1])).toBe(true);
  });
});

describe("저장하는 동안 편집이 이어질 때", () => {
  it("OPFS 봉투에는 만들기 시작한 순간의 원고가 담긴다", async () => {
    const element = image("a", FIRST);
    const payload = saved(0, [element, { ...TEXT }]);
    const expected = plainOpfsBytes(payload);
    const encoding = encodeStudioAutosaveOpfsEnvelope(KEY, "snapshot", payload.savedAt, payload);
    // 요약을 기다리는 사이 같은 객체가 바뀌어도 이미 모은 글과 그림을 쓴다.
    element.src = CHANGED;
    payload.title = "나중에 붙인 제목";
    payload.pagesList = [];
    expect(sameBytes(await encoding, expected)).toBe(true);
  });

  it("OPFS 에 쓰는 도중 이어진 편집은 앞 저장을 마친 뒤 가장 새 원고만 적는다", async () => {
    const storage = memoryJournal();
    const session = new StudioAutosaveOpfsSession({ autosaveKey: KEY, journal: storage.open(), ownerId: "editor" });
    const entered = Promise.withResolvers<void>();
    const released = Promise.withResolvers<void>();
    storage.beforeMutation = (_operation, path) => {
      if (!path.endsWith(".bin")) return;
      storage.beforeMutation = () => undefined;
      entered.resolve();
      return released.promise;
    };
    const first = session.write(VERSIONS[0]);
    await entered.promise;
    const replaced = session.write(VERSIONS[1]).then(() => "저장됨", () => "새 편집에 밀림");
    const latest = session.write(VERSIONS[2]);
    released.resolve();
    expect(await first).toMatchObject({ revision: 1, savedAt: VERSIONS[0].savedAt });
    expect(await replaced).toBe("새 편집에 밀림");
    expect(await latest).toMatchObject({ revision: 2, savedAt: VERSIONS[2].savedAt });
    expect(sameBytes(checkpointBytes(storage.files), plainOpfsBytes(VERSIONS[2]))).toBe(true);
    await session.dispose();
  });

  it.each([["보통", undefined], ["긴급", { mode: "emergency" }]] as const)("SQLite 저장 도중 온 %s 저장이 마지막에 남고, 그 원고가 다음 복구본이 된다", async (_name, options) => {
    const database = memoryDatabase();
    const entered = Promise.withResolvers<void>();
    const released = Promise.withResolvers<void>();
    let held = false;
    const store = createStudioAutosaveSqliteStore({
      kvSet: database.kvSet,
      kvGet: async (namespace, key) => {
        const raw = await database.kvGet(namespace, key);
        if (held && key === KEY) {
          held = false;
          entered.resolve();
          await released.promise;
        }
        return raw;
      },
    });
    await store.write(KEY, VERSIONS[0]);
    held = true;
    const slow = store.write(KEY, VERSIONS[1]);
    await entered.promise;
    await store.write(KEY, VERSIONS[2], options);
    released.resolve();
    await slow;
    expect(database.rows.get(KEY) === plainSqliteRow(VERSIONS[2])).toBe(true);
    const parse = vi.spyOn(JSON, "parse");
    await store.write(KEY, VERSIONS[3]);
    const longest = Math.max(0, ...parse.mock.calls.map(([text]) => String(text).length));
    parse.mockRestore();
    expect(database.rows.get(KEY) === plainSqliteRow(VERSIONS[3])).toBe(true);
    expect(database.rows.get(RECOVERY_KEY) === plainSqliteRow(VERSIONS[2])).toBe(true);
    // 끼어든 저장도 이 저장소가 쓴 것이라 그림을 다시 해석하지 않는다.
    expect(longest).toBeLessThan(5_000);
  });
});
