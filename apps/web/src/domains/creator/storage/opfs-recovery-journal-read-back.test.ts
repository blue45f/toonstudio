/** 저장 한 번에 본문은 한 번만 되읽는다. 그러면서도 읽어야 할 때는 읽고, 어디서 끊겨도 온전한 저장본이 남아야 한다. */
import { describe, expect, it } from "vitest";

import { parseStudioAutosave, type StudioAutosavePayload } from "../studio-autosave";

import { StudioAutosaveOpfsSession } from "./autosave-opfs-session";
import {
  CHANGED, checkpointBytes, FIRST, image, KEY, plainOpfsBytes, plainText, sameBytes, saved, SECOND, sha256,
} from "./autosave-written-bytes.test-fixture";
import { createStudioOpfsRecoveryJournal, type StudioOpfsRecoveryJournalAdapter } from "./opfs-recovery-journal";

const CHUNK = /-c\d+\.bin$/u;
const NOW = 1_800_000_000_000;
const TEXT = { id: "t", type: "text", text: "대사 😀 \"따옴표\"" };
const VERSIONS: readonly StudioAutosavePayload[] = [
  saved(0, [image("a", FIRST), TEXT]), saved(1, [image("a", CHANGED), TEXT]), saved(2, [image("a", CHANGED), image("b", SECOND), TEXT]), saved(3, [TEXT]),
];

/** 무엇을 언제 읽고 썼는지 적는 저장 공간. 여러 탭이 같은 `files` 를 나눠 쓴다. */
function createDisk(files = new Map<string, Uint8Array>()) {
  const log: string[] = [];
  const disk = {
    files,
    log,
    now: NOW,
    /** 파일을 쓰거나 지우기 직전에 부른다. 던지면 그 작업은 하지 않은 것이다. */
    beforeMutation: (_operation: "write" | "remove", _path: string): void => undefined,
    /** 디스크에 실제로 남는 바이트. */
    stored: (_path: string, bytes: Uint8Array): Uint8Array => bytes.slice(),
    contentReads: () => log.filter((line) => line.startsWith("read ") && CHUNK.test(line)).map((line) => line.slice(5)),
    chunkPaths: () => [...files.keys()].filter((path) => CHUNK.test(path)).toSorted(),
    open: (tokens = "token") => {
      let issued = 0;
      return createStudioOpfsRecoveryJournal({
        identity: { documentId: "autosave-golden", documentVersion: 2, engineVersion: "studio-autosave-v2" },
        adapter, now: () => disk.now, randomToken: () => `${tokens}-${issued += 1}`, limits: { maxChunkBytes: 16 * 1024 },
      });
    },
    /** 앱에서처럼 문서 잠금을 쥐고, 저장할 때마다 쓰기 임차를 얻고 돌려주는 편집기. */
    editor: (ownerId = "editor") => new StudioAutosaveOpfsSession({
      autosaveKey: KEY, journal: disk.open(ownerId), ownerId, now: () => disk.now, documentLease: { role: "leader", basis: "web-lock" },
    }),
  };
  const adapter: StudioOpfsRecoveryJournalAdapter = {
    kind: "fake-opfs",
    read: async (path) => {
      const bytes = files.get(path);
      if (bytes) log.push(`read ${path}`);
      return bytes?.slice() ?? null;
    },
    writeAtomic: async (path, bytes) => { disk.beforeMutation("write", path); log.push(`write ${path}`); files.set(path, disk.stored(path, bytes)); },
    remove: async (path) => { disk.beforeMutation("remove", path); log.push(`remove ${path}`); files.delete(path); },
    list: async (prefix) => [...files.keys()].filter((path) => path.startsWith(prefix)),
    size: async (path) => files.get(path)?.byteLength ?? null,
    estimateQuota: async () => null,
    withExclusiveLock: async (_name, _signal, operation) => operation(),
  };
  return disk;
}

/** 길이는 그대로 두고 한 바이트만 바꾼다. */
function flipByte(files: Map<string, Uint8Array>, path: string): void {
  files.set(path, Uint8Array.from(files.get(path) ?? [], (byte, index) => (index === 100 ? byte ^ 1 : byte)));
}

const versionOf = (document: unknown): number =>
  VERSIONS.findIndex((payload) => JSON.stringify(parseStudioAutosave(plainText(payload))) === JSON.stringify(document));
const operation = (id: string, revision: number, pageId = "page-a") =>
  ({ id, pageId, revision, payload: new TextEncoder().encode(`${id} `.repeat(6_000)) });

