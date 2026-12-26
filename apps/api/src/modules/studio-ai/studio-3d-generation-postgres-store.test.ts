import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PostgresStudio3dGenerationStore } from "./studio-3d-generation-postgres-store";

const db = vi.hoisted(() => {
  const url = "postgresql://127.0.0.1:9/studio_jobs";
  const query = () => vi.fn<(sql: string, values?: unknown[]) => Promise<{ rows: unknown[] }>>()
    .mockResolvedValue({ rows: [] });
  const transaction = { query: query(), release: vi.fn() };
  const pool = () => ({
    query: query(), connect: vi.fn().mockResolvedValue(transaction), end: vi.fn().mockResolvedValue(undefined),
  });
  return {
    url, transaction, owned: pool(), shared: { ...pool(), options: { connectionString: url } },
    create: vi.fn(), readPool: vi.fn(),
  };
});

vi.mock("../../platform/database", () => ({
  get dbPool() {
    db.readPool();
    return db.shared;
  },
}));
vi.mock("pg", () => ({
  Pool: class {
    constructor(options: unknown) { db.create(options); }
    query = db.owned.query;
    connect = db.owned.connect;
    end = db.owned.end;
    on = vi.fn();
  },
}));

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("DATABASE_URL", db.url);
});
afterEach(() => { vi.unstubAllEnvs(); });

describe("3D 생성 작업 저장소의 연결 수명", () => {
  it("잘못된 주소는 생성 시점에 거절하고 사용하지 않은 저장소는 풀을 열지 않고 닫는다", async () => {
    expect(() => new PostgresStudio3dGenerationStore(" ")).toThrow("DATABASE_URL");
    expect(() => new PostgresStudio3dGenerationStore("https://example.invalid")).toThrow("postgres");
    for (const url of [db.url, db.url + "?options=-csearch_path%3Dstage"]) {
      const store = new PostgresStudio3dGenerationStore(url);
      await Promise.all([store.close(), store.close()]);
      await expect(store.getById("job")).rejects.toThrow("closed");
      await expect(store.withUserLock("user", async () => undefined)).rejects.toThrow("closed");
    }
    expect(db.create).not.toHaveBeenCalled();
    expect(db.readPool).not.toHaveBeenCalled();
  });

  it("첫 잠금과 조회가 공용 풀 하나를 재사용하고 잠금 내부 조회만 트랜잭션에서 실행한다", async () => {
    const store = new PostgresStudio3dGenerationStore(db.url);
    await Promise.all([
      store.withUserLock("user", () => store.getById("job")),
      store.listByUser("user"),
    ]);
    expect(db.readPool).toHaveBeenCalledTimes(1);
    expect(db.create).not.toHaveBeenCalled();
    expect(db.shared.connect).toHaveBeenCalledTimes(1);
    expect(db.shared.query).toHaveBeenCalledWith(expect.stringContaining("WHERE user_id"), ["user"]);
    expect(db.transaction.query.mock.calls).toEqual([
      ["BEGIN"],
      [expect.stringContaining("pg_advisory_xact_lock"), ["user"]],
      [expect.stringContaining("WHERE job_id"), ["job"]],
      ["COMMIT"],
    ]);
    expect(db.transaction.release).toHaveBeenCalledTimes(1);
    await store.close();
    expect(db.shared.end).not.toHaveBeenCalled();
  });

  it("접속 옵션이 있는 DB는 동시에 처음 읽어도 전용 풀을 한 번만 열고 닫는다", async () => {
    const url = db.url + "?options=-csearch_path%3Dstage&sslmode=require";
    vi.stubEnv("DATABASE_URL", url);
    const store = new PostgresStudio3dGenerationStore(url);
    expect(db.create).not.toHaveBeenCalled();
    await Promise.all([store.getById("first"), store.getArtifact("second")]);
    expect(db.readPool).not.toHaveBeenCalled();
    expect(db.create).toHaveBeenCalledTimes(1);
    expect(db.create).toHaveBeenCalledWith(expect.objectContaining({
      connectionString: expect.stringContaining("sslmode=verify-full"),
    }));
    await Promise.all([store.close(), store.close()]);
    expect(db.owned.end).toHaveBeenCalledTimes(1);
  });

  it("스키마가 없으면 DDL을 발행하지 않고 실패한 뒤 준비된 다음 요청에서 다시 확인한다", async () => {
    const store = new PostgresStudio3dGenerationStore(db.url);
    const absent = new Error("missing relation");
    db.shared.query.mockRejectedValueOnce(absent);
    await expect(store.getById("job")).rejects.toBe(absent);
    expect(db.shared.query).toHaveBeenCalledTimes(1);
    await Promise.all([store.getById("job"), store.getArtifact("revision")]);
    const queries = db.shared.query.mock.calls.map(([sql]) => sql);
    expect(queries.some(sql => /\b(?:CREATE|ALTER|DROP)\b/iu.test(sql))).toBe(false);
    const reads = queries.filter(sql => sql.includes("LIMIT 0"));
    expect(reads).toHaveLength(2);
    expect(reads[0]).toContain("studio_3d_generation_jobs");
    expect(reads[0]).toContain("studio_3d_generation_artifacts");
    await store.close();
  });

  it("공용 풀 주소가 다르면 전용 풀을 사용하고 잠금 작업 실패 시 롤백하고 반환한다", async () => {
    const url = db.url + "_another";
    vi.stubEnv("DATABASE_URL", url);
    const store = new PostgresStudio3dGenerationStore(url);
    const error = new Error("job failed");
    await expect(store.withUserLock("user", async () => { throw error; })).rejects.toBe(error);
    expect(db.readPool).toHaveBeenCalledTimes(1);
    expect(db.shared.query).not.toHaveBeenCalled();
    expect(db.owned.connect).toHaveBeenCalledTimes(1);
    expect(db.transaction.query).toHaveBeenLastCalledWith("ROLLBACK");
    expect(db.transaction.release).toHaveBeenCalledTimes(1);
    await store.close();
    expect(db.owned.end).toHaveBeenCalledTimes(1);
    expect(db.shared.end).not.toHaveBeenCalled();
  });

  it("연결 초기화 실패를 호출자에게 전달하고 다음 작업에서 다시 시도한다", async () => {
    const store = new PostgresStudio3dGenerationStore(db.url + "_isolated");
    const error = new Error("pool unavailable");
    db.create.mockImplementationOnce(() => { throw error; });
    await expect(store.getById("job")).rejects.toBe(error);
    await expect(store.getById("job")).resolves.toBeUndefined();
    expect(db.create).toHaveBeenCalledTimes(2);
    await store.close();
    expect(db.owned.end).toHaveBeenCalledTimes(1);
  });

  it("준비 중 종료하면 진행 중인 준비를 마치고 실제 작업 없이 연결을 정리한다", async () => {
    const store = new PostgresStudio3dGenerationStore(db.url + "_isolated");
    let finish!: () => void;
    db.owned.query.mockImplementationOnce(() => new Promise(resolve => {
      finish = () => resolve({ rows: [] });
    }));
    const read = store.getById("job");
    await vi.waitFor(() => expect(db.owned.query).toHaveBeenCalledTimes(1));
    const closing = store.close();
    await Promise.resolve();
    expect(db.owned.end).not.toHaveBeenCalled();
    finish();
    await Promise.all([expect(read).rejects.toThrow("closed"), closing]);
    expect(db.owned.query).not.toHaveBeenCalledWith(expect.stringContaining("WHERE job_id"), ["job"]);
    expect(db.owned.end).toHaveBeenCalledTimes(1);
  });
});
