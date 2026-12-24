/**
 * 자동저장이 적는 글자와 바이트.
 *
 * 큰 그림은 매번 다시 적지 않고 옮겨 담지만, 저장소에 남는 것은 원고를 통째로 JSON 으로 적은 것과 한 바이트도 다르지 않아야 한다.
 * 못 박은 요약값은 원고를 통째로 적던 구현이 낸 값이다.
 */
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  parseStudioAutosave,
  serializeStudioAutosave,
  StudioAutosaveUnsupportedVersionError,
  type StudioAutosavePayload,
} from "../studio-autosave";

import { decodeStudioAutosaveOpfsEnvelope, encodeStudioAutosaveOpfsEnvelope } from "./autosave-opfs-envelope";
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
  page,
  pictureUrl,
  plainOpfsBytes,
  plainSqliteRow,
  plainText,
  RECOVERY_KEY,
  sameBytes,
  saved,
  SAVED_AT,
  SECOND,
  sha256,
  variedPayload,
} from "./autosave-written-bytes.test-fixture";

interface GoldenPayload {
  readonly name: string;
  readonly payload: StudioAutosavePayload;
  /** 새 판 원고는 옛 앱이 읽지 못하도록 겉봉투에 담는다. */
  readonly wrapper?: object;
  readonly opfs: string;
  readonly sqlite: string;
}

const GOLDEN: readonly GoldenPayload[] = [{
  name: "이스케이프할 이름과 짝지은 글자가 든 그림 여러 장",
  payload: {
    version: 2, savedAt: SAVED_AT, title: "가져온 쪽",
    pagesList: [page("p1", [
      image("a", FIRST, { name: '이름 "따옴표" \\ 역슬래시\n줄바꿈\u0001' }), image("b", SECOND, { opacity: 0.5 }),
      { id: "t", type: "text", text: "대사 😀 \u2028 끝", x: 0, y: 0, width: 100, fontSize: 20, rotation: 0, fill: "#000000" },
    ]), page("p2", [])],
    currentPageId: "p1",
  },
  opfs: "406f07ab1412068ac531a5ba03c7f9fa68c9d99721a2b05342d0e09459f2f452",
  sqlite: "eaa5e4da7a37a7ec678a30a548e0e5dfceb7828f7d7b07504260d078faf40c29",
}, {
  name: "그림 하나가 바뀐 같은 쪽",
  payload: {
    version: 2, savedAt: SAVED_AT, title: "가져온 쪽",
    pagesList: [page("p1", [image("a", CHANGED), image("b", SECOND, { opacity: 0.5 })]), page("p2", [])],
    currentPageId: "p1",
  },
  opfs: "42f783bb7f53076de1bc3ba2a501c5ddfdaed0bb9aed1a56a2f08c4fd2f355df",
  sqlite: "22e76b64642cfe5762f2ed026880ed8084e6d385ce8ff893708617016fb44e04",
}, {
  name: "그대로 싣지 못하는 긴 글과 깊은 곳의 그림",
  payload: {
    version: 2, savedAt: SAVED_AT,
    pagesList: [page("p1", [
      image("svg", `data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg"><!-- ${"x".repeat(8_000)} --></svg>`),
      image("lone", `${"가".repeat(5_000)}\ud83d`),
      image("mixed", `${"y".repeat(70_000)}😀\t${"z".repeat(5_000)}`),
      image("frames", FIRST, { frames: [{ src: SECOND, duration: 80 }, { src: FIRST, duration: 80 }], layerMask: { dataUrl: SECOND } }),
    ])],
    master: { elements: [image("master", SECOND)] },
  },
  opfs: "bb21ba52aa7037f7af8d8a1c54f227aa6051156833e71890545391f675ce42e7",
  sqlite: "b32038596c46ef1fd1dc4617438fc174df161ebca53a7667fda70d3016af14c9",
}, {
  name: "빈 쪽만 있는 원고",
  payload: { version: 2, savedAt: SAVED_AT, title: "빈 쪽만", pagesList: [page("p1", []), page("p2", [])] },
  opfs: "fe6bc18a41836ee2a5de89400fe37b8997a5dacf71c128635464f2fe602f42fa",
  sqlite: "64326b62ccc26b138bcb844ed4d47c995675a066fc84c46d2ca749d6335b047d",
}, {
  name: "새 판 원고",
  payload: { version: 3, savedAt: SAVED_AT, pagesList: [page("p1", [image("a", FIRST)])] },
  wrapper: { kind: "studio-taper-spacing-autosave", version: 3 },
  opfs: "85d7bb8378df3ca64323cea8407e69765135727a278d8455b123ae6689c956d3",
  sqlite: "49f9375d4b2bce759586f4829d270efa459044811599abe87849abbefa7c0883",
}];

