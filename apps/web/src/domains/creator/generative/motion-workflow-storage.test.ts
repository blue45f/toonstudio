import { afterEach, describe, expect, it, vi } from "vitest";
import { createMotionWorkflow } from "./motion-workflow-editor";
import { createMotionWorkflowRepository } from "./motion-workflow-storage";

const scope = { ownerId: "owner", projectId: "project" };
const storedKey = "studio-motion-workflow\u0000" + JSON.stringify([scope.ownerId, scope.projectId]);
function fixture() {
  const values = new Map<string, string>();
  const db = {
    kvGet: vi.fn(async (namespace: string, key: string) => values.get(namespace + "\u0000" + key) ?? null),
    kvCompareAndSet: vi.fn(async (namespace: string, key: string, expected: string | null, next: string | null) => {
      const id = namespace + "\u0000" + key;
      if ((values.get(id) ?? null) !== expected) return false;
      if (next === null) values.delete(id); else values.set(id, next);
      return true;
    }),
  };
  const database = vi.fn(async () => db);
  const repository = createMotionWorkflowRepository({ database, exclusive: async (_key, task) => task() });
  return { values, db, database, repository };
}
function deferred<T>() {
  let resolve: (value: T) => void = () => { throw new Error("대기 약속이 아직 준비되지 않았어요."); };
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}
afterEach(() => vi.unstubAllGlobals());

