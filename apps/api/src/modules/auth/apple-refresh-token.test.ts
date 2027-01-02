import { randomBytes } from "node:crypto";

import { describe, expect, it, vi } from "vitest";

import {
  decryptAppleRefreshToken,
  encryptAppleRefreshToken,
  resolveAppleRefreshTokenEncryptionKey,
  revokeAppleRefreshTokenForSubject,
  runAppleRefreshTokenRevocationRetries,
  storeAppleRefreshToken,
} from "./apple-refresh-token";

const KEY = randomBytes(32);
const PLAIN_TOKEN = "apple-refresh-token-plain-value";

function fakeQuery(options: {
  readonly table?: boolean;
  readonly row?: Record<string, unknown> | null;
  readonly dueRows?: readonly Record<string, unknown>[];
} = {}) {
  const calls: { text: string; params: readonly unknown[] }[] = [];
  const query = vi.fn(async <T extends Record<string, unknown>>(
    text: string,
    params: readonly unknown[],
  ): Promise<{ rows: T[] }> => {
    calls.push({ text, params });
    if (text.includes("to_regclass")) {
      return { rows: [{ present: options.table !== false }] as T[] };
    }
    if (text.includes("WITH due AS")) {
      return { rows: [...(options.dueRows ?? [])] as T[] };
    }
    if (text.includes("FROM public.apple_refresh_token")) {
      return { rows: options.row ? [options.row] as T[] : [] };
    }
    return { rows: [] };
  });
  return { calls, query };
}

function tokenRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "token-row-1",
    userId: "user-1",
    providerAccountId: "apple-subject-1",
    encryptedRefreshToken: encryptAppleRefreshToken(PLAIN_TOKEN, KEY),
    state: "active",
    attempts: 0,
    ...overrides,
  };
}

const revokeDeps = (fetchImpl: typeof fetch) => ({
  encryptionKey: KEY,
  configured: true,
  clientId: "cloud.toonstudio.web",
  createClientSecret: () => "client-secret-jwt",
  fetchImpl,
});

describe("Apple refresh token 봉투", () => {
  it("암호문에 평문이 없고 같은 키로만 복호화된다", () => {
    const envelope = encryptAppleRefreshToken(PLAIN_TOKEN, KEY);
    expect(envelope).not.toContain(PLAIN_TOKEN);
    expect(envelope).toMatch(/^v1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/u);
    expect(decryptAppleRefreshToken(envelope, KEY)).toBe(PLAIN_TOKEN);
    expect(() => decryptAppleRefreshToken(envelope, randomBytes(32))).toThrow();
  });

  it("키가 없거나 길이가 틀리면 null로 닫힌다", () => {
    expect(resolveAppleRefreshTokenEncryptionKey({})).toBeNull();
    expect(resolveAppleRefreshTokenEncryptionKey({
      APPLE_REFRESH_TOKEN_ENCRYPTION_KEY: Buffer.alloc(16).toString("base64"),
    })).toBeNull();
    expect(resolveAppleRefreshTokenEncryptionKey({
      APPLE_REFRESH_TOKEN_ENCRYPTION_KEY: KEY.toString("base64"),
    })?.byteLength).toBe(32);
  });

  it("키가 없으면 평문을 저장하지 않고 생략한다", async () => {
    const { calls, query } = fakeQuery();
    await expect(storeAppleRefreshToken(
      { userId: "user-1", providerAccountId: "apple-subject-1", refreshToken: PLAIN_TOKEN },
      { query, encryptionKey: null },
    )).resolves.toBe("skipped_no_encryption_key");
    expect(calls).toHaveLength(0);
  });

  it("저장 파라미터에는 봉투만 들어가고 평문이 없다", async () => {
    const { calls, query } = fakeQuery();
    await expect(storeAppleRefreshToken(
      { userId: "user-1", providerAccountId: "apple-subject-1", refreshToken: PLAIN_TOKEN },
      { query, encryptionKey: KEY },
    )).resolves.toBe("stored");
    const insert = calls.find((call) => call.text.includes("INSERT INTO public.apple_refresh_token"));
    expect(insert).toBeTruthy();
    expect(JSON.stringify(insert?.params)).not.toContain(PLAIN_TOKEN);
    expect(String(insert?.params[3])).toMatch(/^v1\./u);
  });

  it("테이블이 없으면 저장을 생략한다", async () => {
    const { query } = fakeQuery({ table: false });
    await expect(storeAppleRefreshToken(
      { userId: "user-1", providerAccountId: "apple-subject-1", refreshToken: PLAIN_TOKEN },
      { query, encryptionKey: KEY },
    )).resolves.toBe("skipped_table_unavailable");
  });
});