/** 도는 동안 JSON.parse 가 읽은 가장 긴 글. */
async function longestParsedText(run: () => Promise<unknown>): Promise<number> {
  const parse = vi.spyOn(JSON, "parse");
  try {
    await run();
    return Math.max(0, ...parse.mock.calls.map(([text]) => String(text).length));
  } finally {
    parse.mockRestore();
  }
}

afterEach(() => { vi.restoreAllMocks(); });

describe("자동저장이 적는 글과 바이트", () => {
  it.each(GOLDEN)("$name: OPFS 체크포인트가 통째로 적은 것과 같다", async ({ payload, wrapper, opfs }) => {
    const bytes = await encodeStudioAutosaveOpfsEnvelope(KEY, "snapshot", SAVED_AT, payload);
    expect(sameBytes(bytes, plainOpfsBytes(payload, wrapper))).toBe(true);
    expect(sha256(bytes)).toBe(opfs);
    const restored = await decodeStudioAutosaveOpfsEnvelope(KEY, bytes);
    expect(restored).toMatchObject({ state: "snapshot", savedAt: SAVED_AT });
    expect(JSON.stringify(restored.document?.pagesList) === JSON.stringify(payload.pagesList)).toBe(true);
  });

  it.each(GOLDEN)("$name: SQLite 행이 통째로 적은 것과 같다", async ({ payload, wrapper, sqlite }) => {
    const database = memoryDatabase();
    const store = createStudioAutosaveSqliteStore(database);
    await store.write(KEY, payload);
    const row = database.rows.get(KEY) ?? "";
    expect(row === plainSqliteRow(payload, wrapper)).toBe(true);
    expect(sha256(row)).toBe(sqlite);
    const restored = await store.read(KEY);
    expect(restored?.state).toBe("snapshot");
    expect(restored?.state === "snapshot" && JSON.stringify(restored.payload.pagesList) === JSON.stringify(payload.pagesList)).toBe(true);
  });

  it("한 저장소에 차례로 저장해도 앞 저장의 그림이 섞이지 않는다", async () => {
    const database = memoryDatabase();
    const store = createStudioAutosaveSqliteStore(database);
    const { files, open } = memoryJournal();
    const session = new StudioAutosaveOpfsSession({ autosaveKey: KEY, journal: open(), ownerId: "one" });
    let previousRow: string | undefined;
    // 그림 요소 하나는 같은 객체로 남고, 다른 하나는 저장 사이에 길이가 같은 다른 그림이 된다.
    const kept = image("b", SECOND);
    for (const [step, src] of [FIRST, CHANGED, FIRST, `${CHANGED.slice(0, -1)}"`].entries()) {
      const payload = saved(step, [image("a", src), kept, { id: "t", type: "text", text: `${step}번째 "저장" 😀` }]);
      await store.write(KEY, payload);
      expect(database.rows.get(KEY) === plainSqliteRow(payload)).toBe(true);
      expect(database.rows.get(RECOVERY_KEY) === previousRow).toBe(true);
      previousRow = database.rows.get(KEY);

      await session.write(payload);
      expect(sameBytes(checkpointBytes(files), plainOpfsBytes(payload))).toBe(true);
    }
    await session.dispose();
  });

  it("모양이 제각각인 원고를 이어서 저장해도 매번 통째로 적은 글·바이트와 같고, 읽은 원고도 같다", async () => {
    const database = memoryDatabase();
    const { files, open } = memoryJournal();
    let store = createStudioAutosaveSqliteStore(database);
    let session = new StudioAutosaveOpfsSession({ autosaveKey: KEY, journal: open(), ownerId: "varied" });
    let previousRow: string | undefined;
    for (let seed = 1; seed <= 80; seed += 1) {
      const payload = variedPayload(seed, new Date(Date.parse(SAVED_AT) + seed * 1_000).toISOString());
      const text = plainText(payload);
      expect(serializeStudioAutosave(payload) === text, `글 ${seed}`).toBe(true);
      await store.write(KEY, payload);
      expect(database.rows.get(KEY) === plainSqliteRow(payload), `행 ${seed}`).toBe(true);
      expect(database.rows.get(RECOVERY_KEY) === previousRow, `복구본 ${seed}`).toBe(true);
      previousRow = database.rows.get(KEY);
      await session.write(payload);
      expect(sameBytes(checkpointBytes(files), plainOpfsBytes(payload)), `바이트 ${seed}`).toBe(true);
      if (seed % 4 !== 0) continue;
      // 새로 연 편집기가 읽은 원고는 통째로 적은 글을 읽은 것과 같다.
      const expected = parseStudioAutosave(text);
      expect(expected).not.toBeNull();
      expect(await createStudioAutosaveSqliteStore(database).read(KEY)).toEqual({ state: "snapshot", savedAt: payload.savedAt, payload: expected });
      await session.dispose();
      session = new StudioAutosaveOpfsSession({ autosaveKey: KEY, journal: open(), ownerId: `varied-${seed}` });
      expect(await session.readLatest()).toMatchObject({ state: "snapshot", savedAt: payload.savedAt, payload: expected });
      if (seed % 8 === 0) store = createStudioAutosaveSqliteStore(database);
    }
    await session.dispose();
  });

  it("한 장이 수십 MB 인 그림과 수 MB 짜리 글도 통째로 적은 것과 같다", async () => {
    const chunk = pictureUrl(9, 1 << 16);
    const huge = `data:image/png;base64,${chunk.slice(22).repeat(320)}`;
    const elements = [
      image("huge", huge), { id: "wide", type: "text", text: `${"가나다 \"따옴표\"\n".repeat(200_000)}😀` },
      image("almost", `${huge.slice(0, 9_000_000)}\ud83d${huge.slice(9_000_000)}`), { id: "s", type: "draw", points: [1, 2] },
    ];
    const database = memoryDatabase();
    const store = createStudioAutosaveSqliteStore(database);
    for (const step of [0, 1]) {
      const payload = saved(step, step === 0 ? elements : [...elements.slice(0, 3), { id: "s", type: "draw", points: [1, 3] }]);
      expect(huge.length).toBeGreaterThan(20_000_000);
      await store.write(KEY, payload);
      expect(database.rows.get(KEY) === plainSqliteRow(payload)).toBe(true);
      const bytes = await encodeStudioAutosaveOpfsEnvelope(KEY, "snapshot", payload.savedAt, payload);
      expect(sameBytes(bytes, plainOpfsBytes(payload))).toBe(true);
    }
  }, 60_000);

  it("공유 원고가 받는 가장 긴 획이 든 원고도 저장하고 그대로 읽는다", async () => {
    const points = Array.from({ length: 200_000 }, (_, index) => index + 0.25);
    const payload = saved(0, [{ id: "s", type: "draw", points }], { savedAt: SAVED_AT });
    const store = createStudioAutosaveSqliteStore(memoryDatabase());
    await store.write(KEY, payload);
    const restored = await store.read(KEY);
    expect(restored?.state === "snapshot" && JSON.stringify(restored.payload.pagesList) === JSON.stringify(payload.pagesList)).toBe(true);
    const bytes = await encodeStudioAutosaveOpfsEnvelope(KEY, "snapshot", SAVED_AT, payload);
    expect(await decodeStudioAutosaveOpfsEnvelope(KEY, bytes)).toMatchObject({ state: "snapshot" });
  });

  it("지운 원고의 표시도 예전 글 그대로다", async () => {
    const bytes = await encodeStudioAutosaveOpfsEnvelope(KEY, "cleared", SAVED_AT, null);
    expect(new TextDecoder().decode(bytes)).toBe(JSON.stringify({
      kind: "toonspectrum:studio-autosave-opfs-checkpoint", version: 1, state: "cleared", savedAt: SAVED_AT,
      autosaveKeyDigest: sha256(KEY), payloadDigest: null, payload: null,
    }));
    expect(await decodeStudioAutosaveOpfsEnvelope(KEY, bytes)).toEqual({ state: "cleared", savedAt: SAVED_AT, document: null });
    const database = memoryDatabase();
    await createStudioAutosaveSqliteStore(database).clear(KEY, SAVED_AT);
    const tombstone = JSON.stringify({ kind: "toonspectrum:studio-autosave-sqlite", version: 1, state: "cleared", savedAt: SAVED_AT, payload: null });
    expect([...database.rows]).toEqual([[RECOVERY_KEY, tombstone], [KEY, tombstone]]);
  });

  it.each([["바로 요약하는 작은 원고", 1], ["다른 스레드에서 요약하는 큰 원고", 4]])("%s: 그림 한 글자가 바뀐 바이트는 읽지 않는다", async (_name, count) => {
    const payload = saved(0, Array.from({ length: count }, (_, index) => image(`a${index}`, FIRST)), { savedAt: SAVED_AT });
    const bytes = await encodeStudioAutosaveOpfsEnvelope(KEY, "snapshot", SAVED_AT, payload);
    expect(await decodeStudioAutosaveOpfsEnvelope(KEY, bytes)).toMatchObject({ state: "snapshot", document: { pagesList: [{ id: "p1" }] } });
    const at = new TextDecoder().decode(bytes).indexOf(FIRST) + 40_000;
    bytes[at] = bytes[at] === 0x41 ? 0x42 : 0x41;
    await expect(decodeStudioAutosaveOpfsEnvelope(KEY, bytes)).rejects.toMatchObject({ code: "payloadIntegrity" });
  });
});

