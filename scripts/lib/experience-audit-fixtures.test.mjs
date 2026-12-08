import assert from "node:assert/strict";

import { experienceAuditApiFixture } from "./experience-audit-fixtures.mjs";

const { test } = process.env.VITEST ? await import("vitest") : await import("node:test");

test("Vite의 api 디렉터리 소스 요청은 401/503 fixture로 가로채지 않는다", () => {
  for (const pathname of [
    "/src/domains/operations/operation-policy/api/operation-policy-api.ts",
    "/@fs/repository/packages/client/api/session.ts",
    "/images/api/example.webp",
  ]) assert.equal(experienceAuditApiFixture(pathname, { admin: true }), null);
});

test("세션 fixture는 게스트이며 독립 관리자 신원은 실제 UI의 거절 경계를 유지한다", () => {
  assert.deepEqual(experienceAuditApiFixture("/api/auth/session").json, { authenticated: false, user: null });
  assert.equal(experienceAuditApiFixture("/api/admin/me", { admin: true }).status, 401);
  assert.equal(experienceAuditApiFixture("/api/admin/me").status, 503);
});

test("서버 기능의 성공 응답을 합성하지 않고 일반 API는 사용 불가로 분리한다", () => {
  for (const pathname of ["/api/projects", "/api/payments/checkout", "/api/publish", "/api/admin/quality"]) {
    assert.equal(experienceAuditApiFixture(pathname, { admin: true }).status, 503);
  }
});
