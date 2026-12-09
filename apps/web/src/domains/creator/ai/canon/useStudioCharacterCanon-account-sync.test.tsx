// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { CharacterCanonSnapshot } from "@toonstudio/contracts/studio-character-canon";

import { idbKvGet, idbKvSet } from "@/shared/lib/idb-kv";
import { buildCharacterCanonSheet, CHARACTER_CANON_STORAGE_KEY, emptyCharacterCanonDocument } from "./studio-character-canon";
import { characterCanonLocalKey } from "./studio-character-canon-local-store";
import { useStudioCharacterCanon } from "./useStudioCharacterCanon";

const io = vi.hoisted(() => ({
  state: { userId: "owner-a" as string | null, authGeneration: 1, sessionToken: null as string | null },
  listeners: new Set<() => void>(),
  get: vi.fn<(ownerId: string) => Promise<CharacterCanonSnapshot>>(),
  save: vi.fn(),
}));
vi.mock("@/shared/lib/store", async () => {
  const { useSyncExternalStore } = await import("react");
  const subscribe = (listener: () => void) => { io.listeners.add(listener); return () => { io.listeners.delete(listener); }; };
  return {
    useApp: Object.assign(<T,>(select: (state: typeof io.state) => T) => useSyncExternalStore(subscribe, () => select(io.state)), { getState: () => io.state }),
  };
});
vi.mock("./studio-character-canon-sync-client", async (original) => {
  const actual = await original<typeof import("./studio-character-canon-sync-client")>();
  return { ...actual, createCharacterCanonTransport: (ownerId: string) => ({ get: () => io.get(ownerId), save: io.save }) };
});

const sheet = (name: string) => buildCharacterCanonSheet({ name, appearance: "은발", outfit: "", tags: [], referenceImage: null, referenceSource: null, referenceLabel: null }, { id: name, now: "2026-12-09T00:00:00.000Z" });
const snapshot = (ownerId: string, name: string): CharacterCanonSnapshot => ({ ownerId, revision: 1, document: { ...emptyCharacterCanonDocument(), sheets: [sheet(name)] }, updatedAt: "2026-12-09T00:00:00.000Z" });
function account(userId: string | null) {
  io.state = { ...io.state, userId, authGeneration: io.state.authGeneration + 1 };
  for (const listener of io.listeners) listener();
}
beforeEach(() => {
  vi.stubGlobal("indexedDB", new IDBFactory()); localStorage.clear();
  io.state = { userId: "owner-a", authGeneration: 1, sessionToken: null }; io.get.mockReset(); io.save.mockReset();
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it("로그인 계정은 전역 기기 자료를 자동으로 읽거나 업로드하지 않는다", async () => {
  await idbKvSet(CHARACTER_CANON_STORAGE_KEY, JSON.stringify({ ...emptyCharacterCanonDocument(), sheets: [sheet("기기 전용")] }));
  io.get.mockImplementation(async (ownerId) => snapshot(ownerId, "계정 전용"));
  const { result } = renderHook(() => useStudioCharacterCanon());
  await waitFor(() => expect(result.current.syncState.status).toBe("synced"));
  expect(result.current.sheets.map((item) => item.name)).toEqual(["계정 전용"]);
  expect(io.save).not.toHaveBeenCalled();
  await waitFor(async () => expect(await idbKvGet(characterCanonLocalKey("owner-a"))).toContain("계정 전용"));
  expect(await idbKvGet(CHARACTER_CANON_STORAGE_KEY)).toContain("기기 전용");
});

it("계정 전환 렌더와 오래된 편집 콜백에서 이전 계정 자료를 차단한다", async () => {
  io.get.mockImplementation(async (ownerId) => snapshot(ownerId, ownerId));
  const { result } = renderHook(() => useStudioCharacterCanon());
  await waitFor(() => expect(result.current.sheets[0]?.name).toBe("owner-a"));
  const oldSave = result.current.saveSheet;
  act(() => account("owner-b"));
  expect(result.current.sheets).toHaveLength(0);
  act(() => { expect(oldSave(sheet("이전 편집"))).toMatchObject({ ok: false }); });
  await waitFor(() => expect(result.current.sheets[0]?.name).toBe("owner-b"));
  expect(io.save).not.toHaveBeenCalled();
  await waitFor(async () => expect(await idbKvGet(characterCanonLocalKey("owner-b"))).toContain("owner-b"));
  expect(await idbKvGet(characterCanonLocalKey("owner-b"))).not.toContain("이전 편집");
});

it("늦은 A 서버 복원 응답이 B 계정 문서를 바꾸지 않는다", async () => {
  let finish: (value: CharacterCanonSnapshot) => void = () => { throw new Error("요청 전 응답"); };
  const pending = new Promise<CharacterCanonSnapshot>((resolve) => { finish = resolve; });
  io.get.mockImplementation((ownerId) => ownerId === "owner-a" ? pending : Promise.resolve(snapshot(ownerId, "B 시트")));
  const { result } = renderHook(() => useStudioCharacterCanon());
  await waitFor(() => expect(io.get).toHaveBeenCalledWith("owner-a"));
  act(() => account("owner-b"));
  await waitFor(() => expect(result.current.sheets[0]?.name).toBe("B 시트"));
  await act(async () => { finish(snapshot("owner-a", "A 비공개")); await pending; });
  expect(result.current.sheets[0]?.name).toBe("B 시트");
  expect(io.save).not.toHaveBeenCalled();
});