describe("본문을 되읽는 횟수", () => {
  it("저장마다 새 저장본만, 새 머리를 내기 전에 한 번 되읽는다", async () => {
    const disk = createDisk();
    const editor = disk.editor();
    await editor.write(VERSIONS[0]);
    for (const version of [1, 2, 0, 3]) {
      disk.log.length = 0;
      await editor.write(VERSIONS[version]);
      expect(disk.contentReads().toSorted()).toEqual(disk.chunkPaths());
      const lastRead = disk.log.findLastIndex((line) => line.startsWith("read ") && CHUNK.test(line));
      const head = disk.log.findIndex((line) => /^write .*head-[ab]\.bin$/u.test(line));
      expect(lastRead).toBeLessThan(head);
      expect(disk.log.findIndex((line) => line.startsWith("remove "))).toBeGreaterThan(head);
      expect(sameBytes(checkpointBytes(disk.files), plainOpfsBytes(VERSIONS[version]))).toBe(true);
    }
  });

  it("다시 연 편집기는 앞 세션이 쓴 저장본을 한 번 확인하고 그다음부터는 새 저장본만 읽는다", async () => {
    const disk = createDisk();
    await disk.editor().write(VERSIONS[0]);
    const before = disk.chunkPaths();
    const reopened = disk.editor("reopened");
    disk.log.length = 0;
    await reopened.write(VERSIONS[1]);
    // 앞 세션의 저장본은 저널이 한 번 확인하고, 세션이 더 최신 앱의 원고가 아닌지 보려고 한 번 더 읽는다.
    expect(disk.contentReads().toSorted()).toEqual([...before, ...before, ...disk.chunkPaths()].toSorted());
    disk.log.length = 0;
    await reopened.write(VERSIONS[2]);
    expect(disk.contentReads().toSorted()).toEqual(disk.chunkPaths());
  });

  it("다른 탭이 쓴 항목은 이 저널이 아무리 오래 열려 있었어도 본문까지 읽는다", async () => {
    const disk = createDisk();
    const mine = disk.open("mine");
    const writer = await mine.acquireWriter({ ownerId: "mine" });
    await mine.appendCheckpoint(writer, { ...operation("mine", 1), compactThroughSequence: 0 });
    await mine.releaseWriter(writer);
    const other = disk.open("other");
    const theirs = await other.appendCheckpoint(await other.acquireWriter({ ownerId: "other" }), { ...operation("other", 2), compactThroughSequence: 1 });
    disk.log.length = 0;
    expect((await mine.scan()).entries).toEqual([theirs]);
    expect(disk.contentReads()).toEqual(theirs.chunks.map(({ path }) => path));
    disk.log.length = 0;
    await mine.scan();
    expect(disk.contentReads()).toEqual([]);

    flipByte(disk.files, theirs.chunks[1].path);
    await expect(disk.open("third").scan()).rejects.toMatchObject({ code: "CORRUPT_ENTRY", path: theirs.chunks[1].path });
  });

  it("저장 공간을 비운 뒤 같은 이름으로 다시 쓰인 항목도 본문까지 읽는다", async () => {
    const disk = createDisk();
    const mine = disk.open("mine");
    const first = await mine.appendOperation(await mine.acquireWriter({ ownerId: "mine" }), operation("mine", 1));
    disk.files.clear();
    const other = disk.open("other");
    const second = await other.appendOperation(await other.acquireWriter({ ownerId: "other" }), operation("them", 1));
    expect(second.descriptorPath).toBe(first.descriptorPath);
    expect(second.byteLength).toBe(first.byteLength);
    flipByte(disk.files, second.chunks[1].path);
    await expect(mine.scan()).rejects.toMatchObject({ code: "CORRUPT_ENTRY", path: second.chunks[1].path });
  });
});

describe("저장 공간이 비워졌을 때", () => {
  it("더 최신 앱이 같은 차례로 적은 체크포인트를 이 세션의 것으로 여기지 않고 저장을 거절한다", async () => {
    const disk = createDisk();
    const editor = disk.editor();
    const mine = await editor.write(VERSIONS[0]);
    disk.files.clear();
    const newer = disk.open("newer");
    const writer = await newer.acquireWriter({ ownerId: "newer" });
    const theirs = await newer.appendCheckpoint(writer, {
      id: "newer", pageId: "document", revision: 1, compactThroughSequence: 0,
      payload: new TextEncoder().encode(JSON.stringify({ kind: "toonspectrum:studio-autosave-opfs-checkpoint", version: 2, drawnIn: "더 최신 앱" })),
    });
    await newer.releaseWriter(writer);
    expect([theirs.sequence, theirs.revision]).toEqual([mine.sequence, mine.revision]);
    const before = new Map(disk.files);
    await expect(editor.write(VERSIONS[1])).rejects.toMatchObject({ name: "StudioAutosaveUnsupportedVersionError" });
    expect(disk.files).toEqual(before);
  });
});

