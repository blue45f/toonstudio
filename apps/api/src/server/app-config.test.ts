import { describe, expect, it, vi } from "vitest";

import { getAppConfig, type AppConfigQueryable } from "./app-config";

function createQueryableMock(
  handler: (sql: string, params?: readonly unknown[]) => Promise<{ rows: unknown[]; rowCount: number }>,
) {
  const queries: string[] = [];
  const query = vi.fn(async (sql: string, params?: readonly unknown[]) => {
    queries.push(sql);
    return handler(sql, params);
  });
  return {
    client: { query } as unknown as AppConfigQueryable,
    queries,
    query,
  };
}

describe("getAppConfig(queryable) fail-closed & SAVEPOINT 복구", () => {
  it.each(["42P01", "42703", "3F000"] as const)(
    "스키마 부재 오류(%s)일 때만 SAVEPOINT를 롤백·해제하고 기본값으로 폴백한다",
    async (code) => {
      const { client, queries } = createQueryableMock(async (sql) => {
        if (sql.includes('FROM "app_setting"')) {
          throw Object.assign(new Error(`schema missing (${code})`), { code });
        }
        return { rows: [], rowCount: 0 };
      });

      const config = await getAppConfig(client);
      expect(config.billingMode).toBe("free");
      expect(config.monetizationEnabled).toBe(false);
      expect(queries).toEqual([
        "SAVEPOINT sp_app_config",
        'SELECT "value" FROM "app_setting" WHERE "key" = $1 LIMIT 1',
        "ROLLBACK TO SAVEPOINT sp_app_config",
        "RELEASE SAVEPOINT sp_app_config",
      ]);
    },
  );

  it.each([
    ["57014", "canceling statement due to statement timeout"],
    ["40P01", "deadlock detected"],
    ["40001", "could not serialize access"],
    ["25P02", "current transaction is aborted"],
  ] as const)(
    "일시 장애·트랜잭션 오류(%s)는 SAVEPOINT 롤백 후 원래 오류를 그대로 reject한다(fail-closed)",
    async (code, message) => {
      const dbError = Object.assign(new Error(message), { code });
      const { client, queries } = createQueryableMock(async (sql) => {
        if (sql.includes('FROM "app_setting"')) {
          throw dbError;
        }
        return { rows: [], rowCount: 0 };
      });

      await expect(getAppConfig(client)).rejects.toBe(dbError);
      expect(queries).toEqual([
        "SAVEPOINT sp_app_config",
        'SELECT "value" FROM "app_setting" WHERE "key" = $1 LIMIT 1',
        "ROLLBACK TO SAVEPOINT sp_app_config",
        "RELEASE SAVEPOINT sp_app_config",
      ]);
    },
  );

  it("연결 끊김으로 SAVEPOINT 정리까지 실패해도 정리 오류를 무시하고 원래 오류를 reject한다", async () => {
    const disconnectError = new Error("Connection terminated unexpectedly");
    const { client, queries } = createQueryableMock(async (sql) => {
      if (sql.includes('FROM "app_setting"')) {
        throw disconnectError;
      }
      if (sql.startsWith("ROLLBACK TO SAVEPOINT")) {
        throw new Error("Client has encountered a connection error");
      }
      return { rows: [], rowCount: 0 };
    });

    await expect(getAppConfig(client)).rejects.toBe(disconnectError);
    expect(queries).toEqual([
      "SAVEPOINT sp_app_config",
      'SELECT "value" FROM "app_setting" WHERE "key" = $1 LIMIT 1',
      "ROLLBACK TO SAVEPOINT sp_app_config",
    ]);
  });

  it("트랜잭션 밖(25P01)에서 타임아웃(57014)이 나면 SAVEPOINT 롤백 없이 그대로 reject한다", async () => {
    const timeoutError = Object.assign(new Error("statement timeout"), { code: "57014" });
    const { client, queries } = createQueryableMock(async (sql) => {
      if (sql === "SAVEPOINT sp_app_config") {
        throw Object.assign(new Error("SAVEPOINT can only be used in transaction blocks"), { code: "25P01" });
      }
      if (sql.includes('FROM "app_setting"')) {
        throw timeoutError;
      }
      return { rows: [], rowCount: 0 };
    });

    await expect(getAppConfig(client)).rejects.toBe(timeoutError);
    expect(queries).toEqual([
      "SAVEPOINT sp_app_config",
      'SELECT "value" FROM "app_setting" WHERE "key" = $1 LIMIT 1',
    ]);
  });
});
