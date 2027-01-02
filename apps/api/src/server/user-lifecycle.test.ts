import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { isSessionAllowed, revokeUserSessions } from "./user-lifecycle";
import { resolveAuthSessionUser } from "../modules/auth/auth-session-profile";

const { execute, select, update, remove, invalidate } = vi.hoisted(() => ({
  execute: vi.fn(),
  select: vi.fn(),
  update: vi.fn(),
  remove: vi.fn(),
  invalidate: vi.fn(),
}));

vi.mock("../platform/database", () => ({
  accounts: {},
  users: {
    id: "id", status: "status", sessionVersion: "sessionVersion", name: "name",
    email: "email", image: "image", role: "role", mergedIntoUserId: "mergedIntoUserId", deletedAt: "deletedAt",
  },
  sessions: { userId: "userId" },
  db: { select, update, delete: remove },
  dbClient: { execute },
}));
vi.mock("./session", () => ({
  getSessionUserCached: (_key: string, loader: () => Promise<unknown>) => loader(),
  invalidateSessionUser: invalidate,
}));

const activeRow = {
  id: "demo-kakao", status: "active", sessionVersion: 1, name: "실제 사용자",
  email: "reader@example.com", role: "user", image: null, mergedIntoUserId: null, deletedAt: null,
};

function mockRows(rows: unknown[]) {
  select.mockReturnValue({ from: () => ({ where: () => ({ limit: async () => rows }) }) });
}

beforeEach(() => {
  vi.resetAllMocks();
  execute.mockResolvedValue(undefined);
  mockRows([]);
});
afterEach(() => vi.unstubAllEnvs());

describe("데모 세션의 운영 DB 정본 경계", () => {
  it("개발용 합성 데모 로그인·프로필·로그아웃은 DB 없이 그대로 동작한다", async () => {
    vi.stubEnv("NODE_ENV", "development");
    expect(await isSessionAllowed("demo-kakao", 1)).toBe(true);
    expect(await resolveAuthSessionUser("demo-kakao")).toMatchObject({ id: "demo-kakao", role: "user" });
    expect(await revokeUserSessions("demo-kakao")).toEqual({ ok: true, sessionVersion: 1 });
    expect(select).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
    expect(invalidate).toHaveBeenCalledWith("demo-kakao");
  });

  it("운영에서 DB 행 없는 데모 ID는 서명 검증 이후에도 인증·프로필 허용되지 않는다", async () => {
    vi.stubEnv("NODE_ENV", "production");
    for (const id of ["demo-google", "demo-kakao", "demo-naver", "demo-unknown"]) {
      expect(await isSessionAllowed(id, 1)).toBe(false);
      expect(await resolveAuthSessionUser(id)).toBeNull();
    }
    expect(select).toHaveBeenCalledTimes(8);
  });

  it("운영에서 실제 활성 데모형 ID와 일반 관리자 행은 DB 상태·버전·역할만 따르고 권한을 만들지 않는다", async () => {
    vi.stubEnv("NODE_ENV", "production");
    mockRows([activeRow]);
    expect(await isSessionAllowed(activeRow.id, 1)).toBe(true);
    expect(await isSessionAllowed(activeRow.id, 2)).toBe(false);
    expect(await resolveAuthSessionUser(activeRow.id)).toEqual({
      id: activeRow.id, name: activeRow.name, email: activeRow.email, image: null, role: "user",
    });
    const admin = { ...activeRow, id: "persisted-admin", role: "admin", sessionVersion: 4 };
    mockRows([admin]);
    expect(await isSessionAllowed(admin.id, 4)).toBe(true);
    expect(await resolveAuthSessionUser(admin.id)).toMatchObject({ id: admin.id, role: "admin" });
  });

  it("운영에서 정지·삭제·통합·알 수 없는 상태와 삭제/통합 표지가 있는 행도 차단한다", async () => {
    vi.stubEnv("NODE_ENV", "production");
    for (const row of [
      { ...activeRow, status: "suspended" }, { ...activeRow, status: "deleted" },
      { ...activeRow, status: "merged" }, { ...activeRow, status: "unknown" },
      { ...activeRow, mergedIntoUserId: "other-user" }, { ...activeRow, deletedAt: new Date(0) },
    ]) {
      mockRows([row]);
      expect(await isSessionAllowed(row.id, 1)).toBe(false);
      expect(await resolveAuthSessionUser(row.id)).toBeNull();
    }
  });

  it("운영의 데모형 ID 로그아웃은 합성 성공 대신 실제 버전 증분 결과를 반환한다", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const returning = vi.fn().mockResolvedValue([{ sessionVersion: 2 }]);
    update.mockReturnValue({ set: () => ({ where: () => ({ returning }) }) });
    remove.mockReturnValue({ where: vi.fn().mockResolvedValue(undefined) });
    expect(await revokeUserSessions(activeRow.id)).toEqual({ ok: true, sessionVersion: 2 });
    expect(update).toHaveBeenCalledOnce();
    expect(invalidate).toHaveBeenCalledWith(activeRow.id);
    returning.mockResolvedValueOnce([]);
    expect(await revokeUserSessions("demo-unseeded")).toEqual({ ok: false, sessionVersion: null });
  });

  it("운영 DB 조회 실패를 성공한 합성 세션으로 바꾸지 않는다", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const failure = new Error("테스트 DB 장애");
    select.mockReturnValue({ from: () => ({ where: () => ({ limit: async () => { throw failure; } }) }) });
    await expect(isSessionAllowed(activeRow.id, 1)).rejects.toThrow(failure);
    await expect(resolveAuthSessionUser(activeRow.id)).rejects.toThrow(failure);
  });
});