describe("되읽기가 막아 주는 것", () => {
  it.each<[string, (bytes: Uint8Array) => Uint8Array]>([
    ["잘린 채 남으면", (bytes) => bytes.slice(0, -1)], ["다른 내용으로 남으면", (bytes) => bytes.map((byte, index) => (index === 7 ? byte ^ 4 : byte))],
  ])("다 썼다던 본문이 %s 새 저장본을 내지 않고 앞 저장본을 지킨다", async (_name, damage) => {
    const disk = createDisk();
    const editor = disk.editor();
    await editor.write(VERSIONS[0]);
    let chunks = 0;
    disk.stored = (path, bytes) => (CHUNK.test(path) && (chunks += 1) === 2 ? damage(bytes) : bytes.slice());
    await expect(editor.write(VERSIONS[1])).rejects.toMatchObject({ code: "CORRUPT_ENTRY" });
    expect(chunks).toBeGreaterThan(2);
    const restored = await disk.editor("reopened").readLatest();
    expect(restored?.state === "snapshot" ? versionOf(restored.payload) : -1).toBe(0);
    disk.stored = (_path, bytes) => bytes.slice();
    await editor.write(VERSIONS[2]);
    expect(sameBytes(checkpointBytes(disk.files), plainOpfsBytes(VERSIONS[2]))).toBe(true);
  });

  it.each(["명령을 이어 적을 때", "다른 쪽의 체크포인트를 적을 때"])("새 목록이 이어받을 항목이 상했으면 %s 거절하고 아무것도 쓰지 않는다", async (kind) => {
    const disk = createDisk();
    const journal = disk.open();
    const writer = await journal.acquireWriter({ ownerId: "history" });
    const kept = await journal.appendOperation(writer, operation("first", 1));
    await journal.appendOperation(writer, operation("second", 2));
    await journal.scan();
    flipByte(disk.files, kept.chunks[0].path);
    const before = new Map(disk.files);
    disk.log.length = 0;
    await expect(kind.startsWith("명령") ? journal.appendOperation(writer, operation("third", 3))
      : journal.appendCheckpoint(writer, { ...operation("third", 1, "page-b"), compactThroughSequence: 2 }))
      .rejects.toMatchObject({ code: "CORRUPT_ENTRY", path: kept.chunks[0].path });
    expect(disk.log.filter((line) => !line.startsWith("read "))).toEqual([]);
    expect(disk.files).toEqual(before);
    // 한 번 상한 것을 본 뒤로는 이어받지 않는 훑기도 본문을 읽어 알린다.
    await expect(journal.scan()).rejects.toMatchObject({ code: "CORRUPT_ENTRY" });
  });

  it("내어 주는 본문은 늘 확인하고, 상했으면 다음 훑기도 거절한다", async () => {
    const disk = createDisk();
    const journal = disk.open();
    const entry = await journal.appendOperation(await journal.acquireWriter({ ownerId: "history" }), operation("only", 1));
    flipByte(disk.files, entry.chunks[1].path);
    expect((await journal.scan()).entries).toEqual([entry]);
    await expect((async () => { for await (const _chunk of journal.readPayload(entry)) { /* 상한 조각까지 읽는다. */ } })())
      .rejects.toMatchObject({ code: "CORRUPT_ENTRY", path: entry.chunks[1].path });
    await expect(journal.scan()).rejects.toMatchObject({ code: "CORRUPT_ENTRY", path: entry.chunks[1].path });
  });

  it.each<[string, (files: Map<string, Uint8Array>, path: string) => void]>([
    ["사라졌으면", (files, path) => { files.delete(path); }], ["짧아졌으면", (files, path) => { files.set(path, files.get(path)?.slice(0, 9) ?? new Uint8Array()); }],
  ])("이미 확인한 저장본의 조각이 %s 본문을 읽지 않는 훑기도 거절한다", async (_name, damage) => {
    const disk = createDisk();
    const editor = disk.editor();
    await editor.write(VERSIONS[0]);
    const damaged = disk.chunkPaths()[3];
    damage(disk.files, damaged);
    const before = new Map(disk.files);
    await expect(editor.write(VERSIONS[1])).rejects.toMatchObject({ code: "CORRUPT_ENTRY", path: damaged });
    expect(disk.files).toEqual(before);
  });

  it("갈음할 저장본이 제 크기 그대로 상했어도 새 저장본은 온전히 확인하고 남긴다", async () => {
    const disk = createDisk();
    const editor = disk.editor();
    await editor.write(VERSIONS[0]);
    flipByte(disk.files, disk.chunkPaths()[1]);
    await editor.write(VERSIONS[1]);
    const restored = await disk.editor("reopened").readLatest();
    expect(restored?.state === "snapshot" ? versionOf(restored.payload) : -1).toBe(1);
  });

  it("이미 적은 조각의 본문을 호출자가 바꾸면 저장하지 않는다", async () => {
    const disk = createDisk();
    const journal = disk.open();
    const writer = await journal.acquireWriter({ ownerId: "history" });
    const { payload, ...entry } = operation("mixed", 1);
    // 첫 조각은 이미 적었고 둘째 조각은 적었지만 CRC 는 아직 재지 않은 때다.
    disk.stored = (path, bytes) => { const kept = bytes.slice(); if (path.endsWith("-c00001.bin")) payload.fill(0x78); return kept; };
    await expect(journal.appendOperation(writer, { ...entry, payload })).rejects.toMatchObject({ code: "CORRUPT_ENTRY" });
    expect((await disk.open("reopened").scan()).entries).toEqual([]);
  });
});