describe("SQLite 복구본 돌리기", () => {
  it("스스로 쓴 저장본은 그림을 다시 해석하지 않고 복구본으로 옮긴다", async () => {
    const database = memoryDatabase();
    const store = createStudioAutosaveSqliteStore(database);
    await store.write(KEY, saved(0, [image("a", FIRST)]));
    await store.write(KEY, saved(1, [image("a", FIRST, { x: 1 })]));
    const beforeThird = database.rows.get(KEY);
    database.reads.length = 0;
    const longest = await longestParsedText(() => store.write(KEY, saved(2, [image("a", FIRST, { x: 2 })])));
    expect(longest).toBeLessThan(2_000);
    expect(database.reads).toEqual([KEY]);
    expect(database.rows.get(RECOVERY_KEY) === beforeThird).toBe(true);
  });

  it("그림 밖의 글이 긴 저장본은 붙잡아 두지 않고, 다음 저장이 적어 둔 행을 다시 해석한다", async () => {
    const database = memoryDatabase();
    const store = createStudioAutosaveSqliteStore(database);
    const drawn = (index: number) => saved(index, [
      image("a", FIRST), { id: "s", type: "draw", points: Array.from({ length: 200_000 }, (_, point) => point + 0.25) },
    ]);
    await store.write(KEY, drawn(0));
    await store.write(KEY, drawn(1));
    const beforeThird = database.rows.get(KEY);
    expect(await longestParsedText(() => store.write(KEY, drawn(2)))).toBe(beforeThird?.length);
    expect(database.rows.get(RECOVERY_KEY) === beforeThird).toBe(true);
  });

  it("다른 기록이 끼어들면 두 행을 모두 다시 확인한다", async () => {
    const database = memoryDatabase();
    const store = createStudioAutosaveSqliteStore(database);
    await store.write(KEY, saved(0, [image("a", FIRST)]));
    await store.write(KEY, saved(1, [image("a", FIRST)]));
    const recovery = database.rows.get(RECOVERY_KEY);
    const own = database.rows.get(KEY) ?? "";
    // 그림 가운데 한 글자가 따옴표로 깨진 행은 길이가 같아도 스스로 쓴 저장본이 아니다.
    const middle = own.indexOf(FIRST) + 50_000;
    database.rows.set(KEY, `${own.slice(0, middle)}"${own.slice(middle + 1)}`);
    database.reads.length = 0;
    await store.write(KEY, saved(2, [image("a", FIRST)]));
    expect(database.reads).toEqual([KEY, RECOVERY_KEY]);
    expect(database.rows.get(RECOVERY_KEY) === recovery).toBe(true);
  });

  it("다른 저장소가 확정한 저장본은 확인한 뒤 복구본으로 옮긴다", async () => {
    const database = memoryDatabase();
    const store = createStudioAutosaveSqliteStore(database);
    await store.write(KEY, saved(0, [image("a", FIRST)]));
    await createStudioAutosaveSqliteStore(database).write(KEY, saved(1, [image("a", CHANGED)]));
    const foreign = database.rows.get(KEY);
    await store.write(KEY, saved(2, [image("a", SECOND)]));
    expect(database.rows.get(RECOVERY_KEY) === foreign).toBe(true);
  });

  it.each(["primary", "recovery"] as const)("더 최신 앱이 %s 행을 쓰면 이어서 저장하지 않는다", async (target) => {
    const database = memoryDatabase();
    const store = createStudioAutosaveSqliteStore(database);
    await store.write(KEY, saved(0, [image("a", FIRST)]));
    const future = JSON.stringify({ kind: "toonspectrum:studio-autosave-sqlite", version: 1, state: "snapshot", savedAt: SAVED_AT,
      payload: JSON.stringify({ kind: "studio-six-pass-lt-autosave", version: 9, payload: { version: 9 } }) });
    // 저장은 늘 복구본 다음에 주 저장본을 쓴다. 다른 앱이 복구본을 썼다면 주 저장본도 이 저장소가 쓴 글이 아니다.
    if (target === "recovery") database.rows.set(KEY, plainSqliteRow(saved(1, [image("a", SECOND)])));
    database.rows.set(target === "primary" ? KEY : RECOVERY_KEY, future);
    const before = new Map(database.rows);
    await expect(store.write(KEY, saved(2, [image("a", FIRST)]))).rejects.toBeInstanceOf(StudioAutosaveUnsupportedVersionError);
    expect(database.rows).toEqual(before);
  });

  it("긴급 저장이 먼저였으면 확인한 적 없는 복구본을 덮기 전에 확인한다", async () => {
    const future = JSON.stringify({ kind: "toonspectrum:studio-autosave-sqlite", version: 2, state: "snapshot", savedAt: SAVED_AT, payload: "{}" });
    const database = memoryDatabase({ [RECOVERY_KEY]: future });
    const store = createStudioAutosaveSqliteStore(database);
    await store.write(KEY, saved(0, [image("a", FIRST)]), { mode: "emergency" });
    await expect(store.write(KEY, saved(1, [image("a", FIRST)]))).rejects.toBeInstanceOf(StudioAutosaveUnsupportedVersionError);
    expect(database.rows.get(RECOVERY_KEY)).toBe(future);
  });

  it("스스로 썼어도 되살릴 수 없는 저장본은 복구본으로 옮기지 않는다", async () => {
    const database = memoryDatabase();
    const store = createStudioAutosaveSqliteStore(database);
    await store.write(KEY, saved(0, [image("a", FIRST)]));
    await store.write(KEY, saved(1, [], { title: "쪽이 없는 원고", pagesList: [] }));
    const recovery = database.rows.get(RECOVERY_KEY);
    await store.write(KEY, saved(2, [image("a", FIRST)]));
    expect(database.rows.get(RECOVERY_KEY) === recovery).toBe(true);
  });
});

