import { describe, expect, it } from "vitest";

import { signSession, verifySessionToken } from "../../server/session";
import { STEP_UP_MAX_AGE_MS } from "./step-up";

describe("세션 인증 시각", () => {
  it("신규 발급 토큰은 인증 시각을 담는다", () => {
    const now = Date.parse("2027-01-02T00:00:00.000Z");
    const verified = verifySessionToken(signSession("user-1", 1, now), now);
    expect(verified?.authenticatedAt).toBe(now);
  });

  it("재발급 승계 시 인증 시각이 새로워지지 않는다", () => {
    const authAt = Date.parse("2027-01-02T00:00:00.000Z");
    const reissuedAt = authAt + STEP_UP_MAX_AGE_MS + 60_000;
    const token = signSession("user-1", 1, reissuedAt, { authenticatedAt: authAt });
    expect(verifySessionToken(token, reissuedAt)?.authenticatedAt).toBe(authAt);
  });

  it("인증 시각 없는 토큰은 null로 검증된다", () => {
    const now = Date.parse("2027-01-02T00:00:00.000Z");
    const token = signSession("user-1", 1, now, { authenticatedAt: null });
    const verified = verifySessionToken(token, now);
    expect(verified?.userId).toBe("user-1");
    expect(verified?.authenticatedAt).toBeNull();
  });
});