describe("앱의 저장 순서에서 끊겼을 때", () => {
  /** 임차를 얻고 돌려주는 것까지, 둘째 저장의 `step` 번째 파일 작업에서 끊는다. 멈춘 탭은 그 뒤의 모든 작업도 하지 못한다. */
  async function interruptAt(step: number, tabStops: boolean) {
    const disk = createDisk();
    const editor = disk.editor();
    await editor.write(VERSIONS[0]);
    const mutations: string[] = [];
    disk.beforeMutation = (kind, path) => {
      mutations.push(`${kind} ${path.split("/").at(-1) ?? ""}`);
      if (mutations.length === step || (tabStops && mutations.length > step)) throw new Error("저장 공간을 쓸 수 없어요.");
    };
    const acknowledged = await editor.write(VERSIONS[1]).then(() => true, () => false);
    disk.beforeMutation = () => undefined;
    // 다시 연 편집기는 끊긴 탭의 쓰기 임차가 끝난 뒤에 저장을 이어 간다.
    disk.now += 60_000;
    const next = tabStops ? disk.editor("reopened") : editor;
    const restored = await next.readLatest();
    const version = restored?.state === "snapshot" ? versionOf(restored.payload) : -1;
    if (acknowledged) expect(version).toBe(1);
    await next.write(VERSIONS[2]);
    expect(sameBytes(checkpointBytes(disk.files), plainOpfsBytes(VERSIONS[2])), `${step}번째 작업에서 끊긴 뒤의 저장`).toBe(true);
    return { broken: mutations[step - 1], version };
  }

  it.each([["작업 하나만 실패하면", false], ["탭이 그대로 멈추면", true]])("%s 머리를 바꾸기 전에는 앞 저장본이, 바꾼 뒤에는 새 저장본이 남는다", async (_name, tabStops) => {
    const outcomes: { broken: string; version: number }[] = [];
    for (let step = 1; ; step += 1) {
      const { broken, version } = await interruptAt(step, tabStops);
      if (broken === undefined) break;
      outcomes.push({ broken, version });
    }
    const published = outcomes.findIndex(({ broken }) => /^write head-/u.test(broken));
    expect(outcomes[0].broken).toBe("write writer-lease.bin");
    expect(outcomes.at(-1)?.broken).toBe("remove writer-lease.bin");
    expect(outcomes.filter(({ broken }) => broken.startsWith("remove cp-")).length).toBeGreaterThan(3);
    expect(outcomes.map(({ version }) => version)).toEqual(outcomes.map((_outcome, index) => (index > published ? 1 : 0)));
  });
});

describe("디스크에 남는 형식", () => {
  it("파일 이름과 바이트가 앞 판의 저널이 쓰던 것과 같다", async () => {
    const disk = createDisk();
    const editor = disk.editor();
    const digests: string[] = [];
    const record = () => digests.push(sha256([...disk.files].toSorted(([left], [right]) => (left < right ? -1 : 1))
      .map(([path, bytes]) => `${path} ${sha256(bytes)}\n`).join("")).slice(0, 16));
    for (const version of VERSIONS) {
      await editor.write(version);
      record();
    }
    await editor.clear(new Date(NOW).toISOString());
    record();
    const journal = createDisk(disk.files).open("history");
    const writer = await journal.acquireWriter({ ownerId: "history" });
    await journal.appendOperation(writer, operation("first", 1, "page-b"));
    await journal.appendOperation(writer, operation("second", 2, "page-b"));
    await journal.appendCheckpoint(writer, { ...operation("third", 3, "page-b"), compactThroughSequence: 7 });
    record();
    // 이 값들은 본문을 다섯 번 되읽던 판(6e3e8b436)이 같은 순서로 남긴 파일에서 얻었다.
    expect(digests).toEqual([
      "5e52c8b5870353d5", "ee2770b6f1e22ca4", "27cd69a9a059a8fd", "0e0f035f4770d0e5", "3d6919716fb41522", "4f606137d52547d8",
    ]);
  });
});