describe("OPFS 앞 저장본 확인", () => {
  it("이 세션이 쓰거나 읽은 저장본은 본문을 다시 읽지 않는다", async () => {
    const journal = memoryJournal().open();
    const read = vi.spyOn(journal, "readPayload");
    const session = new StudioAutosaveOpfsSession({ autosaveKey: KEY, journal, ownerId: "one" });
    await session.write(saved(0, [image("a", FIRST)]));
    await session.write(saved(1, [image("a", CHANGED)]));
    expect(read).not.toHaveBeenCalled();
    await session.dispose();

    const reopened = new StudioAutosaveOpfsSession({ autosaveKey: KEY, journal, ownerId: "two" });
    expect(await reopened.readLatest()).toMatchObject({ state: "snapshot", revision: 2 });
    expect(read).toHaveBeenCalledTimes(1);
    expect(await reopened.write(saved(2, [image("a", SECOND)]))).toMatchObject({ revision: 3 });
    expect(read).toHaveBeenCalledTimes(1);
    await reopened.dispose();
  });

  it("다른 세션의 저장본은 다시 읽고, 더 최신 앱이 쓴 것이면 덮지 않는다", async () => {
    const { files, open } = memoryJournal();
    const session = new StudioAutosaveOpfsSession({
      autosaveKey: KEY, journal: open(), ownerId: "one", documentLease: { role: "leader", basis: "web-lock" },
    });
    await session.write(saved(0, [image("a", FIRST)]));
    const other = open();
    const writer = await other.acquireWriter({ ownerId: "newer-app" });
    const payload = new TextEncoder().encode(JSON.stringify({ kind: "toonspectrum:studio-autosave-opfs-checkpoint", version: 2 }));
    await other.appendCheckpoint(writer, {
      id: "newer", pageId: "document", revision: 2, payload, byteLength: payload.byteLength, createdAt: 1, compactThroughSequence: 1,
    });
    await other.releaseWriter(writer);
    const digests = () => new Map([...files].map(([path, bytes]) => [path, sha256(bytes)]));
    const before = digests();
    await expect(session.write(saved(1, [image("a", FIRST)]))).rejects.toBeInstanceOf(StudioAutosaveUnsupportedVersionError);
    expect(digests()).toEqual(before);
    await session.dispose();
  });
});
