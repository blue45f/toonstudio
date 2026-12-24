import { describe, expect, it, vi } from "vitest";
import {
  assertStudioAutosaveReaderSupported, parseStudioAutosaveEnvelope,
  readStudioAutosave, serializeStudioAutosave, writeStudioLifecycleAutosave,
  StudioAutosaveUnsupportedVersionError, type StudioAutosavePayload,
} from "../studio-autosave";
import { createStudioAutosaveSqliteStore, studioAutosaveSqliteLastKnownGoodKey } from "../storage/autosave-sqlite-store";
import { StudioAutosaveOpfsSession, persistStudioAutosaveWithOpfsPrimary, reconcileStudioAutosaveWithOpfsPrimary, type StudioAutosaveOpfsJournalPort } from "../storage/autosave-opfs-session";
import type { StudioOpfsRecoveryEntry } from "../storage/opfs-recovery-journal";

const SAVED_AT = "2026-11-04T00:00:00.000Z";
const PAYLOAD: StudioAutosavePayload = { version: 2, savedAt: SAVED_AT, pagesList: [{ id: "p1", elements: [{ id: "line", type: "draw" }] }] };
const FUTURE = { kind: "studio-six-pass-lt-autosave", version: 5, payload: { version: 5 } };
function memoryStorage(initial: Readonly<Record<string, string>> = {}) {
  const values = new Map(Object.entries(initial));
  return { values, getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); }, removeItem: (key: string) => { values.delete(key); } };
}
function sqliteEnvelope(payload: string) {
  return JSON.stringify({ kind: "toonspectrum:studio-autosave-sqlite", version: 1, state: "snapshot", savedAt: SAVED_AT, payload });
}

