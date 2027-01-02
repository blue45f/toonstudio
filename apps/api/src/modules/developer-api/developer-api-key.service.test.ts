import { describe, expect, it } from "vitest";

import {
  DeveloperApiKeyService,
  hashDeveloperApiKey,
} from "./developer-api-key.service";

type Row = Record<string, unknown>;

class FakePool {
  keys: Row[] = [];
  usage: Row[] = [];

  async connect() {
    return { query: this.query.bind(this), release: () => undefined };
  }

  async query<T>(
    text: string,
    params: readonly unknown[] = [],
  ): Promise<{ rows: T[]; rowCount: number }> {
    const sql = text.replace(/\s+/g, " ");
    const rows = (value: Row[]) => ({
      rows: value as T[],
      rowCount: value.length,
    });
    if (sql === "BEGIN" || sql === "COMMIT" || sql === "ROLLBACK") {
      return rows([]);
    }
    if (sql.includes('FROM public."user" WHERE id = $1')) {
      return rows([{ id: params[0], status: "active" }]);
    }
    if (sql.includes("COUNT(*)::bigint AS total")) {
      return rows([{ total: this.keys.filter((key) => key.status === "active").length }]);
    }
    if (sql.includes("INSERT INTO developer_api_key")) {
      const row: Row = {
        id: params[0],
        user_id: params[1],
        name: params[2],
        display_prefix: params[3],
        key_hash: params[4],
        scopes: JSON.parse(String(params[5])),
        status: "active",
        expires_at: params[6],
        created_at: params[7],
        last_used_at: null,
        revoked_at: null,
      };
      this.keys.push(row);
      return rows([row]);
    }
    if (sql.includes("SELECT * FROM developer_api_key")) {
      return rows(this.keys.filter((key) => key.user_id === params[0]));
    }
    if (sql.includes("UPDATE developer_api_key SET status = 'revoked'")) {
      const row = this.keys.find(
        (key) => key.id === params[0] && key.user_id === params[1],
      );
      if (!row) return rows([]);
      row.status = "revoked";
      row.revoked_at = params[2];
      return rows([row]);
    }
    if (sql.includes("FROM developer_api_key key")) {
      const row = this.keys.find((key) => key.key_hash === params[0]);
      return rows(row ? [{
        ...row,
        user_name: "작가",
        user_image: null,
        user_status: "active",
      }] : []);
    }
    if (sql.includes("minute_total")) {
      return rows([{
        minute_total: this.usage.length,
        day_total: this.usage.length,
      }]);
    }
    if (sql.includes("INSERT INTO developer_api_usage")) {
      this.usage.push({ key_id: params[0], scope: params[2] });
      return rows([]);
    }
    if (sql.includes("UPDATE developer_api_key SET last_used_at")) {
      const row = this.keys.find((key) => key.id === params[0]);
      if (row) row.last_used_at = params[1];
      return rows([]);
    }
    throw new Error(`처리하지 못한 SQL: ${sql}`);
  }
}

describe("DeveloperApiKeyService", () => {
  it("읽기 전용 키를 발급하고 원문 대신 해시만 저장한다", async () => {
    const pool = new FakePool();
    const service = new DeveloperApiKeyService(pool as never);
    const issued = await service.issue("user-1", {
      name: "내 도구",
      scopes: ["profile.read", "catalog.read"],
      expiresInDays: 30,
    }, new Date("2027-01-02T00:00:00.000Z"));
    expect(issued.apiKey).toMatch(/^ts_test_[A-Za-z0-9_-]+$/u);
    expect(issued).toMatchObject({
      name: "내 도구",
      scopes: ["profile.read", "catalog.read"],
      status: "active",
      beta: true,
    });
    expect(pool.keys[0]?.key_hash).toBe(hashDeveloperApiKey(issued.apiKey));
    expect(JSON.stringify(pool.keys)).not.toContain(issued.apiKey);
    const listed = await service.list("user-1");
    expect(JSON.stringify(listed)).not.toContain(issued.apiKey);
    expect(JSON.stringify(listed)).not.toContain("key_hash");
  });

  it("쓰기 scope와 중복 scope 발급을 막는다", async () => {
    const service = new DeveloperApiKeyService(new FakePool() as never);
    await expect(service.issue("user-1", {
      name: "쓰기",
      scopes: ["project.task.write"],
    })).rejects.toMatchObject({
      response: { code: "developer_api_scope_not_issuable" },
    });
    await expect(service.issue("user-1", {
      name: "중복",
      scopes: ["profile.read", "profile.read"],
    })).rejects.toMatchObject({
      response: { code: "developer_api_scope_not_issuable" },
    });
  });

  it("scope와 분 한도를 검사하고 폐기 뒤에는 인증하지 않는다", async () => {
    const pool = new FakePool();
    const service = new DeveloperApiKeyService(pool as never);
    const issued = await service.issue("user-1", {
      name: "프로필",
      scopes: ["profile.read"],
    });
    const authorization = `Bearer ${issued.apiKey}`;
    await expect(service.authenticate({
      authorization,
      requiredScope: "catalog.read",
      method: "GET",
      pathTemplate: "/developer/catalog",
    })).rejects.toMatchObject({
      response: { code: "insufficient_scope" },
    });
    for (let index = 0; index < 10; index += 1) {
      await service.authenticate({
        authorization,
        requiredScope: "profile.read",
        method: "GET",
        pathTemplate: "/developer/profile",
      });
    }
    await expect(service.authenticate({
      authorization,
      requiredScope: "profile.read",
      method: "GET",
      pathTemplate: "/developer/profile",
    })).rejects.toMatchObject({
      response: { code: "developer_api_rate_limited" },
    });
    await service.revoke("user-1", issued.id);
    await expect(service.authenticate({
      authorization,
      requiredScope: "profile.read",
      method: "GET",
      pathTemplate: "/developer/profile",
    })).rejects.toMatchObject({
      response: { code: "invalid_api_key" },
    });
  });
});