describe("Apple 인가 해지", () => {
  it("성공하면 revoke를 호출하고 암호문을 비운다", async () => {
    const { calls, query } = fakeQuery({ row: tokenRow() });
    const fetchImpl = vi.fn(async () => new Response(null, { status: 200 }));
    await expect(revokeAppleRefreshTokenForSubject("apple-subject-1", {
      query,
      ...revokeDeps(fetchImpl as typeof fetch),
    })).resolves.toBe("revoked");
    expect(fetchImpl).toHaveBeenCalledWith(
      "https://appleid.apple.com/auth/revoke",
      expect.objectContaining({ method: "POST" }),
    );
    const body = (fetchImpl.mock.calls[0]?.[1] as { body: URLSearchParams }).body;
    expect(body.get("token")).toBe(PLAIN_TOKEN);
    expect(body.get("token_type_hint")).toBe("refresh_token");
    const mark = calls.find((call) => call.text.includes("state = 'revoked'"));
    expect(mark?.text).toContain('"encryptedRefreshToken" = NULL');
  });

  it("이미 해지된 토큰(invalid_grant)은 멱등하게 완료로 본다", async () => {
    const { query } = fakeQuery({ row: tokenRow() });
    const fetchImpl = vi.fn(async () => new Response(
      JSON.stringify({ error: "invalid_grant" }),
      { status: 400, headers: { "Content-Type": "application/json" } },
    ));
    await expect(revokeAppleRefreshTokenForSubject("apple-subject-1", {
      query,
      ...revokeDeps(fetchImpl as typeof fetch),
    })).resolves.toBe("already_revoked");
  });

  it("해지 실패는 상태와 다음 시도 시각을 기록한다", async () => {
    const { calls, query } = fakeQuery({ row: tokenRow({ attempts: 1 }) });
    const fetchImpl = vi.fn(async () => new Response(
      JSON.stringify({ error: "server_error" }),
      { status: 500, headers: { "Content-Type": "application/json" } },
    ));
    await expect(revokeAppleRefreshTokenForSubject("apple-subject-1", {
      query,
      ...revokeDeps(fetchImpl as typeof fetch),
    })).resolves.toBe("failed");
    const mark = calls.find((call) => call.text.includes("state = 'revoke_failed'"));
    expect(mark?.params).toEqual(["token-row-1", 2, expect.any(String), "server_error"]);
  });

  it("저장된 토큰이 없는 기존 계정은 호출 없이 생략한다", async () => {
    const { query } = fakeQuery({ row: null });
    const fetchImpl = vi.fn(async () => new Response(null, { status: 200 }));
    await expect(revokeAppleRefreshTokenForSubject("apple-subject-old", {
      query,
      ...revokeDeps(fetchImpl as typeof fetch),
    })).resolves.toBe("skipped_no_token");
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("Apple 설정이 없으면 닫힌 상태로 실패를 기록한다", async () => {
    const { calls, query } = fakeQuery({ row: tokenRow() });
    const fetchImpl = vi.fn(async () => new Response(null, { status: 200 }));
    await expect(revokeAppleRefreshTokenForSubject("apple-subject-1", {
      query,
      encryptionKey: KEY,
      configured: false,
      fetchImpl: fetchImpl as typeof fetch,
    })).resolves.toBe("skipped_not_configured");
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(calls.some((call) => call.text.includes("state = 'revoke_failed'"))).toBe(true);
  });

  it("워커 재시도는 대기 행을 집어 해지한다", async () => {
    const { query } = fakeQuery({
      dueRows: [tokenRow({ state: "revoke_failed", attempts: 2 })],
    });
    const fetchImpl = vi.fn(async () => new Response(null, { status: 200 }));
    await expect(runAppleRefreshTokenRevocationRetries({
      query,
      ...revokeDeps(fetchImpl as typeof fetch),
    })).resolves.toEqual({ claimed: 1, revoked: 1, failed: 0 });
  });
});
