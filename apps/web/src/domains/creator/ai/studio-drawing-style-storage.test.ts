import { beforeEach, describe, expect, it, vi } from "vitest";
import { blankDrawingStyle, createDrawingStyleLibrary, getScopedDrawingStyleLibrary } from "./studio-drawing-style-library";

// SQLite 소유권/행 API의 단위 fixture다. 실제 SQLite 지속성은 브라우저 통합 검증에서 확인한다.
const disk = vi.hoisted(() => ({ namespaces: new Map<string, Map<string, string>>() }));
vi.mock("../workspace/local-database-runtime", () => {
  const db = { asAsyncKeyValueStore: (namespace: string) => {
    const rows = disk.namespaces.get(namespace) ?? new Map<string, string>(); disk.namespaces.set(namespace, rows);
    return { get: async (key: string) => rows.get(key) ?? null, set: async (key: string, value: string) => { rows.set(key, value); }, delete: async (key: string) => { rows.delete(key); } };
  } };
  return { acquireStudioLocalDatabase: async () => db, resetFailedStudioLocalDatabaseOwnership: async () => undefined };
});
const recipe = { ...blankDrawingStyle, name: "선과 색", line: "가는 선", color: "평평한 청색",
  visualProfile: { lineWeight: 1.5, proportionStyle: "webtoon" as const, coloringTone: "cel" as const, textureGrain: 8, backgroundAtmosphere: "차가운 실내" } };
function fixture() {
  const rows = new Map<string, string>();
  const store = { get: vi.fn(async (key: string) => rows.get(key) ?? null), set: vi.fn(async (key: string, value: string) => { rows.set(key, value); }), delete: async (key: string) => { rows.delete(key); } };
  return { rows, store, scope: `style-storage-fixture-${crypto.randomUUID()}` };
}
function deferred<T>() {
  let resolve: (value: T) => void = () => { throw new Error("저장 대기가 준비되지 않았어요."); };
  const promise = new Promise<T>((accept) => { resolve = accept; }); return { promise, resolve };
}
beforeEach(() => { for (const rows of disk.namespaces.values()) rows.clear(); });