describe("미지원 복구본 보존", () => {
  it.each([
    { kind: "toonstudio-lifecycle-recovery-journal", version: 2, candidates: [] },
    { kind: "toonstudio-lifecycle-recovery-journal", version: 1, candidates: [FUTURE] },
    { kind: "toonstudio-lifecycle-recovery-journal", version: 1, candidates: [{ ...FUTURE, version: 4 }] },
  ])("미래 journal·후보·wrapper 내부 버전은 읽기와 append/삭제에서 거부한다: %j", (journal) => {
    const storage = memoryStorage({ draft: serializeStudioAutosave(PAYLOAD), "draft:lifecycle": JSON.stringify(journal) });
    const before = new Map(storage.values);
    expect(() => readStudioAutosave(storage, "draft")).toThrow(StudioAutosaveUnsupportedVersionError);
    expect(() => writeStudioLifecycleAutosave(storage, "draft", PAYLOAD, { preservePrimary: false })).toThrow(StudioAutosaveUnsupportedVersionError);
    expect(storage.values).toEqual(before);
  });

  it("봉투를 한 번만 해석해도 두 번 해석하던 때와 판 판정이 같다", () => {
    const envelope = (extra: object) => JSON.stringify({ kind: "toonspectrum:studio-autosave-opfs-checkpoint", version: 1, state: "snapshot", savedAt: SAVED_AT, ...extra });
    const six = { version: 2, savedAt: SAVED_AT, pagesList: [{ id: "p1", elements: [], bg3dLtBundles: { contract: "모르는 묶음" } }] };
    const verdict = (run: () => unknown) => {
      try { run(); return null; } catch (cause) { return cause instanceof StudioAutosaveUnsupportedVersionError ? cause.version : "해석 오류"; }
    };
    const rows: readonly (readonly [raw: string, version: number | null, document: unknown])[] = [
      [envelope({ payload: JSON.stringify(PAYLOAD) }), null, PAYLOAD],
      [envelope({ version: 2, payload: JSON.stringify(PAYLOAD) }), 2, undefined],
      [envelope({ payload: JSON.stringify(FUTURE) }), 5, undefined],
      [envelope({ payload: JSON.stringify(six) }), 5, undefined],
      [envelope({ payload: JSON.stringify({ kind: "studio-authoring-geometry-autosave", version: 8, payload: {} }) }), 8, undefined],
      [envelope({ payload: "{깨진 글" }), null, null],
      [envelope({ payload: "null" }), null, null],
      [envelope({ payload: "[1,2]" }), null, [1, 2]],
      // 원고 자리에 글이 담긴 글이 와도 그 안까지 원고로 보지 않는다.
      [envelope({ payload: JSON.stringify(JSON.stringify(FUTURE)) }), null, JSON.stringify(FUTURE)],
      [envelope({ state: "cleared", payload: null }), null, null],
      [envelope({ payload: { version: 9 } }), 9, undefined],
      [JSON.stringify({ kind: "다른 봉투", version: 1, payload: JSON.stringify(FUTURE) }), null, null],
      [JSON.stringify({ version: 12 }), 12, undefined],
      ["[]", null, null], ["null", null, null], ["3", null, null],
    ];
    for (const [raw, version, document] of rows) {
      expect(verdict(() => assertStudioAutosaveReaderSupported(raw)), raw).toBe(version);
      expect(verdict(() => parseStudioAutosaveEnvelope(raw)), raw).toBe(version);
      if (version === null) expect(parseStudioAutosaveEnvelope(raw), raw).toEqual({ value: JSON.parse(raw), document });
    }
    expect(verdict(() => assertStudioAutosaveReaderSupported("{broken"))).toBeNull();
    expect(verdict(() => parseStudioAutosaveEnvelope("{broken"))).toBe("해석 오류");
  });

  it("SQLite는 관측한 미래 primary를 이전 세대로 대체하거나 긴급 쓰기로 덮어쓰지 않는다", async () => {
    const future = sqliteEnvelope(JSON.stringify(FUTURE));
    const values = new Map([["draft", future], [studioAutosaveSqliteLastKnownGoodKey("draft"), sqliteEnvelope(serializeStudioAutosave(PAYLOAD))]]);
    const database = { kvGet: async (_namespace: string, key: string) => values.get(key) ?? null,
      kvSet: async (_namespace: string, key: string, value: string) => { values.set(key, value); } };
    const store = createStudioAutosaveSqliteStore(database);
    await expect(store.read("draft")).rejects.toBeInstanceOf(StudioAutosaveUnsupportedVersionError);
    await expect(store.write("draft", PAYLOAD)).rejects.toBeInstanceOf(StudioAutosaveUnsupportedVersionError);
    await expect(store.write("draft", PAYLOAD, { mode: "emergency" })).rejects.toBeInstanceOf(StudioAutosaveUnsupportedVersionError);
    await expect(store.clear("draft")).rejects.toBeInstanceOf(StudioAutosaveUnsupportedVersionError);
    expect(values.get("draft")).toBe(future);
  });

  it.each([true, false])("SQLite의 미래 recovery 세대를 primary 유무(%s)와 관계없이 정상 쓰기 전에 보존한다", async (hasPrimary) => {
    const recoveryKey = studioAutosaveSqliteLastKnownGoodKey("draft");
    const future = sqliteEnvelope(JSON.stringify(FUTURE));
    const values = new Map([[recoveryKey, future]]);
    if (hasPrimary) values.set("draft", sqliteEnvelope(serializeStudioAutosave(PAYLOAD)));
    const before = new Map(values);
    const store = createStudioAutosaveSqliteStore({ kvGet: async (_namespace, key) => values.get(key) ?? null,
      kvSet: async (_namespace, key, value) => { values.set(key, value); } });
    await expect(store.write("draft", PAYLOAD)).rejects.toBeInstanceOf(StudioAutosaveUnsupportedVersionError);
    expect(values).toEqual(before);
  });

  it("OPFS는 미래 entry를 읽기·compact·fallback 전에 거부하고 원본 바이트를 남긴다", async () => {
    const bytes = new TextEncoder().encode(JSON.stringify({ kind: "toonspectrum:studio-autosave-opfs-checkpoint", version: 1,
      state: "snapshot", savedAt: SAVED_AT, autosaveKeyDigest: "future", payloadDigest: "future", payload: JSON.stringify(FUTURE) }));
    const originalBytes = bytes.slice();
    const entry: StudioOpfsRecoveryEntry = { kind: "checkpoint", id: "future", sequence: 1, pageId: "document", revision: 1,
      documentId: "doc", documentVersion: 2, engineVersion: "studio-autosave-v2", writerEpoch: 1, createdAt: 1,
      byteLength: bytes.byteLength, chunks: [], compactThroughSequence: 0, descriptorPath: "entry", descriptorCrc32: 0 };
    const append = vi.fn(async () => { throw new Error("미래 entry 뒤에 쓰면 안 됩니다."); });
    const evict = vi.fn(async () => undefined);
    const journal: StudioAutosaveOpfsJournalPort = {
      scan: async () => ({ generation: 1, writerEpoch: 1, lastSequence: 1, totalPayloadBytes: bytes.byteLength, entries: [entry], selectedSlot: "a", ignoredSlots: [] }),
      readPayload: async function* () { yield bytes; },
      acquireWriter: async () => { throw new Error("writer acquisition 이전에 거부해야 합니다."); },
      renewWriter: async () => { throw new Error("lease renewal 이전에 거부해야 합니다."); },
      releaseWriter: async () => undefined, appendCheckpoint: append, evictObsolete: evict,
    };
    const session = new StudioAutosaveOpfsSession({ autosaveKey: "draft", ownerId: "test", journal });
    const storage = memoryStorage();
    await expect(session.readLatest()).rejects.toBeInstanceOf(StudioAutosaveUnsupportedVersionError);
    await expect(session.write(PAYLOAD)).rejects.toBeInstanceOf(StudioAutosaveUnsupportedVersionError);
    await expect(reconcileStudioAutosaveWithOpfsPrimary({ session, storage, key: "draft" })).rejects.toBeInstanceOf(StudioAutosaveUnsupportedVersionError);
    const sqliteWrite = vi.fn(async () => undefined);
    await expect(persistStudioAutosaveWithOpfsPrimary({ session, storage, key: "draft", payload: PAYLOAD,
      sqlite: { read: async () => null, write: sqliteWrite, clear: async () => undefined } })).rejects.toBeInstanceOf(StudioAutosaveUnsupportedVersionError);
    expect(append).not.toHaveBeenCalled();
    expect(evict).not.toHaveBeenCalled();
    expect(sqliteWrite).not.toHaveBeenCalled();
    expect(bytes).toEqual(originalBytes);
    await session.dispose();
  });
});