describe("제작 흐름 SQLite 저장소", () => {
  it("명시 저장 전에는 비어 있으며 계정·작품과 구분자가 다른 범위를 분리한다", async () => {
    const { repository, db } = fixture();
    expect(await repository.load(scope)).toBeNull();
    expect(db.kvCompareAndSet).not.toHaveBeenCalled();
    const graph = createMotionWorkflow(); const receipt = await repository.save(scope, graph, null);
    expect(await repository.load(scope)).toEqual({ ...receipt, value: graph });
    expect(await repository.load({ ...scope, ownerId: "other" })).toBeNull();
    expect(await repository.load({ ...scope, projectId: "other" })).toBeNull();
    await repository.save({ ownerId: "a:b", projectId: "c" }, graph, null);
    expect(await repository.load({ ownerId: "a", projectId: "b:c" })).toBeNull();
  });

  it("SQLite 초기 읽기는 이전 localStorage를 조회하거나 갱신하지 않는다", async () => {
    const getItem = vi.fn(); const setItem = vi.fn(); vi.stubGlobal("localStorage", { getItem, setItem });
    const { repository } = fixture();
    await repository.load(scope); await repository.save(scope, createMotionWorkflow(), null);
    expect(getItem).not.toHaveBeenCalled(); expect(setItem).not.toHaveBeenCalled();
  });

  it("원문을 기다리는 동안 호출자가 입력을 바꿔도 저장 시작 시의 문서와 범위를 보관한다", async () => {
    const { repository, db } = fixture(); const waiting = deferred<string | null>();
    db.kvGet.mockImplementationOnce(() => waiting.promise);
    const inputScope = { ...scope }; const graph = createMotionWorkflow();
    const snapshot = structuredClone(graph);
    const saving = repository.save(inputScope, graph, null);
    inputScope.ownerId = "other"; graph.title = "나중 편집";
    waiting.resolve(null); await saving;
    expect((await repository.load(scope))?.value).toEqual(snapshot);
    expect(await repository.load(inputScope)).toBeNull();
  });

  it("로드한 객체의 변경은 저장된 문서를 바꾸지 않는다", async () => {
    const { repository } = fixture(); const graph = createMotionWorkflow();
    await repository.save(scope, graph, null);
    const loaded = await repository.load(scope); if (!loaded) throw new Error("저장본 없음");
    loaded.value.title = "외부 변경";
    expect((await repository.load(scope))?.value).toEqual(graph);
  });

  it.each([
    { ownerId: "", projectId: "project" }, { ownerId: "owner", projectId: "x".repeat(201) },
    { ownerId: "owner\n", projectId: "project" }, { ownerId: "owner", projectId: "\u0000" },
  ])("잘못된 범위는 저장소에 접근하기 전에 거절한다: %j", async (invalid) => {
    const { repository, database } = fixture();
    await expect(repository.save(invalid, createMotionWorkflow(), null)).rejects.toMatchObject({ code: "scope" });
    await expect(repository.load(invalid)).rejects.toMatchObject({ code: "scope" });
    expect(database).not.toHaveBeenCalled();
  });

  it("닫힌 문서 계약과 크기 한도를 검증한 뒤에만 저장한다", async () => {
    const { repository, database } = fixture(); const graph = createMotionWorkflow();
    await expect(repository.save(scope, { ...graph, credentials: {} }, null)).rejects.toThrow();
    const cyclic = { ...graph, edges: [...graph.edges, { id: "cycle", from: "motion", to: "motion", input: "video" }] };
    await expect(repository.save(scope, cyclic, null)).rejects.toThrow("순환");
    const oversized = { ...graph, nodes: Array.from({ length: 64 }, (_, i) => ({ id: "p" + i, kind: "prompt", label: "설명", text: "가".repeat(5000) })), edges: [] };
    await expect(repository.save(scope, oversized, null)).rejects.toThrow("512KiB");
    expect(database).not.toHaveBeenCalled();
  });

  it("다른 revision으로 저장하면 기존 문서와 revision을 그대로 보존한다", async () => {
    const { repository, db } = fixture(); const graph = createMotionWorkflow();
    const saved = await repository.save(scope, graph, null); db.kvCompareAndSet.mockClear();
    await expect(repository.save(scope, { ...graph, title: "경쟁 초안" }, null)).rejects.toMatchObject({ code: "conflict" });
    expect(db.kvCompareAndSet).not.toHaveBeenCalled();
    expect(await repository.load(scope)).toEqual({ ...saved, value: graph });
  });

  it("동시에 같은 revision을 저장해도 조건부 쓰기에서 한 건만 확정한다", async () => {
    const { repository } = fixture(); const graph = createMotionWorkflow();
    const initial = await repository.save(scope, graph, null);
    const results = await Promise.allSettled([
      repository.save(scope, { ...graph, title: "첫 편집" }, initial.revision),
      repository.save(scope, { ...graph, title: "둘째 편집" }, initial.revision),
    ]);
    expect(results.filter((entry) => entry.status === "fulfilled")).toHaveLength(1);
    expect(results.filter((entry) => entry.status === "rejected")).toHaveLength(1);
    expect(["첫 편집", "둘째 편집"]).toContain((await repository.load(scope))?.value.title);
  });

  it("처음 읽은 뒤 다른 저장이 개입하면 원문 CAS 실패를 덮어쓰지 않는다", async () => {
    const { repository, db, values } = fixture(); const graph = createMotionWorkflow();
    const saved = await repository.save(scope, graph, null); const competing = JSON.stringify({
      version: 1, scope, revision: crypto.randomUUID(), savedAt: new Date().toISOString(), value: { ...graph, title: "다른 탭" },
    });
    db.kvCompareAndSet.mockImplementationOnce(async () => { values.set(storedKey, competing); return false; });
    await expect(repository.save(scope, { ...graph, title: "내 초안" }, saved.revision)).rejects.toMatchObject({ code: "conflict" });
    expect(values.get(storedKey)).toBe(competing);
  });

  it.each([
    { scope: { ownerId: "other", projectId: "project" } }, { revision: "invalid" },
    { savedAt: "yesterday" }, { value: { credentials: {} } }, { unexpected: true },
  ])("손상되거나 범위를 벗어난 저장본은 빈 문서로 대체하지 않는다: %j", async (change) => {
    const { repository, db, values } = fixture(); const graph = createMotionWorkflow();
    const raw = JSON.stringify({ version: 1, scope, revision: crypto.randomUUID(), savedAt: new Date().toISOString(), value: graph, ...change });
    values.set(storedKey, raw);
    await expect(repository.load(scope)).rejects.toMatchObject({ code: "corrupt" });
    await expect(repository.save(scope, graph, null)).rejects.toMatchObject({ code: "corrupt" });
    expect(db.kvCompareAndSet).not.toHaveBeenCalled(); expect(values.get(storedKey)).toBe(raw);
  });

  it("잘못된 JSON과 크기 초과 원문을 보존하며 읽기 실패를 전파한다", async () => {
    const { repository, values, db } = fixture();
    for (const raw of ["{broken", " ".repeat(515 * 1024)]) {
      values.set(storedKey, raw); await expect(repository.load(scope)).rejects.toMatchObject({ code: "corrupt" });
      expect(values.get(storedKey)).toBe(raw);
    }
    db.kvGet.mockRejectedValueOnce(new Error("read-unavailable"));
    await expect(repository.load(scope)).rejects.toThrow("read-unavailable");
  });

  it("쓰기 실패 시 기존 문서와 초안을 보존한다", async () => {
    const { repository, db } = fixture(); const graph = createMotionWorkflow();
    const saved = await repository.save(scope, graph, null); const next = { ...graph, title: "저장 못 한 초안" };
    db.kvCompareAndSet.mockRejectedValueOnce(new Error("quota"));
    await expect(repository.save(scope, next, saved.revision)).rejects.toThrow("quota");
    expect(await repository.load(scope)).toEqual({ ...saved, value: graph }); expect(next.title).toBe("저장 못 한 초안");
  });

  it("쓰기 응답을 잃어도 확정된 원문을 읽어 확인하면 저장 성공으로 반환한다", async () => {
    const { repository, db, values } = fixture();
    db.kvCompareAndSet.mockImplementationOnce(async (namespace, key, _before, next) => {
      if (next !== null) values.set(namespace + "\u0000" + key, next);
      throw new Error("ack-lost");
    });
    const graph = createMotionWorkflow(); const saved = await repository.save(scope, graph, null);
    expect(await repository.load(scope)).toEqual({ ...saved, value: graph });
  });

  it("성공 응답만 있고 원문 읽기 확인이 안 되면 저장 완료로 표시하지 않는다", async () => {
    const { repository, db, values } = fixture(); db.kvCompareAndSet.mockResolvedValueOnce(true);
    await expect(repository.save(scope, createMotionWorkflow(), null)).rejects.toMatchObject({ code: "unverified" });
    expect(values.size).toBe(0);
  });

  it("시작 전 취소된 저장과 읽기는 저장소에 접근하지 않는다", async () => {
    const { repository, database } = fixture(); const controller = new AbortController(); controller.abort();
    await expect(repository.save(scope, createMotionWorkflow(), null, controller.signal)).rejects.toMatchObject({ name: "AbortError" });
    await expect(repository.load(scope, controller.signal)).rejects.toMatchObject({ name: "AbortError" });
    expect(database).not.toHaveBeenCalled();
  });

  it("원문을 읽는 도중 취소하면 커밋하지 않는다", async () => {
    const { repository, db } = fixture(); const controller = new AbortController();
    db.kvGet.mockImplementationOnce(async () => { controller.abort(); return null; });
    await expect(repository.save(scope, createMotionWorkflow(), null, controller.signal)).rejects.toMatchObject({ name: "AbortError" });
    expect(db.kvCompareAndSet).not.toHaveBeenCalled();
  });

  it("원문 CAS가 확정된 뒤 취소되어도 실제 저장을 실패로 바꾸지 않는다", async () => {
    const { repository, db, values } = fixture(); const controller = new AbortController();
    db.kvCompareAndSet.mockImplementationOnce(async (namespace, key, _before, next) => {
      if (next !== null) values.set(namespace + "\u0000" + key, next);
      controller.abort(); return true;
    });
    const graph = createMotionWorkflow(); const saved = await repository.save(scope, graph, null, controller.signal);
    expect(controller.signal.aborted).toBe(true); expect(await repository.load(scope)).toEqual({ ...saved, value: graph });
  });

  it("Web Lock이 없으면 무잠금 쓰기로 대체하지 않는다", async () => {
    vi.stubGlobal("navigator", {}); const { database, db } = fixture();
    const repository = createMotionWorkflowRepository({ database });
    await expect(repository.save(scope, createMotionWorkflow(), null)).rejects.toMatchObject({ code: "unsupported" });
    expect(database).not.toHaveBeenCalled(); expect(db.kvCompareAndSet).not.toHaveBeenCalled();
  });

  it("범위 잠금을 기다리는 동안 취소하면 잠금 진입 뒤에도 저장소를 열지 않는다", async () => {
    const { database, db } = fixture(); const waiting = deferred<void>(); const controller = new AbortController();
    const repository = createMotionWorkflowRepository({ database, exclusive: async (_key, task) => { await waiting.promise; return task(); } });
    const saving = repository.save(scope, createMotionWorkflow(), null, controller.signal);
    controller.abort(); waiting.resolve();
    await expect(saving).rejects.toMatchObject({ name: "AbortError" });
    expect(database).not.toHaveBeenCalled(); expect(db.kvCompareAndSet).not.toHaveBeenCalled();
  });
});