describe("화풍 보관함의 저장·계정 경계", () => {
  it("독립 창 인스턴스의 동시 추가도 같은 범위에서 직렬화해 모든 recipe를 보존한다", async () => {
    const f = fixture(); const one = createDrawingStyleLibrary(f.store, f.scope); const two = createDrawingStyleLibrary(f.store, f.scope);
    await Promise.all([one.save(recipe), two.save({ ...recipe, name: "둘째 화풍" }), one.save({ ...recipe, name: "셋째 화풍" })]);
    expect((await two.list()).map((entry) => entry.recipe.name)).toEqual(["선과 색", "둘째 화풍", "셋째 화풍"]);
    expect((await one.list())[0]?.recipe.visualProfile).toEqual(recipe.visualProfile);
  });

  it("현재 보관함 읽기를 기다리는 동안 guard가 바뀌면 기존 행에 쓰지 않는다", async () => {
    const f = fixture(); const lib = createDrawingStyleLibrary(f.store, f.scope); await lib.save(recipe);
    const original = f.rows.get("library"); f.store.get.mockClear(); const gate = deferred<string | null>(); let current = true;
    f.store.get.mockImplementationOnce(() => gate.promise); f.store.set.mockClear();
    const pending = lib.save({ ...recipe, name: "취소할 항목" }, undefined, { isCurrent: () => current }); const rejected = expect(pending).rejects.toMatchObject({ name: "AbortError" });
    await vi.waitFor(() => expect(f.store.get).toHaveBeenCalledOnce()); current = false; gate.resolve(original ?? null); await rejected;
    expect(f.store.set).not.toHaveBeenCalled(); expect(f.rows.get("library")).toBe(original);
  });

  it("대기열에 들어간 저장이 취소되면 먼저 저장한 항목만 남는다", async () => {
    const f = fixture(); const lib = createDrawingStyleLibrary(f.store, f.scope); const gate = deferred<void>(); const controller = new AbortController();
    f.store.set.mockImplementationOnce(async (key, value) => { await gate.promise; f.rows.set(key, value); });
    const first = lib.save(recipe); await vi.waitFor(() => expect(f.store.set).toHaveBeenCalledOnce());
    const second = lib.save({ ...recipe, name: "취소 항목" }, undefined, { signal: controller.signal }); const rejected = expect(second).rejects.toMatchObject({ name: "AbortError" });
    controller.abort(); gate.resolve(undefined); await first; await rejected;
    expect((await lib.list()).map((entry) => entry.recipe.name)).toEqual([recipe.name]);
  });

  it("쓰기 응답이 실패해도 실제 동일 행이 커밋됐으면 재읽기로 확인하며, 미확인 쓰기는 성공으로 표시하지 않는다", async () => {
    const f = fixture(); const lib = createDrawingStyleLibrary(f.store, f.scope);
    f.store.set.mockImplementationOnce(async (key, value) => { f.rows.set(key, value); throw new Error("ack lost fixture"); });
    expect((await lib.save(recipe)).entries).toHaveLength(1); const original = f.rows.get("library");
    f.store.set.mockImplementationOnce(async () => undefined);
    await expect(lib.save({ ...recipe, name: "미확인 항목" })).rejects.toThrow("style-write-unverified");
    expect(f.rows.get("library")).toBe(original); expect((await lib.list()).map((entry) => entry.recipe.name)).toEqual([recipe.name]);
  });

  it("다른 계정·로그인 전 보관함이 분리되며 같은 계정의 다른 프로젝트는 같은 trait-only 행을 읽는다", async () => {
    const ownerA = await getScopedDrawingStyleLibrary("account-a"); const ownerB = await getScopedDrawingStyleLibrary("account-b"); const local = await getScopedDrawingStyleLibrary(null);
    const withUnusedReference = { ...recipe, referenceImages: ["data:image/png;base64,DO_NOT_SAVE_THIS_ORIGINAL"] };
    await ownerA.save(withUnusedReference);
    expect((await (await getScopedDrawingStyleLibrary("account-a")).list())[0]?.recipe).toEqual(recipe);
    expect(await ownerB.list()).toEqual([]); expect(await local.list()).toEqual([]);
    expect([...disk.namespaces.values()].flatMap((rows) => [...rows.values()]).join("")).not.toContain("DO_NOT_SAVE");
    expect([...disk.namespaces.keys()].join("")).not.toContain("account-a");
  });

  it("손상된 행·과다 metadata·잘못된 수치가 원본 보관함을 초기화하지 않는다", async () => {
    const f = fixture(); const lib = createDrawingStyleLibrary(f.store, f.scope); f.rows.set("library", "broken-original");
    await expect(lib.save(recipe)).rejects.toThrow(); expect(f.rows.get("library")).toBe("broken-original"); expect(f.store.set).not.toHaveBeenCalled();
    f.rows.set("library", " ".repeat(1_048_577)); await expect(lib.list()).rejects.toThrow("style-library-too-large");
    f.rows.clear(); expect(() => lib.save({ ...recipe, visualProfile: { ...recipe.visualProfile, lineWeight: 13 } })).toThrow();
    expect(f.store.set).not.toHaveBeenCalled();
    expect(() => getScopedDrawingStyleLibrary(" ")).toThrow("style-owner-invalid");
  });

  it("200개 한도에서 새 추가만 거부하고 기존 항목의 명시적 편집을 보존한다", async () => {
    const f = fixture(); const entries = Array.from({ length: 200 }, (_, index) => ({ id: crypto.randomUUID(), recipe: { ...recipe, name: `화풍 ${index}` } }));
    f.rows.set("library", JSON.stringify({ version: 1, entries })); const lib = createDrawingStyleLibrary(f.store, f.scope); const first = entries[0]; if (!first) throw new Error("첫 화풍이 필요해요.");
    await expect(lib.save(recipe)).rejects.toThrow("style-library-full");
    await lib.save({ ...first.recipe, line: "수정한 선" }, first); expect((await lib.list())[0]?.recipe.line).toBe("수정한 선");
    expect(await lib.list()).toHaveLength(200);
  });
});
